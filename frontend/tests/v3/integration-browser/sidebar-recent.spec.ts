import { test, expect, type Page } from '@playwright/test';

// The sidebar shortcuts (전시 편집 … 설치안 출력) always open the exhibition edited last: a newly created one,
// or the one just opened from 전시 관리 — never the one edited before it.
const connected = (page: Page) => page.getByRole('status').filter({ hasText: '실시간 연결됨' });
const TABS = [['전시 편집', 'editor'], ['3D 전시 편집', '3d'], ['시뮬레이션', 'simulation'], ['결과 분석', 'analysis'], ['설치안 출력', 'export']] as const;

async function account(page: Page) {
  const email = `${crypto.randomUUID()}@example.com`, password = 'integration-password-123';
  expect((await page.request.post('/api/auth/register', { data: { email, password, name: '사이드바 편집자' } })).status()).toBe(201);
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

async function shortcutsOpen(page: Page, id: string) {
  const sidebar = page.getByRole('navigation', { name: '전시 메뉴' }), mine = sidebar.getByRole('link', { name: '내 전시', exact: true });
  await expect(page.getByRole('button', { name: '로그아웃' })).toBeVisible();
  await expect(async () => { if (await mine.getAttribute('aria-expanded') !== 'true') await mine.click(); await expect(mine).toHaveAttribute('aria-expanded', 'true', { timeout: 1000 }); }).toPass();
  for (const [label, tab] of TABS) await expect(sidebar.getByRole('link', { name: label, exact: true })).toHaveAttribute('href', new RegExp(`^/exhibitions/${id}/${tab}(\\?|$)`));
  return sidebar;
}

test('real API: sidebar shortcuts follow the exhibition edited last, also right after creating one or switching from 전시 관리', async ({ page }) => {
  await account(page);
  const b = await create(page, 'B 전시');
  await shortcutsOpen(page, b);
  // A new exhibition: the shortcuts move to it at once, wherever they are clicked from.
  const a = await create(page, 'A 전시');
  let sidebar = await shortcutsOpen(page, a);
  await sidebar.getByRole('link', { name: '3D 전시 편집', exact: true }).click();
  await expect(page).toHaveURL(`/exhibitions/${a}/3d`);
  await sidebar.getByRole('link', { name: '시뮬레이션', exact: true }).click();
  await expect(page).toHaveURL(`/exhibitions/${a}/simulation`);
  await page.goto('/mine'); sidebar = await shortcutsOpen(page, a);

  // From 전시 관리 back to B: the shortcuts follow B, then A again.
  for (const [id, title] of [[b, 'B 전시'], [a, 'A 전시']] as const) {
    await page.goto('/mine');
    await page.locator('.v3-show-card').filter({ hasText: title }).getByRole('button', { name: '전시 관리' }).click();
    await page.getByRole('dialog', { name: '전시 상세 관리' }).getByRole('link', { name: '전시 편집', exact: true }).click();
    await expect(page).toHaveURL(`/exhibitions/${id}/editor`);
    sidebar = await shortcutsOpen(page, id);
    await sidebar.getByRole('link', { name: '결과 분석', exact: true }).click();
    await expect(page).toHaveURL(`/exhibitions/${id}/analysis`);
    await sidebar.getByRole('link', { name: '전시 관리', exact: true }).click();
    await expect(page).toHaveURL('/mine'); await shortcutsOpen(page, id);
    await page.reload(); await shortcutsOpen(page, id);
  }

  // Another tab, still on B, stores B as its last exhibition: this tab, working on A, keeps following A.
  const me = (await (await page.request.get('/api/auth/me')).json()) as { id: string };
  const otherTab = (id: string) => page.evaluate(([key, value]) => localStorage.setItem(key, value), [`maru:last-edited-exhibition:${me.id}`, id]);
  await page.goto(`/exhibitions/${a}/editor`); await expect(connected(page)).toBeVisible();
  await otherTab(b);
  sidebar = await shortcutsOpen(page, a);
  await sidebar.getByRole('link', { name: '시뮬레이션', exact: true }).click();
  await expect(page).toHaveURL(`/exhibitions/${a}/simulation`); await shortcutsOpen(page, a);
  await otherTab(b); await page.reload(); await shortcutsOpen(page, a);
  await sidebar.getByRole('link', { name: '설치안 출력', exact: true }).click();
  await expect(page).toHaveURL(`/exhibitions/${a}/export`); await shortcutsOpen(page, a);
  await otherTab(b);
  await sidebar.getByRole('link', { name: '전시 관리', exact: true }).click();
  await expect(page).toHaveURL('/mine'); await shortcutsOpen(page, a);
});
