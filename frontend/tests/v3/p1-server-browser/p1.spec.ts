import { test, expect, type Page } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import { readFile } from 'node:fs/promises';
import { r3fState } from '../browser/r3f-state';
import { visitorReady } from '../browser/visitor-ready';

async function write(page: Page, path: string, data: object, method = 'POST') {
  const csrf = (await (await page.request.get('/api/auth/csrf')).json()).csrfToken;
  return page.request.fetch(path, { method, data, headers: { 'X-CSRF-Token': csrf } });
}
async function seed(page: Page, sculpture = false) {
  const registered = await page.request.post('/api/auth/register', { data: { email: `p1-${crypto.randomUUID()}@example.com`, password: 'p1-real-password-123', name: 'P1 관리자' } });
  expect(registered.status()).toBe(201);
  const created = await write(page, '/api/exhibitions', { title: 'P1 실제 관람 전시', widthM: 12, depthM: 8 });
  expect(created.status()).toBe(201); const show = await created.json() as { id: string; layoutId: string };
  await page.goto(`/exhibitions/${show.id}/editor`);
  await expect(page.getByRole('status').filter({ hasText: '실시간 연결됨' })).toBeVisible();
  for (const kind of sculpture ? ['painting', 'sculpture'] : ['painting']) {
    await page.getByRole('button', { name: '＋ 작품 등록' }).click();
    await page.getByLabel('작품명', { exact: true }).fill(kind === 'painting' ? '관람 회화' : '관람 조각');
    await page.getByLabel('작품 종류').selectOption(kind);
    await page.getByLabel('작품 파일').setInputFiles(fileURLToPath(new URL(`../../../../fixtures/${kind === 'painting' ? 'artwork_sample.png' : 'sculpture_sample.glb'}`, import.meta.url)));
    await page.getByRole('button', { name: '업로드하고 등록' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await page.getByRole('button', { name: kind === 'painting' ? /관람 회화/ : /관람 조각/ }).click();
    await expect(page.getByLabel(kind === 'painting' ? '벽 시작에서 거리 (m)' : '가로 위치 x (m)', { exact: true })).toBeEnabled();
    await page.getByRole('button', { name: '배치 저장', exact: true }).click();
    await expect(page.getByRole('button', { name: '배치 저장', exact: true })).toHaveCount(0);
  }
  const copy = await write(page, `/api/layouts/${show.layoutId}/duplicate`, { name: 'B 독립 시안' }); expect(copy.status()).toBe(201);
  return { ...show, second: (await copy.json()).id as string };
}
async function publish(page: Page, show: { id: string; layoutId: string }) {
  let data = await (await page.request.get(`/api/exhibitions/${show.id}`)).json();
  const final = await write(page, `/api/exhibitions/${show.id}/final-layout`, { expectedVersion: data.version, layoutId: show.layoutId }, 'PUT');
  expect(final.status()).toBe(200); data = await final.json();
  expect((await write(page, `/api/exhibitions/${show.id}/visibility`, { expectedVersion: data.version, visibility: 'public' }, 'PATCH')).status()).toBe(200);
}
async function enter(page: Page, id: string) {
  await page.goto(`/public/exhibitions/${id}`);
  await page.getByRole('button', { name: '관람 동의 안내' }).click();
  await page.getByRole('checkbox').check();
  const started = page.waitForResponse(r => new URL(r.url()).pathname === '/api/visits/start');
  await page.getByRole('button', { name: '동의하고 3D 관람 시작' }).click();
  const response = await started; expect(response.status()).toBe(201);
  await visitorReady(page);
  return await response.json() as { sessionId: string; visitToken: string };
}
async function eye(page: Page): Promise<number[]> {
  return (await r3fState(page, '.v3-visitor-canvas canvas'))?.position ?? [];
}
async function renderMode(page: Page) {
  return (await r3fState(page, '.v3-visitor-canvas canvas'))?.frameloop;
}

test('AT16/17: refusal makes no visit; anonymous WASD, explicit views, finish and revoke use visitor bearer only', async ({ page, browser }) => {
  const show = await seed(page, true); await publish(page, show);
  const context = await browser.newContext(), guest = await context.newPage();
  const requests: Array<{ path: string; method: string; auth: string; csrf: string; body: any }> = [], errors: string[] = [];
  guest.on('pageerror', error => errors.push(error.message));
  guest.on('request', request => { const path = new URL(request.url()).pathname; if (path.startsWith('/api/')) requests.push({ path, method: request.method(), auth: request.headers().authorization ?? '', csrf: request.headers()['x-csrf-token'] ?? '', body: request.postDataJSON() }); });
  try {
    await guest.goto(`/public/exhibitions/${show.id}`);
    await guest.getByRole('button', { name: '관람 동의 안내' }).click();
    await expect(guest.getByRole('checkbox')).not.toBeChecked();
    await expect(guest.getByRole('button', { name: '동의하고 3D 관람 시작' })).toBeDisabled();
    await guest.getByRole('button', { name: '동의하지 않고 돌아가기' }).click();
    expect(requests.some(r => r.path.startsWith('/api/visits/'))).toBe(false);
    const visit = await enter(guest, show.id);
    await expect.poll(async () => (await eye(guest))[1]).toBe(1.65);
    await expect.poll(() => renderMode(guest)).toBe('demand');
    // Capture a stationary baseline before moving: the recorder samples once a second.
    await expect.poll(() => requests.flatMap(r => r.body?.events ?? []).filter(event => event.type === 'position').length).toBeGreaterThan(0);
    const before = await eye(guest);
    await guest.bringToFront();
    await guest.getByRole('button', { name: '마우스 시점 시작' }).click();
    await expect.poll(() => guest.evaluate(() => document.pointerLockElement?.tagName)).toBe('CANVAS');
    await expect.poll(() => renderMode(guest)).toBe('always');
    await guest.keyboard.press('Space');
    await expect.poll(async () => (await eye(guest))[1], { intervals: [20, 20, 50] }).toBeGreaterThan(1.7);
    await expect.poll(async () => (await eye(guest))[1]).toBe(1.65);
    await guest.keyboard.down('ControlLeft'); await expect.poll(async () => (await eye(guest))[1]).toBe(1.1);
    await guest.keyboard.up('ControlLeft'); await expect.poll(async () => (await eye(guest))[1]).toBe(1.65);
    await guest.keyboard.down('ShiftLeft'); await guest.keyboard.down('KeyW');
    await expect.poll(async () => { const p = await eye(guest); return Math.hypot(p[0] - before[0], p[2] - before[2]); }).toBeGreaterThan(.12);
    await expect.poll(() => new Set(requests.flatMap(r => r.body?.events ?? []).filter(event => event.type === 'position').map(event => `${event.xM}:${event.zM}`)).size).toBeGreaterThan(1);
    await guest.keyboard.up('KeyW'); await guest.keyboard.up('ShiftLeft'); await guest.keyboard.press('Escape');
    await expect.poll(() => renderMode(guest)).toBe('demand');
    await guest.getByRole('combobox', { name: '관람 작품 선택' }).selectOption({ label: '관람 회화' });
    await expect(guest.getByRole('dialog', { name: '작품 정보' })).toBeVisible();
    // The work itself is shown large in the dialog, and pressing it zooms in.
    const closeup = guest.getByRole('dialog', { name: '작품 정보' });
    await expect(closeup.getByRole('img', { name: '관람 회화' })).toBeVisible();
    await expect(closeup.getByRole('heading', { name: '관람 회화' })).toBeVisible();
    await closeup.getByRole('button', { name: '작품 더 크게 보기' }).click();
    await expect(closeup.getByRole('button', { name: '작품 전체 보기' })).toHaveAttribute('aria-pressed', 'true');
    await expect(closeup.getByLabel('확대 배율')).toHaveText('250%');
    await closeup.getByRole('button', { name: '축소', exact: true }).click();
    await expect(closeup.getByLabel('확대 배율')).toHaveText('167%');
    await closeup.getByRole('button', { name: '축소', exact: true }).click();
    await expect(closeup.getByLabel('확대 배율')).toHaveText('111%');
    await closeup.getByRole('button', { name: '축소', exact: true }).click();
    await expect(closeup.getByRole('button', { name: '작품 더 크게 보기' })).toBeVisible();
    await expect.poll(() => requests.flatMap(r => r.body?.events ?? []).filter(event => event.type === 'view_start').length).toBe(1);
    await guest.getByRole('button', { name: '작품 정보 닫기' }).click();
    await expect.poll(() => requests.flatMap(r => r.body?.events ?? []).filter(event => event.type === 'position').length).toBeGreaterThan(1);
    await guest.screenshot({ path: test.info().outputPath('anonymous-first-person.png') });
    const finish = guest.waitForResponse(r => new URL(r.url()).pathname.endsWith('/finish'));
    await guest.getByRole('button', { name: '관람 종료', exact: true }).click(); expect((await finish).status()).toBe(200);
    await expect(guest.locator('.v3-visit-screen')).toHaveCount(0);
    const events = requests.flatMap(r => r.body?.events ?? []);
    expect(events.some(event => event.type === 'view_end')).toBe(true);
    const positions = events.filter(event => event.type === 'position');
    expect(new Set(positions.map(event => `${event.xM}:${event.zM}`)).size).toBeGreaterThan(1);
    expect(requests.filter(r => r.path.includes('/visits/') && r.path !== '/api/visits/start').every(r => r.auth === `Bearer ${visit.visitToken}` && !r.csrf)).toBe(true);
    expect(requests.find(r => r.path === '/api/visits/start')).toMatchObject({ auth: '', csrf: '', body: { exhibitionId: show.id, consent: { accepted: true, version: 'v1' } } });
    expect(requests.some(r => /\/api\/(layouts|assets)\/|\/members$|\/api\/auth\/csrf/.test(r.path))).toBe(false);
    expect(await context.cookies()).toEqual([]);
    expect(await guest.evaluate(() => Object.values(localStorage).some(value => value.includes('visitToken')))).toBe(false);
    expect((await guest.request.get(`/api/visits/${visit.sessionId}/scene`, { headers: { Authorization: `Bearer ${visit.visitToken}` } })).status()).toBe(401);
    const revoke = guest.waitForResponse(r => new URL(r.url()).pathname.endsWith('/revoke'));
    await guest.getByRole('button', { name: '동의 철회·기록 삭제' }).click(); expect((await revoke).status()).toBe(200);
    expect((await guest.request.get(`/api/visits/${visit.sessionId}/scene`, { headers: { Authorization: `Bearer ${visit.visitToken}` } })).status()).toBe(404);
    expect(await guest.evaluate(id => sessionStorage.getItem(`maru:visit:${id}`), show.id)).toBeNull();
    const count = requests.filter(r => r.path.endsWith('/events')).length;
    await guest.clock.install(); await guest.clock.fastForward(3000);
    expect(requests.filter(r => r.path.endsWith('/events')).length).toBe(count);
    expect(errors).toEqual([]);
  } finally { await context.close(); }
});

test('AT17: refresh restores consent in this tab; active revoke deletes and stops collection', async ({ page, browser }) => {
  const show = await seed(page); await publish(page, show);
  const context = await browser.newContext(), guest = await context.newPage();
  try {
    const visit = await enter(guest, show.id);
    await guest.reload(); await expect(guest.locator('.v3-visitor-canvas canvas')).toBeVisible();
    await guest.getByRole('button', { name: '관람 종료', exact: true }).click();
    await expect(guest.locator('.v3-visit-screen')).toHaveCount(0);
    const secondVisit = await enter(guest, show.id);
    expect(secondVisit.sessionId).not.toBe(visit.sessionId);
    const withdrawn = guest.waitForResponse(r => new URL(r.url()).pathname.endsWith('/revoke'));
    await guest.getByRole('button', { name: '동의 철회·기록 삭제' }).click(); expect((await withdrawn).status()).toBe(200);
    await expect(guest.locator('.v3-visit-screen')).toHaveCount(0);
    expect((await guest.request.get(`/api/visits/${secondVisit.sessionId}/scene`, { headers: { Authorization: `Bearer ${secondVisit.visitToken}` } })).status()).toBe(404);
    await guest.getByRole('button', { name: '이전 방문 1 기록 삭제' }).click();
    await expect(guest.getByRole('button', { name: '이전 방문 1 기록 삭제' })).toHaveCount(0);
    expect((await guest.request.get(`/api/visits/${visit.sessionId}/scene`, { headers: { Authorization: `Bearer ${visit.visitToken}` } })).status()).toBe(404);
    await guest.reload(); await expect(guest.getByRole('button', { name: '관람 동의 안내' })).toBeVisible();
    await expect(guest.locator('.v3-visitor-canvas')).toHaveCount(0);
  } finally { await context.close(); }
});

test('a former public visit rechecks server visibility and never renders a private cached scene', async ({ page, browser }) => {
  const show = await seed(page); await publish(page, show);
  const context = await browser.newContext(), guest = await context.newPage();
  try {
    await enter(guest, show.id);
    await guest.goto('/');
    const data = await (await page.request.get(`/api/exhibitions/${show.id}`)).json();
    expect((await write(page, `/api/exhibitions/${show.id}/visibility`, { expectedVersion: data.version, visibility: 'private' }, 'PATCH')).status()).toBe(200);
    await guest.goto(`/public/exhibitions/${show.id}`);
    await expect(guest.getByRole('alert').filter({ hasText: 'NOT_FOUND' })).toBeVisible();
    await expect(guest.locator('.v3-visitor-canvas')).toHaveCount(0);
    const revoked = guest.waitForResponse(r => new URL(r.url()).pathname.endsWith('/revoke'));
    await guest.getByRole('button', { name: '동의 철회·기록 삭제' }).click(); expect((await revoked).status()).toBe(200);
    await expect(guest.locator('.v3-visit-screen')).toHaveCount(0);
  } finally { await context.close(); }
});

test('Day11-15: real worker 100×2×10 results, normalized observations, B CSV/JSON and final layout stays A', async ({ page, browser }) => {
  const show = await seed(page);
  await page.goto(`/exhibitions/${show.id}/editor?layout=${show.layoutId}`);
  const beforeRename = await (await page.request.get(`/api/layouts/${show.layoutId}/scene`)).json();
  await page.getByRole('button', { name: '시안 이름 변경', exact: true }).click();
  await page.getByRole('textbox', { name: '새 시안 이름' }).fill('분석 기준 A');
  await page.getByRole('button', { name: '이름 저장', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  const afterRename = await (await page.request.get(`/api/layouts/${show.layoutId}/scene`)).json();
  expect(afterRename.layout.name).toBe('분석 기준 A'); expect(afterRename.layout.version).toBe(beforeRename.layout.version);
  expect(afterRename.placements).toEqual(beforeRename.placements);
  const start = Date.now();
  await page.goto(`/exhibitions/${show.id}/simulation`);
  await page.getByRole('button', { name: 'A/B 비교 시작' }).click();
  await expect(page.locator('.v3-result-card')).toHaveCount(2, { timeout: 120000 });
  const durationSec = (Date.now() - start) / 1000, runId = new URL(page.url()).searchParams.get('run')!;
  await expect(page.locator('.v3-heatmap canvas')).toHaveCount(2);
  await expect(page.getByText('히트맵 결과 형식을 확인할 수 없습니다.')).toHaveCount(0);
  await page.locator('.v3-result-card').first().getByRole('checkbox', { name: '표본 경로 겹쳐 보기' }).check();
  await expect(page.getByText('첫 반복의 최대 3명 표본 경로입니다.', { exact: false })).toBeVisible();
  const result = await (await page.request.get(`/api/simulations/${runId}/results`)).json();
  const repeat = await write(page, '/api/simulations/compare', { exhibitionId: show.id, layoutIds: [show.layoutId, show.second], visitorCount: 100, repetitions: 10, minStaySec: 15, maxStaySec: 60, arrivalsPerHour: 60, seed: 42, cellSizeM: .5 });
  expect(repeat.status()).toBe(202); const repeatedId = (await repeat.json()).runId;
  await expect.poll(async () => (await (await page.request.get(`/api/simulations/${repeatedId}`)).json()).status, { timeout: 120000 }).toBe('completed');
  const repeated = await (await page.request.get(`/api/simulations/${repeatedId}/results`)).json();
  expect(repeated.layouts.map((layout: any) => layout.metrics)).toEqual(result.layouts.map((layout: any) => layout.metrics));
  await publish(page, show);
  const guestContext = await browser.newContext(), guest = await guestContext.newPage();
  const samples: any[] = [];
  guest.on('request', request => { if (new URL(request.url()).pathname.endsWith('/events')) samples.push(...request.postDataJSON().events); });
  await enter(guest, show.id);
  await guest.getByRole('combobox', { name: '관람 작품 선택' }).selectOption({ label: '관람 회화' });
  await expect.poll(() => samples.filter(event => event.type === 'position').length).toBeGreaterThan(1);
  await guest.getByRole('button', { name: '작품 정보 닫기' }).click();
  await guest.getByRole('button', { name: '관람 종료', exact: true }).click();
  await expect(guest.locator('.v3-visit-screen')).toHaveCount(0);
  await page.goto(`/exhibitions/${show.id}/analysis?run=${runId}`);
  await expect(page.getByRole('button', { name: '시안 이름 변경', exact: true })).toBeDisabled();
  await expect(page.getByRole('heading', { name: '실제 관람 기록과 비교' })).toBeVisible();   // opens itself once a session exists
  await page.getByRole('combobox', { name: '관측 비교 시안' }).selectOption(show.layoutId);
  await expect(page.locator('.v3-observed-verdict')).toContainText('실제 관람 1명');   // one session: shown as a hint, not a finding
  await expect(page.locator('.v3-observed-verdict h4')).toContainText('아직 참고용');
  await expect(page.getByText('서로 다른 모집단입니다.', { exact: false })).toBeVisible();
  await expect(page.locator('.v3-observations svg.v3-heatplan')).toHaveCount(2);   // real visits and prediction on the same floor plan
  const compared = await (await page.request.get(`/api/exhibitions/${show.id}/observations/compare?layoutId=${show.layoutId}&runId=${runId}`)).json();
  expect(compared.observed.artworkViewCount).toBe(1);
  expect(compared.observed.positionEventCount).toBeGreaterThan(1);
  expect(compared.observed.heatmapDwellSecPerVisitor.some((value: number) => value > 0)).toBe(true);
  await page.screenshot({ path: test.info().outputPath('worker-results-and-observations.png'), fullPage: true });
  await page.goto(`/exhibitions/${show.id}/export`);
  await page.getByRole('combobox', { name: '출력 시안' }).selectOption(show.second);
  const csvDownload = page.waitForEvent('download'); await page.getByRole('button', { name: 'CSV 다운로드' }).click();
  const csv = await csvDownload; expect(csv.suggestedFilename()).toContain('B');
  const csvData = await readFile((await csv.path())!, 'utf8'); expect(csvData).toContain(show.second);
  const jsonDownload = page.waitForEvent('download'); await page.getByRole('button', { name: 'JSON 다운로드' }).click();
  const jsonData = JSON.parse(await readFile((await (await jsonDownload).path())!, 'utf8'));
  expect(jsonData).toMatchObject({ layoutId: show.second, geometryVersion: 1 }); expect(jsonData.artworks).toHaveLength(1);
  expect((await (await page.request.get(`/api/exhibitions/${show.id}`)).json()).finalLayoutId).toBe(show.layoutId);
  await page.screenshot({ path: test.info().outputPath('selected-b-export.png'), fullPage: true });
  await guest.getByRole('button', { name: '동의 철회·기록 삭제' }).click();
  await expect(guest.getByRole('button', { name: '동의 철회·기록 삭제' })).toHaveCount(0);
  const deleted = await (await page.request.get(`/api/exhibitions/${show.id}/observations/compare?layoutId=${show.layoutId}&runId=${runId}`)).json();
  expect(deleted.sessionCount).toBe(0); expect(deleted.observed.positionEventCount).toBe(0);
  await guestContext.close();
  await test.info().attach('local-worker-measurement.json', { body: JSON.stringify({ visitorCount: 100, layouts: 2, repetitions: 10, seed: 42, durationSec, engineVersion: result.engineVersion, deterministicRepeat: true, environment: 'Windows local, not EC2' }), contentType: 'application/json' });
});

test('P2: editor management preserves draft, sidebar opens list, selected B prints PDF and lighting stays local', async ({ page }) => {
  const show = await seed(page, true);
  await page.goto(`/exhibitions/${show.id}/editor`);
  await page.getByRole('button', { name: /관람 회화/ }).click();
  await expect(page.getByLabel('벽 시작에서 거리 (m)')).toBeEnabled();
  await page.getByLabel('벽 시작에서 거리 (m)').fill('3.1');
  await page.getByRole('button', { name: '관리', exact: true }).click();
  const sheet = page.getByRole('dialog', { name: '전시 상세 관리', exact: true });
  await expect(sheet.getByRole('heading', { name: '전시 기본 정보' })).toBeVisible();
  await expect(sheet.getByRole('heading', { name: '참여자 및 권한 관리' })).toBeVisible();
  await expect(page).toHaveURL(`/exhibitions/${show.id}/editor`);
  await sheet.getByRole('button', { name: '닫기', exact: true }).click();
  await expect(page.getByLabel('벽 시작에서 거리 (m)')).toHaveValue('3.1');
  const sidebar = page.getByRole('navigation', { name: '전시 메뉴' });
  await sidebar.getByRole('link', { name: '◫ 전시 관리', exact: true }).click();
  await expect(page).toHaveURL('/mine');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: '내 전시 관리', exact: true })).toBeVisible();
  await page.goto(`/exhibitions/${show.id}/export?layout=${show.second}`);
  await page.getByRole('button', { name: '설치안 인쇄 / PDF 저장' }).click();
  const report = page.locator('.v3-print-report');
  await expect(report.getByRole('heading', { name: 'B 독립 시안 · 설치안' })).toBeVisible();
  await expect(report.locator('tbody tr')).toHaveCount(2);
  await expect(report).toContainText(show.second);
  await page.evaluate(() => { (window as any).printCalls = 0; window.print = () => { (window as any).printCalls++; }; });
  await page.getByRole('button', { name: '인쇄 / PDF로 저장', exact: true }).click();
  expect(await page.evaluate(() => (window as any).printCalls)).toBe(1);
  await page.emulateMedia({ media: 'print' });
  expect(await page.getByRole('dialog').evaluate(element => getComputedStyle(element, '::backdrop').backgroundColor)).toBe('rgba(0, 0, 0, 0)');
  await expect(report).toBeVisible();
  await expect(report.getByRole('heading', { name: 'B 독립 시안 · 설치안' })).toBeVisible();
  const pdf = await page.pdf({ path: test.info().outputPath('selected-b-print.pdf'), printBackground: true, preferCSSPageSize: true });
  expect(pdf.subarray(0, 4).toString()).toBe('%PDF'); expect(pdf.length).toBeGreaterThan(1000);
  await page.screenshot({ path: test.info().outputPath('selected-b-print.png'), fullPage: true });
  expect((await (await page.request.get(`/api/exhibitions/${show.id}`)).json()).finalLayoutId).toBe(show.layoutId);
  await page.emulateMedia({ media: 'screen' });
  await page.getByRole('dialog').getByRole('button', { name: '닫기', exact: true }).click();
  const writes: string[] = [];
  page.on('request', request => { if (request.method() !== 'GET' && request.url().includes('/api/')) writes.push(request.url()); });
  await page.goto(`/exhibitions/${show.id}/3d`);
  await page.locator('.v3-lighting summary').click();
  const light = page.getByRole('slider', { name: '주광 밝기', exact: true });
  await light.focus(); await light.press('End'); await expect(light).toHaveValue('5');
  const intensity = async () => (await r3fState(page, '.v3-three canvas'))?.directional[0];
  await expect.poll(intensity).toBe(5);
  await page.getByRole('button', { name: '기본 조명 복원' }).click();
  await expect.poll(intensity).toBe(2);
  expect(writes).toEqual([]);
});

test('P2: actual touch movement and look stop on cancellation and retain consented logging', async ({ page, browser }) => {
  const show = await seed(page); await publish(page, show);
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const guest = await context.newPage();
  try {
    await enter(guest, show.id);
    await guest.bringToFront();
    await expect.poll(() => guest.evaluate(() => document.visibilityState)).toBe('visible');
    await guest.getByRole('button', { name: '터치 조작 켜기' }).click();
    const forward = guest.getByRole('button', { name: '앞으로 이동', exact: true });
    await forward.scrollIntoViewIfNeeded(); const box = (await forward.boundingBox())!;
    const cdp = await context.newCDPSession(guest), before = await eye(guest);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: box.x + box.width / 2, y: box.y + box.height / 2, id: 1 }] });
    await expect(forward).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(() => renderMode(guest)).toBe('always');
    await expect.poll(async () => { const next = await eye(guest); return Math.hypot(next[0] - before[0], next[2] - before[2]); }).toBeGreaterThan(.1);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] });
    await expect.poll(() => renderMode(guest)).toBe('demand');
    const stopped = await eye(guest);
    await guest.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    expect(await eye(guest)).toEqual(stopped);
    const look = guest.getByRole('group', { name: '드래그로 시점 회전' }); await look.scrollIntoViewIfNeeded();
    const area = (await look.boundingBox())!, point = { x: area.x + 30, y: area.y + area.height / 2, id: 2 };
    const rotation = async () => (await r3fState(guest, '.v3-visitor-canvas canvas'))?.quaternion;
    const direction = await rotation();
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ ...point, x: point.x + 40, y: point.y + 15 }] });
    await expect.poll(rotation).not.toEqual(direction);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await expect.poll(() => renderMode(guest)).toBe('demand');
    await guest.getByRole('button', { name: '동의 철회·기록 삭제' }).click();
    await expect(guest.locator('.v3-visit-screen')).toHaveCount(0);
  } finally { await context.close(); }
});

test('P2: three real pair jobs produce consistent A/B/C results and shared map scale', async ({ page }) => {
  const show = await seed(page);
  const third = await write(page, `/api/layouts/${show.layoutId}/duplicate`, { name: 'C 세 번째 시안' }); expect(third.status()).toBe(201);
  await page.goto(`/exhibitions/${show.id}/simulation`);
  await page.getByLabel('관람객 수', { exact: true }).fill('3'); await page.getByLabel('반복 횟수', { exact: true }).fill('1');
  await page.getByLabel('최소 작품 관람 시간 (초)', { exact: true }).fill('.1'); await page.getByLabel('최대 작품 관람 시간 (초)', { exact: true }).fill('.2');
  await page.getByLabel('시간당 입장 수', { exact: true }).fill('10000');
  const panel = page.locator('.v3-three-comparison'); await panel.locator('summary').click();
  const button = panel.getByRole('button', { name: '세 시안 비교 실행' });
  await panel.getByRole('combobox', { name: '세 시안 비교 B', exact: true }).selectOption(show.layoutId); await expect(button).toBeDisabled();
  await panel.getByRole('combobox', { name: '세 시안 비교 B', exact: true }).selectOption(show.second);
  const requests: any[] = [];
  page.on('request', request => { if (request.method() === 'POST' && new URL(request.url()).pathname === '/api/simulations/compare') requests.push(request.postDataJSON()); });
  await button.click();
  await expect(panel.locator('.v3-result-card')).toHaveCount(3, { timeout: 120000 });
  await expect(panel.locator('canvas')).toHaveCount(3);
  expect(requests).toHaveLength(3);
  expect(requests.every(request => request.layoutIds.length === 2 && request.visitorCount === 3 && request.repetitions === 1 && request.seed === 42)).toBe(true);
  await expect(panel.getByRole('alert')).toHaveCount(0);
  await panel.locator('.v3-result-card').first().getByLabel('3D 표본 경로 보기').check();
  await expect(panel.locator('.v3-replay-canvas canvas')).toBeVisible();
  await panel.getByRole('button', { name: '경로 재생', exact: true }).click();
  await expect.poll(async () => Number((await panel.locator('output').innerText()).replace('%', ''))).toBeGreaterThan(0);
  await panel.getByRole('button', { name: '경로 일시정지', exact: true }).click();
  await expect(panel).toContainText('전체 군중·도착/체류 시간은 재현하지 않습니다.');
  await page.screenshot({ path: test.info().outputPath('three-way-real-worker.png'), fullPage: true });
});

test('catalog kebab: real rename preserves draft and placements; delete checks all layouts and clears selected draft', async ({ page }) => {
  const show = await seed(page, true);
  await page.goto(`/exhibitions/${show.id}/editor`);
  const original = await Promise.all([show.layoutId, show.second].map(async id => (await page.request.get(`/api/layouts/${id}/scene`)).json()));
  const art = original[0].artworks.find((art: { title: string }) => art.title === '관람 회화');
  await page.getByRole('button', { name: /관람 회화/ }).click();
  await expect(page.getByLabel('벽 시작에서 거리 (m)')).toBeEnabled();
  await page.getByLabel('벽 시작에서 거리 (m)').fill('3.33');
  const row = (title: string) => page.getByRole('group', { name: `${title} 카탈로그 항목`, exact: true });
  await row('관람 회화').getByRole('button', { name: '작품 더보기' }).click();
  await row('관람 회화').getByRole('button', { name: '작품 수정', exact: true }).click();
  await page.getByLabel('작품 제목', { exact: true }).fill('  수정한 회화  ');
  const pending = page.waitForResponse(response => response.request().method() === 'PATCH' && response.url().endsWith(`/artworks/${art.id}`));
  await page.getByRole('dialog', { name: '작품 수정', exact: true }).getByRole('button', { name: '저장', exact: true }).click();
  const response = await pending; expect(response.status()).toBe(200);
  expect(response.request().postDataJSON()).toEqual({ title: '수정한 회화' });
  expect(!!response.request().headers()['x-csrf-token']).toBe(true);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(row('수정한 회화')).toBeVisible();
  await expect(page.getByLabel('벽 시작에서 거리 (m)')).toHaveValue('3.33');
  for (const before of original) {
    const after = await (await page.request.get(`/api/layouts/${before.layout.id}/scene`)).json();
    expect(after.placements).toEqual(before.placements); expect(after.layout.version).toBe(before.layout.version);
    expect(after.artworks.find((item: { id: string }) => item.id === art.id).title).toBe('수정한 회화');
  }
  // Remove only A: B must still prevent catalog deletion.
  await page.getByRole('button', { name: '배치만 제거', exact: true }).click();
  await expect(page.getByLabel('벽 시작에서 거리 (m)')).toHaveCount(0);
  await row('수정한 회화').getByRole('button', { name: '작품 더보기' }).click();
  await row('수정한 회화').getByRole('button', { name: '작품 삭제', exact: true }).click();
  const rejected = page.waitForResponse(response => response.request().method() === 'DELETE' && response.url().endsWith(`/artworks/${art.id}`));
  await page.getByRole('button', { name: '작품 삭제 확인' }).click();
  const denial = await rejected; expect(denial.status()).toBe(409); expect((await denial.json()).error.code).toBe('ARTWORK_PLACED');
  await expect(page.getByRole('dialog').getByRole('alert')).toContainText('모든 시안');
  await page.getByRole('button', { name: '취소', exact: true }).click();
  await page.getByRole('button', { name: 'B 독립 시안', exact: true }).click();
  await page.getByRole('button', { name: /수정한 회화/ }).click();
  await expect(page.getByLabel('벽 시작에서 거리 (m)')).toBeEnabled();
  await page.getByRole('button', { name: '배치만 제거', exact: true }).click();
  await expect(page.getByLabel('벽 시작에서 거리 (m)')).toHaveCount(0);
  await page.getByRole('button', { name: /수정한 회화/ }).click();
  await expect(page.getByLabel('벽 시작에서 거리 (m)')).toBeEnabled();
  await row('수정한 회화').getByRole('button', { name: '작품 더보기' }).click();
  await row('수정한 회화').getByRole('button', { name: '작품 삭제', exact: true }).click();
  const removed = page.waitForResponse(response => response.request().method() === 'DELETE' && response.url().endsWith(`/artworks/${art.id}`));
  await page.getByRole('button', { name: '작품 삭제 확인' }).click(); expect((await removed).status()).toBe(204);
  await expect(row('수정한 회화')).toHaveCount(0);
  await expect(page.getByLabel('벽 시작에서 거리 (m)')).toHaveCount(0);
  await page.reload(); await expect(row('수정한 회화')).toHaveCount(0);
  for (const id of [show.layoutId, show.second]) {
    const scene = await (await page.request.get(`/api/layouts/${id}/scene`)).json();
    expect(scene.artworks.some((item: { id: string }) => item.id === art.id)).toBe(false);
    expect(scene.placements.some((item: { artworkId: string }) => item.artworkId === art.id)).toBe(false);
  }
  await publish(page, show); await page.reload();
  const readonly = row('관람 조각').getByRole('button', { name: '작품 더보기' });
  await expect(readonly).toHaveAttribute('aria-disabled', 'true');
  const csrf = (await (await page.request.get('/api/auth/csrf')).json()).csrfToken;
  expect((await page.request.patch(`/api/exhibitions/${show.id}/artworks/${original[0].artworks.find((item: { kind: string }) => item.kind === 'sculpture').id}`, { data: { title: '공개 수정 차단' }, headers: { 'X-CSRF-Token': csrf } })).status()).toBe(409);
});
