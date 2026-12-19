import { test, expect, type Page } from '@playwright/test';
import { FixtureServer } from './mock';

/** Ambient light intensity inside the preview's R3F scene (GalleryLighting uses 30% of the ambient setting). */
const previewAmbient = (page: Page) => page.evaluate(async () => {
  const url = performance.getEntriesByType('resource').find(entry => entry.name.includes('/@react-three_fiber.js'))?.name;
  if (!url) return null;
  const { _roots } = await import(/* @vite-ignore */ url);
  const state = _roots.get(document.querySelector('.v3-preview canvas'))?.store.getState();
  let value: number | null = null;
  state?.scene.traverse((object: { isAmbientLight?: boolean; intensity: number }) => { if (object.isAmbientLight) value = object.intensity; });
  return value;
});

async function openPreview(page: Page) {
  await page.getByRole('button', { name: '관리', exact: true }).click();
  const sheet = page.getByRole('dialog', { name: '전시 상세 관리' });
  await sheet.getByRole('button', { name: '3D 전시 보기' }).click();
  const preview = page.getByRole('dialog', { name: '3D 전시 보기' });
  await expect(preview.getByRole('button', { name: '마우스 시점 시작' })).toBeEnabled({ timeout: 20000 });
  return { sheet, preview };
}

test('management sheet opens a full-window visitor preview next to 전시 편집, without a visit session', async ({ page }) => {
  const server = new FixtureServer(); await server.attach(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/exhibitions/ex-1/editor');
  await page.getByRole('button', { name: '관리', exact: true }).click();
  const sheet = page.getByRole('dialog', { name: '전시 상세 관리' });
  expect(await sheet.getByRole('link', { name: '전시 편집', exact: true }).evaluate(element => element.nextElementSibling?.textContent)).toBe('3D 전시 보기');
  await page.keyboard.press('Escape');
  const { preview } = await openPreview(page);
  expect(await preview.boundingBox()).toEqual({ x: 0, y: 0, width: 1280, height: 800 });
  await expect(preview.locator('[aria-label="전시 1인칭 미리보기 화면"] canvas')).toBeVisible();
  await expect(preview).toContainText('이동 기록을 남기지 않습니다');
  await expect(preview).not.toContainText('저장하지 않은 조명');
  // Saved lighting (fixture default ambient 1.4) at the gallery's 30% share.
  await expect.poll(() => previewAmbient(page), { timeout: 15000 }).toBeCloseTo(1.4 * .3, 5);
  const placed = new Set(server.scenes['lay-A'].placements.map(placement => server.scenes['lay-A'].artworks.find(art => art.id === placement.artworkId)!.assetId));
  const paths = server.requests.map(request => request.path);
  expect(paths).toContain('/api/layouts/lay-A/scene');
  for (const assetId of placed) expect(paths).toContain(`/api/assets/${assetId}/read-url`);
  expect(paths.filter(path => path.startsWith('/api/visits') || path.includes('/public/'))).toEqual([]);
  expect(server.requests.filter(request => request.method !== 'GET' && request.path !== '/api/auth/csrf')).toEqual([]);
  await page.screenshot({ path: test.info().outputPath('exhibition-preview.png') });
  // Browser full screen on request, and back.
  const fullscreen = preview.getByRole('button', { name: '전체 화면' });
  await fullscreen.click();
  await expect.poll(() => page.evaluate(() => document.fullscreenElement?.className ?? '')).toContain('v3-preview-frame');
  await expect(preview.getByRole('button', { name: '전체 화면 끝내기' })).toHaveAttribute('aria-pressed', 'true');
  await preview.getByRole('button', { name: '전체 화면 끝내기' }).click();
  await expect.poll(() => page.evaluate(() => document.fullscreenElement)).toBeNull();
  // Escape closes only the preview; the management sheet stays.
  await page.keyboard.press('Escape');
  await expect(preview).toHaveCount(0);
  await expect(page.getByRole('dialog', { name: '전시 상세 관리' })).toBeVisible();
});

test('lighting adjusted in the 3D editor shows in the preview before it is saved', async ({ page }) => {
  const server = new FixtureServer(); await server.attach(page);
  await page.goto('/exhibitions/ex-1/3d');
  await page.locator('summary', { hasText: '조명 설정' }).click();
  const ambient = page.getByLabel('주변광 밝기');
  await expect(ambient).toBeEnabled({ timeout: 20000 });
  await ambient.fill('2.5');
  const { preview } = await openPreview(page);
  await expect(preview).toContainText('3D 편집에서 저장하지 않은 조명이 적용되어 있습니다.');
  await expect.poll(() => previewAmbient(page), { timeout: 15000 }).toBeCloseTo(2.5 * .3, 5);
  expect(server.requests.filter(request => request.path.endsWith('/lighting') && request.method === 'PUT')).toEqual([]);
  await preview.getByRole('button', { name: '닫기', exact: true }).click();
  await expect(preview).toHaveCount(0);
});
