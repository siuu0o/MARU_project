// Test-only transport. Production never imports this fixture server.
import type { Page, WebSocketRoute } from '@playwright/test';
import { readFileSync } from 'node:fs';
import type { Scene, PlacementDraft, User } from '../../../src/lib/api/generated/contract';

const root = new URL('../../../../', import.meta.url);
export const fixture = JSON.parse(readFileSync(new URL('fixtures/scene.json', root), 'utf8')) as Scene;
export const alice = { id: 'user-1', name: 'Alice', email: 'alice@example.test' };
export const bob = { id: 'user-2', name: 'Bob', email: 'bob@example.test' };

export class FixtureServer {
  lockGrantDelayMs = 0;
  lockGrantGate?: Promise<void>;
  lockAcquisitions: string[] = [];
  scenes: Record<string, Scene> = { 'lay-A': structuredClone(fixture) };
  sockets: Array<{ ws: WebSocketRoute; user: User; layout?: string }> = [];
  locks = new Map<string, { user: User; token: string; ws: WebSocketRoute }>();
  requests: Array<{ path: string; method: string; body: unknown; status: number; response: unknown }> = [];
  private event(type: string, payload: object, layoutId?: string) { return JSON.stringify({ type, eventId: crypto.randomUUID(), exhibitionId: 'ex-1', ...(layoutId ? { layoutId } : {}), payload, sentAt: new Date().toISOString() }); }
  private broadcast(type: string, payload: object, layoutId?: string) { for (const connection of this.sockets) if (!layoutId || connection.layout === layoutId) connection.ws.send(this.event(type, payload, layoutId)); }
  async attach(page: Page, initialUser: User | null = alice) {
    let user = initialUser;
    let csrfToken: string | undefined;
    await page.route('**/__upload/*', route => route.fulfill({ status: 200 }));
    await page.route('**/__fixtures/*', route => route.fulfill({ body: readFileSync(new URL(`fixtures/${route.request().url().split('/').at(-1)}`, root)), contentType: route.request().url().endsWith('.glb') ? 'model/gltf-binary' : 'image/png' }));
    await page.routeWebSocket('**/ws/exhibitions/*', ws => {
      const connection = { ws, user: user ?? alice, layout: '' }; this.sockets.push(connection);
      ws.onMessage(async raw => {
        const event = JSON.parse(String(raw)), p = event.payload, lockKey = `${event.layoutId}:${p.artworkId}`;
        if (event.type === 'layout.subscribe') connection.layout = p.layoutId;
        if (event.type === 'lock.acquire') {
          this.lockAcquisitions.push(p.artworkId);
          if (this.lockGrantGate) await this.lockGrantGate;
          if (this.lockGrantDelayMs) await new Promise(resolve => setTimeout(resolve, this.lockGrantDelayMs));
          if (!this.sockets.includes(connection)) return;
          if (this.locks.has(lockKey)) ws.send(this.event('lock.denied', { ...p, code: 'LOCK_HELD', holderUserId: this.locks.get(lockKey)!.user.id, expiresAt: new Date(Date.now() + 20000).toISOString() }, event.layoutId));
          else { const token = crypto.randomUUID(); this.locks.set(lockKey, { user: connection.user, token, ws }); ws.send(this.event('lock.granted', { ...p, lockToken: token, expiresAt: new Date(Date.now() + 20000).toISOString() }, event.layoutId)); this.broadcast('lock.changed', { ...p, locked: true, holderUserId: connection.user.id }, event.layoutId); }
        }
        if (event.type === 'lock.release') { this.locks.delete(lockKey); this.broadcast('lock.changed', { ...p, lockToken: undefined, locked: false }, event.layoutId); }
        if (event.type === 'lock.renew') ws.send(this.event('lock.renewed', { layoutId: event.layoutId, artworkId: p.artworkId, expiresAt: new Date(Date.now() + 20000).toISOString() }, event.layoutId));
        if (event.type === 'placement.preview') this.broadcast('placement.preview', p, event.layoutId);
        if (event.type === 'ping') ws.send(this.event('pong', p));
      });
      ws.onClose(() => { this.sockets = this.sockets.filter(c => c !== connection); for (const [key, lock] of this.locks) if (lock.ws === ws) this.locks.delete(key); });
      ws.send(this.event('system.hello', { protocolVersion: 'v3.0', serverTime: new Date().toISOString(), geometryVersion: 1, userId: connection.user.id }));
      ws.send(this.event('presence.snapshot', { members: [alice, bob].map(u => ({ userId: u.id, name: u.name })) }));
    });
    await page.route(url => url.pathname.startsWith('/api/'), async route => {
      const request = route.request(), url = new URL(request.url()), path = url.pathname, method = request.method(), body = request.postDataJSON();
      let response: unknown, status = 200;
      const error = (code: string, message: string) => ({ error: { code, message, details: {} }, requestId: 'test-request' });
      const publicAuth = path === '/api/auth/register' || path === '/api/auth/login';
      const protectedWrite = method !== 'GET' && !publicAuth;
      const show = this.scenes['lay-A'].exhibition;
      if (protectedWrite && !user) { response = error('UNAUTHENTICATED', '로그인이 필요합니다.'); status = 401; }
      else if (protectedWrite && (!csrfToken || request.headers()['x-csrf-token'] !== csrfToken)) { response = error('CSRF_INVALID', 'CSRF 토큰이 올바르지 않습니다.'); status = 403; }
      else if (path === '/api/healthz') response = { status: 'ok', version: '3.0.0' };
      else if (path === '/api/auth/csrf') {
        if (!user) { response = error('UNAUTHENTICATED', '먼저 로그인해 주세요.'); status = 401; }
        else { csrfToken = crypto.randomUUID(); response = { csrfToken }; }
      }
      else if (path === '/api/auth/me') { response = user ?? error('UNAUTHENTICATED', '로그인이 필요합니다.'); if (!user) status = 401; }
      else if (path === '/api/auth/register') { user = alice; csrfToken = undefined; response = { user }; status = 201; }
      else if (path === '/api/auth/login') { user = alice; csrfToken = undefined; response = { user }; }
      else if (path === '/api/auth/logout') { user = null; csrfToken = undefined; response = { success: true }; }
      else if (path === '/api/exhibitions' && method === 'GET') response = { items: url.searchParams.get('scope') === 'public' ? [] : [show] };
      else if (path === '/api/exhibitions' && method === 'POST') {
        Object.assign(show, { title: body.title, widthM: body.widthM, depthM: body.depthM });
        const s = this.scenes['lay-A'], old = s.geometry;
        s.geometry = { ...old, widthM: body.widthM, depthM: body.depthM, walls: old.walls.filter(w => w.isBoundary).map(w => ({ ...w, p1: { xM: w.p1.xM / old.widthM * body.widthM, zM: w.p1.zM / old.depthM * body.depthM }, p2: { xM: w.p2.xM / old.widthM * body.widthM, zM: w.p2.zM / old.depthM * body.depthM } })) };
        s.artworks = []; s.placements = []; s.layout.version = 1;
        response = { id: 'ex-1', ownerId: 'user-1', visibility: 'private', layoutId: 'lay-A' }; status = 201;
      }
      else if (path === '/api/exhibitions/ex-1') { if (method === 'PATCH') Object.assign(show, body, { version: show.version + 1 }); delete (show as unknown as Record<string, unknown>).expectedVersion; response = show; }
      else if (path === '/api/exhibitions/ex-1/members') response = { items: [alice, bob].map(u => ({ userId: u.id, name: u.name, role: u.id === alice.id ? 'owner' : 'edit' })) };
      else if (path.endsWith('/invitations')) { response = { invitationId: 'inv-1', inviteToken: 'private-invite', invitePath: '/invite/private-invite', expiresAt: '2026-12-01T00:00:00Z' }; status = 201; }
      else if (path === '/api/invitations/accept') response = { exhibitionId: 'ex-1', role: 'edit' };
      else if (path === '/api/assets/uploads') { response = { assetId: 'asset-uploaded', uploadUrl: 'http://127.0.0.1:4178/__upload/object', objectKey: 'private/test-image', expiresInSec: 300, requiredHeaders: { 'Content-Type': body.mimeType } }; status = 201; }
      else if (path === '/api/assets/asset-uploaded/complete') response = { assetId: 'asset-uploaded', status: 'ready' };
      else if (path.endsWith('/artworks') && method === 'GET') response = { items: this.scenes['lay-A'].artworks };
      else if (path.endsWith('/artworks') && method === 'POST') { const art = { id: 'art-uploaded', exhibitionId: 'ex-1', ...body, assetStatus: 'ready' }; for (const s of Object.values(this.scenes)) s.artworks.push(art); response = art; status = 201; }
      else if (path.endsWith('/layouts') && method === 'GET') response = { items: Object.values(this.scenes).map(s => s.layout) };
      else if (path.endsWith('/chat/messages') && method === 'GET') response = { items: [], hasMore: false };
      else if (path.endsWith('/chat/summaries/latest') && method === 'GET') response = { summary: null };
      else if (path.endsWith('/final-layout/requests') && method === 'GET') response = { items: [] };
      else if (path.endsWith('/lighting') && method === 'GET') response = { layoutId: path.split('/')[3], version: 0, lighting: this.scenes[path.split('/')[3]]?.lighting ?? { ambientIntensity: 1.4, directional: { color: '#ffffff', intensity: 2, xM: 4, yM: 12, zM: 3 } } };
      else if (path.endsWith('/duplicate') || path.endsWith('/layouts') && method === 'POST') { const id = `lay-${Object.keys(this.scenes).length + 1}`; const source = path.endsWith('/duplicate') ? this.scenes[path.split('/')[3]] : this.scenes['lay-A']; const next = structuredClone(source); next.layout = { ...next.layout, id, name: body.name, version: 1 }; next.placements = path.endsWith('/duplicate') ? next.placements.map(p => ({ ...p, id: crypto.randomUUID(), layoutId: id, version: 1 })) : []; this.scenes[id] = next; response = next.layout; status = 201; }
      else if (/\/layouts\/[^/]+$/.test(path) && method === 'DELETE') { delete this.scenes[path.split('/')[3]]; response = undefined; status = 204; }
      else if (path.endsWith('/scene')) response = this.scenes[path.split('/')[3]];
      else if (path.endsWith('/placements')) { const s = this.scenes[path.split('/')[3]]; response = { items: s.placements, layoutVersion: s.layout.version }; }
      else if (/\/placements\/[^/]+$/.test(path)) {
        const [, , , layoutId, , artId] = path.split('/'), s = this.scenes[layoutId], old = s.placements.find(p => p.artworkId === artId), lock = this.locks.get(`${layoutId}:${artId}`);
        if (!lock || request.headers()['x-edit-lock'] !== lock.token) { status = 423; response = error('LOCK_EXPIRED', '잠금 만료'); }
        else if (body.expectedVersion !== (old?.version ?? 0)) { status = 409; response = error('VERSION_CONFLICT', '다른 참여자가 변경했습니다.'); }
        else {
          s.placements = s.placements.filter(p => p.artworkId !== artId); s.layout.version++;
          if (method === 'PUT') { const p = { ...body.placement as PlacementDraft, id: old?.id ?? crypto.randomUUID(), layoutId, artworkId: artId, version: (old?.version ?? 0) + 1 }; s.placements.push(p); response = { placement: p, layoutVersion: s.layout.version }; this.broadcast('placement.committed', { layoutId, artworkId: artId, placement: p, layoutVersion: s.layout.version }, layoutId); }
          else { response = { deleted: true, layoutVersion: s.layout.version }; this.broadcast('placement.committed', { layoutId, artworkId: artId, placement: null, layoutVersion: s.layout.version }, layoutId); }
        }
      }
      else if (path.endsWith('/geometry') && method === 'PUT') {
        const old = this.scenes['lay-A'].geometry;
        const changed = old.walls.filter(w => JSON.stringify(w) !== JSON.stringify(body.walls.find((n: { id: string }) => n.id === w.id)));
        if (changed.some(w => Object.values(this.scenes).some(s => s.placements.some(p => p.mode === 'wall' && p.wallId === w.id)))) { status = 409; response = error('WALL_HAS_PLACEMENTS', '다른 시안을 포함한 관련 작품 배치를 먼저 제거하세요.'); }
        else { const next = { exhibitionId: 'ex-1', geometryVersion: old.geometryVersion + 1, widthM: body.widthM, depthM: body.depthM, walls: body.walls, doors: body.doors }; for (const s of Object.values(this.scenes)) s.geometry = next; response = next; }
      }
      else if (path.endsWith('/read-url')) response = { url: `http://127.0.0.1:4178/__fixtures/${path.includes('asset-glb') ? 'sculpture_sample.glb' : 'artwork_sample.png'}`, expiresInSec: 600 };
      else { status = 404; response = error('NOT_FOUND', `Unmocked ${method} ${path}`); }
      this.requests.push({ path, method, body, status, response: structuredClone(response) });
      await route.fulfill({ status, contentType: 'application/json', ...(status === 204 ? {} : { body: JSON.stringify(response) }) });
    });
  }
}
