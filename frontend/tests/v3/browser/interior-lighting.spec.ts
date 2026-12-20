import { test, expect, type Page } from '@playwright/test';
import { FixtureServer } from './mock';

const lightsIn = (page: Page, selector: string) => page.evaluate(async selector => {
  const url = performance.getEntriesByType('resource').find(entry => entry.name.includes('/@react-three_fiber.js'))?.name;
  if (!url) return null;
  const { _roots } = await import(/* @vite-ignore */ url);
  const state = _roots.get(document.querySelector(selector))?.store.getState();
  if (!state) return null;
  const result = { shadowCastingLights: 0, fill: [] as Array<{ color: string; intensity: number; position: number[] }>, spots: 0 };
  state.scene.traverse((object: { isLight?: boolean; isDirectionalLight?: boolean; isSpotLight?: boolean; castShadow?: boolean; intensity: number; color: { getHexString: () => string }; position: { toArray: () => number[] } }) => {
    if (object.isLight && object.castShadow) result.shadowCastingLights++;
    if (object.isDirectionalLight) result.fill.push({ color: object.color.getHexString(), intensity: object.intensity, position: object.position.toArray() });
    if (object.isSpotLight && object.intensity > 0) result.spots++;
  });
  return result;
}, selector);

const detachedFloorStrips = (page: Page) => page.evaluate(async () => {
  const url = performance.getEntriesByType('resource').find(entry => entry.name.includes('/@react-three_fiber.js'))?.name;
  if (!url) return null;
  const { _roots } = await import(/* @vite-ignore */ url);
  const state = _roots.get(document.querySelector('.v3-preview canvas'))?.store.getState();
  if (!state) return null;
  let count = 0;
  state.scene.traverse((object: { type: string; position: { y: number }; geometry?: { parameters?: { height?: number } } }) => {
    if (object.type === 'Mesh' && Math.abs(object.position.y - .004) < .0001 && object.geometry?.parameters?.height === .5) count++;
  });
  return count;
});

for (const offset of [20, -20]) {
  test(`outside fill light at ${offset}m preserves illumination without exterior shadows in editor and visitor`, async ({ page }) => {
    const server = new FixtureServer(), scene = server.scenes['lay-A'];
    scene.lighting = { ambientIntensity: 1.4, directional: { color: '#adc2d7', intensity: 2.3, xM: offset, yM: 12, zM: offset }, spot: { color: '#ffe8c9', intensity: 1 } };
    await server.attach(page);
    await page.goto('/exhibitions/ex-1/3d');
    const expected = { shadowCastingLights: 0, fill: [{ color: 'adc2d7', intensity: 2.3, position: [scene.geometry.widthM / 2 + offset, 12, scene.geometry.depthM / 2 + offset] }], spots: Math.min(scene.placements.length, 12) };
    expect(expected.spots).toBeGreaterThan(0);
    await expect.poll(() => lightsIn(page, '.v3-three canvas'), { timeout: 30000 }).toEqual(expected);
    await page.screenshot({ path: test.info().outputPath('editor-no-exterior-shadows.png') });
    await page.getByRole('button', { name: '전체 화면으로 3D 전시 보기', exact: true }).click();
    const preview = page.getByRole('dialog', { name: '3D 전시 보기', exact: true });
    await expect(preview.locator('.v3-immersive-loading')).toHaveCount(0, { timeout: 30000 });
    await expect.poll(() => lightsIn(page, '.v3-preview canvas'), { timeout: 30000 }).toEqual(expected);
    await expect.poll(() => detachedFloorStrips(page), { timeout: 30000 }).toBe(0);
    await preview.getByRole('button', { name: '조작 방법 닫기' }).click();
    await page.screenshot({ path: test.info().outputPath('visitor-no-exterior-shadows.png') });
    expect(server.requests.filter(request => request.method !== 'GET' && request.path !== '/api/auth/csrf')).toEqual([]);
  });
}
