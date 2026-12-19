import { test, expect } from '@playwright/test';
import { exhibition, wallArtwork, write } from './helpers';
import type { Scene } from '../../../src/lib/api/generated/contract';

test('real boundary walls: east and south artworks remain inside in both 2D and 3D', async ({ page }) => {
  const show = await exhibition(page);
  await wallArtwork(page, show);
  const scene: Scene = await (await page.request.get(`/api/layouts/${show.layoutId}/scene`)).json();
  const east = scene.geometry.walls.find(wall => wall.id.endsWith('-east'))!;
  const south = scene.geometry.walls.find(wall => wall.id.endsWith('-south'))!;
  expect(east.frontSign).toBe(1); expect(south.frontSign).toBe(1);
  const created = await write(page, `/api/exhibitions/${show.id}/artworks`, { title: '남쪽 작품', kind: 'painting', assetId: scene.artworks[0].assetId });
  expect(created.status()).toBe(201);
  await page.reload();
  for (const [title, wall, offset] of [[scene.artworks[0].title, east, 4], ['남쪽 작품', south, 6]] as const) {
    await expect(page.getByRole('status').filter({ hasText: '실시간 연결됨' })).toBeVisible();
    await page.getByRole('group', { name: `${title} 카탈로그 항목`, exact: true }).getByRole('button').first().click();
    await page.getByRole('combobox', { name: '연결 벽', exact: true }).selectOption(wall.id);
    await page.getByLabel('벽 시작에서 거리 (m)', { exact: true }).fill(String(offset));
    await expect(page.getByRole('combobox', { name: '부착 면', exact: true })).toHaveValue('1');
    const response = page.waitForResponse(response => response.request().method() === 'PUT' && response.url().includes('/placements/'));
    await page.getByRole('button', { name: '배치 저장', exact: true }).click();
    expect((await response).status()).toBe(200);
    await expect(page.getByRole('button', { name: '배치 저장', exact: true })).toHaveCount(0);
  }
  const expected = [
    { title: scene.artworks[0].title, x: 12 - east.thicknessM / 2 - .012, z: 4, nx: -1, nz: 0 },
    { title: '남쪽 작품', x: 6, z: 8 - south.thicknessM / 2 - .012, nx: 0, nz: -1 },
  ];
  for (const artwork of expected) {
    await expect.poll(() => page.evaluate(title => {
      for (const stage of (window as any).Konva.stages) {
        if (!stage.container().closest('.v3-plan')) continue;
        const text = stage.find('Text').find((node: any) => node.text() === title);
        if (text) return { x: text.getParent().x(), z: text.getParent().y() };
      }
      return null;
    }, artwork.title)).toEqual({ x: expect.closeTo(artwork.x, 8), z: expect.closeTo(artwork.z, 8) });
  }
  await page.screenshot({ path: test.info().outputPath('east-south-2d.png'), fullPage: true });
  await page.getByRole('link', { name: '3D 편집', exact: true }).click();
  await expect.poll(() => page.evaluate(async () => {
    const urls = performance.getEntriesByType('resource').filter(entry => entry.name.includes('/@react-three_fiber.js')).map(entry => entry.name).reverse();
    for (const url of urls) {
      const { _roots } = await import(/* @vite-ignore */ url);
      const state = _roots.get(document.querySelector('.v3-three canvas'))?.store.getState();
      if (!state) continue;
      const items: Array<{ x: number; z: number; nx: number; nz: number }> = [];
      state.scene.traverse((mesh: any) => {
        if (mesh.geometry?.type !== 'BoxGeometry' || !mesh.material?.map) return;
        const e = mesh.matrixWorld.elements;
        items.push({ x: e[12], z: e[14], nx: Math.round(e[8]) || 0, nz: Math.round(e[10]) || 0 });
      });
      return items.sort((a, b) => a.x - b.x);
    }
    return null;
  })).toEqual([...expected].sort((a, b) => a.x - b.x).map(({ x, z, nx, nz }) => ({ x: expect.closeTo(x, 8), z: expect.closeTo(z, 8), nx, nz })));
  await page.screenshot({ path: test.info().outputPath('east-south-3d.png'), fullPage: true });
  const saved: Scene = await (await page.request.get(`/api/layouts/${show.layoutId}/scene`)).json();
  expect(saved.placements).toHaveLength(2);
  expect(saved.placements.every(placement => placement.mode === 'wall' && placement.side === 1)).toBe(true);
});
