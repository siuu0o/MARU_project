import { test, expect } from '@playwright/test';
import { FixtureServer } from './mock';

test('sidebar hamburger preserves editor draft, expands canvas and remembers hidden state', async ({ page }) => {
  const server = new FixtureServer(); await server.attach(page);
  await page.goto('/exhibitions/ex-1/editor');
  await page.getByRole('button', { name: /테스트 벽면 회화/ }).click();
  await expect(page.getByLabel('벽 시작에서 거리 (m)')).toBeEnabled();
  await page.getByLabel('벽 시작에서 거리 (m)').fill('3.21');
  const originalWidth = await page.locator('.v3-plan canvas').first().evaluate(element => element.clientWidth);
  await page.getByRole('button', { name: '사이드바 숨기기' }).click();
  await expect(page.locator('#maru-sidebar')).toBeHidden();
  const hamburger = page.getByRole('button', { name: '사이드바 보이기' });
  await expect(hamburger).toBeVisible(); await expect(hamburger).toHaveAttribute('aria-expanded', 'false');
  await expect.poll(() => page.locator('.v3-plan canvas').first().evaluate(element => element.clientWidth)).toBeGreaterThan(originalWidth);
  await expect(page.getByLabel('벽 시작에서 거리 (m)')).toHaveValue('3.21');
  await hamburger.click(); await expect(page.locator('#maru-sidebar')).toBeVisible();
  await expect(page.getByLabel('벽 시작에서 거리 (m)')).toHaveValue('3.21');
  expect(server.requests.filter(request => request.method === 'PUT' && request.path.includes('/placements/'))).toHaveLength(0);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: '사이드바 숨기기' }).click();
  await expect(page.getByRole('button', { name: '사이드바 보이기' })).toBeVisible();
  await page.reload(); await expect(page.locator('#maru-sidebar')).toBeHidden();
  await page.goto('/mine'); await expect(page.locator('#maru-sidebar')).toBeHidden();
  await page.getByRole('button', { name: '사이드바 보이기' }).click();
  await expect(page.locator('#maru-sidebar')).toBeVisible();
});

test('kebab opens only the artwork commands and supports Escape, outside click and readonly state', async ({ page }) => {
  const server = new FixtureServer(); await server.attach(page);
  await page.goto('/exhibitions/ex-1/editor');
  await expect(page.getByRole('status').filter({ hasText: '실시간 연결됨' })).toBeVisible();
  const row = page.getByRole('group', { name: '테스트 벽면 회화 카탈로그 항목', exact: true });
  const trigger = row.getByRole('button', { name: '작품 더보기' });
  await trigger.click(); await expect(row.getByRole('button', { name: '작품 수정', exact: true })).toBeVisible();
  expect(server.lockAcquisitions).toEqual([]);
  await page.keyboard.press('Escape'); await expect(trigger).toBeFocused();
  await expect(row.getByRole('button', { name: '작품 수정', exact: true })).toBeHidden();
  await trigger.click(); await page.getByRole('heading', { name: '작품 카탈로그' }).click();
  await expect(row.getByRole('button', { name: '작품 수정', exact: true })).toBeHidden();
  await trigger.click();
  await expect(row.getByRole('group', { name: '테스트 벽면 회화 작업' }).getByRole('button')).toHaveText(['작품 수정', '작품 삭제']);
  await row.getByRole('button', { name: '작품 수정', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '작품 수정', exact: true });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('textbox', { name: '작품 설명', exact: true })).toHaveAttribute('maxlength', '400');
  await page.getByLabel('작품 제목', { exact: true }).fill('   ');
  await expect(dialog.getByRole('button', { name: '저장', exact: true })).toBeDisabled();
  await page.getByRole('button', { name: '취소', exact: true }).click();
  expect(server.lockAcquisitions).toEqual([]);
  for (const scene of Object.values(server.scenes)) scene.exhibition.visibility = 'public';
  await page.reload(); await expect(trigger).toHaveAttribute('aria-disabled', 'true');
  await trigger.click({ force: true }); await expect(row.getByRole('button', { name: '작품 삭제', exact: true })).toBeHidden();
});

test('artwork edit saves the title and sends the description only when it changed (ADR-0009)', async ({ page }) => {
  const server = new FixtureServer(); await server.attach(page);
  const bodies: Record<string, unknown>[] = [];
  await page.route(url => /^\/api\/exhibitions\/[^/]+\/artworks\/[^/]+$/.test(url.pathname), async route => {
    if (route.request().method() !== 'PATCH') return route.fallback();
    const body = route.request().postDataJSON(), id = new URL(route.request().url()).pathname.split('/').at(-1);
    bodies.push(body);
    let saved;
    for (const scene of Object.values(server.scenes)) for (const art of scene.artworks) if (art.id === id) saved = Object.assign(art, body);
    await route.fulfill({ json: saved });
  });
  await page.goto('/exhibitions/ex-1/editor');
  await expect(page.getByRole('status').filter({ hasText: '실시간 연결됨' })).toBeVisible();
  const edit = async (title: string) => {
    const row = page.getByRole('group', { name: `${title} 카탈로그 항목`, exact: true });
    await row.getByRole('button', { name: '작품 더보기' }).click();
    await row.getByRole('button', { name: '작품 수정', exact: true }).click();
    return page.getByRole('dialog', { name: '작품 수정', exact: true });
  };
  let dialog = await edit('테스트 벽면 회화');
  await expect(dialog.getByRole('textbox', { name: '작품 설명', exact: true })).toHaveValue('');
  await dialog.getByLabel('작품 제목', { exact: true }).fill('  새 제목  ');
  await dialog.getByRole('button', { name: '저장', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  expect(bodies).toEqual([{ title: '새 제목' }]);
  dialog = await edit('새 제목');
  await dialog.getByRole('textbox', { name: '작품 설명', exact: true }).fill('  봄 풍경을 담은 회화입니다.\n두 번째 줄  ');
  await dialog.getByRole('button', { name: '저장', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  expect(bodies[1]).toEqual({ title: '새 제목', description: '봄 풍경을 담은 회화입니다.\n두 번째 줄' });
  dialog = await edit('새 제목');
  await expect(dialog.getByRole('textbox', { name: '작품 설명', exact: true })).toHaveValue('봄 풍경을 담은 회화입니다.\n두 번째 줄');
});

test('a long catalogue scrolls inside its block instead of growing the editor', async ({ page }) => {
  const server = new FixtureServer();
  const scene = server.scenes['lay-A'], base = scene.artworks[0];
  const before = await (async () => {
    await server.attach(page); await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/exhibitions/ex-1/editor');
    await expect(page.locator('.v3-catalog-item').first()).toBeVisible();
    return page.locator('.v3-catalog-panel').evaluate(element => element.getBoundingClientRect().height);
  })();
  for (let index = 1; index <= 30; index++) scene.artworks.push({ ...base, id: `art-many-${index}`, title: `추가 작품 ${index}` });
  await page.reload();
  const panel = page.locator('.v3-catalog-panel'), list = panel.locator('.v3-catalog');
  await expect(list.locator('.v3-catalog-item')).toHaveCount(scene.artworks.length);
  // Same block height as with a few artworks, level with the canvas; the list scrolls.
  expect(await panel.evaluate(element => element.getBoundingClientRect().height)).toBeCloseTo(before, 0);
  const canvas = await page.locator('.v3-canvas-panel').evaluate(element => element.getBoundingClientRect().height);
  expect(await panel.evaluate(element => element.getBoundingClientRect().height)).toBeCloseTo(canvas, 0);
  expect(await list.evaluate(element => element.scrollHeight > element.clientHeight + 100)).toBe(true);
  // The last artwork is reachable by scrolling, and its menu opens into view.
  const last = list.getByRole('group', { name: '추가 작품 30 카탈로그 항목' });
  await last.scrollIntoViewIfNeeded(); await expect(last).toBeInViewport();
  await last.getByRole('button', { name: '작품 더보기' }).click();
  const menu = last.getByRole('group', { name: '추가 작품 30 작업' });
  await expect(menu).toBeVisible();
  await expect.poll(() => menu.evaluate(element => {
    const box = element.getBoundingClientRect(), view = element.closest('.v3-catalog')!.getBoundingClientRect();
    return box.bottom <= view.bottom + 1 && box.top >= view.top - 1;
  })).toBe(true);
  // Narrow screens stack the blocks; the list still keeps a bounded height.
  await page.keyboard.press('Escape');
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await list.evaluate(element => element.clientHeight)).toBeLessThanOrEqual(341);
  expect(await list.evaluate(element => element.scrollHeight > element.clientHeight)).toBe(true);
});

test('a long 작품 속성 form scrolls inside its block instead of growing the editor', async ({ page }) => {
  const server = new FixtureServer(); await server.attach(page);
  await page.setViewportSize({ width: 1440, height: 760 });
  await page.goto('/exhibitions/ex-1/editor');
  await expect(page.getByRole('status').filter({ hasText: '실시간 연결됨' })).toBeVisible();
  const panel = page.locator('.v3-props-panel'), canvas = page.locator('.v3-canvas-panel');
  const height = (locator: typeof panel) => locator.evaluate(element => element.getBoundingClientRect().height);
  const empty = await height(panel);
  await page.getByRole('button', { name: /테스트 벽면 회화/ }).click();
  const form = panel.locator('form.v3-form');
  await expect(page.getByLabel('벽 시작에서 거리 (m)')).toBeEnabled();
  // The block keeps the row's height (level with the canvas); the form scrolls inside it.
  expect(await height(panel)).toBeCloseTo(empty, 0);
  expect(await height(panel)).toBeCloseTo(await height(canvas), 0);
  expect(await form.evaluate(element => element.scrollHeight > element.clientHeight + 40)).toBe(true);
  const save = panel.getByRole('button', { name: '배치 저장' });
  await save.scrollIntoViewIfNeeded(); await expect(save).toBeInViewport();
});

test('the editor blocks end at the bottom of the window and follow its size, in 2D and 3D', async ({ page }) => {
  const server = new FixtureServer(); await server.attach(page);
  const fits = async () => page.evaluate(() => {
    const blocks = [...document.querySelectorAll('.v3-workspace>.panel')].map(element => element.getBoundingClientRect());
    const shown = document.querySelector('.v3-plan-stage .konvajs-content, .v3-three canvas');
    if (!shown) return null;   // the 3D view is still loading
    const view = shown.getBoundingClientRect();
    const middle = document.querySelector('.v3-canvas-panel')!.getBoundingClientRect();
    return {
      bottom: Math.round(innerHeight - blocks[0].bottom),
      level: blocks.every(box => Math.abs(box.top - blocks[0].top) < 1 && Math.abs(box.bottom - blocks[0].bottom) < 1),
      // The plan / 3D view reaches the middle block's bottom (within its border).
      filled: middle.bottom - view.bottom >= 0 && middle.bottom - view.bottom <= 2,
    };
  });
  for (const [path, size] of [['/exhibitions/ex-1/editor', { width: 1440, height: 900 }], ['/exhibitions/ex-1/editor', { width: 1600, height: 1100 }], ['/exhibitions/ex-1/3d', { width: 1440, height: 900 }]] as const) {
    await page.setViewportSize(size);
    if (!page.url().endsWith(path)) await page.goto(path);
    await expect(page.getByRole('status').filter({ hasText: '실시간 연결됨' })).toBeVisible();
    // Scrolled to the top, the blocks end 20px above the window's bottom edge (content below them, like chat, follows on scroll).
    await expect.poll(fits, { timeout: 15000 }).toEqual({ bottom: 20, level: true, filled: true });
  }
});

test('the editor blocks are never shorter than what shows the first five catalogue artworks in full', async ({ page }) => {
  const server = new FixtureServer();
  const scene = server.scenes['lay-A'], base = scene.artworks[0];
  for (let index = 1; index <= 12; index++) scene.artworks.push({ ...base, id: `art-five-${index}`, title: `추가 작품 ${index}` });
  await server.attach(page);
  const visible = () => page.evaluate(() => {
    const list = document.querySelector('.v3-catalog')!.getBoundingClientRect();
    return [...document.querySelectorAll('.v3-catalog > .v3-catalog-item')].map(item => {
      const box = item.getBoundingClientRect(); return box.top >= list.top - 1 && box.bottom <= list.bottom + 1;
    });
  });
  for (const height of [700, 820]) {
    await page.setViewportSize({ width: 1440, height });
    await page.goto('/exhibitions/ex-1/editor');
    await expect(page.locator('.v3-catalog-item')).toHaveCount(scene.artworks.length);
    // Artworks 1–5 are fully inside the list without scrolling it; the rest scroll.
    await expect.poll(async () => (await visible()).slice(0, 5)).toEqual([true, true, true, true, true]);
    expect((await visible()).slice(6).every(full => !full)).toBe(true);
    const level = await page.evaluate(() => { const boxes = [...document.querySelectorAll('.v3-workspace>.panel')].map(e => e.getBoundingClientRect()); return boxes.every(b => Math.abs(b.bottom - boxes[0].bottom) < 1); });
    expect(level).toBe(true);
  }
});
