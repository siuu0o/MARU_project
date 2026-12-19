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
const fullscreenClass = (page: Page) => page.evaluate(() => document.fullscreenElement?.className ?? '');

async function previewReady(page: Page) {
  const preview = page.getByRole('dialog', { name: '3D 전시 보기' });
  await expect(preview.getByRole('button', { name: '조작 꺼짐' })).toBeEnabled({ timeout: 20000 });
  await expect(preview.locator('.v3-immersive-loading')).toHaveCount(0);
  return preview;
}

test('management sheet 3D 전시 보기 opens straight into full screen with the loading screen, guide and no visit session', async ({ page }) => {
  const server = new FixtureServer(); await server.attach(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/exhibitions/ex-1/editor');
  await page.getByRole('button', { name: '관리', exact: true }).click();
  const sheet = page.getByRole('dialog', { name: '전시 상세 관리' });
  const button = sheet.getByRole('button', { name: '3D 전시 보기' });
  expect(await sheet.getByRole('link', { name: '전시 편집', exact: true }).evaluate(element => element.nextElementSibling?.textContent)).toBe('3D 전시 보기');
  await button.click();
  const preview = page.getByRole('dialog', { name: '3D 전시 보기' });
  // Loading screen first (title, kicker), browser full screen right away.
  await expect(preview.locator('.v3-immersive-loading h1')).toHaveText(server.scenes['lay-A'].exhibition.title);
  await expect.poll(() => fullscreenClass(page)).toContain('v3-immersive');
  await previewReady(page);
  expect(await preview.boundingBox()).toEqual({ x: 0, y: 0, width: 1280, height: 800 });
  await expect(preview.locator('[aria-label="전시 1인칭 미리보기 화면"] canvas')).toBeVisible();
  await expect(preview.locator('.v3-immersive-hud')).toContainText('A안');
  await expect(preview.locator('.v3-immersive-hud')).not.toContainText('저장하지 않은 조명');
  await expect.poll(() => previewAmbient(page), { timeout: 15000 }).toBeCloseTo(1.4 * .3, 5);
  const guide = preview.getByRole('complementary', { name: '조작 방법' });
  await expect(guide).toBeVisible();
  await page.screenshot({ path: test.info().outputPath('exhibition-preview.png') });
  // No visit session, consent or recording: only reads.
  const placed = new Set(server.scenes['lay-A'].placements.map(placement => server.scenes['lay-A'].artworks.find(art => art.id === placement.artworkId)!.assetId));
  const paths = server.requests.map(request => request.path);
  expect(paths).toContain('/api/layouts/lay-A/scene');
  for (const assetId of placed) expect(paths).toContain(`/api/assets/${assetId}/read-url`);
  expect(paths.filter(path => path.startsWith('/api/visits') || path.includes('/public/'))).toEqual([]);
  expect(server.requests.filter(request => request.method !== 'GET' && request.path !== '/api/auth/csrf')).toEqual([]);
  // Q releases only the mouse view: full screen and the preview stay.
  await expect(guide.getByText('조작 끄기')).toBeVisible();
  await expect(guide.locator('kbd', { hasText: /^Q$/ })).toBeVisible();
  await preview.getByRole('button', { name: '조작 꺼짐' }).click();
  await expect.poll(() => page.evaluate(() => !!document.pointerLockElement)).toBe(true);
  await expect(preview.locator('.v3-lock-hint')).toContainText('조작 끄기');
  // The button shows the state: 조작 켜짐 while the mouse view is on.
  await expect(preview.getByRole('button', { name: '조작 켜짐' })).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('KeyQ');
  await expect.poll(() => page.evaluate(() => !!document.pointerLockElement)).toBe(false);
  await expect(preview).toBeVisible();
  await expect.poll(() => fullscreenClass(page)).toContain('v3-immersive');
  // The guide goes away as soon as the viewer starts moving; there are no touch controls.
  await expect(guide).toBeVisible();
  await expect(preview.getByRole('button', { name: /터치 조작/ })).toHaveCount(0);
  await preview.getByRole('button', { name: '조작 꺼짐' }).click();
  await expect.poll(() => page.evaluate(() => !!document.pointerLockElement)).toBe(true);
  await expect(preview.locator('.v3-lock-hint')).toBeVisible();
  await page.keyboard.down('KeyW'); await expect(guide).toHaveCount(0); await page.keyboard.up('KeyW');
  await page.keyboard.press('KeyQ');
  await expect.poll(() => page.evaluate(() => !!document.pointerLockElement)).toBe(false);
  await expect(preview).toBeVisible();
  // Full screen can be left and entered again from the icon.
  await preview.getByRole('button', { name: '전체 화면 끝내기' }).click();
  await expect.poll(() => fullscreenClass(page)).toBe('');
  await expect(preview.getByRole('button', { name: '전체 화면', exact: true })).toHaveAttribute('aria-pressed', 'false');
  // Esc never closes the preview, even pressed again and again (browsers stop honouring a cancelled close after that).
  for (let press = 0; press < 3; press++) await page.keyboard.press('Escape');
  await expect(preview).toBeVisible();
  // 전시 보기 닫기 does, and the management sheet stays.
  await preview.getByRole('button', { name: '전시 보기 닫기' }).click();
  await expect(preview).toHaveCount(0);
  await expect(sheet).toBeVisible();
});

test('the 3D editor full-screen icon opens 3D 전시 보기 with unsaved lighting, and 전시 보기 닫기 returns to editing', async ({ page }) => {
  const server = new FixtureServer(); await server.attach(page);
  await page.goto('/exhibitions/ex-1/3d');
  await page.locator('summary', { hasText: '조명 설정' }).click();
  const ambient = page.getByLabel('주변광 밝기');
  await expect(ambient).toBeEnabled({ timeout: 20000 });
  await ambient.fill('2.5');
  await page.getByRole('button', { name: '전체 화면으로 3D 전시 보기' }).click();
  await expect.poll(() => fullscreenClass(page)).toContain('v3-immersive');
  const preview = await previewReady(page);
  await expect(preview.locator('.v3-immersive-hud')).toContainText('저장하지 않은 조명 적용 중');
  await expect.poll(() => previewAmbient(page), { timeout: 15000 }).toBeCloseTo(2.5 * .3, 5);
  expect(server.requests.filter(request => request.path.endsWith('/lighting') && request.method === 'PUT')).toEqual([]);
  await preview.getByRole('button', { name: '조작 방법 닫기' }).click();
  await expect(preview.getByRole('complementary', { name: '조작 방법' })).toHaveCount(0);
  await preview.getByRole('button', { name: '전시 보기 닫기' }).click();
  await expect(preview).toHaveCount(0);
  await expect.poll(() => fullscreenClass(page)).toBe('');
  await expect(page.getByLabel('주변광 밝기')).toHaveValue('2.5');
});

/** Camera orientation inside the preview's R3F scene. */
const previewCamera = (page: Page) => page.evaluate(async () => {
  const url = performance.getEntriesByType('resource').find(entry => entry.name.includes('/@react-three_fiber.js'))?.name;
  const { _roots } = await import(/* @vite-ignore */ url!);
  return (_roots.get(document.querySelector('.v3-preview canvas')).store.getState().camera.quaternion.toArray() as number[]).map(value => value.toFixed(5)).join(',');
});

test('an artwork opened from the mouse view frees the cursor, and closing it returns to the mouse view', async ({ page }) => {
  const server = new FixtureServer(); await server.attach(page);
  await page.goto('/exhibitions/ex-1/3d');
  await page.getByRole('button', { name: '전체 화면으로 3D 전시 보기' }).click();
  const preview = await previewReady(page);
  const pointerLocked = () => page.evaluate(() => !!document.pointerLockElement);
  await preview.getByRole('button', { name: '조작 꺼짐' }).click();
  await expect.poll(pointerLocked).toBe(true);
  await expect(preview.locator('.v3-lock-hint')).toBeVisible();
  // Open an artwork while the mouse view is on (selection goes through the same path as clicking the artwork).
  const title = server.scenes['lay-A'].artworks.find(art => server.scenes['lay-A'].placements.some(placement => placement.artworkId === art.id))!.title;
  await preview.getByRole('combobox', { name: '관람 작품 선택' }).selectOption({ label: title });
  const info = page.getByRole('dialog', { name: '작품 정보' });
  await expect(info).toBeVisible();
  await expect.poll(pointerLocked).toBe(false);
  await expect(preview.locator('.v3-lock-hint')).toHaveCount(0);
  // Closing the information goes straight back to the mouse view, without turning 조작 on again.
  await info.getByRole('button', { name: '닫기' }).first().click();
  await expect(info).toHaveCount(0);
  await expect.poll(pointerLocked).toBe(true);
  await expect(preview.locator('.v3-lock-hint')).toBeVisible();
  await expect(preview.getByRole('alert')).toHaveCount(0);
  // The same switch turns it off from the keyboard, and on again.
  await preview.getByRole('button', { name: '조작 켜짐' }).focus();
  await page.keyboard.press('Enter');
  await expect.poll(pointerLocked).toBe(false);
  await expect(preview.getByRole('button', { name: '조작 꺼짐' })).toHaveAttribute('aria-pressed', 'false');
  await preview.getByRole('button', { name: '조작 꺼짐' }).click();
  await expect.poll(pointerLocked).toBe(true);
  // Q leaves it for good: with a free cursor, moving the mouse must not turn the view.
  await page.keyboard.press('KeyQ');
  await expect.poll(pointerLocked).toBe(false);
  const before = await previewCamera(page);
  await page.mouse.move(300, 300); await page.mouse.move(700, 450, { steps: 8 });
  await page.waitForTimeout(300);
  expect(await previewCamera(page)).toBe(before);
});

/** Turns the preview camera to face the first artwork (a clickable group; walls are clickable meshes) and returns where it is on screen. */
const aimAtArtwork = (page: Page) => page.evaluate(async () => {
  const url = performance.getEntriesByType('resource').find(entry => entry.name.includes('/@react-three_fiber.js'))?.name;
  const { _roots } = await import(/* @vite-ignore */ url!);
  const canvas = document.querySelector('.v3-preview canvas') as HTMLCanvasElement;
  const state = _roots.get(canvas).store.getState();
  type Node = { type: string; __r3f?: { handlers?: { onClick?: unknown } }; getWorldPosition: (target: unknown) => { x: number; y: number; z: number; clone: () => { project: (camera: unknown) => { x: number; y: number } } } };
  let target: Node | undefined;
  state.scene.traverse((object: Node) => { if (!target && object.type === 'Group' && object.__r3f?.handlers?.onClick) target = object; });
  const point = target!.getWorldPosition(state.camera.position.clone());
  state.camera.lookAt(point.x, point.y, point.z); state.camera.updateMatrixWorld(); state.invalidate();
  const screen = point.clone().project(state.camera), box = canvas.getBoundingClientRect();
  return { x: box.left + (screen.x + 1) / 2 * box.width, y: box.top + (1 - screen.y) / 2 * box.height };
});

test('clicking an artwork in the scene opens it only while 조작 is on', async ({ page }) => {
  const server = new FixtureServer(); await server.attach(page);
  await page.goto('/exhibitions/ex-1/3d');
  await page.getByRole('button', { name: '전체 화면으로 3D 전시 보기' }).click();
  const preview = await previewReady(page);
  await preview.getByRole('button', { name: '조작 방법 닫기' }).click();
  const info = page.getByRole('dialog', { name: '작품 정보' });
  // 조작 꺼짐: a click right on the artwork does nothing.
  const spot = await aimAtArtwork(page);
  await page.mouse.click(spot.x, spot.y);
  await page.waitForTimeout(400);
  await expect(info).toHaveCount(0);
  // 조작 켜짐: the crosshair is on the artwork, so a click opens it.
  await preview.getByRole('button', { name: '조작 꺼짐' }).click();
  await expect.poll(() => page.evaluate(() => !!document.pointerLockElement)).toBe(true);
  // Click in place: moving the mouse first would turn the view off the artwork.
  await aimAtArtwork(page);
  await page.mouse.down(); await page.mouse.up();
  await expect(info).toBeVisible();
});
