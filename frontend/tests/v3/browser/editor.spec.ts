import { test, expect } from '@playwright/test';
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { FixtureServer, alice, bob } from './mock';
import { clickFixtureWorld, selectPlacementDraft } from './editor3d-helpers';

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
  await page.getByRole('link', { name: '▣ 내 전시', exact: true }).click(); await page.getByRole('button', { name: '＋ 새 전시 만들기' }).click();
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

test('sidebar groups exhibition tools below My Exhibitions and keeps Exhibition List separate', async ({ page }) => {
  const server = new FixtureServer(); await server.attach(page);
  await page.goto('/mine');
  const sidebar = page.getByRole('navigation', { name: '전시 메뉴' });
  await expect(sidebar.getByRole('link', { name: /전시 목록/ })).toBeVisible();
  await expect(sidebar.getByRole('link', { name: /내 전시/ })).toHaveAttribute('href', '/mine');
  await expect(sidebar.getByRole('group', { name: '선택한 전시 기능' })).toHaveCount(0);
  await sidebar.getByRole('link', { name: /내 전시/ }).click();
  const myExhibitions = sidebar.getByRole('link', { name: /내 전시/ });
  const unselectedTools = sidebar.getByRole('group', { name: '선택한 전시 기능' });
  await expect(myExhibitions).toHaveAttribute('aria-expanded', 'true');
  await expect(unselectedTools.getByRole('link')).toHaveCount(6);
  await expect(unselectedTools.getByRole('link', { name: '✎ 전시 편집', exact: true })).toHaveAttribute('href', '/mine');
  await unselectedTools.getByRole('link', { name: '◫ 전시 관리', exact: true }).click();
  await expect(page).toHaveURL('/mine');
  await expect(page.getByRole('heading', { name: '내 전시 관리', exact: true })).toBeVisible();
  await myExhibitions.click();
  await expect(unselectedTools).toHaveCount(0);
  await expect(myExhibitions).toHaveAttribute('aria-expanded', 'false');
  await myExhibitions.click();
  await expect(unselectedTools.getByRole('link')).toHaveCount(6);
  await page.getByRole('button', { name: '전시 관리', exact: true }).click();
  const management = page.getByRole('dialog', { name: '전시 상세 관리', exact: true });
  await expect(page).toHaveURL('/mine');
  await expect(management.getByRole('heading', { name: '전시 기본 정보' })).toBeVisible();
  await expect(management.getByRole('heading', { name: '참여자 및 권한 관리' })).toBeVisible();
  await management.getByRole('link', { name: '전시 편집', exact: true }).click();
  await expect(page).toHaveURL('/exhibitions/ex-1/editor');
  await expect(management).toHaveCount(0);
  const tools = sidebar.getByRole('group', { name: '선택한 전시 기능' });
  await expect(tools.getByRole('link')).toHaveCount(6);
  await expect(tools.getByRole('link', { name: /전시 관리/ })).toHaveAttribute('href', '/mine');
  await expect(tools.getByRole('link', { name: /3D 전시 편집/ })).toHaveAttribute('href', '/exhibitions/ex-1/3d');
  await page.screenshot({ path: test.info().outputPath('sidebar-exhibition-menu.png'), fullPage: true });
  await tools.getByRole('link', { name: /시뮬레이션/ }).click();
  await expect(page).toHaveURL(/\/exhibitions\/ex-1\/simulation$/);
  await tools.getByRole('link', { name: /전시 관리/ }).click();
  await expect(page).toHaveURL('/mine');
  await expect(management).toHaveCount(0);
  await sidebar.getByRole('link', { name: /전시 목록/ }).click();
  await expect(page).toHaveURL('/');
  await expect(sidebar.getByRole('group', { name: '선택한 전시 기능' })).toHaveCount(0);
  await page.reload();
  await sidebar.getByRole('link', { name: /내 전시/ }).click();
  await expect(tools.getByRole('link', { name: /3D 전시 편집/ })).toHaveAttribute('href', '/exhibitions/ex-1/3d');
  await tools.getByRole('link', { name: '✎ 전시 편집', exact: true }).click();
  await expect(page).toHaveURL('/exhibitions/ex-1/editor');
});

test('recent exhibition navigation ignores another account and inaccessible saved IDs', async ({ page }) => {
  const server = new FixtureServer(); await server.attach(page, bob);
  await page.goto('/mine');
  await page.evaluate(() => {
    localStorage.setItem('maru:last-edited-exhibition:user-1', 'ex-1');
    localStorage.setItem('maru:last-edited-exhibition:user-2', 'inaccessible-exhibition');
  });
  await page.reload();
  const sidebar = page.getByRole('navigation', { name: '전시 메뉴' });
  await sidebar.getByRole('link', { name: /내 전시/ }).click();
  const tools = sidebar.getByRole('group', { name: '선택한 전시 기능' });
  await expect(tools.getByRole('link', { name: '✎ 전시 편집', exact: true })).toHaveAttribute('href', '/mine');
  await expect(tools.getByRole('link', { name: /3D 전시 편집/ })).toHaveAttribute('href', '/mine');
  await tools.getByRole('link', { name: '✎ 전시 편집', exact: true }).click();
  await expect(page).toHaveURL('/mine');
  await expect.poll(() => page.evaluate(() => localStorage.getItem('maru:last-edited-exhibition:user-2'))).toBeNull();
});

test('exhibition information opens from management as a bottom sheet and saves', async ({ page }) => {
  const server = new FixtureServer(); await server.attach(page);
  await page.goto('/exhibitions/ex-1/manage');
  await expect(page.getByRole('dialog', { name: '전시 정보' })).toHaveCount(0);
  await page.getByRole('button', { name: '전시 정보 보기' }).click();
  const sheet = page.getByRole('dialog', { name: '전시 정보' });
  await expect(sheet).toBeVisible();
  await expect.poll(() => sheet.evaluate(element => Math.abs(element.getBoundingClientRect().bottom - window.innerHeight))).toBeLessThan(2);
  await page.screenshot({ path: test.info().outputPath('exhibition-info-sheet.png') });
  await sheet.getByLabel('전시 이름').fill('바텀시트 전시');
  await sheet.getByRole('button', { name: '기본 정보 저장' }).click();
  await expect(sheet).toHaveCount(0);
  await expect(page.getByRole('heading', { name: '바텀시트 전시' })).toBeVisible();
  expect(server.scenes['lay-A'].exhibition.title).toBe('바텀시트 전시');
  await page.getByRole('button', { name: '전시 정보 보기' }).click();
  await expect(page.getByRole('dialog', { name: '전시 정보' }).getByLabel('전시 이름')).toHaveValue('바텀시트 전시');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: '전시 정보' })).toHaveCount(0);
});

test('전시 상세 관리 lays out poster, information and summary blocks left, members, invite roles and requests right', async ({ page }) => {
  const server = new FixtureServer(); await server.attach(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/exhibitions/ex-1/manage');
  await page.getByRole('button', { name: '관리', exact: true }).click();
  const sheet = page.getByRole('dialog', { name: '전시 상세 관리' });
  await expect(sheet.getByText('전시 정보 및 참여자 권한을 한곳에서 관리하세요.')).toBeVisible();
  const overview = sheet.getByRole('region', { name: '전시 기본 정보' }), members = sheet.getByRole('region', { name: '참여자 및 권한 관리' });
  await expect(overview.getByRole('img', { name: '기본 전시 이미지' })).toBeVisible();
  await expect(overview.getByRole('button', { name: '▣ 전시 포스터 변경' })).toBeEnabled();
  await expect(overview.getByRole('button', { name: '기본 이미지로 되돌리기' })).toBeDisabled();
  await expect(overview).toContainText('권장 비율 2:3 (예: 600 × 900px) · JPG, PNG · 최대 8MB');
  await expect(overview.getByLabel('전시 이름', { exact: true })).toHaveValue(server.scenes['lay-A'].exhibition.title);
  await expect(overview.locator('.tag')).toHaveText('비공개');
  const blocks = await overview.locator('.manage-info-grid > div').evaluateAll(items => items.map(item => [item.querySelector('dt')!.textContent, item.querySelector('dd')!.textContent]));
  expect(blocks).toEqual([['내 역할', '관리자'], ['전시 공간', '12 × 8 m'], ['최종 시안', '아직 정하지 않음'], ['배치 시안', '1개'], ['등록 작품', `${server.scenes['lay-A'].artworks.length}점`], ['참여 인원', '2명']]);
  // Poster → fields → blocks → publish controls, top to bottom.
  const tops = await Promise.all([overview.locator('.v3-poster'), overview.getByLabel('전시 이름', { exact: true }), overview.locator('.manage-info-grid'), overview.getByRole('button', { name: '확정 시안 공개' })].map(async item => (await item.boundingBox())!.y));
  expect([...tops].sort((a, b) => a - b)).toEqual(tops);
  const [left, right] = await Promise.all([overview.boundingBox(), members.boundingBox()]);
  expect(right!.x).toBeGreaterThan(left!.x + left!.width - 1);
  await expect(members.getByRole('radio', { name: /편집·실행/ })).toBeChecked();
  await expect(members.getByRole('radio', { name: /조회 전용/ })).toBeVisible();
  await expect(members).toContainText('참여자 목록 (2명)');
  await expect(members.getByRole('listitem').filter({ hasText: '최고 관리자' })).toContainText('나 ·');
  await expect(members.getByRole('region', { name: '최종 시안 승인 요청' })).toContainText('접수된 승인 요청이 없습니다.');
  await expect(members).toContainText('초대 이메일은 발송되지 않습니다');
  await page.screenshot({ path: test.info().outputPath('management-detail.png') });
  await members.getByText('조회 전용', { exact: true }).click();
  await members.getByRole('button', { name: '＋ 참여자 초대' }).click();
  await expect(members.getByLabel('1회용 초대 링크')).toHaveValue(/\/invite\/private-invite$/);
  expect(server.requests.find(request => request.path.endsWith('/invitations'))?.body).toEqual({ role: 'view', expiresInDays: 7 });
});

test('poster change uploads a poster asset and points the exhibition at it; reset brings back the default image', async ({ page }) => {
  const server = new FixtureServer(); await server.attach(page);
  const patches: Array<Record<string, unknown>> = [];
  // ADR-0013: the fixture answers PATCH with a presigned-style posterUrl while a poster is set.
  await page.route('**/api/exhibitions/ex-1', async route => {
    if (route.request().method() !== 'PATCH') return route.fallback();
    const body = route.request().postDataJSON() as Record<string, unknown>, show = server.scenes['lay-A'].exhibition as typeof server.scenes['lay-A']['exhibition'] & { posterUrl?: string };
    patches.push(body); show.version++;
    if (body.posterAssetId) show.posterUrl = 'http://127.0.0.1:4178/__fixtures/artwork_sample.png'; else delete show.posterUrl;
    return route.fulfill({ json: show });
  });
  await page.goto('/exhibitions/ex-1/manage');
  await page.getByRole('button', { name: '관리', exact: true }).click();
  const overview = page.getByRole('dialog', { name: '전시 상세 관리' }).getByRole('region', { name: '전시 기본 정보' });
  await overview.getByLabel('전시 포스터 파일').setInputFiles({ name: 'poster.webp', mimeType: 'image/webp', buffer: Buffer.from('RIFF') });
  await expect(overview.getByRole('alert')).toHaveText('지원하지 않는 파일 형식입니다.');
  expect(patches).toEqual([]);
  const png = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8cfc0f01f0005000201a3e1a8a40000000049454e44ae426082', 'hex');
  await overview.getByLabel('전시 포스터 파일').setInputFiles({ name: 'poster.png', mimeType: 'image/png', buffer: png });
  await expect(overview.getByRole('img', { name: /전시 포스터$/ })).toHaveAttribute('src', /artwork_sample\.png$/);
  expect(patches[0]).toEqual({ expectedVersion: 1, posterAssetId: 'asset-uploaded' });
  expect(server.requests.find(request => request.path === '/api/assets/uploads')?.body).toMatchObject({ exhibitionId: 'ex-1', purpose: 'poster', mimeType: 'image/png' });
  await overview.getByRole('button', { name: '기본 이미지로 되돌리기' }).click();
  await expect(overview.getByRole('img', { name: '기본 전시 이미지' })).toBeVisible();
  expect(patches[1]).toEqual({ expectedVersion: 2, posterAssetId: null });
  await expect(overview.getByRole('button', { name: '기본 이미지로 되돌리기' })).toBeDisabled();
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

test('2D wall drag snaps to its nearby wall and PUT matches the reloaded scene', async ({ page }) => {
  const server = new FixtureServer();
  const placement = server.scenes['lay-A'].placements.find(p => p.artworkId === 'art-1')!;
  if (placement.mode !== 'wall') throw new Error('Expected wall fixture');
  Object.assign(placement, { wallId: 'wall-south', offsetM: 2.2, side: -1, version: 11 });
  await server.attach(page);
  await page.goto('/exhibitions/ex-1/editor');
  await expect(page.getByRole('status').filter({ hasText: '실시간 연결됨' })).toBeVisible();
  await page.getByRole('button', { name: /테스트 벽면 회화/ }).click();
  const canvas = page.locator('.v3-plan canvas').first();
  const bounds = await canvas.boundingBox();
  if (!bounds) throw new Error('2D canvas is missing');
  // The plan fills its block (its height follows the window), so the scale comes from the stage's own size.
  const ppm = Math.min((bounds.width - 64) / 12, (bounds.height - 64) / 8);
  const at = (x: number, z: number) => ({ x: bounds.x + (bounds.width - 12 * ppm) / 2 + x * ppm, y: bounds.y + (bounds.height - 8 * ppm) / 2 + z * ppm });
  // The browser delivers whole-pixel mouse positions (about 1.4 cm here), and the drag moves the artwork by the
  // pointer's change. Pick the whole pixel nearest 10.01 m whose change lands clearly on a centimetre, so the expected
  // offset does not depend on how wide the plan happens to be.
  const start = at(2.2, 8 - .072), aim = at(10.01, 7.2), startX = Math.round(start.x), startY = Math.round(start.y);
  const miss = (m: number) => Math.abs(m * 100 - Math.round(m * 100));
  const end = [-2, -1, 0, 1, 2].map(step => Math.round(aim.x) + step).map(x => ({ x, m: 2.2 + (x - startX) / ppm }))
    .sort((a, b) => Number(miss(a.m) > .25) - Number(miss(b.m) > .25) || Math.abs(a.m - 10.01) - Math.abs(b.m - 10.01))[0];
  const target = Math.round(end.m * 100) / 100, label = target.toFixed(2);
  expect(Math.abs(target - 10.01)).toBeLessThanOrEqual(.03);
  await page.mouse.move(startX, startY);
  await page.mouse.down();
  await page.mouse.move(end.x, Math.round(aim.y), { steps: 8 });
  await page.mouse.up();
  await expect(page.getByLabel('벽 시작에서 거리 (m)')).toHaveValue(label);
  const colors = await canvas.evaluate((element, positions) => {
    const surface = element as HTMLCanvasElement, context = surface.getContext('2d')!;
    const sample = (x: number, z: number) => {
      const px = ((surface.clientWidth - 12 * positions.ppm) / 2 + x * positions.ppm) * surface.width / surface.clientWidth;
      const py = ((surface.clientHeight - 8 * positions.ppm) / 2 + z * positions.ppm) * surface.height / surface.clientHeight;
      return [...context.getImageData(Math.round(px), Math.round(py), 1, 1).data].slice(0, 3);
    };
    return { attached: sample(positions.target, 8 - .072), offWall: sample(positions.target, 7.2) };
  }, { ppm, target });
  expect(colors.attached).toEqual([213, 170, 121]);
  expect(colors.offWall).not.toEqual([213, 170, 121]);
  await page.getByRole('button', { name: '배치 저장' }).click();
  await expect.poll(() => server.scenes['lay-A'].placements.find(p => p.artworkId === 'art-1')?.version).toBe(12);
  const write = server.requests.find(r => r.method === 'PUT' && r.path.endsWith('/placements/art-1'));
  expect(write?.body).toMatchObject({ expectedVersion: 11, placement: { mode: 'wall', wallId: 'wall-south', offsetM: target, side: -1 } });
  await page.reload();
  await page.getByRole('button', { name: /테스트 벽면 회화/ }).click();
  await expect(page.getByLabel('벽 시작에서 거리 (m)')).toHaveValue(label);
  const reloaded = server.requests.filter(r => r.method === 'GET' && r.path.endsWith('/scene')).at(-1)?.response as typeof server.scenes['lay-A'] | undefined;
  expect(reloaded?.placements.find(p => p.artworkId === 'art-1')).toMatchObject({ mode: 'wall', wallId: 'wall-south', offsetM: target, version: 12 });
});

test('simulation charts render only completed API metrics', async ({ page }) => {
  const server = new FixtureServer();
  const second = structuredClone(server.scenes['lay-A']);
  second.layout = { ...second.layout, id: 'lay-B', name: 'B안' };
  server.scenes['lay-B'] = second;
  await server.attach(page);
  let polls = 0;
  await page.route('**/api/simulations/compare', route => route.fulfill({ status: 202, contentType: 'application/json', body: JSON.stringify({ runId: 'run-day12', status: 'queued' }) }));
  await page.route('**/api/simulations/run-day12', route => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ runId: 'run-day12', status: ++polls > 1 ? 'completed' : 'queued', progress: polls > 1 ? 1 : 0 }) }));
  await page.route('**/api/simulations/run-day12/results', route => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ runId: 'run-day12', engineVersion: 'test-engine', layouts: [
    { layoutId: 'lay-A', metrics: { meanTravelDistanceM: 12.5, meanTravelTimeSec: 30, meanCongestionWaitSec: 2, completedVisitors: 5 }, heatmapUrl: 'data:application/json,{}', pathUrl: 'data:application/json,{}' },
    { layoutId: 'lay-B', metrics: { meanTravelDistanceM: 10, meanTravelTimeSec: 28, meanCongestionWaitSec: 1, completedVisitors: 5 }, heatmapUrl: 'data:application/json,{}', pathUrl: 'data:application/json,{}' },
  ] }) }));
  await page.goto('/exhibitions/ex-1/simulation');
  await expect(page.locator('.v3-result-card')).toHaveCount(0);
  await page.getByRole('button', { name: 'A/B 비교 시작' }).click();
  await expect(page.getByRole('status').filter({ hasText: '대기 중' })).toBeVisible();
  await expect(page.locator('.v3-result-card')).toHaveCount(2);
  await expect(page.locator('.v3-result-card').first()).toContainText('12.50 m');
  await expect(page.locator('.v3-result-card').last()).toContainText('10.00 m');
  await page.getByRole('link', { name: '▥ 결과 분석', exact: true }).click();
  await expect(page.getByRole('region', { name: '비교 결론' })).toContainText('더 나아요');
  await expect(page.locator('.v3-result-card')).toHaveCount(2);
  expect(new URL(page.url()).searchParams.get('run')).toBe('run-day12');
  // Leave the exhibition and come back through a plain link (no ?run=): the last run is asked again and shown.
  await page.goto('/');
  await page.goto('/exhibitions/ex-1/analysis');
  await expect(page.getByRole('region', { name: '비교 결론' })).toContainText('더 나아요');
  expect(new URL(page.url()).searchParams.get('run')).toBe('run-day12');
});

test('a remembered run the server no longer knows is forgotten instead of shown', async ({ page }) => {
  const server = new FixtureServer(); await server.attach(page);
  await page.route('**/api/simulations/gone-run', route => route.fulfill({ status: 404, json: { error: { code: 'NOT_FOUND', message: '없음', details: {} } } }));
  await page.goto('/exhibitions/ex-1/analysis');
  await page.evaluate(() => localStorage.setItem('maru:last-run:user-1:ex-1', 'gone-run'));
  await page.reload();
  await expect(page.getByText('아직 선택한 실행이 없어요', { exact: false })).toBeVisible();
  await expect.poll(() => page.evaluate(() => localStorage.getItem('maru:last-run:user-1:ex-1'))).toBeNull();
  expect(new URL(page.url()).searchParams.get('run')).toBeNull();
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

test('wall protection error preserves server and local form; simulation starts without fake metrics', async ({ page }) => {
  const server = new FixtureServer(); await server.attach(page); await page.goto('/exhibitions/ex-1/editor');
  await page.getByRole('button', { name: '벽·문 편집' }).click();
  await page.getByRole('dialog').getByLabel('높이 (m)', { exact: true }).first().fill('3.5'); await page.getByRole('button', { name: '공통 공간 저장' }).click();
  await expect(page.getByRole('dialog').getByRole('alert')).toContainText('WALL_HAS_PLACEMENTS'); expect(server.scenes['lay-A'].geometry.walls[0].heightM).toBe(3);
  await expect(page.getByRole('dialog').getByLabel('높이 (m)', { exact: true }).first()).toHaveValue('3.5');
  await page.getByRole('button', { name: '닫기', exact: true }).click(); await page.getByRole('link', { name: '♧ 시뮬레이션', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'A/B 시안 비교 실행' })).toBeVisible();
  await expect(page.locator('.v3-result-card')).toHaveCount(0);
});

for (const lockGrantDelayMs of [0, 750]) {
test(`3D raycast adds GLB on floor and uploaded image on wall using expectedVersion zero${lockGrantDelayMs ? ' (delayed lock grant)' : ''}`, async ({ page }) => {
  const server = new FixtureServer(); server.scenes['lay-A'].placements = [];
  // Simulated server latency is a stress input; the client test waits on state, not time.
  server.lockGrantDelayMs = lockGrantDelayMs;
  await server.attach(page); await page.goto('/exhibitions/ex-1/3d');
  await expect(page.getByRole('status').filter({ hasText: '실시간 연결됨' })).toBeVisible(); await expect(page.locator('.v3-three canvas')).toBeVisible();
  await selectPlacementDraft(page, /테스트 조각/, '가로 위치 x (m)', 6);
  await clickFixtureWorld(page, 3, -.015, 3); await expect.poll(async () => Number(await page.getByLabel('가로 위치 x (m)').inputValue())).toBeCloseTo(3, 1);
  await expect.poll(async () => Number(await page.getByLabel('깊이 위치 z (m)').inputValue())).toBeCloseTo(3, 1);
  await page.getByRole('button', { name: '배치 저장' }).click(); await expect.poll(() => server.scenes['lay-A'].placements.length).toBe(1);
  expect(server.scenes['lay-A'].placements[0]).toMatchObject({ mode: 'floor', version: 1 });
  await page.getByRole('button', { name: '＋ 작품 등록' }).click(); await page.getByLabel('작품명').fill('업로드 회화');
  await page.getByLabel('작품 파일').setInputFiles(fileURLToPath(new URL('../../../../fixtures/artwork_sample.png', import.meta.url)));
  await page.getByRole('button', { name: '업로드하고 등록' }).click(); await expect(page.getByRole('dialog')).toHaveCount(0);
  await selectPlacementDraft(page, /업로드 회화/, '벽 시작에서 거리 (m)', 6);
  await clickFixtureWorld(page, 4, 1.5, .06);
  await expect.poll(async () => Number(await page.getByLabel('벽 시작에서 거리 (m)').inputValue())).toBeCloseTo(4, 1);
  await page.getByRole('button', { name: '배치 저장' }).click(); await expect.poll(() => server.scenes['lay-A'].placements.length).toBe(2);
  expect(server.scenes['lay-A'].placements.find(p => p.artworkId === 'art-uploaded')).toMatchObject({ mode: 'wall', wallId: 'wall-north', side: 1, version: 1 });
  const writes = server.requests.filter(r => r.method === 'PUT' && r.path.includes('/placements/')); expect(writes.every(r => (r.body as { expectedVersion: number }).expectedVersion === 0)).toBe(true);
  writeFileSync(new URL('contract-upload-raycast-traffic.json', resultDir), JSON.stringify(server.requests, null, 2));
});
}

test('public state disables editing; invalid numeric draft does not crash renderer', async ({ page }) => {
  const server = new FixtureServer(); server.scenes['lay-A'].exhibition.visibility = 'public'; server.scenes['lay-A'].exhibition.finalLayoutId = 'lay-A';
  await server.attach(page); await page.goto('/exhibitions/ex-1/editor');
  await expect(page.getByRole('button', { name: '벽·문 편집' })).toBeDisabled(); await expect(page.getByRole('button', { name: '＋ 작품 등록' })).toBeDisabled(); await expect(page.getByRole('button', { name: '시안 복제', exact: true })).toBeDisabled();
  server.scenes['lay-A'].exhibition.visibility = 'private'; await page.reload(); await expect(page.getByRole('status').filter({ hasText: '실시간 연결됨' })).toBeVisible();
  await page.getByRole('button', { name: /테스트 조각/ }).click(); await page.getByLabel('가로 위치 x (m)').fill(''); await expect(page.getByRole('button', { name: '배치 저장' })).toBeDisabled(); await expect(page.getByRole('alert')).toContainText('숫자');
});

test('wall and door editing opens as the same bottom sheet: fixed title, inner scroll, outside click closes', async ({ page }) => {
  const server = new FixtureServer(); await server.attach(page);
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('/exhibitions/ex-1/editor');
  await page.getByRole('button', { name: '벽·문 편집' }).click();
  const sheet = page.getByRole('dialog', { name: '공통 공간 · 벽과 문 편집' });
  await expect(sheet.getByRole('button', { name: '공통 공간 저장' })).toBeAttached(); await page.waitForTimeout(300);
  const layout = await sheet.evaluate(element => {
    const body = element.querySelector<HTMLElement>('.v3-sheet-body')!, line = element.querySelector('.topbar')!.getBoundingClientRect().bottom;
    body.scrollTop = body.scrollHeight;
    return { bottomSheet: element.classList.contains('v3-bottom-sheet'), sheetScrolls: element.scrollHeight > element.clientHeight, bodyTop: body.getBoundingClientRect().top, line, lineAfter: element.querySelector('.topbar')!.getBoundingClientRect().bottom, height: element.getBoundingClientRect().height };
  });
  expect(layout.bottomSheet).toBe(true);
  expect(layout.sheetScrolls).toBe(false);
  expect(layout.bodyTop).toBeGreaterThanOrEqual(layout.line);
  expect(layout.lineAfter).toBe(layout.line);
  expect(layout.height).toBeGreaterThanOrEqual(659);
  await sheet.getByRole('heading', { name: '공통 공간 · 벽과 문 편집' }).click();
  await expect(sheet).toBeVisible();
  await page.mouse.click(20, 20);
  await expect(sheet).toBeHidden();
});

test('bottom sheet opens 10% taller, closes on an outside click only, and has a plain close button', async ({ page }) => {
  const server = new FixtureServer(); await server.attach(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/exhibitions/ex-1/manage');
  const open = async () => { await page.getByRole('button', { name: '관리', exact: true }).click(); const sheet = page.getByRole('dialog', { name: '전시 상세 관리' }); await expect(sheet.getByRole('link', { name: '전시 편집' })).toBeAttached(); await page.waitForTimeout(300); return sheet; };
  let sheet = await open();
  expect(await sheet.evaluate(element => element.getBoundingClientRect().height)).toBeGreaterThanOrEqual(692);
  const close = sheet.getByRole('button', { name: '닫기' });
  await close.hover();
  expect(await close.evaluate(element => { const style = getComputedStyle(element); return [style.borderTopWidth, style.backgroundColor, style.boxShadow]; })).toEqual(['0px', 'rgba(0, 0, 0, 0)', 'none']);
  const title = sheet.getByLabel('전시 이름'), box = (await title.boundingBox())!;
  await page.mouse.move(box.x + 10, box.y + box.height / 2); await page.mouse.down(); await page.mouse.move(box.x + 10, 20, { steps: 4 }); await page.mouse.up();
  await expect(sheet).toBeVisible();
  await expect(sheet.locator('.v3-sheet-handle')).toHaveCount(0);
  await sheet.getByRole('heading', { name: '전시 상세 관리' }).click();
  await expect(sheet).toBeVisible();
  await page.mouse.click(20, 20);
  await expect(sheet).toBeHidden();
  sheet = await open();
  await page.keyboard.press('Escape');
  await expect(sheet).toBeHidden();
});

test('management sheet scrolls only below the title line, inside the sheet, without resizing its columns', async ({ page }) => {
  const server = new FixtureServer(); await server.attach(page);
  const measure = async (height: number) => {
    await page.setViewportSize({ width: 1280, height });
    await page.goto('/exhibitions/ex-1/manage');
    await page.getByRole('button', { name: '관리', exact: true }).click();
    const sheet = page.getByRole('dialog', { name: '전시 상세 관리' });
    await expect(sheet.getByRole('link', { name: '전시 편집' })).toBeAttached();
    await page.waitForTimeout(300);
    return sheet.evaluate(element => {
      const body = element.querySelector<HTMLElement>('.v3-sheet-body')!, line = element.querySelector('.topbar')!.getBoundingClientRect().bottom;
      const columns = [...element.querySelectorAll('.v3-manage-columns>.v3-form')].map(column => Math.round(column.getBoundingClientRect().width));
      const sheetBox = element.getBoundingClientRect(), bodyBox = body.getBoundingClientRect();
      body.scrollTop = body.scrollHeight;
      return { columns, scrolls: body.scrollHeight > body.clientHeight, sheetScrolls: element.scrollHeight > element.clientHeight, bodyTop: bodyBox.top, line, lineAfter: element.querySelector('.topbar')!.getBoundingClientRect().bottom, bodyRight: bodyBox.right, bodyBottom: bodyBox.bottom, sheetRight: sheetBox.right, sheetBottom: sheetBox.bottom, scrolled: body.scrollTop };
    });
  };
  const tall = await measure(900), short = await measure(520);
  expect(short.scrolls).toBe(true);
  expect(short.scrolled).toBeGreaterThan(0);
  expect(short.sheetScrolls).toBe(false);
  expect(short.columns).toEqual(tall.columns);
  expect(short.bodyTop).toBeGreaterThanOrEqual(short.line);
  expect(short.lineAfter).toBe(short.line);
  expect(short.bodyRight).toBeLessThanOrEqual(short.sheetRight);
  expect(short.bodyBottom).toBeLessThanOrEqual(short.sheetBottom);
});

test('exhibition header keeps 관리 left and 벽·문 편집 right of a 2D/3D segment', async ({ page }) => {
  const server = new FixtureServer(); await server.attach(page);
  await page.goto('/exhibitions/ex-1/manage');
  const segment = page.getByRole('group', { name: '전시 작업 전환' });
  await expect(segment.locator(':scope > *')).toHaveText(['2D 편집', '3D 편집']);
  await expect(page.locator('.v3-exhibition-nav > *')).toHaveText(['관리', '2D 편집3D 편집', '벽·문 편집']);
  const geometryButton = page.getByRole('button', { name: '벽·문 편집' });
  // Hovering the light buttons keeps a light background so the brown label stays readable.
  const luminance = (rgb: string) => { const [r, g, b] = rgb.match(/\d+/g)!.map(Number).map(v => v / 255).map(v => v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  for (const button of [page.getByRole('button', { name: '관리', exact: true }), geometryButton]) {
    await button.hover(); await page.waitForTimeout(250);
    const { background, color } = await button.evaluate(element => { const style = getComputedStyle(element); return { background: style.backgroundColor, color: style.color }; });
    const [light, dark] = [luminance(background), luminance(color)].sort((a, b) => b - a);
    expect((light + 0.05) / (dark + 0.05)).toBeGreaterThanOrEqual(4.5);
  }
  await expect(page.locator('.v3-editor-status').getByRole('button', { name: '벽·문 편집' })).toHaveCount(0);
  await page.screenshot({ path: test.info().outputPath('segment-manage.png'), clip: { x: 200, y: 80, width: 1240, height: 120 } });
  // From the management tab the segment moves to 2D editing and opens the shared wall/door dialog once.
  await geometryButton.click();
  const geometry = page.getByRole('dialog', { name: '공통 공간 · 벽과 문 편집' });
  await expect(geometry).toBeVisible();
  await expect(page).toHaveURL(/\/exhibitions\/ex-1\/editor(\?|$)/);
  expect(new URL(page.url()).searchParams.get('geometry')).toBeNull();
  await expect(segment.getByRole('link', { name: '2D 편집' })).toHaveAttribute('aria-current', 'page');
  await geometry.getByRole('button', { name: '닫기', exact: true }).click();
  await page.reload(); await expect(page.getByRole('dialog', { name: '공통 공간 · 벽과 문 편집' })).toHaveCount(0);
  // On the 3D tab it stays on 3D.
  await segment.getByRole('link', { name: '3D 편집' }).click();
  await expect(segment.getByRole('link', { name: '3D 편집' })).toHaveAttribute('aria-current', 'page');
  await geometryButton.click();
  await expect(page.getByRole('dialog', { name: '공통 공간 · 벽과 문 편집' })).toBeVisible();
  await expect(page).toHaveURL(/\/exhibitions\/ex-1\/3d(\?|$)/);
  await page.screenshot({ path: test.info().outputPath('segment-3d.png'), clip: { x: 200, y: 80, width: 1240, height: 120 } });
  await page.getByRole('dialog', { name: '공통 공간 · 벽과 문 편집' }).getByRole('button', { name: '닫기', exact: true }).click();
  // Public exhibitions lock the wall/door segment.
  for (const scene of Object.values(server.scenes)) scene.exhibition.visibility = 'public';
  await page.reload();
  await expect(geometryButton).toBeDisabled();
});
