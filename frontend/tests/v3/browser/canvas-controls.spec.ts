import { test, expect, type Page } from '@playwright/test';
import { FixtureServer } from './mock';
import { fixtureScreenPoint } from './editor3d-helpers';

async function camera(page: Page) {
  return page.evaluate(async () => {
    const url = performance.getEntriesByType('resource').find(entry => entry.name.includes('/@react-three_fiber.js'))?.name;
    if (!url) return { position: [], enabled: null };
    const { _roots } = await import(/* @vite-ignore */ url!);
    const state = _roots.get(document.querySelector('.v3-three canvas'))?.store.getState();
    if (!state?.controls) return { position: [], enabled: null };
    return { position: state.camera.position.toArray(), enabled: state.controls.enabled };
  });
}

test('2D panels match heights and the initial floor is centered at different widths', async ({ page }) => {
  const server = new FixtureServer(); await server.attach(page);
  await page.goto('/exhibitions/ex-1/editor');
  await expect(page.locator('.v3-plan canvas')).toBeVisible();
  const measure = () => page.evaluate(() => {
    const panels = [...document.querySelectorAll('.v3-workspace > .panel')].map(el => el.getBoundingClientRect().height);
    const stage = (window as any).Konva.stages.find((s: any) => s.container().closest('.v3-plan'));
    const floor = stage.getLayers()[0].getChildren()[0].getChildren()[0].getClientRect();
    return { panels, x: Math.abs(floor.x + floor.width / 2 - stage.width() / 2), y: Math.abs(floor.y + floor.height / 2 - stage.height() / 2) };
  });
  for (const width of [1440, 1600]) {
    await page.setViewportSize({ width, height: 1000 });
    await expect.poll(async () => { const m = await measure(); return Math.max(...m.panels) - Math.min(...m.panels); }).toBeLessThan(2);
    await expect.poll(async () => (await measure()).x).toBeLessThan(1);
    await expect.poll(async () => (await measure()).y).toBeLessThan(1);
  }
});

test('3D catalogue freezes camera, mouse drags translate and rotate drafts, room click restores orbit', async ({ page }) => {
  const server = new FixtureServer(); await server.attach(page);
  await page.goto('/exhibitions/ex-1/3d');
  await expect(page.locator('.v3-three canvas')).toBeVisible();
  await page.getByRole('button', { name: /테스트 조각/ }).click();
  const x = page.getByLabel('가로 위치 x (m)'), z = page.getByLabel('깊이 위치 z (m)');
  await expect(x).toBeEnabled();
  await expect.poll(async () => (await camera(page)).enabled).toBe(false);
  const initial = await camera(page), initialX = Number(await x.inputValue()), initialZ = Number(await z.inputValue());
  await page.locator('.v3-three canvas').hover();
  await page.mouse.wheel(0, 160);
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  expect((await camera(page)).position).toEqual(initial.position);
  const start = await fixtureScreenPoint(page, initialX, .65, initialZ);
  await page.mouse.move(start.x, start.y); await page.mouse.down();
  await page.mouse.move(start.x + 35, start.y + 18, { steps: 8 }); await page.mouse.up();
  await expect.poll(async () => Math.abs(Number(await x.inputValue()) - initialX) + Math.abs(Number(await z.inputValue()) - initialZ)).toBeGreaterThan(.1);
  expect((await camera(page)).position).toEqual(initial.position);
  await page.getByRole('button', { name: '작품 회전', exact: true }).click();
  const after = await fixtureScreenPoint(page, Number(await x.inputValue()), .65, Number(await z.inputValue()));
  const beforeRotation = Number(await page.getByLabel('회전 (°)').inputValue());
  const beforeRotationPosition = { x: await x.inputValue(), z: await z.inputValue() };
  await page.mouse.move(after.x, after.y); await page.mouse.down();
  await page.mouse.move(after.x + 45, after.y, { steps: 8 }); await page.mouse.up();
  await expect.poll(async () => Math.abs(Number(await page.getByLabel('회전 (°)').inputValue()) - beforeRotation)).toBeGreaterThan(5);
  await expect(x).toHaveValue(beforeRotationPosition.x);
  await expect(z).toHaveValue(beforeRotationPosition.z);
  expect((await camera(page)).position).toEqual(initial.position);
  expect(server.requests.filter(r => r.method === 'PUT' && r.path.includes('/placements/'))).toHaveLength(0);
  const floor = await fixtureScreenPoint(page, 2, 0, 2);
  await page.mouse.click(floor.x, floor.y);
  await expect.poll(async () => (await camera(page)).enabled).toBe(true);
  await expect(x).toHaveValue(beforeRotationPosition.x);
  await expect(z).toHaveValue(beforeRotationPosition.z);
  const beforeOrbit = (await camera(page)).position;
  const room = await fixtureScreenPoint(page, 9, 0, 5);
  await page.mouse.move(room.x, room.y); await page.mouse.down();
  await page.mouse.move(room.x + 45, room.y + 25, { steps: 8 }); await page.mouse.up();
  await expect.poll(async () => (await camera(page)).position).not.toEqual(beforeOrbit);
  const beforeZoom = (await camera(page)).position;
  await page.mouse.wheel(0, -160);
  await expect.poll(async () => (await camera(page)).position).not.toEqual(beforeZoom);
  const beforePan = (await camera(page)).position;
  await page.mouse.down({ button: 'right' });
  await page.mouse.move(room.x + 75, room.y + 45, { steps: 8 });
  await page.mouse.up({ button: 'right' });
  await expect.poll(async () => (await camera(page)).position).not.toEqual(beforePan);
  const expected = { xM: Number(await x.inputValue()), zM: Number(await z.inputValue()), rotationDeg: Number(await page.getByLabel('회전 (°)').inputValue()) };
  await page.getByRole('button', { name: '배치 저장', exact: true }).click();
  await expect.poll(() => server.scenes['lay-A'].placements.find(p => p.artworkId === 'art-2')?.version).toBe(2);
  expect(server.scenes['lay-A'].placements.find(p => p.artworkId === 'art-2')).toMatchObject(expected);
});

test('3D wall artwork drags along its wall and changes height without orbiting', async ({ page }) => {
  const server = new FixtureServer(); await server.attach(page);
  await page.goto('/exhibitions/ex-1/3d');
  await page.getByRole('button', { name: /테스트 벽면 회화/ }).click();
  const offset = page.getByLabel('벽 시작에서 거리 (m)'), height = page.getByLabel('작품 중심 높이 (m)');
  await expect(offset).toBeEnabled();
  await expect.poll(async () => (await camera(page)).enabled).toBe(false);
  const before = await camera(page), start = await fixtureScreenPoint(page, 2.2, 1.55, .072);
  await page.mouse.move(start.x, start.y); await page.mouse.down();
  await page.mouse.move(start.x + 25, start.y - 12, { steps: 8 }); await page.mouse.up();
  await expect.poll(async () => Math.abs(Number(await offset.inputValue()) - 2.2)).toBeGreaterThan(.1);
  await expect.poll(async () => Math.abs(Number(await height.inputValue()) - 1.55)).toBeGreaterThan(.05);
  expect((await camera(page)).position).toEqual(before.position);
  const draft = { offsetM: Number(await offset.inputValue()), centerYM: Number(await height.inputValue()) };
  await page.getByRole('button', { name: '배치 저장', exact: true }).click();
  await expect.poll(() => server.scenes['lay-A'].placements.find(p => p.artworkId === 'art-1')?.version).toBe(2);
  expect(server.scenes['lay-A'].placements.find(p => p.artworkId === 'art-1')).toMatchObject({ ...draft, wallId: 'wall-north' });
});
