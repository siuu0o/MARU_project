import { test, expect, type Page } from '@playwright/test';
import { FixtureServer } from './mock';
import type { ChatMessage } from '../../../src/lib/api/generated/contract';

// Chat REST stub on top of the fixture server: POST stores a message, GET returns those after afterSeq.
async function chatServer(page: Page) {
  const messages: ChatMessage[] = [], posted: string[] = [];
  const add = (body: string, userName = '테스트 사용자') => { const message: ChatMessage = { id: `msg-${messages.length + 1}`, seq: messages.length + 1, exhibitionId: 'ex-1', userId: 'user-x', userName, body, createdAt: new Date().toISOString() }; messages.push(message); return message; };
  await page.route('**/api/exhibitions/ex-1/chat/messages**', async route => {
    if (route.request().method() === 'POST') { const { body } = route.request().postDataJSON() as { body: string }; posted.push(body); return route.fulfill({ status: 201, json: add(body) }); }
    const after = Number(new URL(route.request().url()).searchParams.get('afterSeq') ?? 0);
    return route.fulfill({ json: { items: messages.filter(message => message.seq > after), hasMore: false } });
  });
  return { add, posted };
}

test('exhibition chat lives behind a floating button and Enter sends while Shift+Enter and IME Enter do not', async ({ page }) => {
  const server = new FixtureServer(); await server.attach(page);
  const chat = await chatServer(page);
  await page.goto('/exhibitions/ex-1/editor');
  const fab = page.getByRole('button', { name: '전시 채팅' }), panel = page.getByRole('region', { name: '전시 채팅' });
  await expect(fab).toBeVisible(); await expect(fab).toHaveAttribute('aria-expanded', 'false'); await expect(panel).toBeHidden();
  const box = (await fab.boundingBox())!, viewport = page.viewportSize()!;
  expect(viewport.width - (box.x + box.width)).toBeLessThanOrEqual(32); expect(viewport.height - (box.y + box.height)).toBeLessThanOrEqual(32);

  await fab.click();
  await expect(panel).toBeVisible(); await expect(fab).toHaveAttribute('aria-expanded', 'true');
  const input = panel.getByRole('textbox', { name: '채팅 메시지' });
  await expect(input).toBeFocused();

  await input.fill('첫 줄'); await input.press('Shift+Enter'); await input.pressSequentially('둘째 줄');
  await expect(input).toHaveValue('첫 줄\n둘째 줄'); expect(chat.posted).toEqual([]);
  await input.evaluate(element => element.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true, cancelable: true })));
  expect(chat.posted).toEqual([]);
  await input.press('Enter');
  await expect(panel.getByRole('list', { name: '전시 채팅 메시지' }).getByText('둘째 줄')).toBeVisible();
  expect(chat.posted).toEqual(['첫 줄\n둘째 줄']); await expect(input).toHaveValue('');
  await input.press('Enter'); expect(chat.posted).toHaveLength(1);

  await input.press('Escape');
  await expect(panel).toBeHidden(); await expect(fab).toBeFocused();
  await fab.click(); await expect(panel).toBeVisible();
  await panel.getByRole('button', { name: '채팅 닫기' }).click(); await expect(panel).toBeHidden();
});

test('chat messages that arrive while the panel is closed show an unread badge that clears on open', async ({ page }) => {
  await page.clock.install();
  const server = new FixtureServer(); await server.attach(page);
  const chat = await chatServer(page);
  chat.add('이전 대화');
  await page.goto('/exhibitions/ex-1/editor');
  const fab = page.getByRole('button', { name: '전시 채팅' });
  await expect(fab).toBeVisible();
  await page.clock.runFor(1000);
  await expect(fab).toHaveAccessibleName('전시 채팅');
  chat.add('새 메시지 하나', '동료'); chat.add('새 메시지 둘', '동료');
  await page.clock.runFor(16000);
  await expect(fab).toHaveAccessibleName('전시 채팅, 읽지 않은 메시지 2개');
  await expect(fab.locator('.v3-chat-badge')).toHaveText('2');
  await fab.click();
  await expect(page.getByRole('region', { name: '전시 채팅' }).getByText('새 메시지 둘')).toBeVisible();
  await expect(fab).toHaveAccessibleName('전시 채팅');
  await fab.click();
  await expect(fab.locator('.v3-chat-badge')).toHaveCount(0);
});
