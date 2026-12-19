import { test, expect, type Page } from '@playwright/test';
import { FixtureServer } from './mock';

const MENU = [['전시 목록', 'Images'], ['내 전시', 'GalleryHorizontalEnd'], ['전시 관리', 'Settings2'], ['전시 편집', 'PencilRuler'], ['3D 전시 편집', 'Box'],
  ['시뮬레이션', 'Route'], ['결과 분석', 'ChartNoAxesCombined'], ['설치안 출력', 'FileDown']] as const;

const measure = (page: Page) => page.locator('#maru-sidebar .navbtn').evaluateAll(links => links.map(link => {
  const icon = link.querySelector('.ico')!, svg = icon.querySelector('svg')!, text = link.querySelector('.navtext')!;
  const box = link.getBoundingClientRect(), iconBox = icon.getBoundingClientRect(), svgBox = svg.getBoundingClientRect(), textBox = text.getBoundingClientRect();
  const style = getComputedStyle(svg), path = svg.querySelector('path, rect, circle')!;
  return {
    name: link.getAttribute('aria-label'), icon: svg.getAttribute('data-icon'), text: icon.textContent, size: [svgBox.width, svgBox.height],
    // Rendered line width: the viewBox-unit stroke scaled by 20/24.
    line: Math.round(parseFloat(getComputedStyle(path).strokeWidth) * svgBox.width / 24 * 100) / 100,
    color: style.color, fill: svg.getAttribute('fill'), gap: textBox.width ? Math.round(textBox.left - iconBox.right) : null,
    centred: Math.abs((iconBox.left + iconBox.right) / 2 - (box.left + box.right) / 2) < 1, middle: Math.abs((iconBox.top + iconBox.bottom) / 2 - (box.top + box.bottom) / 2) < 1,
  };
}));

test('sidebar menus use the Lucide outline icons at 20px, 1.75px lines in #776452, 12px from their labels', async ({ page }) => {
  const server = new FixtureServer(); await server.attach(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/exhibitions/ex-1/editor');
  const nav = page.getByRole('navigation', { name: '전시 메뉴' });
  // Routing and names are unchanged; the icons are decorative SVGs, not characters.
  for (const [label] of MENU) await expect(nav.getByRole('link', { name: label, exact: true })).toBeVisible();
  await expect(nav.getByRole('link', { name: '전시 편집', exact: true })).toHaveAttribute('aria-current', 'page');
  const items = await measure(page);
  expect(items.map(item => [item.name, item.icon])).toEqual(MENU.map(([label, icon]) => [label, icon]));
  for (const item of items) {
    expect(item).toMatchObject({ text: '', size: [20, 20], line: 1.75, color: 'rgb(119, 100, 82)', fill: 'none', gap: 12, middle: true });
  }
  expect(await nav.locator('svg[aria-hidden="true"]').count()).toBe(8);
  // Hovering and the selected menu keep the icon colour and size.
  await nav.getByRole('link', { name: '결과 분석', exact: true }).hover();
  expect((await measure(page)).every(item => item.color === 'rgb(119, 100, 82)' && item.size[0] === 20)).toBe(true);
});

test('a collapsed sidebar shows each icon alone, centred, and keeps the menu names', async ({ page }) => {
  const server = new FixtureServer(); await server.attach(page);
  await page.setViewportSize({ width: 1100, height: 900 });
  await page.goto('/exhibitions/ex-1/editor');
  const nav = page.getByRole('navigation', { name: '전시 메뉴' });
  for (const [label] of MENU) await expect(nav.getByRole('link', { name: label, exact: true })).toBeVisible();
  const items = await measure(page);
  for (const item of items) expect(item).toMatchObject({ size: [20, 20], gap: null, centred: true, middle: true });
});
