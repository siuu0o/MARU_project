import { test, expect } from '@playwright/test';
import { FixtureServer } from './mock';

test('the header shows participants and the live connection in place of the API status; the title has no size, visibility or role line', async ({ page }) => {
  const server = new FixtureServer(); await server.attach(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/exhibitions/ex-1/editor');
  const header = page.locator('header.topbar');
  const trigger = header.getByRole('button', { name: /^참여자 2명 보기/ });
  await expect(trigger).toBeVisible();
  await expect(trigger).toHaveAccessibleName('참여자 2명 보기 · 실시간 연결됨');
  // The full status is still announced, and the old line under the toolbar is gone.
  await expect(header.getByRole('status')).toHaveText('실시간 연결됨 · 참여자 2명 Alice, Bob');
  await expect(page.locator('.v3-editor-status')).toHaveCount(0);
  await expect(header.getByText('API 연결됨')).toHaveCount(0);
  // My avatar first, the others as +N.
  await expect(trigger.locator('.v3-presence-avatar')).toHaveText('A');
  await expect(trigger.locator('.v3-presence-more')).toHaveText('+1');
  // The connection dot stays inside the capsule's outline.
  const inside = await trigger.evaluate(element => {
    const box = element.getBoundingClientRect(), dot = element.querySelector('.v3-presence-dot')!.getBoundingClientRect();
    return dot.left >= box.left + 2 && dot.right <= box.right - 2 && dot.top >= box.top + 2 && dot.bottom <= box.bottom - 2;
  });
  expect(inside).toBe(true);
  await expect(trigger).not.toHaveClass(/is-solo/);
  // Alone: a circle around my avatar, no +N, the dot still inside; when Bob comes back, the capsule with +1 again.
  server['broadcast']('presence.leave', { userId: 'user-2' });
  const solo = header.getByRole('button', { name: '참여자 1명 보기 · 실시간 연결됨' });
  await expect(solo).toHaveClass(/is-solo/);
  await expect(solo.locator('.v3-presence-more')).toHaveCount(0);
  const circle = await solo.evaluate(element => {
    const box = element.getBoundingClientRect(), dot = element.querySelector('.v3-presence-dot')!.getBoundingClientRect();
    const radius = box.width / 2, center = { x: box.left + radius, y: box.top + radius };
    // Farthest point of the round dot from the circle's centre: centre distance plus its radius.
    const far = Math.hypot((dot.left + dot.right) / 2 - center.x, (dot.top + dot.bottom) / 2 - center.y) + dot.width / 2;
    return { round: Math.abs(box.width - box.height) < 1 && getComputedStyle(element).borderRadius === '50%', inside: far <= radius - 1, debug: `${box.width}x${box.height} r=${getComputedStyle(element).borderRadius} far=${far.toFixed(1)}` };
  });
  expect(circle, circle.debug).toMatchObject({ round: true, inside: true });
  server['broadcast']('presence.join', { userId: 'user-2', name: 'Bob' });
  await expect(trigger).toBeVisible();
  await expect(trigger.locator('.v3-presence-more')).toHaveText('+1');
  await expect(trigger).not.toHaveClass(/is-solo/);
  // No size · visibility · role line under the exhibition title.
  const title = page.locator('.section-head').first();
  await expect(title.getByRole('heading', { name: server.scenes['lay-A'].exhibition.title })).toBeVisible();
  await expect(title.locator('.hint')).toHaveCount(0);
  await expect(title).not.toContainText('비공개');
  await expect(title).not.toContainText('관리자');
  // The popover lists who is here with their roles.
  await trigger.click();
  await expect(trigger).toHaveAttribute('aria-expanded', 'true');
  const popover = page.getByRole('group', { name: '참여자와 실시간 연결' });
  await expect(popover.locator('.v3-presence-count')).toHaveText('2명');
  await expect(popover.locator('.v3-presence-live')).toContainText('실시간 연결됨');
  await expect(popover.getByRole('listitem')).toHaveCount(2);
  await expect(popover.getByRole('listitem').nth(0)).toContainText('Alice · 나');
  await expect(popover.getByRole('listitem').nth(0)).toContainText('최고 관리자');
  await expect(popover.getByRole('listitem').nth(1)).toContainText('Bob');
  await expect(popover.getByRole('listitem').nth(1)).toContainText('편집·실행');
  await expect(popover.getByRole('button', { name: '실시간 다시 연결' })).toHaveCount(0);
  await page.screenshot({ path: test.info().outputPath('presence-header.png') });
  // Escape and an outside click close it.
  await page.keyboard.press('Escape');
  await expect(popover).toHaveCount(0);
  await trigger.click(); await expect(popover).toBeVisible();
  await page.locator('.v3-canvas-panel .workhead').click();
  await expect(popover).toHaveCount(0);
  // Outside an exhibition the header shows the API status again.
  await page.goto('/mine');
  await expect(page.locator('header.topbar').getByRole('status')).toHaveText('● API 연결됨');
  await expect(page.locator('.v3-presence')).toHaveCount(0);
});
