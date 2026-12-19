import { test, expect } from '@playwright/test';
import { fileURLToPath } from 'node:url';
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

test('a long catalogue turns pages of six artworks instead of growing the editor', async ({ page }) => {
  const server = new FixtureServer();
  const scene = server.scenes['lay-A'], base = scene.artworks[0];
  await server.attach(page); await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/exhibitions/ex-1/editor');
  await expect(page.locator('.v3-catalog-item').first()).toBeVisible();
  // Two artworks fit one page: no pager. The old guide line is gone.
  await expect(page.locator('.v3-catalog-pager')).toHaveCount(0);
  await expect(page.locator('.v3-catalog-panel')).not.toContainText('속성 조절');
  const panelHeight = () => page.locator('.v3-catalog-panel').evaluate(element => element.getBoundingClientRect().height);
  const before = await panelHeight(), listTop = await page.locator('.v3-catalog').evaluate(element => element.getBoundingClientRect().top);
  for (let index = 1; index <= 30; index++) scene.artworks.push({ ...base, id: `art-many-${index}`, title: `추가 작품 ${index}` });
  await page.reload();
  const panel = page.locator('.v3-catalog-panel'), list = panel.locator('.v3-catalog');
  const pager = page.getByRole('navigation', { name: '작품 카탈로그 페이지' });
  const titles = () => list.locator('.v3-catalog-item b').allTextContents();
  const previous = pager.getByRole('button', { name: '이전 페이지' }), next = pager.getByRole('button', { name: '다음 페이지' });
  // 32 artworks: page 1 of 6 shows the first six; the block keeps its height, level with the canvas, and nothing scrolls.
  await expect(list.locator('.v3-catalog-item')).toHaveCount(6);
  expect(await titles()).toEqual(['테스트 벽면 회화', '테스트 조각', '추가 작품 1', '추가 작품 2', '추가 작품 3', '추가 작품 4']);
  await expect(pager).toContainText('1 / 6'); await expect(previous).toBeDisabled(); await expect(next).toBeEnabled();
  expect(await panelHeight()).toBeCloseTo(before, 0);
  const canvas = await page.locator('.v3-canvas-panel').evaluate(element => element.getBoundingClientRect().height);
  expect(await panel.evaluate(element => element.getBoundingClientRect().height)).toBeCloseTo(canvas, 0);
  expect(await list.evaluate(element => element.scrollHeight <= element.clientHeight + 1)).toBe(true);
  // The pager sits on the title line, inside the block: the list starts where it did without it.
  expect(await page.locator('.v3-catalog').evaluate(element => element.getBoundingClientRect().top)).toBeCloseTo(listTop, 0);
  expect(await page.evaluate(() => {
    const box = document.querySelector('.v3-catalog-pager')!.getBoundingClientRect(), title = document.querySelector('.v3-catalog-head h3')!.getBoundingClientRect();
    const panel = document.querySelector('.v3-catalog-panel')!.getBoundingClientRect();
    return box.left > title.right && box.right <= panel.right - 10 && Math.abs((box.top + box.bottom) / 2 - (title.top + title.bottom) / 2) < 3;
  })).toBe(true);
  await next.click();
  await expect(pager).toContainText('2 / 6'); await expect(previous).toBeEnabled();
  expect(await titles()).toEqual(['추가 작품 5', '추가 작품 6', '추가 작품 7', '추가 작품 8', '추가 작품 9', '추가 작품 10']);
  for (let turn = 0; turn < 4; turn++) await next.click();
  await expect(pager).toContainText('6 / 6'); await expect(next).toBeDisabled();
  expect(await titles()).toEqual(['추가 작품 29', '추가 작품 30']);
  // The last page keeps the block's height; its menu opens into view.
  expect(await panelHeight()).toBeCloseTo(before, 0);
  const last = list.getByRole('group', { name: '추가 작품 30 카탈로그 항목' });
  await last.getByRole('button', { name: '작품 더보기' }).click();
  const menu = last.getByRole('group', { name: '추가 작품 30 작업' });
  await expect(menu).toBeVisible();
  await expect.poll(() => menu.evaluate(element => {
    const box = element.getBoundingClientRect(), view = element.closest('.v3-catalog')!.getBoundingClientRect();
    return box.bottom <= view.bottom + 1 && box.top >= view.top - 1;
  })).toBe(true);
  await page.keyboard.press('Escape');
  await previous.click(); await expect(pager).toContainText('5 / 6');
  // Narrow screens stack the blocks: still six a page, the pager below them, no inner scrolling.
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(list.locator('.v3-catalog-item')).toHaveCount(6);
  expect(await list.evaluate(element => element.scrollHeight <= element.clientHeight + 1)).toBe(true);
  await pager.scrollIntoViewIfNeeded(); await expect(pager).toBeInViewport();
});

test('selecting an artwork on the canvas or registering one turns the catalogue to its page', async ({ page }) => {
  const server = new FixtureServer();
  const scene = server.scenes['lay-A'], base = scene.artworks[0];
  // The two placed fixture artworks come after twelve unplaced ones: 테스트 조각 is on page 3.
  scene.artworks = [...Array.from({ length: 12 }, (_, index) => ({ ...base, id: `art-page-${index + 1}`, title: `앞 작품 ${index + 1}` })), ...scene.artworks];
  await server.attach(page); await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/exhibitions/ex-1/editor');
  await expect(page.getByRole('status').filter({ hasText: '실시간 연결됨' })).toBeVisible();
  const pager = page.getByRole('navigation', { name: '작품 카탈로그 페이지' });
  await expect(pager).toContainText('1 / 3');
  // Click the sculpture placed at x 3 m, z 4 m on the plan.
  const bounds = (await page.locator('.v3-plan canvas').first().boundingBox())!;
  const ppm = Math.min((bounds.width - 64) / 12, (bounds.height - 64) / 8);
  await page.mouse.click(bounds.x + (bounds.width - 12 * ppm) / 2 + 3 * ppm, bounds.y + (bounds.height - 8 * ppm) / 2 + 4 * ppm);
  await expect(page.getByLabel('가로 위치 x (m)')).toHaveValue('3');
  await expect(pager).toContainText('3 / 3');
  await expect(page.getByRole('button', { name: /테스트 조각/ })).toHaveClass(/\bselected\b/);
  await page.getByRole('button', { name: '취소' }).click();
  // Back on page 1, a newly registered artwork (added last, on page 3) is shown at once.
  await pager.getByRole('button', { name: '이전 페이지' }).click(); await pager.getByRole('button', { name: '이전 페이지' }).click();
  await expect(pager).toContainText('1 / 3');
  await page.getByRole('button', { name: '＋ 작품 등록' }).click(); await page.getByLabel('작품명').fill('업로드 회화');
  await page.getByLabel('작품 파일').setInputFiles(fileURLToPath(new URL('../../../../fixtures/artwork_sample.png', import.meta.url)));
  await page.getByRole('button', { name: '업로드하고 등록' }).click(); await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(pager).toContainText('3 / 3');
  await expect(page.getByRole('group', { name: '업로드 회화 카탈로그 항목' })).toBeVisible();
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

test('the editor blocks are never shorter than what shows a full catalogue page', async ({ page }) => {
  const server = new FixtureServer();
  const scene = server.scenes['lay-A'], base = scene.artworks[0];
  for (let index = 1; index <= 12; index++) scene.artworks.push({ ...base, id: `art-five-${index}`, title: `추가 작품 ${index}` });
  await server.attach(page);
  const shown = () => page.evaluate(() => {
    const parts = ['.v3-catalog', '.v3-catalog-panel', '.v3-catalog-pager'].map(selector => document.querySelector(selector)?.getBoundingClientRect());
    if (parts.some(part => !part)) return null;
    const [list, panel, pager] = parts as DOMRect[];
    return [...[...document.querySelectorAll('.v3-catalog > .v3-catalog-item')].map(item => {
      const box = item.getBoundingClientRect(); return box.top >= list.top - 1 && box.bottom <= list.bottom + 1;
    }), pager.bottom <= list.top && pager.right <= panel.right - 10];
  });
  const heights: number[] = [];
  for (const height of [700, 820]) {
    await page.setViewportSize({ width: 1440, height });
    await page.goto('/exhibitions/ex-1/editor');
    // Artworks 1–6 are fully inside the list, the pager above it on the title line.
    await expect.poll(shown).toEqual([true, true, true, true, true, true, true]);
    const level = await page.evaluate(() => { const boxes = [...document.querySelectorAll('.v3-workspace>.panel')].map(e => e.getBoundingClientRect()); return boxes.every(b => Math.abs(b.bottom - boxes[0].bottom) < 1); });
    expect(level).toBe(true);
    heights.push(await page.locator('.v3-catalog-panel').evaluate(element => element.getBoundingClientRect().height));
  }
  // Both windows are short enough to use the minimum, so the blocks are the same height in both: exactly what shows a full page.
  // (The pixel value follows the machine's fonts — 595px with the fonts it was written on — so the two are compared, not a fixed number.)
  expect(heights[0]).toBeGreaterThanOrEqual(460);
  expect(heights[1]).toBe(heights[0]);
});

test('the exhibition blocks are 12px apart, and the narrower gaps widen the plan', async ({ page }) => {
  const server = new FixtureServer(); await server.attach(page);
  await page.setViewportSize({ width: 1920, height: 1000 });
  await page.goto('/exhibitions/ex-1/editor');
  await expect(page.locator('.v3-catalog-item').first()).toBeVisible();
  const gaps = await page.evaluate(() => {
    const box = (selector: string) => document.querySelector(selector)!.getBoundingClientRect();
    const bar = box('.v3-layoutbar'), catalog = box('.v3-catalog-panel'), canvas = box('.v3-canvas-panel'), props = box('.v3-props-panel');
    return { barToBlocks: [catalog, canvas, props].map(b => b.top - bar.bottom), between: [canvas.left - catalog.right, props.left - canvas.right],
      sides: [catalog.width, props.width] };
  });
  expect(gaps).toEqual({ barToBlocks: [12, 12, 12], between: [12, 12], sides: [220, 270] });
  // The chat floats over the page (a-floating-chat), so there is no chat block under the plan to space.
  await expect(page.locator('.v3-chat-float')).toHaveCount(1);
  // The side blocks keep their widths, so the plan takes the room the gaps gave up.
  await page.goto('/exhibitions/ex-1/simulation');
  await expect(page.locator('.v3-simulation > .panel').first()).toBeVisible();
  expect(await page.evaluate(() => {
    const [form, result] = [...document.querySelectorAll('.v3-simulation > .panel')].map(e => e.getBoundingClientRect());
    return [result.left - form.right, document.querySelector('.v3-simulation > .panel')!.getBoundingClientRect().top - document.querySelector('.v3-layoutbar')!.getBoundingClientRect().bottom];
  })).toEqual([12, 12]);
});
