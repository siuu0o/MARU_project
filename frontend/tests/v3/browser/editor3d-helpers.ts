import { expect, type Page } from '@playwright/test';
import { PerspectiveCamera, Vector3 } from 'three';

export async function selectPlacementDraft(page: Page, artwork: RegExp, coordinate: string, initial: number) {
  const catalog = page.getByRole('button', { name: artwork });
  await catalog.click();
  // click() waits for the DOM event, not the async WS acquire() callback.
  // These user-visible states are committed only after lock.granted + draft creation.
  await expect(catalog).toHaveClass(/\bselected\b/);
  await expect(catalog).toBeEnabled();
  await expect(page.getByLabel(coordinate)).toBeEnabled();
  await expect(page.getByLabel(coordinate)).toHaveValue(String(initial));
}

export async function clickFixtureWorld(page: Page, x: number, y: number, z: number) {
  const bounds = await page.locator('.v3-three canvas').boundingBox();
  if (!bounds) throw new Error('3D canvas missing');
  // Project the fixture's 12m × 8m initial camera into CSS-pixel coordinates.
  const camera = new PerspectiveCamera(48, bounds.width / bounds.height, .1, 1000);
  camera.position.set(9.6, 12, 13.6); camera.lookAt(6, 0, 4);
  camera.updateMatrixWorld(); camera.updateProjectionMatrix();
  const point = new Vector3(x, y, z).project(camera);
  await page.mouse.click(bounds.x + (point.x + 1) / 2 * bounds.width, bounds.y + (1 - point.y) / 2 * bounds.height);
}
