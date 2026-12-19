import { expect, test, type Page, type Browser, type BrowserContext } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { writeFileSync } from 'node:fs';
import type { Artwork, Placement, PlacementDraft, Scene } from '../../../src/lib/api/generated/contract';

export type Exchange = { method: string; path: string; status: number; body: unknown; response: unknown };
type Frame = { direction: 'sent' | 'received'; connection: number; order: number; type: string; layoutId?: string; payload: Record<string, unknown> };
type DbState = { layoutVersion: number; placements: Placement[]; rawRows: Array<{ x_m: number; z_m: number; version: number; artwork_id: string }>; locks: Array<{ artworkId: string; userId: string }> };
type ShapeGroup = { x(): number; y(): number; findOne(selector: string): { fill(): string; opacity(): number } };
type KonvaStage = { container(): HTMLElement; find(selector: string): Array<{ text(): string; getParent(): ShapeGroup }> };

export const connected = (page: Page) => page.getByRole('status').filter({ hasText: '실시간 연결됨' });
const script = fileURLToPath(new URL('../serve-ws-backend.py', import.meta.url));
const python = () => process.env.PYTHON || fileURLToPath(new URL(process.platform === 'win32' ? '../../../../.venv/Scripts/python.exe' : '../../../../.venv/bin/python', import.meta.url));
const dbCommand = (mode: string, id: string) => JSON.parse(execFileSync(python(), ['-B', script, mode, id], { encoding: 'utf8', env: { ...process.env, PYTHONUTF8: '1' } }));

function redact(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(redact);
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, child]) =>
    key === 'lockToken' ? ['tokenPresent', typeof child === 'string'] : [key, redact(child)]));
  return value;
}

export class Probe {
  private order = 0;
  private csrf = '';
  private leases = new Map<string, { token: string; order: number }>();
  private pending: Promise<void>[] = [];
  readonly frames: Frame[] = [];
  readonly reads: Array<{ path: string; order: number }> = [];
  readonly exchanges: Exchange[] = [];
  readonly errors: string[] = [];
  readonly writes: Array<{ body: { expectedVersion: number; placement: PlacementDraft }; grantBeforeRequest: boolean; tokenMatched: boolean; csrfPresent: boolean }> = [];
  readonly renders: Array<{ phase: string; state: unknown }> = [];
  readonly database: Array<{ phase: string; state: DbState }> = [];
  constructor(readonly page: Page, readonly actor: string) {
    let connections = 0;
    page.on('pageerror', error => this.errors.push(error.message));
    page.on('websocket', socket => {
      if (!new URL(socket.url()).pathname.startsWith('/ws/exhibitions/')) return;
      const connection = ++connections;
      const frame = (direction: 'sent' | 'received', raw: string | Buffer) => {
        const message = JSON.parse(String(raw)), order = ++this.order;
        if (direction === 'received' && message.type === 'lock.granted') this.leases.set(message.payload.artworkId, { token: message.payload.lockToken, order });
        this.frames.push({ direction, connection, order, type: message.type, layoutId: message.layoutId, payload: redact(message.payload) as Record<string, unknown> });
      };
      socket.on('framereceived', event => frame('received', event.payload));
      socket.on('framesent', event => frame('sent', event.payload));
    });
    page.on('request', request => {
      const path = new URL(request.url()).pathname;
      if (request.headers()['x-csrf-token']) this.csrf = request.headers()['x-csrf-token'];
      if (request.method() === 'GET' && (path.endsWith('/scene') || path.endsWith('/placements'))) this.reads.push({ path, order: ++this.order });
      if (request.method() !== 'PUT' || !path.includes('/placements/')) return;
      const lease = this.leases.get(path.split('/').at(-1)!);
      this.writes.push({ body: request.postDataJSON(), grantBeforeRequest: !!lease && lease.order < ++this.order,
        tokenMatched: !!lease && lease.token === request.headers()['x-edit-lock'], csrfPresent: !!request.headers()['x-csrf-token'] });
    });
    page.on('response', response => {
      const path = new URL(response.url()).pathname;
      if (response.request().method() !== 'PUT' || !path.includes('/placements/')) return;
      this.pending.push((async () => { this.exchanges.push({ method: 'PUT', path, status: response.status(), body: response.request().postDataJSON(), response: await response.json() }); })());
    });
  }
  headers(artworkId?: string): Record<string, string> {
    if (!this.csrf) throw new Error('UI CSRF token not observed');
    return { 'X-CSRF-Token': this.csrf, ...(artworkId ? { 'X-Edit-Lock': this.leases.get(artworkId)?.token ?? '' } : {}) };
  }
  async scene(layoutId: string): Promise<Scene> {
    const path = `/api/layouts/${layoutId}/scene`, response = await this.page.request.get(path);
    expect(response.status()).toBe(200); const data = await response.json();
    this.exchanges.push({ method: 'GET', path, status: response.status(), body: null, response: data }); return data;
  }
  db(phase: string, layoutId: string): DbState {
    const state = dbCommand('--read-state', layoutId); this.database.push({ phase, state }); return state;
  }
  async inspect(phase: string, artwork: Artwork, xM: number, zM: number, kind: 'preview' | 'committed') {
    const expected = { xM, zM, fill: kind === 'preview' ? '#8dbcc9' : '#c89d7c', opacity: kind === 'preview' ? .6 : 1 };
    await expect.poll(() => canvas(this.page, artwork.title)).toEqual(expected);
    this.renders.push({ phase, state: await canvas(this.page, artwork.title) });
  }
  async finish() {
    await Promise.all(this.pending); expect(this.errors).toEqual([]);
    for (const write of this.writes) expect(write).toMatchObject({ grantBeforeRequest: true, tokenMatched: true, csrfPresent: true });
    return { actor: this.actor, frames: this.frames, reads: this.reads, exchanges: this.exchanges, writes: this.writes,
      renders: this.renders, database: this.database, errors: this.errors };
  }
}

export async function canvas(page: Page, title: string) {
  return page.evaluate(title => {
    const stages = (window as unknown as { Konva: { stages: KonvaStage[] } }).Konva.stages;
    for (const stage of stages) {
      if (!stage.container().closest('.v3-plan')) continue;
      const label = stage.find('Text').find(node => node.text() === title);
      if (!label) continue;
      const group = label.getParent(), rectangle = group.findOne('Rect');
      return { xM: group.x(), zM: group.y(), fill: rectangle.fill(), opacity: rectangle.opacity() };
    }
    return null;
  }, title);
}

async function account(page: Page, name: string) {
  const email = `${crypto.randomUUID()}@example.com`, password = 'real-collaboration-123';
  expect((await page.request.post('/api/auth/register', { data: { email, password, name } })).status()).toBe(201);
  const response = await page.request.post('/api/auth/login', { data: { email, password } }); expect(response.status()).toBe(200);
  return (await response.json()).user.id as string;
}

async function nativeSockets(page: Page) {
  await page.addInitScript(() => {
    const Native = window.WebSocket, sockets: WebSocket[] = [];
    Object.assign(window, { closeExhibitionSockets: () => sockets.filter(s => new URL(s.url).pathname.startsWith('/ws/exhibitions/')).forEach(s => s.close(1000, 'test real disconnect')) });
    // Native WebSocket send/receive/onmessage remain untouched; only retain
    // handles so the test can close an actual connection, never fabricate data.
    window.WebSocket = class extends Native { constructor(url: string | URL, protocols?: string | string[]) { super(url, protocols); sockets.push(this); } };
  });
}

export async function team(browser: Browser, bView: '2D 편집' | '3D 편집' = '2D 편집') {
  const aContext = await browser.newContext(), bContext = await browser.newContext();
  const a = await aContext.newPage(), b = await bContext.newPage();
  const pa = new Probe(a, 'A'), pb = new Probe(b, 'B');
  try {
    await nativeSockets(a); await nativeSockets(b);
    const aId = await account(a, '협업 사용자 A'), bId = await account(b, '협업 사용자 B'); expect(aId).not.toBe(bId);
    const csrf = (await (await a.request.get('/api/auth/csrf')).json()).csrfToken;
    const created = await a.request.post('/api/exhibitions', { data: { title: 'Day8 실제 WS 공동 전시', widthM: 12, depthM: 8 }, headers: { 'X-CSRF-Token': csrf } });
    expect(created.status()).toBe(201); const show = await created.json() as { id: string; layoutId: string };
    const { assetId } = dbCommand('--seed-asset', show.id);
    const art = await a.request.post(`/api/exhibitions/${show.id}/artworks`, { data: { title: '공동 편집 작품', kind: 'sculpture', assetId }, headers: { 'X-CSRF-Token': csrf } });
    expect(art.status()).toBe(201); const artwork: Artwork = await art.json();
    await a.goto(`/exhibitions/${show.id}/manage`); await a.getByRole('button', { name: '＋ 참여자 초대' }).click();
    const link = await a.getByLabel('1회용 초대 링크').inputValue();
    await b.goto(link); await expect(b.getByRole('heading', { name: '전시 참여 초대', exact: true })).toBeVisible();
    const accepted = b.waitForResponse(r => new URL(r.url()).pathname === '/api/invitations/accept');
    await b.getByRole('button', { name: '초대 수락', exact: true }).click(); expect((await accepted).status()).toBe(200);
    await expect(b).toHaveURL(new RegExp(`/exhibitions/${show.id}/manage$`));
    await a.getByRole('link', { name: '2D 편집', exact: true }).click(); await b.getByRole('link', { name: bView, exact: true }).click();
    await expect(connected(a)).toBeVisible(); await expect(connected(b)).toBeVisible();
    for (const probe of [pa, pb]) {
      await expect.poll(() => probe.frames.some(f => f.direction === 'sent' && f.type === 'layout.subscribe' && f.payload.layoutId === show.layoutId)).toBe(true);
      // Chat must share the editor transport: one live page sends one subscription.
      expect(probe.frames.filter(f => f.direction === 'sent' && f.type === 'layout.subscribe')).toHaveLength(1);
      expect(probe.frames.filter(f => f.type === 'system.hello')).toHaveLength(1);
      await expect(probe.page.getByRole('status').filter({ hasText: '참여자 2명' })).toBeVisible();
    }
    return { a, b, pa, pb, aContext, bContext, aId, bId, show, artwork };
  } catch (error) { await aContext.close(); await bContext.close(); throw error; }
}

export async function select(page: Page, artwork: Artwork) {
  await expect(connected(page)).toBeVisible(); const button = page.getByRole('button', { name: new RegExp(artwork.title) });
  await button.click(); await expect(button).toHaveClass(/\bselected\b/); await expect(page.getByLabel('가로 위치 x (m)')).toBeEnabled();
}

export async function save(page: Page, status = 200) {
  const pending = page.waitForResponse(r => r.request().method() === 'PUT' && new URL(r.url()).pathname.includes('/placements/'));
  await page.getByRole('button', { name: '배치 저장', exact: true }).click();
  const response = await pending; expect(response.status()).toBe(status);
  await expect(page.getByRole('button', { name: '배치 저장', exact: true })).toHaveCount(0); return response.json();
}

export async function initial(t: Awaited<ReturnType<typeof team>>) {
  await select(t.a, t.artwork); await t.a.getByLabel('가로 위치 x (m)').fill('3'); await t.a.getByLabel('깊이 위치 z (m)').fill('3'); await save(t.a);
  await t.pb.inspect('initial committed', t.artwork, 3, 3, 'committed');
  expect(t.pa.db('initial saved', t.show.layoutId).placements[0]).toMatchObject({ mode: 'floor', xM: 3, zM: 3, version: 1 });
}

export function draft(p: Placement): PlacementDraft {
  const { id: _id, layoutId: _layout, artworkId: _artwork, version: _version, ...value } = p; return value;
}

export async function finish(name: string, t: Awaited<ReturnType<typeof team>>, extra: object = {}) {
  const actors = await Promise.all([t.pa.finish(), t.pb.finish()]);
  writeFileSync(test.info().outputPath(`${name}-evidence.json`), JSON.stringify({ source: JSON.parse(process.env.MARU_WS_SOURCE!),
    transport: 'real React + FastAPI + SQLite + native WebSockets; no HTTP/WS interception or transport double',
    initialData: 'only ready Asset metadata seeded in disposable DB; actual Artwork and Placement APIs',
    twoPhysicalDevices: false, differentBrowserContexts: t.aContext !== t.bContext, distinctUserIds: t.aId !== t.bId,
    participation: { invitePath: '/invitations/accept', acceptanceStatus: 200, layoutId: t.show.layoutId, users: { A: t.aId, B: t.bId } }, actors, ...extra }, null, 2));
}

export async function close(t: { aContext: BrowserContext; bContext: BrowserContext }) { await t.aContext.close(); await t.bContext.close(); }
