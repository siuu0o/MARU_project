import { test, expect, type Page } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import { readFile } from 'node:fs/promises';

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
  await expect(page.locator('.v3-visitor-canvas canvas')).toBeVisible();
  return await response.json() as { sessionId: string; visitToken: string };
}
async function eye(page: Page): Promise<number[]> {
  return page.evaluate(async () => {
    const url = performance.getEntriesByType('resource').find(e => e.name.includes('/@react-three_fiber.js'))?.name;
    if (!url) return [];
    const { _roots } = await import(/* @vite-ignore */ url);
    return _roots.get(document.querySelector('.v3-visitor-canvas canvas'))?.store.getState().camera.position.toArray() ?? [];
  });
}
async function renderMode(page: Page) {
  return page.evaluate(async () => {
    const url = performance.getEntriesByType('resource').find(e => e.name.includes('/@react-three_fiber.js'))?.name;
    if (!url) return null;
    const { _roots } = await import(/* @vite-ignore */ url);
    return _roots.get(document.querySelector('.v3-visitor-canvas canvas'))?.store.getState().frameloop;
  });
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
    const before = await eye(guest);
    await guest.bringToFront();
    await guest.getByRole('button', { name: '마우스 시점 시작' }).click();
    await expect.poll(() => guest.evaluate(() => document.pointerLockElement?.tagName)).toBe('CANVAS');
    await expect.poll(() => renderMode(guest)).toBe('always');
    await guest.keyboard.down('KeyW');
    await expect.poll(async () => { const p = await eye(guest); return Math.hypot(p[0] - before[0], p[2] - before[2]); }).toBeGreaterThan(.12);
    await guest.keyboard.up('KeyW'); await guest.keyboard.press('Escape');
    await expect.poll(() => renderMode(guest)).toBe('demand');
    await guest.getByRole('combobox', { name: '관람 작품 선택' }).selectOption({ label: '관람 회화' });
    await expect(guest.getByRole('dialog', { name: '작품 정보' })).toBeVisible();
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
  await expect(page.getByRole('heading', { name: '온라인 관측과 예측 비교' })).toBeVisible();
  await page.getByRole('combobox', { name: '관측 비교 시안' }).selectOption(show.layoutId);
  await expect(page.getByText('관측 표본 1개 세션', { exact: false })).toBeVisible();
  await expect(page.getByText('서로 다른 모집단입니다.', { exact: false })).toBeVisible();
  await expect(page.locator('.v3-observations canvas')).toHaveCount(2);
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
