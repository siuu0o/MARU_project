import { test, expect, type Page } from '@playwright/test';

// ADR-0016 against the real API: a new exhibition starts with no final layout, the owner deletes a private one
// from 전시 상세 관리, it is gone from the server and the list, and an old link sends the user back to the list.
const connected = (page: Page) => page.getByRole('status').filter({ hasText: '실시간 연결됨' });

async function account(page: Page) {
  const email = `${crypto.randomUUID()}@example.com`, password = 'integration-password-123';
  expect((await page.request.post('/api/auth/register', { data: { email, password, name: '삭제 테스트 소유자' } })).status()).toBe(201);
  expect((await page.request.post('/api/auth/login', { data: { email, password } })).status()).toBe(200);
}

async function create(page: Page, title: string) {
  await page.goto('/mine');
  await page.getByRole('button', { name: '＋ 새 전시 만들기' }).click();
  await page.getByLabel('전시 이름').fill(title);
  await page.getByRole('button', { name: '전시 생성하고 편집하기' }).click();
  await expect(page).toHaveURL(/\/exhibitions\/[^/]+\/editor$/);
  await expect(connected(page)).toBeVisible();
  return decodeURIComponent(new URL(page.url()).pathname.split('/')[2]);
}

test('real API: the owner deletes a private exhibition for good after typing its name', async ({ page }) => {
  await account(page);
  const keep = await create(page, '남길 전시');
  const gone = await create(page, '지울 전시');
  const created = await (await page.request.get(`/api/exhibitions/${gone}`)).json();
  expect(created.finalLayoutId ?? null).toBeNull();

  await page.goto('/mine');
  await page.locator('article').filter({ hasText: '지울 전시' }).getByRole('button', { name: '전시 관리' }).click();
  const sheet = page.getByRole('dialog', { name: '전시 상세 관리' });
  await sheet.getByRole('region', { name: '전시 삭제' }).getByRole('button', { name: '전시 삭제' }).click();
  const dialog = page.getByRole('dialog', { name: '전시 삭제', exact: true });
  await dialog.getByLabel('삭제할 전시 이름').fill('지울 전시');
  await dialog.getByRole('button', { name: '영구 삭제' }).click();

  await expect(page).toHaveURL('/mine');
  await expect(page.getByRole('alert').filter({ hasText: '전시를 삭제했습니다.' })).toBeVisible();
  await expect(page.getByRole('heading', { name: '남길 전시' })).toBeVisible();
  await expect(page.getByRole('heading', { name: '지울 전시' })).toHaveCount(0);
  expect((await page.request.get(`/api/exhibitions/${gone}`)).status()).toBe(404);
  expect((await page.request.get(`/api/exhibitions/${keep}`)).status()).toBe(200);
  const mine = await (await page.request.get('/api/exhibitions?scope=mine')).json();
  expect(mine.items.map((item: { id: string }) => item.id)).toEqual([keep]);
  // The sidebar shortcuts no longer point at the deleted exhibition.
  await expect(page.locator(`a[href*="/exhibitions/${gone}/"]`)).toHaveCount(0);

  // An old link to it sends the user back to the list.
  await page.goto(`/exhibitions/${gone}/editor`);
  await expect(page).toHaveURL('/mine');
  await expect(page.getByRole('alert').filter({ hasText: '삭제되었거나 접근할 수 없는 전시입니다.' })).toBeVisible();
});
