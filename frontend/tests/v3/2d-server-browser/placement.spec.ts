import { test, expect, type Page, type APIResponse } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Artwork, Scene, Placement, PlacementDraft } from '../../../src/lib/api/generated/contract';
import { placementTransform } from '../../../src/features/editor2d/coordinates';

type Exchange = { method: string; path: string; status: number; body: unknown; response: unknown };
type SavedWrite = { artworkId: string; body: { expectedVersion: number; placement: PlacementDraft }; lockMatched: boolean; csrfPresent: boolean; grantBeforeRequest: boolean };
const connected = (page: Page) => page.getByRole('status').filter({ hasText: '실시간 연결됨' });

function observe(page: Page) {
  let order = 0;
  const grants = new Map<string, { token: string; order: number }>();
  const writes: SavedWrite[] = [];
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('websocket', socket => socket.on('framereceived', event => {
    const message = JSON.parse(String(event.payload));
    if (message.type === 'lock.granted') grants.set(message.payload.artworkId, { token: message.payload.lockToken, order: ++order });
  }));
  page.on('request', request => {
    const path = new URL(request.url()).pathname;
    if (request.method() !== 'PUT' || !path.includes('/placements/')) return;
    const artworkId = path.split('/').at(-1)!;
    const lease = grants.get(artworkId), requestOrder = ++order;
    // Persist booleans only; never record lock/CSRF/session token values.
    writes.push({ artworkId, body: request.postDataJSON(), lockMatched: !!lease && lease.token === request.headers()['x-edit-lock'],
      csrfPresent: !!request.headers()['x-csrf-token'], grantBeforeRequest: !!lease && lease.order < requestOrder });
  });
  return { writes, errors, grants };
}

async function record(exchanges: Exchange[], response: APIResponse, method: string, path: string, body?: unknown) {
  const data = await response.json();
  exchanges.push({ method, path, status: response.status(), body: body ?? null, response: data });
  return data;
}

async function prepare(page: Page, exchanges: Exchange[]) {
  const email = `${crypto.randomUUID()}@example.com`, password = 'day8-two-dimensional-123';
  expect((await page.request.post('/api/auth/register', { data: { email, password, name: 'Day8 2D 검증자' } })).status()).toBe(201);
  expect((await page.request.post('/api/auth/login', { data: { email, password } })).status()).toBe(200);
  const csrf = (await (await page.request.get('/api/auth/csrf')).json()).csrfToken;
  const created = await page.request.post('/api/exhibitions', { data: { title: 'Day8 실제 2D 전시', widthM: 12, depthM: 8 }, headers: { 'X-CSRF-Token': csrf } });
  expect(created.status()).toBe(201);
  const show = await created.json() as { id: string; layoutId: string };
  const python = process.env.PYTHON || fileURLToPath(new URL('../../../../.venv/Scripts/python.exe', import.meta.url));
  const seed = fileURLToPath(new URL('../serve-2d-backend.py', import.meta.url));
  const assets: string[] = JSON.parse(execFileSync(python, ['-B', seed, '--seed-assets', show.id], { encoding: 'utf8', env: { ...process.env, PYTHONUTF8: '1' } }));
  const artworks: Artwork[] = [];
  for (const [index, kind, title] of [[0, 'painting', '2D 벽면 작품'], [1, 'sculpture', '2D 바닥 작품']] as const) {
    const path = `/api/exhibitions/${show.id}/artworks`, body = { title, kind, assetId: assets[index] };
    const response = await page.request.post(path, { data: body, headers: { 'X-CSRF-Token': csrf } });
    expect(response.status()).toBe(201);
    artworks.push(await record(exchanges, response, 'POST', path, body));
  }
  return { ...show, artworks };
}

async function scene(page: Page, layoutId: string, exchanges: Exchange[]): Promise<Scene> {
  const path = `/api/layouts/${layoutId}/scene`, response = await page.request.get(path);
  expect(response.status()).toBe(200);
  return record(exchanges, response, 'GET', path);
}

async function select(page: Page, artwork: Artwork, label: string) {
  await expect(connected(page)).toBeVisible();
  await page.getByRole('button', { name: new RegExp(artwork.title) }).click();
  await expect(page.getByLabel(label, { exact: true })).toBeEnabled();
}

async function point(page: Page, xM: number, zM: number) {
  const box = await page.locator('.v3-plan .konvajs-content').boundingBox();
  if (!box) throw new Error('2D canvas is not mounted');
  // The plan fills its block (its height follows the window), so the scale comes from the stage's own size.
  const ppm = Math.min((box.width - 64) / 12, (box.height - 64) / 8);
  return { x: box.x + (box.width - 12 * ppm) / 2 + xM * ppm, y: box.y + (box.height - 8 * ppm) / 2 + zM * ppm };
}

async function click(page: Page, xM: number, zM: number) {
  const p = await point(page, xM, zM); await page.mouse.click(p.x, p.y);
}

async function save(page: Page, exchanges: Exchange[]) {
  const pending = page.waitForResponse(r => r.request().method() === 'PUT' && new URL(r.url()).pathname.includes('/placements/'));
  await page.getByRole('button', { name: '배치 저장', exact: true }).click();
  const response = await pending;
  expect(response.status()).toBe(200);
  exchanges.push({ method: 'PUT', path: new URL(response.url()).pathname, status: response.status(),
    body: response.request().postDataJSON(), response: await response.json() });
  await expect(page.getByRole('button', { name: '배치 저장', exact: true })).toHaveCount(0);
}

function evidence(name: string, exchanges: Exchange[], writes: SavedWrite[], errors: string[]) {
  expect(writes.length).toBeGreaterThan(0);
  for (const write of writes) expect(write).toMatchObject({ lockMatched: true, csrfPresent: true, grantBeforeRequest: true });
  expect(errors).toEqual([]);
  writeFileSync(test.info().outputPath(`${name}-evidence.json`), JSON.stringify({ transport: 'real FastAPI + SQLite + WebSocket; seeded asset metadata; no S3', exchanges, writes, errors }, null, 2));
}

test('2D wall: actual canvas placement, acquire-before-PUT, reload and independent A/B scenes', async ({ page }) => {
  const exchanges: Exchange[] = [], observed = observe(page), show = await prepare(page, exchanges), artwork = show.artworks[0];
  await page.goto(`/exhibitions/${show.id}/editor`); await expect(connected(page)).toBeVisible();
  await expect(page.locator('.v3-three')).toHaveCount(0);
  await expect(page.getByRole('button', { name: '배치 저장', exact: true })).toHaveCount(0);
  const initial = await scene(page, show.layoutId, exchanges);
  const csrf = (await (await page.request.get('/api/auth/csrf')).json()).csrfToken;
  const path = `/api/layouts/${show.layoutId}/placements/${artwork.id}`;
  const body = { expectedVersion: 0, placement: { mode: 'wall', wallId: initial.geometry.walls[0].id, offsetM: 3.25,
    side: initial.geometry.walls[0].frontSign, centerYM: 1.8, widthM: 1.1, heightM: .8, depthM: .03, rotationDeg: 10 } };
  const denied = await page.request.put(path, { data: body, headers: { 'X-CSRF-Token': csrf } });
  expect(denied.status()).toBe(423);
  expect((await record(exchanges, denied, 'PUT', path, body)).error.code).toBe('LOCK_EXPIRED');
  expect((await scene(page, show.layoutId, exchanges)).placements).toEqual([]);
  await select(page, artwork, '벽 시작에서 거리 (m)');
  expect(observed.grants.has(artwork.id)).toBe(true); expect(observed.writes).toHaveLength(0);
  await click(page, 3.25, 0);
  await expect.poll(async () => Number(await page.getByLabel('벽 시작에서 거리 (m)').inputValue())).toBeCloseTo(3.25, 1);
  await page.getByLabel('작품 중심 높이 (m)').fill('1.8');
  await page.getByLabel('작품 폭 (m)').fill('1.1'); await page.getByLabel('회전 (°)').fill('10');
  await save(page, exchanges); expect(observed.writes[0].body.expectedVersion).toBe(0);
  const original = (await scene(page, show.layoutId, exchanges)).placements[0];
  expect(original).toMatchObject(observed.writes[0].body.placement);
  expect(original).toMatchObject({ mode: 'wall', artworkId: artwork.id, centerYM: 1.8, widthM: 1.1, rotationDeg: 10, version: 1 });
  expect(original.mode === 'wall' && original.offsetM).toBeCloseTo(3.25, 1);
  await page.reload(); await select(page, artwork, '벽 시작에서 거리 (m)');
  await expect(page.getByLabel('벽 시작에서 거리 (m)')).toHaveValue(String(original.mode === 'wall' ? original.offsetM : NaN));
  await expect(page.getByLabel('작품 중심 높이 (m)')).toHaveValue('1.8');
  await expect.poll(async () => Number(await page.getByLabel('벽 시작에서 거리 (m)').inputValue())).toBeCloseTo(3.25, 1);
  await page.getByRole('button', { name: '취소', exact: true }).click();
  await page.getByRole('button', { name: '시안 복제', exact: true }).click();
  await page.getByLabel('시안 이름').fill('B 독립 시안'); await page.getByRole('button', { name: '만들기', exact: true }).click();
  await expect(page.getByText('12 × 8 m · 시안 B 독립 시안', { exact: true })).toBeVisible();
  const duplicateId = new URL(page.url()).searchParams.get('layout')!;
  expect(duplicateId).not.toBe(show.layoutId);
  expect((await scene(page, duplicateId, exchanges)).placements[0]).toMatchObject({ artworkId: artwork.id, offsetM: (original as Extract<Placement, { mode: 'wall' }>).offsetM });
  await select(page, artwork, '벽 시작에서 거리 (m)'); await click(page, 4.25, 0);
  await expect.poll(async () => Number(await page.getByLabel('벽 시작에서 거리 (m)').inputValue())).toBeCloseTo(4.25, 1);
  await save(page, exchanges); expect(observed.writes[1].body.expectedVersion).toBe(1);
  expect((await scene(page, show.layoutId, exchanges)).placements).toEqual([original]);
  const changed = (await scene(page, duplicateId, exchanges)).placements[0];
  expect(changed).toMatchObject(observed.writes[1].body.placement);
  expect(changed).toMatchObject({ artworkId: artwork.id, version: 2, centerYM: 1.8 });
  expect(changed.mode === 'wall' && changed.offsetM).toBeCloseTo(4.25, 1);
  await page.reload(); await select(page, artwork, '벽 시작에서 거리 (m)');
  await expect(page.getByLabel('벽 시작에서 거리 (m)')).toHaveValue(String(changed.mode === 'wall' ? changed.offsetM : NaN));
  await expect.poll(async () => Number(await page.getByLabel('벽 시작에서 거리 (m)').inputValue())).toBeCloseTo(4.25, 1);
  await page.getByRole('button', { name: '취소', exact: true }).click();
  await page.getByRole('button', { name: /^A안(?: · 확정)?$/ }).click();
  await select(page, artwork, '벽 시작에서 거리 (m)');
  await expect(page.getByLabel('벽 시작에서 거리 (m)')).toHaveValue(String(original.mode === 'wall' ? original.offsetM : NaN));
  await expect.poll(async () => Number(await page.getByLabel('벽 시작에서 거리 (m)').inputValue())).toBeCloseTo(3.25, 1);
  const listPath = `/api/layouts/${show.layoutId}/placements`, list = await page.request.get(listPath);
  expect(list.status()).toBe(200);
  expect((await record(exchanges, list, 'GET', listPath)).items).toEqual([original]);
  // Both layouts still reference this wall; geometry writes must be rejected.
  await page.getByRole('button', { name: '벽·문 편집' }).click();
  const height = page.getByRole('dialog').getByLabel('높이 (m)', { exact: true }).first();
  await height.fill('3.5');
  const blocked = page.waitForResponse(r => r.request().method() === 'PUT' && new URL(r.url()).pathname.endsWith('/geometry'));
  await page.getByRole('button', { name: '공통 공간 저장' }).click();
  const refusal = await blocked;
  expect(refusal.status()).toBe(409);
  const refusalBody = await refusal.json();
  exchanges.push({ method: 'PUT', path: new URL(refusal.url()).pathname, status: refusal.status(), body: refusal.request().postDataJSON(), response: refusalBody });
  expect(refusalBody.error.code).toBe('WALL_HAS_PLACEMENTS');
  expect(refusalBody.error.details.affectedLayouts.sort()).toEqual([show.layoutId, duplicateId].sort());
  await expect(page.getByRole('dialog').getByRole('alert')).toContainText('WALL_HAS_PLACEMENTS');
  await expect(height).toHaveValue('3.5');
  const unchanged = await scene(page, show.layoutId, exchanges);
  expect(unchanged.geometry).toEqual(initial.geometry);
  expect(unchanged.placements).toEqual([original]);
  await page.getByRole('button', { name: '닫기', exact: true }).click();
  await select(page, artwork, '벽 시작에서 거리 (m)');
  await page.screenshot({ path: test.info().outputPath('wall-actual-server.png'), fullPage: true });
  evidence('wall', exchanges, observed.writes, observed.errors);
});

test('2D wall drag: nearest other wall, transformed canvas, doorway guard and versioned persistence', async ({ page }) => {
  const exchanges: Exchange[] = [], observed = observe(page), show = await prepare(page, exchanges), artwork = show.artworks[0];
  await page.goto(`/exhibitions/${show.id}/editor`); await select(page, artwork, '벽 시작에서 거리 (m)');
  const initial = await scene(page, show.layoutId, exchanges);
  const east = initial.geometry.walls.find(wall => wall.id.endsWith('-east'))!, south = initial.geometry.walls.find(wall => wall.id.endsWith('-south'))!;
  const draft = { mode: 'wall' as const, wallId: initial.geometry.walls[0].id, offsetM: 6, side: 1 as const, centerYM: 1.55, widthM: 1.2, heightM: .8, depthM: .03, rotationDeg: 0 };
  const screen = (xM: number, zM: number) => page.evaluate(({ xM, zM }) => {
    const stage = (window as any).Konva.stages.find((stage: any) => stage.container().closest('.v3-plan'));
    const point = stage.getLayers()[0].getChildren()[0].getAbsoluteTransform().point({ x: xM, y: zM });
    const box = stage.container().getBoundingClientRect();
    return { x: box.x + point.x, y: box.y + point.y };
  }, { xM, zM });
  const drag = async (from: { x: number; z: number }, to: { x: number; z: number }) => {
    const start = await screen(from.x, from.z), end = await screen(to.x, to.z);
    await page.mouse.move(start.x, start.y); await page.mouse.down();
    await page.mouse.move(end.x, end.y, { steps: 20 }); await page.mouse.up();
  };
  const northPoint = placementTransform(draft, initial.geometry);
  await drag(northPoint, { x: 11.9, z: 3.25 });
  await expect(page.getByRole('combobox', { name: '연결 벽', exact: true })).toHaveValue(east.id);
  await expect(page.getByLabel('벽 시작에서 거리 (m)')).toHaveValue('3.25');
  await expect(page.getByLabel('부착 면')).toHaveValue(String(east.frontSign));
  expect(observed.writes).toHaveLength(0);
  expect((await scene(page, show.layoutId, exchanges)).placements).toEqual([]);
  await save(page, exchanges);
  expect(observed.writes[0].body).toMatchObject({ expectedVersion: 0, placement: { wallId: east.id, offsetM: 3.25 } });
  const first = (await scene(page, show.layoutId, exchanges)).placements[0];
  await select(page, artwork, '벽 시작에서 거리 (m)');
  await page.getByRole('button', { name: '축소', exact: true }).click();
  await page.getByRole('button', { name: '화면 이동 꺼짐' }).click();
  const pan = await screen(3, 3);
  await page.mouse.move(pan.x, pan.y); await page.mouse.down();
  await page.mouse.move(pan.x + 30, pan.y + 20, { steps: 8 }); await page.mouse.up();
  await page.getByRole('button', { name: '화면 이동 켜짐' }).click();
  // Grab off-center: changing walls must not introduce a pointer/marker jump.
  const firstPoint = placementTransform(first, initial.geometry);
  await drag({ x: firstPoint.x, z: firstPoint.z + .2 }, { x: 10.55, z: 8.1 });
  await expect(page.getByRole('combobox', { name: '연결 벽', exact: true })).toHaveValue(south.id);
  // Native mouse coordinates have pixel precision; at 75% zoom one pixel spans several cm.
  await expect.poll(async () => Number(await page.getByLabel('벽 시작에서 거리 (m)').inputValue())).toBeCloseTo(1.45, 1);
  const doorwayOffset = Number(await page.getByLabel('벽 시작에서 거리 (m)').inputValue());
  await expect(page.getByRole('alert').filter({ hasText: '출입구' })).toBeVisible();
  await expect(page.getByRole('button', { name: '배치 저장', exact: true })).toBeDisabled();
  expect(observed.writes).toHaveLength(1);
  const invalidPoint = placementTransform({ ...draft, wallId: south.id, offsetM: doorwayOffset, side: south.frontSign }, initial.geometry);
  await drag(invalidPoint, { x: 4, z: 7.9 });
  await expect.poll(async () => Number(await page.getByLabel('벽 시작에서 거리 (m)').inputValue())).toBeCloseTo(8, 1);
  const savedOffset = Number(await page.getByLabel('벽 시작에서 거리 (m)').inputValue());
  await expect(page.getByRole('button', { name: '배치 저장', exact: true })).toBeEnabled();
  await save(page, exchanges);
  expect(observed.writes[1].body).toMatchObject({ expectedVersion: 1, placement: { wallId: south.id, offsetM: savedOffset, centerYM: 1.55, rotationDeg: 0 } });
  const saved = (await scene(page, show.layoutId, exchanges)).placements[0];
  expect(saved).toMatchObject({ ...observed.writes[1].body.placement, version: 2 });
  await page.reload(); await select(page, artwork, '벽 시작에서 거리 (m)');
  await expect(page.getByRole('combobox', { name: '연결 벽', exact: true })).toHaveValue(south.id);
  await expect(page.getByLabel('벽 시작에서 거리 (m)')).toHaveValue(String(savedOffset));
  await page.screenshot({ path: test.info().outputPath('wall-drag-snap.png'), fullPage: true });
  evidence('wall-drag-snap', exchanges, observed.writes, observed.errors);
});

test('2D floor: actual canvas placement and drag, versioned save and reload', async ({ page }) => {
  const exchanges: Exchange[] = [], observed = observe(page), show = await prepare(page, exchanges), artwork = show.artworks[1];
  await page.goto(`/exhibitions/${show.id}/editor`); await select(page, artwork, '가로 위치 x (m)');
  expect(observed.grants.has(artwork.id)).toBe(true); expect(observed.writes).toHaveLength(0);
  await click(page, 3, 3);
  await expect.poll(async () => Number(await page.getByLabel('가로 위치 x (m)').inputValue())).toBeCloseTo(3, 1);
  await expect.poll(async () => Number(await page.getByLabel('깊이 위치 z (m)').inputValue())).toBeCloseTo(3, 1);
  await save(page, exchanges); expect(observed.writes[0].body.expectedVersion).toBe(0);
  const firstSaved = (await scene(page, show.layoutId, exchanges)).placements[0];
  expect(firstSaved).toMatchObject(observed.writes[0].body.placement);
  await page.reload(); await select(page, artwork, '가로 위치 x (m)');
  await expect(page.getByLabel('가로 위치 x (m)')).toHaveValue(String(firstSaved.mode === 'floor' ? firstSaved.xM : NaN));
  await expect(page.getByLabel('깊이 위치 z (m)')).toHaveValue(String(firstSaved.mode === 'floor' ? firstSaved.zM : NaN));
  await expect.poll(async () => Number(await page.getByLabel('가로 위치 x (m)').inputValue())).toBeCloseTo(3, 1);
  const from = await point(page, 3, 3), to = await point(page, 4, 4);
  await page.mouse.move(from.x, from.y); await page.mouse.down(); await page.mouse.move(to.x, to.y, { steps: 15 }); await page.mouse.up();
  await expect.poll(async () => Number(await page.getByLabel('가로 위치 x (m)').inputValue())).toBeCloseTo(4, 1);
  await expect.poll(async () => Number(await page.getByLabel('깊이 위치 z (m)').inputValue())).toBeCloseTo(4, 1);
  await save(page, exchanges); expect(observed.writes[1].body.expectedVersion).toBe(1);
  const placement = (await scene(page, show.layoutId, exchanges)).placements[0];
  expect(placement).toMatchObject(observed.writes[1].body.placement);
  expect(placement).toMatchObject({ mode: 'floor', artworkId: artwork.id, version: 2 });
  expect(placement.mode === 'floor' && placement.xM).toBeCloseTo(4, 1);
  expect(placement.mode === 'floor' && placement.zM).toBeCloseTo(4, 1);
  await page.reload(); await select(page, artwork, '가로 위치 x (m)');
  await expect(page.getByLabel('가로 위치 x (m)')).toHaveValue(String(placement.mode === 'floor' ? placement.xM : NaN));
  await expect(page.getByLabel('깊이 위치 z (m)')).toHaveValue(String(placement.mode === 'floor' ? placement.zM : NaN));
  await expect.poll(async () => Number(await page.getByLabel('가로 위치 x (m)').inputValue())).toBeCloseTo(4, 1);
  const listPath = `/api/layouts/${show.layoutId}/placements`, list = await page.request.get(listPath);
  expect(list.status()).toBe(200);
  expect((await record(exchanges, list, 'GET', listPath)).items).toEqual([placement]);
  await page.screenshot({ path: test.info().outputPath('floor-actual-server.png'), fullPage: true });
  evidence('floor', exchanges, observed.writes, observed.errors);
});
