import { test, expect } from '@playwright/test';

// Read-only smoke. Two physical devices, authentication, S3 and WSS require the
// joint Day 10 acceptance procedure in TEAM_A_DAY10.md.
test('deployed HTTPS: API health, public list and pre-consent introduction', async ({ page, request }) => {
  const health = await request.get('/api/healthz');
  expect(health.status()).toBe(200); expect((await health.json()).status).toBe('ok');
  const list = await request.get('/api/exhibitions?scope=public');
  expect(list.status()).toBe(200);
  const items = (await list.json()).items;
  expect(Array.isArray(items)).toBe(true);
  const forbidden: string[] = [];
  page.on('request', r => {
    const path = new URL(r.url()).pathname;
    if (path.startsWith('/ws/') || path.startsWith('/api/visits') || path.includes('/scene')) forbidden.push(path);
  });
  await page.goto('/');
  await expect(page.getByRole('heading', { name: '지금 관람할 수 있는 전시' })).toBeVisible();
  if (items.length) {
    await page.goto(`/public/exhibitions/${encodeURIComponent(items[0].id)}`);
    await expect(page.getByRole('heading', { name: items[0].title, exact: true })).toBeVisible();
    await page.getByRole('button', { name: '관람 동의 안내' }).click();
    await expect(page.getByRole('checkbox')).not.toBeChecked();
    await expect(page.getByRole('button', { name: '3D 관람 준비 중', exact: true })).toBeDisabled();
  } else {
    test.info().annotations.push({ type: 'coverage', description: '공개 전시가 없어 소개 화면 검증은 미실행' });
    await expect(page.getByText('공개된 전시가 없습니다.')).toBeVisible();
  }
  expect(forbidden).toEqual([]);
  await page.screenshot({ path: test.info().outputPath('deployed-public.png'), fullPage: true });
});
