import { test, expect, type Page } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import { fixtureScreenPoint, selectPlacementDraft } from '../browser/editor3d-helpers';

const fixture = (name: string) => fileURLToPath(new URL(`../../../../fixtures/${name}`, import.meta.url));
const connected = (page: Page) => page.getByRole('status').filter({ hasText: '실시간 연결됨' });

async function account(page: Page, name: string) {
  const email = `${crypto.randomUUID()}@example.com`, password = 'integration-password-123';
  expect((await page.request.post('/api/auth/register', { data: { email, password, name } })).status()).toBe(201);
  const login = await page.request.post('/api/auth/login', { data: { email, password } });
  expect(login.status()).toBe(200);
  return { user: (await login.json()).user, email, password };
}

async function write(page: Page, path: string, data: object, method = 'POST', lock?: string) {
  const csrf = (await (await page.request.get('/api/auth/csrf')).json()).csrfToken;
  return page.request.fetch(path, { method, data, headers: { 'X-CSRF-Token': csrf, ...(lock ? { 'X-Edit-Lock': lock } : {}) } });
}

async function exhibition(page: Page) {
  const credentials = await account(page, '편집 관리자');
  const created = await write(page, '/api/exhibitions', { title: 'Day10 실제 서버 전시', description: '공개 소개 설명', widthM: 12, depthM: 8 });
  expect(created.status()).toBe(201);
  return { ...await created.json() as { id: string; layoutId: string }, credentials };
}

async function upload(page: Page, kind: 'painting' | 'sculpture', title: string) {
  await page.getByRole('button', { name: '＋ 작품 등록' }).click();
  await page.getByLabel('작품명', { exact: true }).fill(title);
  await page.getByLabel('작품 종류').selectOption(kind);
  await page.getByLabel('작품 파일').setInputFiles(fixture(kind === 'painting' ? 'artwork_sample.png' : 'sculpture_sample.glb'));
  await page.getByRole('button', { name: '업로드하고 등록' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('button', { name: new RegExp(title) })).toBeVisible();
}

async function select(page: Page, title: string, label: string) {
  await expect(connected(page)).toBeVisible();
  await page.getByRole('button', { name: new RegExp(title) }).click();
  await expect(page.getByLabel(label, { exact: true })).toBeEnabled();
}

async function save(page: Page) {
  const saved = page.waitForResponse(r => r.request().method() === 'PUT' && r.url().includes('/placements/'));
  await page.getByRole('button', { name: '배치 저장', exact: true }).click();
  expect((await saved).status()).toBe(200);
  await expect(page.getByRole('button', { name: '배치 저장', exact: true })).toHaveCount(0);
}

test('real API: exhibition card bottom sheet saves information and member permissions without leaving list', async ({ page, browser }) => {
  const show = await exhibition(page);
  const context = await browser.newContext(), member = await context.newPage();
  try {
    await account(member, '시트 참여자');
    const invitation = await write(page, `/api/exhibitions/${show.id}/invitations`, { role: 'edit', expiresInDays: 7 });
    expect(invitation.status()).toBe(201);
    const token = new URL((await invitation.json()).invitePath, 'http://localhost').searchParams.get('token');
    expect((await write(member, '/api/invitations/accept', { inviteToken: token })).status()).toBe(200);
    await page.goto('/mine');
    const trigger = page.getByRole('button', { name: '전시 관리', exact: true });
    await trigger.click();
    const sheet = page.getByRole('dialog', { name: '전시 상세 관리', exact: true });
    await expect(sheet).toBeVisible();
    await expect(page).toHaveURL('/mine');
    await expect(sheet.getByLabel('전시 이름', { exact: true })).toHaveValue('Day10 실제 서버 전시');
    await expect(sheet.getByRole('heading', { name: '참여자 및 권한 관리' })).toBeVisible();
    const permission = page.waitForResponse(r => r.request().method() === 'PATCH' && r.url().includes('/members/'));
    await sheet.getByRole('combobox', { name: '시트 참여자 권한', exact: true }).selectOption('view');
    expect((await permission).status()).toBe(200);
    await expect(sheet.getByRole('combobox', { name: '시트 참여자 권한', exact: true })).toBeEnabled();
    await sheet.getByLabel('전시 이름', { exact: true }).fill('시트에서 수정한 전시');
    const saved = page.waitForResponse(r => r.request().method() === 'PATCH' && new URL(r.url()).pathname === `/api/exhibitions/${show.id}`);
    await sheet.getByRole('button', { name: '기본 정보 저장' }).click();
    expect((await saved).status()).toBe(200);
    await expect(page.locator('article').getByRole('heading', { name: '시트에서 수정한 전시' })).toHaveText('시트에서 수정한 전시');
    await expect(sheet.getByLabel('전시 이름', { exact: true })).toHaveValue('시트에서 수정한 전시');
    await page.setViewportSize({ width: 390, height: 844 });
    await expect.poll(() => sheet.evaluate(el => Math.abs(el.getBoundingClientRect().bottom - innerHeight))).toBeLessThan(2);
    await page.screenshot({ path: test.info().outputPath('management-sheet-mobile.png') });
    await page.keyboard.press('Escape');
    await expect(sheet).toHaveCount(0);
    await expect(trigger).toBeFocused();
    await trigger.click();
    await expect(sheet.getByLabel('전시 이름', { exact: true })).toHaveValue('시트에서 수정한 전시');
    await sheet.getByRole('button', { name: '닫기', exact: true }).click();
    await member.goto('/mine');
    await member.getByRole('button', { name: '전시 관리', exact: true }).click();
    const readonly = member.getByRole('dialog', { name: '전시 상세 관리', exact: true });
    await expect(readonly.getByLabel('전시 이름', { exact: true })).toBeDisabled();
    await expect(readonly.getByRole('combobox', { name: '시트 참여자 권한', exact: true })).toHaveValue('view');
    await expect(readonly.getByRole('combobox', { name: '시트 참여자 권한', exact: true })).toBeDisabled();
    await expect(readonly.getByRole('button', { name: '＋ 참여자 초대' })).toBeDisabled();
    await trigger.click();
    await sheet.getByRole('link', { name: '전시 편집', exact: true }).click();
    await expect(page).toHaveURL(`/exhibitions/${show.id}/editor`);
    await expect(sheet).toHaveCount(0);
    await expect(connected(page)).toBeVisible();
    await page.getByRole('button', { name: '관리', exact: true }).click();
    const info = page.getByRole('dialog', { name: '전시 상세 관리', exact: true });
    await expect(info).toBeVisible();
    await expect(page).toHaveURL(`/exhibitions/${show.id}/editor`);
    await info.getByRole('button', { name: '닫기', exact: true }).click();
    await page.getByRole('navigation', { name: '전시 메뉴' }).getByRole('link', { name: '전시 관리', exact: true }).click();
    await expect(page).toHaveURL('/mine');
    await expect(sheet).toHaveCount(0);
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.reload();
    const sidebar = page.getByRole('navigation', { name: '전시 메뉴' });
    await sidebar.getByRole('link', { name: '내 전시', exact: true }).click();
    await expect(sidebar.getByRole('link', { name: '3D 전시 편집', exact: true })).toHaveAttribute('href', `/exhibitions/${show.id}/3d`);
    await sidebar.getByRole('link', { name: '전시 편집', exact: true }).click();
    await expect(page).toHaveURL(`/exhibitions/${show.id}/editor`);
    await expect(connected(page)).toBeVisible();
  } finally { await context.close(); }
});

test('real API/DB/WS: upload PNG+GLB, 2D↔3D persistence and independent A/B layouts', async ({ page }) => {
  const show = await exhibition(page), pageErrors: string[] = [];
  page.on('pageerror', e => pageErrors.push(e.message));
  await page.goto(`/exhibitions/${show.id}/editor`);
  await expect(connected(page)).toBeVisible();
  await upload(page, 'painting', '서버 회화');
  await select(page, '서버 회화', '벽 시작에서 거리 (m)');
  await page.getByLabel('벽 시작에서 거리 (m)').fill('3.25');
  await save(page);
  await upload(page, 'sculpture', '서버 조각');
  await select(page, '서버 조각', '가로 위치 x (m)');
  await page.getByLabel('가로 위치 x (m)').fill('4');
  await page.getByLabel('깊이 위치 z (m)').fill('4');
  await save(page);
  await page.getByRole('link', { name: '3D 편집', exact: true }).click();
  await expect(page.locator('.v3-three canvas')).toBeVisible();
  await select(page, '서버 회화', '벽 시작에서 거리 (m)');
  await expect(page.getByLabel('벽 시작에서 거리 (m)')).toHaveValue('3.25');
  await page.getByLabel('작품 중심 높이 (m)').fill('1.8');
  await page.getByLabel('회전 (°)').fill('10');
  await save(page);
  await selectPlacementDraft(page, /서버 조각/, '가로 위치 x (m)', 4);
  const start = await fixtureScreenPoint(page, 4, .65, 4);
  await page.mouse.move(start.x, start.y); await page.mouse.down();
  await page.mouse.move(start.x + 25, start.y + 12, { steps: 8 }); await page.mouse.up();
  await expect.poll(async () => Math.abs(Number(await page.getByLabel('가로 위치 x (m)').inputValue()) - 4)).toBeGreaterThan(.1);
  const movedX = Number(await page.getByLabel('가로 위치 x (m)').inputValue()), movedZ = Number(await page.getByLabel('깊이 위치 z (m)').inputValue());
  const rotated = await fixtureScreenPoint(page, movedX, .65, movedZ);
  await page.keyboard.down('Shift');
  await page.mouse.move(rotated.x, rotated.y); await page.mouse.down();
  await page.mouse.move(rotated.x + 30, rotated.y, { steps: 8 }); await page.mouse.up();
  await page.keyboard.up('Shift');
  await expect.poll(async () => Number(await page.getByLabel('회전 (°)').inputValue())).toBeGreaterThan(5);
  const angle = Number(await page.getByLabel('회전 (°)').inputValue());
  const beforeSave = await (await page.request.get(`/api/layouts/${show.layoutId}/scene`)).json();
  expect(beforeSave.placements.find((p: { mode: string }) => p.mode === 'floor')).toMatchObject({ xM: 4, zM: 4, rotationDeg: 0 });
  await save(page);
  const afterSave = await (await page.request.get(`/api/layouts/${show.layoutId}/scene`)).json();
  expect(afterSave.placements.find((p: { mode: string }) => p.mode === 'floor')).toMatchObject({ xM: movedX, zM: movedZ, rotationDeg: angle, version: 2 });
  await expect.poll(async () => page.getByText('파일 불러오는 중…', { exact: false }).count()).toBe(0);
  await expect(page.getByText('파일 URL 조회 실패', { exact: false })).toHaveCount(0);
  await expect(page.getByText('파일 로드 실패', { exact: false })).toHaveCount(0);
  await page.screenshot({ path: test.info().outputPath('real-server-3d.png'), fullPage: true });
  await page.getByRole('link', { name: '2D 편집', exact: true }).click();
  await page.reload();
  await select(page, '서버 회화', '벽 시작에서 거리 (m)');
  await expect(page.getByLabel('작품 중심 높이 (m)')).toHaveValue('1.8');
  await page.getByRole('button', { name: '취소', exact: true }).click();
  await page.getByRole('button', { name: '시안 복제', exact: true }).click();
  await page.getByLabel('시안 이름').fill('B 복제');
  await page.getByRole('button', { name: '만들기', exact: true }).click();
  await expect(page.getByText('12 × 8 m · 시안 B 복제', { exact: true })).toBeVisible();
  await select(page, '서버 회화', '벽 시작에서 거리 (m)');
  await page.getByLabel('벽 시작에서 거리 (m)').fill('4.25'); await save(page);
  const original = await (await page.request.get(`/api/layouts/${show.layoutId}/scene`)).json();
  expect(original.placements.find((p: { mode: string }) => p.mode === 'wall')).toMatchObject({ offsetM: 3.25, centerYM: 1.8, rotationDeg: 10 });
  await page.reload(); await select(page, '서버 회화', '벽 시작에서 거리 (m)');
  await expect(page.getByLabel('벽 시작에서 거리 (m)')).toHaveValue('4.25');
  await page.getByRole('button', { name: '로그아웃', exact: true }).click();
  await page.getByRole('button', { name: '로그인', exact: true }).click();
  await page.getByLabel('이메일', { exact: true }).fill(show.credentials.email);
  await page.getByLabel('비밀번호', { exact: true }).fill(show.credentials.password);
  await page.getByRole('dialog').getByRole('button', { name: '로그인', exact: true }).click();
  await expect(page.getByRole('button', { name: '로그아웃', exact: true })).toBeVisible();
  await page.goto(`/exhibitions/${show.id}/3d?layout=${show.layoutId}`);
  await select(page, '서버 회화', '벽 시작에서 거리 (m)');
  await expect(page.getByLabel('벽 시작에서 거리 (m)')).toHaveValue('3.25');
  await expect(page.getByLabel('작품 중심 높이 (m)')).toHaveValue('1.8');
  expect(pageErrors).toEqual([]);
});

test('real API/DB/WS: invitation, two users lock/preview/commit, stale version and reconnect', async ({ browser }) => {
  const a = await browser.newContext(), b = await browser.newContext();
  const first = await a.newPage(), second = await b.newPage();
  try {
    await first.addInitScript(() => {
      const Native = window.WebSocket;
      const sockets: WebSocket[] = [];
      Object.assign(window, { disconnectTestSockets: () => sockets.forEach(s => s.close(1000)) });
      window.WebSocket = class extends Native { constructor(url: string | URL, protocols?: string | string[]) { super(url, protocols); sockets.push(this); } };
    });
    const show = await exhibition(first);
    await first.goto(`/exhibitions/${show.id}/editor`); await expect(connected(first)).toBeVisible();
    await upload(first, 'painting', '공동 회화');
    await first.getByRole('button', { name: '관리', exact: true }).click();
    await first.getByRole('button', { name: '＋ 참여자 초대' }).click();
    const invitation = await first.getByLabel('1회용 초대 링크').inputValue();
    await account(second, '공동 편집자'); await second.goto(invitation);
    await second.getByRole('button', { name: '초대 수락', exact: true }).click();
    await expect(second).toHaveURL(/\/manage$/);
    await first.getByRole('dialog', { name: '전시 상세 관리' }).getByRole('link', { name: '전시 편집', exact: true }).click();
    await second.getByRole('link', { name: '3D 편집', exact: true }).click();
    await expect(connected(second)).toBeVisible();
    await select(first, '공동 회화', '벽 시작에서 거리 (m)');
    await second.getByRole('button', { name: /공동 회화/ }).click();
    await expect(second.getByRole('alert')).toContainText('LOCK_HELD');
    await expect(second.getByLabel('벽 시작에서 거리 (m)')).toHaveCount(0);
    await first.getByLabel('벽 시작에서 거리 (m)').fill('3.5');
    await expect(second.getByText('다른 참여자의 미저장 미리보기')).toBeVisible();
    expect((await (await first.request.get(`/api/layouts/${show.layoutId}/placements`)).json()).items).toEqual([]);
    await save(first);
    let lease = '';
    second.on('websocket', socket => socket.on('framereceived', event => {
      const message = JSON.parse(String(event.payload));
      if (message.type === 'lock.granted') lease = message.payload.lockToken;
    }));
    // Navigate to create a new socket observed by the listener above.
    await second.reload(); await select(second, '공동 회화', '벽 시작에서 거리 (m)');
    await expect(second.getByLabel('벽 시작에서 거리 (m)')).toHaveValue('3.5');
    const placed = (await (await second.request.get(`/api/layouts/${show.layoutId}/placements`)).json()).items[0];
    const { id: _id, artworkId, layoutId: _layout, version: _version, ...placement } = placed;
    const stale = await write(second, `/api/layouts/${show.layoutId}/placements/${artworkId}`, { expectedVersion: 0, placement }, 'PUT', lease);
    expect(stale.status()).toBe(409); expect((await stale.json()).error.code).toBe('VERSION_CONFLICT');
    await second.getByRole('button', { name: '취소', exact: true }).click();
    await select(first, '공동 회화', '벽 시작에서 거리 (m)');
    await first.getByLabel('벽 시작에서 거리 (m)').fill('4.5');
    await first.evaluate(() => (window as unknown as { disconnectTestSockets: () => void }).disconnectTestSockets());
    await expect(first.getByLabel('벽 시작에서 거리 (m)')).toHaveCount(0);
    await expect(connected(first)).toBeVisible();
    await select(first, '공동 회화', '벽 시작에서 거리 (m)');
    await expect(first.getByLabel('벽 시작에서 거리 (m)')).toHaveValue('3.5');
    await first.getByRole('button', { name: '취소', exact: true }).click();
    await select(second, '공동 회화', '벽 시작에서 거리 (m)');
    await first.getByRole('button', { name: '관리', exact: true }).click();
    await first.getByRole('combobox', { name: '공동 편집자 권한', exact: true }).selectOption('view');
    await expect(second.getByLabel('벽 시작에서 거리 (m)')).toHaveCount(0);
    await expect(second.getByRole('button', { name: '＋ 작품 등록' })).toBeDisabled();
    await expect(second.getByRole('button', { name: '벽·문 편집' })).toBeDisabled();
  } finally { await a.close(); await b.close(); }
});

test('real API/DB: wall protection checks every layout and keeps rejected input', async ({ page }) => {
  const show = await exhibition(page); await page.goto(`/exhibitions/${show.id}/editor`);
  await expect(connected(page)).toBeVisible(); await upload(page, 'painting', '벽 보호 회화');
  await select(page, '벽 보호 회화', '벽 시작에서 거리 (m)'); await save(page);
  await page.getByRole('button', { name: '＋ 빈 시안' }).click(); await page.getByLabel('시안 이름').fill('빈 B');
  await page.getByRole('button', { name: '만들기', exact: true }).click();
  await expect(page.getByText('12 × 8 m · 시안 빈 B', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: '벽·문 편집' }).click();
  const height = page.getByRole('dialog').getByLabel('높이 (m)', { exact: true }).first();
  await height.fill('3.5'); await page.getByRole('button', { name: '공통 공간 저장' }).click();
  await expect(page.getByRole('dialog').getByRole('alert')).toContainText('WALL_HAS_PLACEMENTS');
  await expect(height).toHaveValue('3.5');
  const affected = page.getByRole('link', { name: 'A안 배치 확인', exact: true });
  await expect(affected).toHaveAttribute('href', `/exhibitions/${show.id}/editor?layout=${show.layoutId}`);
  await affected.click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await select(page, '벽 보호 회화', '벽 시작에서 거리 (m)');
  const deleted = page.waitForResponse(r => r.request().method() === 'DELETE' && r.url().includes('/placements/'));
  await page.getByRole('button', { name: '배치만 제거' }).click(); expect((await deleted).status()).toBe(200);
  await page.getByRole('button', { name: '벽·문 편집' }).click();
  await page.getByRole('dialog').getByLabel('높이 (m)', { exact: true }).first().fill('3.5');
  await page.getByRole('button', { name: '공통 공간 저장' }).click(); await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /벽 보호 회화/ })).toContainText('미배치');
});

test('real API/DB: view permission, public edit lock, guest intro and no pre-consent scene', async ({ browser }) => {
  const owner = await browser.newContext(), viewer = await browser.newContext(), guest = await browser.newContext();
  const first = await owner.newPage(), second = await viewer.newPage(), anonymous = await guest.newPage();
  try {
    const show = await exhibition(first); await account(second, '조회 참여자');
    await first.goto(`/exhibitions/${show.id}/editor`); await expect(connected(first)).toBeVisible();
    await upload(first, 'painting', '공개 회화');
    await select(first, '공개 회화', '벽 시작에서 거리 (m)'); await save(first);
    expect((await anonymous.request.get(`/api/public/exhibitions/${show.id}`)).status()).toBe(404);
    expect((await second.request.get(`/api/layouts/${show.layoutId}/scene`)).status()).toBe(404);
    const invite = await (await write(first, `/api/exhibitions/${show.id}/invitations`, { role: 'view', expiresInDays: 7 })).json();
    await second.goto(new URL(invite.invitePath, first.url()).href);
    await second.getByRole('button', { name: '초대 수락', exact: true }).click();
    await expect(second).toHaveURL(/\/manage$/);
    await second.getByRole('link', { name: '2D 편집', exact: true }).click();
    await expect(second.getByRole('button', { name: '＋ 작품 등록' })).toBeDisabled();
    await expect(second.getByRole('button', { name: '벽·문 편집' })).toBeDisabled();
    await expect(second.getByRole('button', { name: '시안 복제', exact: true })).toBeDisabled();
    expect((await write(second, `/api/exhibitions/${show.id}/layouts`, { name: '차단 대상', empty: true })).status()).toBe(403);
    await first.goto(`/exhibitions/${show.id}/manage`);
    await first.getByRole('button', { name: '전시 정보 보기' }).click();
    // ADR-0016: a new exhibition has no final layout, so the owner picks one before publishing.
    const finalPick = first.getByRole('dialog', { name: '전시 정보' }).getByRole('combobox', { name: '최종 시안', exact: true });
    await expect(finalPick).toHaveValue('');
    await expect(first.getByRole('button', { name: '확정 시안 공개' })).toBeDisabled();
    await finalPick.selectOption(show.layoutId);
    await expect.poll(async () => (await (await first.request.get(`/api/exhibitions/${show.id}`)).json()).finalLayoutId).toBe(show.layoutId);
    // The information sheet closes once a save went through; open it again to publish.
    await expect(first.getByRole('dialog', { name: '전시 정보' })).toHaveCount(0);
    await first.getByRole('button', { name: '전시 정보 보기' }).click();
    await expect(first.getByRole('button', { name: '확정 시안 공개' })).toBeEnabled();
    const published = first.waitForResponse(r => r.url().endsWith('/visibility') && r.request().method() === 'PATCH');
    await first.getByRole('button', { name: '확정 시안 공개' }).click(); expect((await published).status()).toBe(200);
    await first.getByRole('link', { name: '2D 편집', exact: true }).click();
    await expect(first.getByRole('button', { name: '벽·문 편집' })).toBeDisabled();
    await expect(first.getByRole('button', { name: '＋ 작품 등록' })).toBeDisabled();
    const paths: string[] = [];
    anonymous.on('request', r => { const path = new URL(r.url()).pathname; if (path.startsWith('/api/') || path.startsWith('/ws/')) paths.push(path); });
    await anonymous.goto('/'); await anonymous.getByRole('link', { name: '전시 소개 보기' }).click();
    await expect(anonymous.getByRole('heading', { name: 'Day10 실제 서버 전시' })).toBeVisible();
    await expect(anonymous.getByText('공개 소개 설명')).toBeVisible();
    await anonymous.getByRole('button', { name: '관람 동의 안내' }).click();
    await expect(anonymous.getByRole('checkbox')).not.toBeChecked();
    await expect(anonymous.getByRole('button', { name: '동의하고 3D 관람 시작', exact: true })).toBeDisabled();
    await anonymous.getByRole('checkbox').check();
    await expect(anonymous.getByRole('button', { name: '동의하고 3D 관람 시작', exact: true })).toBeEnabled();
    await anonymous.getByRole('button', { name: '동의하지 않고 돌아가기' }).click();
    await anonymous.getByRole('button', { name: '관람 동의 안내' }).click();
    await expect(anonymous.getByRole('checkbox')).not.toBeChecked();
    expect(paths.some(p => p.includes('/scene') || p.startsWith('/api/visits') || p.startsWith('/ws/') || p.includes('/members') || p.includes('/layouts'))).toBe(false);
    await anonymous.screenshot({ path: test.info().outputPath('public-consent.png'), fullPage: true });
  } finally { await owner.close(); await viewer.close(); await guest.close(); }
});

test('real file validator rejects an image with invalid magic and preserves upload errors', async ({ page }) => {
  const show = await exhibition(page); await page.goto(`/exhibitions/${show.id}/editor`);
  await expect(connected(page)).toBeVisible(); await page.getByRole('button', { name: '＋ 작품 등록' }).click();
  await page.getByLabel('작품명', { exact: true }).fill('잘못된 파일');
  await page.getByLabel('작품 파일').setInputFiles({ name: 'invalid.png', mimeType: 'image/png', buffer: Buffer.from('not an image') });
  const complete = page.waitForResponse(r => r.url().endsWith('/complete'));
  await page.getByRole('button', { name: '업로드하고 등록' }).click();
  expect((await complete).status()).toBe(422);
  await expect(page.getByRole('dialog').getByRole('alert')).toContainText('ASSET_VERIFICATION_FAILED');
  expect((await (await page.request.get(`/api/layouts/${show.layoutId}/scene`)).json()).artworks).toEqual([]);
});

test('real API/DB: floorplan candidates are reviewed before geometry PUT', async ({ page }) => {
  const show = await exhibition(page);
  await page.goto(`/exhibitions/${show.id}/editor`);
  await expect(connected(page)).toBeVisible();
  await page.getByRole('button', { name: '벽·문 편집' }).click();
  await page.getByLabel('도면 이미지').setInputFiles(fixture('floorplan_orthogonal.png'));
  await expect(page.getByLabel('영역 폭 (px)')).toHaveValue('1200');
  const analyzed = page.waitForResponse(response => response.url().endsWith('/floorplans/analyze'));
  await page.getByRole('button', { name: '도면 분석', exact: true }).click();
  const response = await analyzed;
  expect(response.status()).toBe(200);
  const data = await response.json() as { wallCandidates: Array<{ p1: { xM: number; zM: number }; p2: { xM: number; zM: number } }> };
  expect(data.wallCandidates.length).toBeGreaterThan(0);
  const index = data.wallCandidates.findIndex(w => [w.p1, w.p2].every(p => p.xM > .2 && p.xM < 11.8 && p.zM > .2 && p.zM < 7.8));
  expect(index).toBeGreaterThanOrEqual(0);
  const reviewed = page.locator('.v3-floorplan-review fieldset');
  await expect(reviewed).toHaveCount(data.wallCandidates.length);
  for (let i = 0; i < data.wallCandidates.length; i++) if (i !== index) await reviewed.nth(i).getByRole('checkbox').uncheck();
  const candidate = reviewed.nth(index), wall = data.wallCandidates[index];
  const axis = wall.p1.xM === wall.p2.xM ? 'xM' : 'zM';
  const shifted = Number((wall.p1[axis] + .1).toFixed(2));
  await candidate.getByLabel(`p1 ${axis} (m)`).fill(String(shifted));
  await candidate.getByLabel(`p2 ${axis} (m)`).fill(String(shifted));
  await page.screenshot({ path: test.info().outputPath('floorplan-review.png'), fullPage: true });
  expect((await (await page.request.get(`/api/exhibitions/${show.id}/geometry`)).json()).walls).toHaveLength(4);
  await page.getByRole('button', { name: '선택한 후보를 편집 목록에 추가' }).click();
  await expect(page.getByRole('dialog').getByText('내부 벽 5')).toBeVisible();
  const saved = page.waitForResponse(response => response.url().endsWith('/geometry') && response.request().method() === 'PUT');
  await page.getByRole('button', { name: '공통 공간 저장' }).click();
  expect((await saved).status()).toBe(200);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  const geometry = await (await page.request.get(`/api/exhibitions/${show.id}/geometry`)).json();
  expect(geometry.walls).toHaveLength(5);
  expect(geometry.walls.find((w: { isBoundary: boolean }) => !w.isBoundary)).toMatchObject({ p1: { [axis]: shifted }, p2: { [axis]: shifted } });
});

test('real API/DB: A/B request stays queued until worker returns real results', async ({ page }) => {
  const show = await exhibition(page);
  const second = await write(page, `/api/exhibitions/${show.id}/layouts`, { name: 'B안', empty: true });
  expect(second.status()).toBe(201);
  await page.goto(`/exhibitions/${show.id}/simulation`);
  await expect(page.getByRole('heading', { name: 'A/B 시안 비교 실행' })).toBeVisible();
  await page.getByLabel('관람객 수').fill('2');
  await page.getByLabel('반복 횟수').fill('1');
  const requested = page.waitForResponse(response => response.url().endsWith('/simulations/compare') && response.request().method() === 'POST');
  await page.getByRole('button', { name: 'A/B 비교 시작' }).click();
  expect((await requested).status()).toBe(202);
  await expect(page.getByRole('status').filter({ hasText: '대기 중' })).toBeVisible();
  await expect(page.getByText('백엔드 시뮬레이션 worker가 실행되면 계산이 시작됩니다.')).toBeVisible();
  await expect(page.locator('.v3-result-card')).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole('status').filter({ hasText: '대기 중' })).toBeVisible();
});
