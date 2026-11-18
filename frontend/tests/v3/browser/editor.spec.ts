import { test, expect } from '@playwright/test';
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { FixtureServer, alice, bob } from './mock';
import { PerspectiveCamera, Vector3 } from 'three';

const resultDir = new URL('../../../docs/test-results/', import.meta.url);
mkdirSync(resultDir, { recursive: true });
test.afterEach(async ({}, info) => { if (info.status !== info.expectedStatus) console.log(`Browser scenario failed: ${info.title}`); });
test.beforeEach(async ({ page }) => { page.on('pageerror', error => console.log(`Page error: ${error.message}`)); });

test('preserve original static home and new React screen screenshots', async ({ page }) => {
  const packageRoot = new URL('../../../../.team-reference/MARU_v3_team_contract/', import.meta.url);
  const source = readFileSync(new URL('reference/ORIGINAL_FRONTEND_READONLY/src/templates.ts', packageRoot), 'utf8');
  const templates = JSON.parse(source.slice(source.indexOf('=') + 1).trim().replace(/;$/, ''));
  await page.setContent(`<div class="app">${templates.sidebar}<main class="main">${templates.topbar}${templates['view-home']}</main></div>`);
  await page.addStyleTag({ content: readFileSync(new URL('reference/ORIGINAL_FRONTEND_READONLY/src/styles.css', packageRoot), 'utf8') });
  await page.screenshot({ path: fileURLToPath(new URL('baseline-home-static.png', resultDir)), fullPage: true });
  const server = new FixtureServer(); await server.attach(page); await page.goto('/');
  await expect(page.getByRole('heading', { name: '예술이 머무는, 모두의 공간' })).toBeVisible();
  await page.screenshot({ path: fileURLToPath(new URL('react-home.png', resultDir)), fullPage: true });
});

test('account login/signup uses passwords; create retains real dimensions; invite requires login', async ({ page }) => {
  const server = new FixtureServer(); await server.attach(page, null); await page.goto('/invite/private-invite');
  await page.getByRole('main').getByRole('button', { name: '로그인', exact: true }).last().click();
  await page.getByRole('button', { name: '새 계정 만들기' }).click();
  await page.getByLabel('이메일', { exact: true }).fill('Alice@Example.test'); await page.getByLabel('표시 이름').fill('Alice'); await page.getByLabel('비밀번호').fill('correct-password-123');
  await page.getByRole('button', { name: '가입하고 로그인' }).click();
  await page.getByRole('button', { name: '초대 수락' }).click(); await expect(page).toHaveURL(/\/exhibitions\/ex-1\/manage$/);
  expect(server.requests.find(r => r.path === '/api/auth/register')?.body).toEqual({ email: 'alice@example.test', name: 'Alice', password: 'correct-password-123' });
  expect(server.requests.filter(r => ['/api/auth/register', '/api/auth/login', '/api/auth/csrf'].includes(r.path)).map(r => [r.path, r.status])).toEqual([
    ['/api/auth/register', 201], ['/api/auth/login', 200], ['/api/auth/csrf', 200],
  ]); // CSRF is first needed for the authenticated invitation acceptance.
  await page.getByRole('link', { name: '◫ 전시 관리', exact: true }).click(); await page.getByRole('button', { name: '＋ 새 전시 만들기' }).click();
  await page.getByLabel('전시 이름', { exact: true }).fill('새 전시'); await page.getByLabel('가로 (m)', { exact: true }).fill('15'); await page.getByLabel('깊이 (m)', { exact: true }).fill('9');
  await page.getByRole('button', { name: '전시 생성하고 편집하기' }).click();
  await expect(page).toHaveURL(/\/editor$/); expect(server.requests.find(r => r.path === '/api/exhibitions' && r.method === 'POST')?.body).toMatchObject({ widthM: 15, depthM: 9, title: '새 전시' });
  writeFileSync(new URL('contract-auth-traffic.json', resultDir), JSON.stringify(server.requests, null, 2));
});

test('mock rejects anonymous CSRF and protected writes without weakening token validation', async ({ page }) => {
  const server = new FixtureServer(); await server.attach(page, null); await page.goto('/');
  const result = await page.evaluate(async () => {
    const csrf = await fetch('/api/auth/csrf');
    const anonymous = await fetch('/api/exhibitions', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ title: 'Private', widthM: 12, depthM: 8 }) });
    const login = await fetch('/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'alice@example.test', password: 'correct-password-123' }) });
    const missing = await fetch('/api/exhibitions', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ title: 'Private', widthM: 12, depthM: 8 }) });
    const token = (await (await fetch('/api/auth/csrf')).json()).csrfToken;
    const invalid = await fetch('/api/exhibitions', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': 'wrong' }, body: JSON.stringify({ title: 'Private', widthM: 12, depthM: 8 }) });
    const valid = await fetch('/api/exhibitions', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': token }, body: JSON.stringify({ title: 'Private', widthM: 12, depthM: 8 }) });
    return [csrf.status, anonymous.status, login.status, missing.status, invalid.status, valid.status];
  });
  expect(result).toEqual([401, 401, 200, 403, 403, 201]);
});

test('2D → 3D inspector → 2D shares one placement; A/B duplicate remains independent', async ({ page }) => {
  const server = new FixtureServer(); await server.attach(page); const errors: string[] = []; page.on('pageerror', e => errors.push(e.message));
  await page.goto('/exhibitions/ex-1/editor'); await expect(page.getByRole('status').filter({ hasText: '실시간 연결됨' })).toBeVisible();
  await page.getByRole('button', { name: /테스트 벽면 회화/ }).click(); await page.getByLabel('벽 시작에서 거리 (m)').fill('3.25'); await page.getByRole('button', { name: '배치 저장' }).click();
  await expect.poll(() => server.scenes['lay-A'].placements.find(p => p.artworkId === 'art-1')?.version).toBe(2);
  await page.getByRole('link', { name: '3D 편집', exact: true }).click(); await expect(page.locator('.v3-three canvas')).toBeVisible();
  await page.getByRole('button', { name: /테스트 벽면 회화/ }).click(); await page.getByLabel('작품 중심 높이 (m)').fill('1.8'); await page.getByLabel('회전 (°)').fill('15'); await page.getByRole('button', { name: '배치 저장' }).click();
  await expect.poll(() => server.scenes['lay-A'].placements.find(p => p.artworkId === 'art-1')?.version).toBe(3);
  await page.getByRole('button', { name: /테스트 조각/ }).click(); await page.getByLabel('가로 위치 x (m)').fill('4.2'); await page.getByLabel('작품 높이 (m)').fill('1.6'); await page.getByRole('button', { name: '배치 저장' }).click();
  await expect.poll(() => server.scenes['lay-A'].placements.find(p => p.artworkId === 'art-2')?.version).toBe(2);
  await page.screenshot({ path: fileURLToPath(new URL('editor-3d.png', resultDir)), fullPage: true });
  await page.getByRole('link', { name: '2D 편집', exact: true }).click(); await page.getByRole('button', { name: /테스트 벽면 회화/ }).click();
  await expect(page.getByLabel('벽 시작에서 거리 (m)')).toHaveValue('3.25'); await expect(page.getByLabel('작품 중심 높이 (m)')).toHaveValue('1.8'); await page.getByRole('button', { name: '취소', exact: true }).click();
  await page.getByRole('button', { name: '시안 복제', exact: true }).click(); await page.getByLabel('시안 이름').fill('B안'); await page.getByRole('button', { name: '만들기', exact: true }).click();
  await expect(page.getByRole('button', { name: 'B안', exact: true })).toBeVisible(); await expect(page.getByRole('status').filter({ hasText: '실시간 연결됨' })).toBeVisible();
  await page.getByRole('button', { name: /테스트 벽면 회화/ }).click(); await page.getByLabel('벽 시작에서 거리 (m)').fill('4.25'); await page.getByRole('button', { name: '배치 저장' }).click();
  await expect.poll(() => server.scenes['lay-2']?.placements.find(p => p.artworkId === 'art-1')).toMatchObject({ offsetM: 4.25 });
  expect(server.scenes['lay-A'].placements.find(p => p.artworkId === 'art-1')).toMatchObject({ offsetM: 3.25 });
  await page.screenshot({ path: fileURLToPath(new URL('editor-2d.png', resultDir)), fullPage: true });
  await page.reload(); await expect(page.getByText('12 × 8 m · 시안 B안', { exact: true })).toBeVisible();
  expect(errors).toEqual([]);
  writeFileSync(new URL('contract-editor-traffic.json', resultDir), JSON.stringify(server.requests, null, 2));
});

test('two contexts deny simultaneous lock; disconnect cancels draft and reloads server scene', async ({ browser }) => {
  const server = new FixtureServer(), a = await browser.newContext(), b = await browser.newContext();
  const first = await a.newPage(), second = await b.newPage();
  try {
    await server.attach(first, alice); await server.attach(second, bob);
    await first.goto('/exhibitions/ex-1/editor'); await second.goto('/exhibitions/ex-1/3d');
    await expect(first.getByRole('status').filter({ hasText: '실시간 연결됨' })).toBeVisible(); await expect(second.getByRole('status').filter({ hasText: '실시간 연결됨' })).toBeVisible();
    await first.getByRole('button', { name: /테스트 벽면 회화/ }).click(); await expect(first.getByLabel('벽 시작에서 거리 (m)')).toBeVisible();
    await second.getByRole('button', { name: /테스트 벽면 회화/ }).click(); await expect(second.getByRole('alert')).toContainText('LOCK_HELD'); await expect(second.getByLabel('벽 시작에서 거리 (m)')).toHaveCount(0);
    await first.getByLabel('벽 시작에서 거리 (m)').fill('4.4'); const before = server.requests.filter(r => r.path.endsWith('/scene')).length;
    server.sockets.find(c => c.user.id === alice.id)!.ws.close({ code: 1001, reason: 'test disconnect' });
    await expect(first.getByLabel('벽 시작에서 거리 (m)')).toHaveCount(0); await expect(first.getByRole('status').filter({ hasText: '실시간 연결됨' })).toBeVisible();
    expect(server.requests.filter(r => r.path.endsWith('/scene')).length).toBeGreaterThan(before);
    await first.getByRole('button', { name: /테스트 벽면 회화/ }).click(); await expect(first.getByLabel('벽 시작에서 거리 (m)')).toHaveValue('2.2');
  } finally { await a.close(); await b.close(); }
});

test('wall protection error preserves server and local form; unsupported P1 has no fake metrics', async ({ page }) => {
  const server = new FixtureServer(); await server.attach(page); await page.goto('/exhibitions/ex-1/editor');
  await page.getByRole('button', { name: '벽·문 편집' }).click();
  await page.getByRole('dialog').getByLabel('높이 (m)', { exact: true }).first().fill('3.5'); await page.getByRole('button', { name: '공통 공간 저장' }).click();
  await expect(page.getByRole('dialog').getByRole('alert')).toContainText('WALL_HAS_PLACEMENTS'); expect(server.scenes['lay-A'].geometry.walls[0].heightM).toBe(3);
  await expect(page.getByRole('dialog').getByLabel('높이 (m)', { exact: true }).first()).toHaveValue('3.5');
  await page.getByRole('button', { name: '닫기', exact: true }).click(); await page.getByRole('link', { name: '♧ 시뮬레이션', exact: true }).click();
  await expect(page.getByText('데모 계산 결과는 제공하지 않습니다.', { exact: false })).toBeVisible();
});

test('3D raycast adds GLB on floor and uploaded image on wall using expectedVersion zero', async ({ page }) => {
  const server = new FixtureServer(); server.scenes['lay-A'].placements = [];
  await server.attach(page); await page.goto('/exhibitions/ex-1/3d');
  await expect(page.getByRole('status').filter({ hasText: '실시간 연결됨' })).toBeVisible(); await expect(page.locator('.v3-three canvas')).toBeVisible();
  const clickWorld = async (x: number, y: number, z: number) => {
    const bounds = await page.locator('.v3-three canvas').boundingBox(); if (!bounds) throw new Error('3D canvas missing');
    const camera = new PerspectiveCamera(48, bounds.width / bounds.height, .1, 1000); camera.position.set(9.6, 12, 13.6); camera.lookAt(6, 0, 4); camera.updateMatrixWorld(); camera.updateProjectionMatrix();
    const point = new Vector3(x, y, z).project(camera);
    await page.mouse.click(bounds.x + (point.x + 1) / 2 * bounds.width, bounds.y + (1 - point.y) / 2 * bounds.height);
  };
  await page.getByRole('button', { name: /테스트 조각/ }).click();
  await clickWorld(3, -.015, 3); await expect.poll(async () => Number(await page.getByLabel('가로 위치 x (m)').inputValue())).toBeCloseTo(3, 1);
  await page.getByRole('button', { name: '배치 저장' }).click(); await expect.poll(() => server.scenes['lay-A'].placements.length).toBe(1);
  expect(server.scenes['lay-A'].placements[0]).toMatchObject({ mode: 'floor', version: 1 });
  await page.getByRole('button', { name: '＋ 작품 등록' }).click(); await page.getByLabel('작품명').fill('업로드 회화');
  await page.getByLabel('작품 파일').setInputFiles(fileURLToPath(new URL('../../../../.team-reference/MARU_v3_team_contract/fixtures/artwork_sample.png', import.meta.url)));
  await page.getByRole('button', { name: '업로드하고 등록' }).click(); await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByRole('button', { name: /업로드 회화/ }).click(); await clickWorld(4, 1.5, .06);
  await expect.poll(async () => Number(await page.getByLabel('벽 시작에서 거리 (m)').inputValue())).toBeCloseTo(4, 1);
  await page.getByRole('button', { name: '배치 저장' }).click(); await expect.poll(() => server.scenes['lay-A'].placements.length).toBe(2);
  expect(server.scenes['lay-A'].placements.find(p => p.artworkId === 'art-uploaded')).toMatchObject({ mode: 'wall', wallId: 'wall-north', side: 1, version: 1 });
  const writes = server.requests.filter(r => r.method === 'PUT' && r.path.includes('/placements/')); expect(writes.every(r => (r.body as { expectedVersion: number }).expectedVersion === 0)).toBe(true);
  writeFileSync(new URL('contract-upload-raycast-traffic.json', resultDir), JSON.stringify(server.requests, null, 2));
});

test('public state disables editing; invalid numeric draft does not crash renderer', async ({ page }) => {
  const server = new FixtureServer(); server.scenes['lay-A'].exhibition.visibility = 'public'; server.scenes['lay-A'].exhibition.finalLayoutId = 'lay-A';
  await server.attach(page); await page.goto('/exhibitions/ex-1/editor');
  await expect(page.getByRole('button', { name: '벽·문 편집' })).toBeDisabled(); await expect(page.getByRole('button', { name: '＋ 작품 등록' })).toBeDisabled(); await expect(page.getByRole('button', { name: '시안 복제', exact: true })).toBeDisabled();
  server.scenes['lay-A'].exhibition.visibility = 'private'; await page.reload(); await expect(page.getByRole('status').filter({ hasText: '실시간 연결됨' })).toBeVisible();
  await page.getByRole('button', { name: /테스트 조각/ }).click(); await page.getByLabel('가로 위치 x (m)').fill(''); await expect(page.getByRole('button', { name: '배치 저장' })).toBeDisabled(); await expect(page.getByRole('alert')).toContainText('숫자');
});
