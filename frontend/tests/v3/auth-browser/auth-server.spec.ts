import { test, expect, type Page } from '@playwright/test';

function track(page: Page) {
  const requests: Array<{ path: string; method: string; csrf: boolean }> = [];
  page.on('request', request => {
    const path = new URL(request.url()).pathname;
    if (path.startsWith('/api/')) requests.push({ path, method: request.method(), csrf: !!request.headers()['x-csrf-token'] });
  });
  return requests;
}

async function createExhibition(page: Page, title: string) {
  // Exhibition-specific links become available only after selecting an exhibition.
  const menu = page.getByRole('navigation', { name: '전시 메뉴' });
  await expect(menu.getByRole('link', { name: '◫ 전시 관리', exact: true })).toHaveCount(0);
  await menu.getByRole('link', { name: '▣ 내 전시', exact: true }).click();
  await expect(page).toHaveURL(/\/mine$/);
  await expect(page.getByRole('heading', { name: '내 전시 관리', exact: true })).toBeVisible();
  await page.getByRole('button', { name: '＋ 새 전시 만들기' }).click();
  await page.getByLabel('전시 이름', { exact: true }).fill(title);
  const created = page.waitForResponse(response => new URL(response.url()).pathname === '/api/exhibitions' && response.request().method() === 'POST');
  await page.getByRole('button', { name: '전시 생성하고 편집하기' }).click();
  expect((await created).status()).toBe(201);
  await expect(page).toHaveURL(/\/editor$/);
}

test('real B server: anonymous CSRF 401, signup/login without CSRF, first protected write and logout', async ({ page }) => {
  // No request routing or authentication dependency overrides in this suite.
  const denied = await page.request.get('/api/auth/csrf');
  expect(denied.status()).toBe(401);
  expect((await denied.json()).error.code).toBe('UNAUTHENTICATED');
  const requests = track(page), email = `signup-${crypto.randomUUID()}@example.com`;
  await page.goto('/');
  await page.getByRole('button', { name: '로그인', exact: true }).click();
  await page.getByRole('button', { name: '새 계정 만들기' }).click();
  await page.getByLabel('이메일', { exact: true }).fill(email);
  await page.getByLabel('표시 이름').fill('CSRF signup regression');
  await page.getByLabel('비밀번호').fill('correct-password-123');
  const registration = page.waitForResponse(response => new URL(response.url()).pathname === '/api/auth/register');
  await page.getByRole('button', { name: '가입하고 로그인' }).click(); expect((await registration).status()).toBe(201);
  await expect(page.getByRole('button', { name: '로그아웃' })).toBeVisible();
  expect(requests.filter(r => ['/api/auth/register', '/api/auth/login', '/api/auth/csrf'].includes(r.path))).toEqual([
    { path: '/api/auth/register', method: 'POST', csrf: false },
    { path: '/api/auth/login', method: 'POST', csrf: false },
  ]);
  await createExhibition(page, 'Real B signup CSRF regression');
  const writes = requests.filter(r => r.path === '/api/auth/csrf' || r.method === 'POST');
  expect(writes.slice(2)).toEqual([
    { path: '/api/auth/csrf', method: 'GET', csrf: false },
    { path: '/api/exhibitions', method: 'POST', csrf: true },
  ]);
  const logout = page.waitForResponse(response => new URL(response.url()).pathname === '/api/auth/logout');
  await page.getByRole('button', { name: '로그아웃' }).click(); expect((await logout).status()).toBe(200);
  await expect(page.getByRole('button', { name: '로그인', exact: true })).toBeVisible();
  expect(requests.find(r => r.path === '/api/auth/logout')).toMatchObject({ csrf: true });
  expect((await page.request.get('/api/auth/csrf')).status()).toBe(401);
});

test('real B server: direct login works and protected writes still reject missing/wrong CSRF', async ({ page }) => {
  const email = `login-${crypto.randomUUID()}@example.com`, password = 'correct-password-123';
  expect((await page.request.post('/api/auth/register', { data: { email, password, name: 'CSRF login regression' } })).status()).toBe(201);
  const csrfToken = (await (await page.request.get('/api/auth/csrf')).json()).csrfToken;
  expect((await page.request.post('/api/auth/logout', { headers: { 'X-CSRF-Token': csrfToken } })).status()).toBe(200);
  expect((await page.request.get('/api/auth/csrf')).status()).toBe(401);
  const requests = track(page);
  await page.goto('/'); await page.getByRole('button', { name: '로그인', exact: true }).click();
  await page.getByLabel('이메일', { exact: true }).fill(email); await page.getByLabel('비밀번호').fill(password);
  await page.getByRole('dialog').getByRole('button', { name: '로그인', exact: true }).click();
  await expect(page.getByRole('button', { name: '로그아웃' })).toBeVisible();
  expect(requests.filter(r => r.path === '/api/auth/login' || r.path === '/api/auth/csrf')).toEqual([
    { path: '/api/auth/login', method: 'POST', csrf: false },
  ]);
  const data = { title: 'Must not be created', widthM: 12, depthM: 8 };
  const missing = await page.request.post('/api/exhibitions', { data });
  const invalid = await page.request.post('/api/exhibitions', { data, headers: { 'X-CSRF-Token': 'wrong' } });
  expect(missing.status()).toBe(403); expect((await missing.json()).error.code).toBe('CSRF_INVALID');
  expect(invalid.status()).toBe(403); expect((await invalid.json()).error.code).toBe('CSRF_INVALID');
  await createExhibition(page, 'Real B login CSRF regression');
  expect(requests.filter(r => r.path === '/api/auth/csrf' || r.path === '/api/exhibitions' && r.method === 'POST')).toEqual([
    { path: '/api/auth/csrf', method: 'GET', csrf: false },
    { path: '/api/exhibitions', method: 'POST', csrf: true },
  ]);
});
