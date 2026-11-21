/* Real browser + HTTP smoke test. No route mocks, placement or WebSocket tests. */
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');
const { randomUUID } = require('node:crypto');
const frontendRequire = createRequire(path.join(process.env.MARU_SMOKE_ROOT, 'frontend/package.json'));
const { chromium, expect } = frontendRequire('@playwright/test');

const baseURL = process.env.MARU_SMOKE_BASE_URL;
const output = process.env.MARU_SMOKE_ARTIFACTS;
const unique = randomUUID().slice(0, 8);
const email = `maru-smoke-${unique}@example.com`;
const password = `Local-smoke-only-${unique}-password`;
const ownerName = `SmokeOwner-${unique}`;
const initialTitle = `MARU 실제 서버 ${unique}`;
const savedTitle = `${initialTitle} 저장됨`;
const description = '실제 FastAPI와 SQLite에 저장한 전시 설명';
const layoutName = `B 실서버 ${unique}`;
const result = { status: 'RUNNING', baseURL, steps: [], requests: [], pageErrors: [], websockets: [] };
const pendingResponses = [];
let browser;
let page;
let currentStep;

async function step(name, action) {
  currentStep = name;
  await action();
  result.steps.push({ name, status: 'PASS' });
  console.log(`PASS: ${name}`);
}

async function api(context, method, endpoint, options = {}) {
  const response = await context.request.fetch(`${baseURL}${endpoint}`, { method, ...options });
  result.requests.push({ source: 'browser-session-http', method, path: endpoint, status: response.status() });
  return response;
}

(async () => {
  browser = await chromium.launch({ channel: process.env.MARU_SMOKE_BROWSER || 'chrome', headless: true });
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  page = await context.newPage();
  page.on('pageerror', error => result.pageErrors.push(error.message));
  page.on('websocket', socket => {
    const pathname = new URL(socket.url()).pathname;
    if (pathname.startsWith('/ws/')) result.websockets.push(pathname);
    else result.developmentHmrConnections = (result.developmentHmrConnections || 0) + 1;
  });
  page.on('response', response => {
    const url = new URL(response.url());
    if (!url.pathname.startsWith('/api/')) return;
    pendingResponses.push((async () => {
      const request = response.request();
      const headers = await request.allHeaders();
      result.requests.push({ source: 'react-browser', method: request.method(),
        path: url.pathname + url.search, status: response.status(),
        hasCsrfHeader: Boolean(headers['x-csrf-token']), hasSessionCookie: Boolean(headers.cookie) });
    })());
  });

  await step('실제 React에서 회원가입 및 로그인 스모크', async () => {
    await page.goto(baseURL);
    await expect(page.getByRole('heading', { name: '함께 만들고, 함께 감상하는 전시' })).toBeVisible();
    await page.locator('header').getByRole('button', { name: '로그인', exact: true }).click();
    await page.getByRole('button', { name: '새 계정 만들기' }).click();
    await page.getByLabel('이메일', { exact: true }).fill(email);
    await page.getByLabel('표시 이름').fill(ownerName);
    await page.getByLabel('비밀번호', { exact: true }).fill(password);
    const registration = page.waitForResponse(r => new URL(r.url()).pathname === '/api/auth/register' && r.request().method() === 'POST');
    const login = page.waitForResponse(r => new URL(r.url()).pathname === '/api/auth/login' && r.request().method() === 'POST');
    await page.getByRole('button', { name: '가입하고 로그인' }).click();
    expect((await registration).status()).toBe(201);
    expect((await login).status()).toBe(200);
    await expect(page.locator('header').getByText(ownerName, { exact: true })).toBeVisible();
    expect((await api(context, 'GET', '/api/auth/me')).status()).toBe(200);
  });

  await step('세션 쿠키와 실제 전시 생성·조회 HTTP', async () => {
    const session = (await context.cookies()).find(c => c.name === 'maru_session');
    expect(session).toBeTruthy();
    expect(session.httpOnly).toBe(true);
    expect(session.sameSite).toBe('Lax');
    expect(await page.evaluate(() => document.cookie.includes('maru_session='))).toBe(false);
    result.cookie = { name: session.name, httpOnly: session.httpOnly, sameSite: session.sameSite, secure: session.secure };
    const csrfResponse = await api(context, 'GET', '/api/auth/csrf');
    expect(csrfResponse.status()).toBe(200);
    const csrf = (await csrfResponse.json()).csrfToken;
    const created = await api(context, 'POST', '/api/exhibitions', {
      headers: { Origin: baseURL, 'X-CSRF-Token': csrf },
      data: { title: initialTitle, description: '', widthM: 14, depthM: 9 },
    });
    expect(created.status()).toBe(201);
    const body = await created.json();
    result.exhibitionId = body.id;
    result.initialLayoutId = body.layoutId;
    const detail = await api(context, 'GET', `/api/exhibitions/${body.id}`);
    expect(detail.status()).toBe(200);
    expect(await detail.json()).toMatchObject({ id: body.id, title: initialTitle, widthM: 14, depthM: 9, version: 1 });
    const layouts = await api(context, 'GET', `/api/exhibitions/${body.id}/layouts`);
    expect((await layouts.json()).items).toHaveLength(1);
  });

  const management = `${baseURL}/exhibitions/${result.exhibitionId}/manage`;
  await step('실제 React 관리 화면에서 전시 조회 및 빈 시안 생성', async () => {
    await page.goto(management);
    await expect(page.getByRole('heading', { name: initialTitle, exact: true })).toBeVisible();
    await page.getByRole('button', { name: '＋ 빈 시안', exact: true }).click();
    await page.getByLabel('시안 이름', { exact: true }).fill(layoutName);
    const created = page.waitForResponse(r => new URL(r.url()).pathname === `/api/exhibitions/${result.exhibitionId}/layouts` && r.request().method() === 'POST');
    await page.getByRole('button', { name: '만들기', exact: true }).click();
    const response = await created;
    expect(response.status()).toBe(201);
    result.newLayoutId = (await response.json()).id;
    await expect(page.getByRole('group', { name: '배치 시안' }).getByRole('button', { name: layoutName, exact: true })).toBeVisible();
  });

  await step('React에서 기본 정보 저장 후 실제 서버 재조회', async () => {
    await page.getByLabel('전시 이름', { exact: true }).fill(savedTitle);
    await page.getByLabel('전시 소개', { exact: true }).fill(description);
    const saved = page.waitForResponse(r => new URL(r.url()).pathname === `/api/exhibitions/${result.exhibitionId}` && r.request().method() === 'PATCH');
    await page.getByRole('button', { name: '기본 정보 저장', exact: true }).click();
    expect((await saved).status()).toBe(200);
    await expect(page.getByRole('heading', { name: savedTitle, exact: true })).toBeVisible();
    const detail = await api(context, 'GET', `/api/exhibitions/${result.exhibitionId}`);
    expect(await detail.json()).toMatchObject({ title: savedTitle, description, version: 2 });
  });

  await step('페이지 새로고침·목록 재진입 후 전시/시안 유지', async () => {
    await page.reload();
    await expect(page.getByRole('heading', { name: savedTitle, exact: true })).toBeVisible();
    result.descriptionLabelAfterReload = await page.locator('textarea[name="description"]').evaluate(element =>
      Array.from(element.labels || [], label => label.textContent));
    // A textarea's default text can be included in its wrapping label's text.
    await expect(page.getByLabel(/^전시 소개/)).toHaveValue(description);
    await expect(page.getByRole('group', { name: '배치 시안' }).getByRole('button', { name: layoutName, exact: true })).toBeVisible();
    await page.goto(`${baseURL}/mine`);
    await expect(page.getByRole('heading', { name: savedTitle, exact: true })).toBeVisible();
    await page.locator(`a[href="/exhibitions/${result.exhibitionId}/manage"]`).click();
    await expect(page.getByRole('heading', { name: savedTitle, exact: true })).toBeVisible();
  });

  await step('잘못된/누락 CSRF와 비로그인 접근 거부·DB 불변', async () => {
    for (const headers of [{ Origin: baseURL }, { Origin: baseURL, 'X-CSRF-Token': 'invalid-smoke-token' }]) {
      const denied = await api(context, 'POST', `/api/exhibitions/${result.exhibitionId}/layouts`, { headers, data: { name: '저장되면 안 되는 시안', empty: true } });
      expect(denied.status()).toBe(403);
      expect((await denied.json()).error.code).toBe('CSRF_INVALID');
    }
    const anonymous = await browser.newContext();
    try {
      expect((await api(anonymous, 'GET', `/api/exhibitions/${result.exhibitionId}`)).status()).toBe(404);
      expect((await api(anonymous, 'GET', '/api/exhibitions?scope=mine')).status()).toBe(401);
      expect((await api(anonymous, 'POST', `/api/exhibitions/${result.exhibitionId}/layouts`, { data: { name: '비회원 시안', empty: true } })).status()).toBe(401);
    } finally { await anonymous.close(); }
    const layouts = await api(context, 'GET', `/api/exhibitions/${result.exhibitionId}/layouts`);
    expect((await layouts.json()).items).toHaveLength(2);
    await page.reload();
    await expect(page.getByRole('heading', { name: savedTitle, exact: true })).toBeVisible();
  });

  await Promise.all(pendingResponses);
  expect(result.pageErrors).toEqual([]);
  expect(result.websockets).toEqual([]);
  expect(result.requests.some(r => /\/placements|\/scene|\/assets|\/geometry/.test(r.path))).toBe(false);
  result.expectedDatabase = { title: savedTitle, description, widthM: 14, depthM: 9, version: 2, layoutName };
  await page.screenshot({ path: path.join(output, 'management-after-refresh.png'), fullPage: true });
  result.status = 'PASS';
})().catch(async error => {
  result.status = 'FAIL';
  result.failure = { step: currentStep, url: page?.url(), message: error.stack || String(error) };
  console.error(result.failure.message);
  if (page) await page.screenshot({ path: path.join(output, 'failure.png'), fullPage: true }).catch(() => {});
  process.exitCode = 1;
}).finally(async () => {
  await Promise.allSettled(pendingResponses);
  if (browser) await browser.close();
  fs.writeFileSync(path.join(output, 'browser-result.json'), JSON.stringify(result, null, 2) + '\n');
});
