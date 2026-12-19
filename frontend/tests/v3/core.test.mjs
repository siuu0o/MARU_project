import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { MaruApi, ContractError, validateUpload } from '../../src/lib/api/client.ts';
import { canvasToMeters, placementTransform, snapWallPlacement, validatePlacement, wallFrame, wallHit } from '../../src/features/editor2d/coordinates.ts';
import { CollaborationClient } from '../../src/features/collaboration/client.ts';

const fixture = JSON.parse(readFileSync(new URL('../../../fixtures/scene.json', import.meta.url), 'utf8'));
const { geometry } = fixture;
const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });

test('wall transform uses t × up, both sides and reversed endpoints; inverse click projects to meters', () => {
  for (const wall of geometry.walls) for (const side of [-1, 1]) {
    const p = { ...fixture.placements[0], wallId: wall.id, side, offsetM: 1.25 };
    const t = placementTransform(p, geometry), f = wallFrame(wall);
    assert.ok(Math.abs(wallHit(wall, { xM: t.x, zM: t.z }, t.y).offsetM - p.offsetM) < 1e-12);
    assert.ok(Math.abs(Math.sin(t.yaw) - side * f.nx) < 1e-12);
    assert.ok(Math.abs(Math.cos(t.yaw) - side * f.nz) < 1e-12);
  }
  assert.deepEqual(canvasToMeters(230, 160, 50, { x: 30, y: 10 }), { xM: 4, zM: 3 });
  const p = placementTransform(fixture.placements[1], geometry);
  assert.equal(p.y - fixture.placements[1].heightM / 2, 0);
  const reversed = { ...geometry.walls[0], p1: { xM: 12, zM: 0 }, p2: { xM: 0, zM: 0 } };
  assert.equal(wallHit(reversed, { xM: 9, zM: 0 }).offsetM, 3);
});

test('rotation bounds, doorway overlap, nonfinite and off-floor placements are rejected', () => {
  assert.equal(validatePlacement(fixture.placements[0], geometry), undefined);
  assert.match(validatePlacement({ ...fixture.placements[0], wallId: 'wall-south', offsetM: 6 }, geometry), /출입구/);
  assert.match(validatePlacement({ ...fixture.placements[1], xM: 0 }, geometry), /경계/);
  assert.match(validatePlacement({ ...fixture.placements[0], centerYM: NaN }, geometry), /숫자/);
  assert.match(validatePlacement({ ...fixture.placements[0], offsetM: .5, rotationDeg: 45 }, geometry), /경계/);
  assert.throws(() => wallFrame({ ...geometry.walls[0], p2: { xM: 1, zM: 1 } }), /수평/);
});

test('wall drag snaps to finite boundary/internal segments in meters and preserves artwork properties', () => {
  const original = { ...fixture.placements[0], rotationDeg: 15, centerYM: 1.8 };
  const east = snapWallPlacement(original, { xM: 11.94, zM: 3.126 }, geometry);
  assert.deepEqual(east, { ...original, wallId: 'wall-east', offsetM: 3.13, side: geometry.walls.find(w => w.id === 'wall-east').frontSign });
  const internal = snapWallPlacement(east, { xM: 6.1, zM: 3.72 }, geometry);
  assert.equal(internal.wallId, 'wall-inner');
  assert.equal(internal.offsetM, 2.22);
  // A short internal wall's infinite extension must not win against the actual outer segment.
  assert.equal(snapWallPlacement(original, { xM: 6, zM: .1 }, geometry).wallId, 'wall-north');
  const reversed = { ...geometry, walls: [{ ...geometry.walls[0], p1: { xM: 12, zM: 0 }, p2: { xM: 0, zM: 0 } }] };
  assert.equal(snapWallPlacement(original, { xM: 8.75, zM: .1 }, reversed).offsetM, 3.25);
  const tie = snapWallPlacement({ ...original, wallId: 'wall-west', side: 1 }, { xM: .2, zM: .2 }, geometry);
  assert.equal(tie.wallId, 'wall-west'); assert.equal(tie.side, 1);
});

test('wall snapping keeps invalid corners and doorway overlaps subject to placement validation', () => {
  const doorway = snapWallPlacement(fixture.placements[0], { xM: 6, zM: 7.99 }, geometry);
  assert.equal(doorway.wallId, 'wall-south');
  assert.match(validatePlacement(doorway, geometry), /출입구/);
  const corner = snapWallPlacement(fixture.placements[0], { xM: -1, zM: -1 }, geometry);
  assert.equal(corner.offsetM, 0);
  assert.match(validatePlacement(corner, geometry), /경계/);
});

test('REST sends server session, CSRF, lock token, expectedVersion and contract-only fields', async () => {
  const calls = [];
  const api = new MaruApi(async (path, options) => {
    calls.push([path, options]);
    if (path === '/api/auth/csrf') return json({ csrfToken: 'csrf' });
    return json({ placement: fixture.placements[0], layoutVersion: 4 });
  });
  const body = { expectedVersion: 1, placement: { mode: 'floor', xM: 3, zM: 4, widthM: 1, heightM: 2, depthM: 1, rotationDeg: 0 } };
  await api.call('put_api_layouts_id_placements_artworkid', { params: { id: 'a/b', artworkId: 'art 1' }, body, lockToken: 'secret-lock' });
  assert.equal(calls[1][0], '/api/layouts/a%2Fb/placements/art%201');
  assert.equal(calls[1][1].credentials, 'include');
  assert.equal(calls[1][1].headers.get('X-CSRF-Token'), 'csrf');
  assert.equal(calls[1][1].headers.get('X-Edit-Lock'), 'secret-lock');
  assert.deepEqual(JSON.parse(calls[1][1].body), body);
  api.clearSession();
  await api.call('post_api_auth_logout');
  assert.equal(calls.filter(c => c[0] === '/api/auth/csrf').length, 2);
});

for (const [operation, path, body] of [
  ['post_api_auth_register', '/api/auth/register', { email: 'alice@example.test', password: 'correct-password-123', name: 'Alice' }],
  ['post_api_auth_login', '/api/auth/login', { email: 'alice@example.test', password: 'correct-password-123' }],
]) test(`${operation} reaches the server without a session, CSRF lookup or CSRF header`, async () => {
  const calls = [];
  const api = new MaruApi(async (url, options) => {
    calls.push([url, options]);
    if (url === '/api/auth/csrf') return json({ error: { code: 'UNAUTHENTICATED', message: '로그인이 필요합니다.' } }, 401);
    return json({ user: { id: 'user-1', email: body.email, name: 'Alice' } }, operation === 'post_api_auth_register' ? 201 : 200);
  });
  assert.equal((await api.call(operation, { body })).user.id, 'user-1');
  assert.deepEqual(calls.map(([url]) => url), [path]);
  assert.equal(calls[0][1].credentials, 'include');
  assert.equal(calls[0][1].headers.has('X-CSRF-Token'), false);
  assert.deepEqual(JSON.parse(calls[0][1].body), body);
});

test('an unauthenticated protected write stops at CSRF 401 and never sends its mutation', async () => {
  const calls = [];
  const api = new MaruApi(async url => { calls.push(url); return json({ error: { code: 'UNAUTHENTICATED', message: '먼저 로그인해 주세요.' } }, 401); });
  await assert.rejects(api.call('post_api_exhibitions', { body: { title: 'Private', widthM: 12, depthM: 8 } }), error => error instanceof ContractError && error.status === 401);
  assert.deepEqual(calls, ['/api/auth/csrf']);
});

test('login/logout rotate CSRF cache; protected writes and logout require the current session token', async () => {
  const calls = []; let session = 0, token;
  const api = new MaruApi(async (url, options) => {
    calls.push([url, options]);
    if (url === '/api/auth/login') { session++; token = `csrf-${session}`; assert.equal(options.headers.has('X-CSRF-Token'), false); return json({ user: { id: 'user-1', name: 'Alice', email: 'alice@example.test' } }); }
    if (url === '/api/auth/csrf') return json({ csrfToken: token });
    assert.equal(options.headers.get('X-CSRF-Token'), token);
    return json(url === '/api/auth/logout' ? { success: true } : { id: 'ex-1' });
  });
  const login = () => api.call('post_api_auth_login', { body: { email: 'alice@example.test', password: 'correct-password-123' } });
  const create = () => api.call('post_api_exhibitions', { body: { title: 'Private', widthM: 12, depthM: 8 } });
  await login(); await create();
  // A second login issues a new server session even if already logged in.
  await login(); await create(); await api.call('post_api_auth_logout');
  await login(); await create();
  assert.deepEqual(calls.map(([url]) => url), [
    '/api/auth/login', '/api/auth/csrf', '/api/exhibitions',
    '/api/auth/login', '/api/auth/csrf', '/api/exhibitions', '/api/auth/logout',
    '/api/auth/login', '/api/auth/csrf', '/api/exhibitions',
  ]);
});

test('public visit consent does not request session CSRF', async () => {
  const calls = [];
  const api = new MaruApi(async (url, options) => { calls.push(url); assert.equal(options.headers.has('X-CSRF-Token'), false); return json({ sessionId: 'visit', visitToken: 'test-only', layoutId: 'lay-A', expiresAt: '2026-12-01T00:00:00Z' }, 201); });
  await api.call('post_api_visits_start', { body: { exhibitionId: 'ex-1', consent: { accepted: true, version: 'v3.0' } } });
  assert.deepEqual(calls, ['/api/visits/start']);
});

test('409 retains structured code, wall references and request ID; malformed errors remain readable', async () => {
  const api = new MaruApi(async () => json({ error: { code: 'WALL_HAS_PLACEMENTS', message: '관련 배치 제거', details: { affectedLayouts: ['lay-A', 'lay-B'] } }, requestId: 'req-1' }, 409));
  await assert.rejects(api.call('get_api_exhibitions_id_geometry', { params: { id: 'ex-1' } }), error => error instanceof ContractError && error.code === 'WALL_HAS_PLACEMENTS' && error.details.affectedLayouts.length === 2 && error.requestId === 'req-1');
});

test('presigned upload omits cookies and sends only signed headers, complete before catalog', async () => {
  const calls = [];
  const api = new MaruApi(async (path, options) => {
    calls.push([path, options]);
    if (path === '/api/auth/csrf') return json({ csrfToken: 'csrf' });
    if (path === '/api/assets/uploads') return json({ assetId: 'asset', uploadUrl: 'https://private-s3.example/object?signature=x', requiredHeaders: { 'Content-Type': 'image/png' } }, 201);
    if (path.startsWith('https:')) return new Response(null, { status: 200 });
    return json({ assetId: 'asset', status: 'ready' });
  });
  assert.equal(await api.upload(new File(['image'], 'art.png', { type: 'image/png' }), 'ex-1'), 'asset');
  const [, put] = calls.find(c => c[0].startsWith('https:'));
  assert.equal(put.credentials, 'omit');
  assert.deepEqual(put.headers, { 'Content-Type': 'image/png' });
  assert.deepEqual(JSON.parse(calls.at(-1)[1].body), { sizeBytes: 5 });
  assert.throws(() => validateUpload({ type: 'image/webp', name: 'art.webp', size: 100 }, 'artwork'), /형식/);
  assert.throws(() => validateUpload({ type: 'model/gltf-binary', name: 'a.glb', size: 16 * 1024 * 1024 }, 'artwork'), /15MB/);
});

class Socket {
  readyState = 1; sent = []; closed = false;
  send(raw) { this.sent.push(JSON.parse(raw)); }
  emit(type, payload = {}, extra = {}) { this.onmessage?.({ data: JSON.stringify({ type, payload, exhibitionId: 'ex-1', eventId: crypto.randomUUID(), ...extra }) }); }
  close(code = 1000) { this.readyState = 3; this.closed = true; this.onclose?.({ code }); }
}
const settle = () => new Promise(resolve => setImmediate(resolve));
function setup(sync = async () => {}) {
  const sockets = [], statuses = [], events = []; let interruptions = 0;
  const client = new CollaborationClient('ex-1', 'lay-A', { sync, status: (message, ready) => statuses.push({ message, ready }), event: e => events.push(e), interrupted: () => { interruptions++; } }, url => { const socket = new Socket(); socket.url = url; sockets.push(socket); return socket; }, 'https://maru.example');
  client.start();
  return { client, sockets, statuses, events, get interruptions() { return interruptions; } };
}

test('WS must finish full resync before subscribe/acquire; same-origin WSS and v3 envelope', async t => {
  let synced = false;
  const state = setup(async () => { await settle(); synced = true; }); t.after(() => state.client.stop());
  const socket = state.sockets[0];
  assert.equal(socket.url, 'wss://maru.example/ws/exhibitions/ex-1');
  await assert.rejects(state.client.acquire('art-1'), /동기화/);
  socket.emit('system.hello', { protocolVersion: 'v3.0' });
  assert.equal(socket.sent.length, 0);
  await settle(); await settle();
  assert.equal(synced, true); assert.equal(socket.sent[0].type, 'layout.subscribe');
  assert.equal(socket.sent[0].layoutId, 'lay-A'); assert.ok(socket.sent[0].eventId); assert.ok(socket.sent[0].sentAt);
});

test('lock granted/denied, preview throttle, commit is REST only, release clears token', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  const state = setup(); t.after(() => state.client.stop()); const socket = state.sockets[0];
  socket.emit('system.hello', { protocolVersion: 'v3.0' }); await settle();
  const acquired = state.client.acquire('art-1');
  socket.emit('lock.granted', { artworkId: 'art-1', lockToken: 'secret', expiresAt: new Date(Date.now() + 20000).toISOString() });
  assert.equal(await acquired, 'secret');
  for (let i = 0; i < 20; i++) state.client.preview('art-1', { ...fixture.placements[0], rotationDeg: i });
  assert.equal(socket.sent.filter(e => e.type === 'placement.preview').length, 1);
  t.mock.timers.tick(126);
  assert.equal(socket.sent.filter(e => e.type === 'placement.preview').length, 2);
  assert.equal(socket.sent.at(-1).payload.placementDraft.rotationDeg, 19);
  state.client.preview('art-1', { ...fixture.placements[0], rotationDeg: 30 });
  assert.ok(!socket.sent.some(e => e.type === 'placement.committed'));
  assert.ok(!state.events.some(e => JSON.stringify(e).includes('secret')));
  state.client.release('art-1'); assert.throws(() => state.client.token('art-1'), /만료/);
  t.mock.timers.tick(126);
  assert.equal(socket.sent.filter(e => e.type === 'placement.preview').length, 2, 'release must cancel queued preview');
  const denied = state.client.acquire('art-2'); socket.emit('lock.denied', { artworkId: 'art-2', code: 'LOCK_HELD' });
  await assert.rejects(denied, /LOCK_HELD/);
});

test('disconnect rejects pending edits, revokes leases and requires scene sync on reconnect', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  let syncs = 0; const state = setup(async () => { syncs++; }); t.after(() => state.client.stop());
  const socket = state.sockets[0]; socket.emit('system.hello', { protocolVersion: 'v3.0' }); await settle();
  const acquired = state.client.acquire('art-1'); socket.emit('lock.granted', { artworkId: 'art-1', lockToken: 'secret', expiresAt: new Date(Date.now() + 20000).toISOString() }); await acquired;
  t.mock.timers.tick(8000); assert.equal(socket.sent.at(-1).type, 'lock.renew');
  const pending = state.client.acquire('art-2'), rejection = assert.rejects(pending, /연결/);
  socket.close(1006); await rejection; assert.throws(() => state.client.token('art-1'), /만료/);
  t.mock.timers.tick(1000); assert.equal(state.sockets.length, 2);
  state.sockets[1].emit('system.hello', { protocolVersion: 'v3.0' }); await settle();
  assert.equal(syncs, 2); assert.ok(state.interruptions >= 1);
});

test('wrong protocol blocks edit; cross-layout previews and duplicate event IDs are ignored', async t => {
  const state = setup(); t.after(() => state.client.stop()); const socket = state.sockets[0];
  socket.emit('placement.preview', { artworkId: 'x' }, { layoutId: 'lay-B' }); assert.equal(state.events.length, 0);
  socket.emit('presence.snapshot', { members: [] }, { eventId: 'same' }); socket.emit('presence.snapshot', { members: [] }, { eventId: 'same' }); assert.equal(state.events.length, 1);
  socket.emit('system.hello', { protocolVersion: 'v2' }); await settle();
  assert.equal(socket.closed, true); assert.equal(state.statuses.at(-1).ready, false);
});

test('stopping a connected client disables editing and restart requires fresh server sync', async t => {
  let syncs = 0;
  const state = setup(async () => { syncs++; }); t.after(() => state.client.stop());
  state.sockets[0].emit('system.hello', { protocolVersion: 'v3.0' }); await settle();
  assert.equal(state.statuses.at(-1).ready, true);
  state.client.stop(); assert.equal(state.statuses.at(-1).ready, false);
  state.client.start(); await assert.rejects(state.client.acquire('art-1'), /동기화/);
  state.sockets[1].emit('system.hello', { protocolVersion: 'v3.0' }); await settle();
  assert.equal(syncs, 2); assert.equal(state.statuses.at(-1).ready, true);
});

test('server-released lease cancels its expiry timer instead of closing a healthy channel', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  const state = setup(); t.after(() => state.client.stop()); const socket = state.sockets[0];
  socket.emit('system.hello', { protocolVersion: 'v3.0' }); await settle();
  const acquired = state.client.acquire('art-1');
  socket.emit('lock.granted', { artworkId: 'art-1', lockToken: 'secret', expiresAt: new Date(Date.now() + 20000).toISOString() });
  await acquired;
  socket.emit('lock.changed', { artworkId: 'art-1', locked: false });
  assert.throws(() => state.client.token('art-1'), /만료/);
  t.mock.timers.tick(21000); assert.equal(socket.closed, false);
});
