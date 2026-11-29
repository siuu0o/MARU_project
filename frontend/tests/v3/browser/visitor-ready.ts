import { expect, type Page } from '@playwright/test';
import { r3fState } from './r3f-state';

/** Lazy module, Canvas/ResizeObserver and Walk initialization are separate steps. */
export async function visitorReady(page: Page) {
  await page.bringToFront();
  await expect(page.locator('.v3-visitor-canvas canvas')).toBeVisible({ timeout: 30000 });
  await expect(page.getByRole('button', { name: '마우스 시점 시작', exact: true })).toBeEnabled({ timeout: 30000 });
  await expect.poll(async () => {
    const state = await r3fState(page, '.v3-visitor-canvas canvas');
    return state && state.position[1] === 1.65 && state.size.width > 0 && state.size.height > 0;
  }, { timeout: 30000 }).toBe(true);
  await expect.poll(() => page.evaluate(() => document.visibilityState === 'visible' && document.hasFocus())).toBe(true);
}
