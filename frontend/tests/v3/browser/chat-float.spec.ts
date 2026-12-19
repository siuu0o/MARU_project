import { test, expect, type Page } from '@playwright/test';
import { FixtureServer } from './mock';
import type { ChatMessage } from '../../../src/lib/api/generated/contract';

// Chat REST stub on top of the fixture server: POST stores a message, GET returns those after afterSeq.
async function chatServer(page: Page, { postDelayMs = 0, failNext = false } = {}) {
  const messages: ChatMessage[] = [], posted: string[] = [];
  const state = { failNext };
  const add = (body: string, userName = 'Alice', userId = 'user-1', createdAt = new Date().toISOString()) => { const message: ChatMessage = { id: `msg-${messages.length + 1}`, seq: messages.length + 1, exhibitionId: 'ex-1', userId, userName, body, createdAt }; messages.push(message); return message; };
  await page.route('**/api/exhibitions/ex-1/chat/messages**', async route => {
    if (route.request().method() === 'POST') {
      const { body } = route.request().postDataJSON() as { body: string };
      if (postDelayMs) await new Promise(resolve => setTimeout(resolve, postDelayMs));
      if (state.failNext) { state.failNext = false; return route.fulfill({ status: 500, json: { error: { code: 'INTERNAL', message: '전송 실패' } } }); }
      posted.push(body); return route.fulfill({ status: 201, json: add(body) });
    }
    const after = Number(new URL(route.request().url()).searchParams.get('afterSeq') ?? 0);
    return route.fulfill({ json: { items: messages.filter(message => message.seq > after), hasMore: false } });
  });
  return { add, posted, state };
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
  chat.add('새 메시지 하나', '동료', 'user-2'); chat.add('새 메시지 둘', '동료', 'user-2');
  await page.clock.runFor(16000);
  await expect(fab).toHaveAccessibleName('전시 채팅, 읽지 않은 메시지 2개');
  await expect(fab.locator('.v3-chat-badge')).toHaveText('2');
  await fab.click();
  await expect(page.getByRole('region', { name: '전시 채팅' }).getByText('새 메시지 둘')).toBeVisible();
  await expect(fab).toHaveAccessibleName('전시 채팅');
  await fab.click();
  await expect(fab.locator('.v3-chat-badge')).toHaveCount(0);
});

test('own chat messages read as 나 on the right and others keep their name on the left', async ({ page }) => {
  const server = new FixtureServer(); await server.attach(page);
  const chat = await chatServer(page);
  chat.add('동료가 보낸 메시지', 'Bob', 'user-2'); chat.add('내가 보낸 메시지', 'Alice', 'user-1');
  await page.goto('/exhibitions/ex-1/editor');
  await page.getByRole('button', { name: /^전시 채팅/ }).click();
  const list = page.getByRole('list', { name: '전시 채팅 메시지' });
  const theirs = list.getByRole('listitem').filter({ hasText: '동료가 보낸 메시지' }), mine = list.getByRole('listitem').filter({ hasText: '내가 보낸 메시지' });
  await expect(theirs.locator('b')).toHaveText('Bob'); await expect(mine.locator('b')).toHaveText('나');
  await expect(mine).not.toContainText('Alice');
  const side = (item: typeof mine) => item.locator('p').evaluate(element => { const bubble = element.getBoundingClientRect(), row = element.closest('li')!.getBoundingClientRect(); return { left: Math.round(bubble.left - row.left), right: Math.round(row.right - bubble.right), background: getComputedStyle(element).backgroundColor }; });
  const a = await side(theirs), b = await side(mine);
  expect(a.left).toBe(0); expect(a.right).toBeGreaterThan(0);
  expect(b.right).toBe(0); expect(b.left).toBeGreaterThan(0);
  expect(a.background).not.toBe(b.background);
});

test('chat panel shows only the title, messages and an input with an arrow send button pinned to the bottom', async ({ page }) => {
  const server = new FixtureServer(); await server.attach(page);
  const chat = await chatServer(page); chat.add('하나', 'Bob', 'user-2');
  await page.goto('/exhibitions/ex-1/editor');
  await page.getByRole('button', { name: /^전시 채팅/ }).click();
  const panel = page.getByRole('region', { name: '전시 채팅' });
  await expect(panel.getByRole('listitem')).toHaveCount(1);
  const hidden = (await panel.locator('.v3-chat-sr').boundingBox())!;
  expect(hidden.width).toBeLessThanOrEqual(1); expect(hidden.height).toBeLessThanOrEqual(1);
  await expect(panel.locator('.v3-chat-sr')).toContainText('전시 참여자만 볼 수 있는');
  await expect(panel.getByRole('status')).toHaveText(/채팅/);
  await expect(panel.getByRole('button', { name: /다시 불러오기|더 불러오기/ })).toHaveCount(0);
  const send = panel.getByRole('button', { name: '메시지 보내기' });
  await expect(send).toHaveText(''); await expect(send.locator('svg')).toBeVisible(); await expect(send).toBeDisabled();
  const input = panel.getByRole('textbox', { name: '채팅 메시지' });
  const [box, sendBox, inputBox] = await Promise.all([panel.boundingBox(), send.boundingBox(), input.boundingBox()]);
  expect(Math.abs((sendBox!.y + sendBox!.height) - (inputBox!.y + inputBox!.height))).toBeLessThanOrEqual(1);
  expect(box!.y + box!.height - (inputBox!.y + inputBox!.height)).toBeLessThanOrEqual(24);
  await input.fill('안녕'); await expect(send).toBeEnabled();
});

test('after Enter sends, the caret stays in the chat box so the next message can be typed at once', async ({ page }) => {
  const server = new FixtureServer(); await server.attach(page);
  const chat = await chatServer(page, { postDelayMs: 400 });
  await page.goto('/exhibitions/ex-1/editor');
  await page.getByRole('button', { name: /^전시 채팅/ }).click();
  const panel = page.getByRole('region', { name: '전시 채팅' }), input = panel.getByRole('textbox', { name: '채팅 메시지' });
  await input.fill('첫 메시지'); await input.press('Enter');
  await expect(input).toHaveValue(''); await expect(input).toBeFocused();
  // Typed and sent while the first message is still on its way (the stub answers after 400 ms).
  await page.keyboard.type('바로 이어서'); await page.keyboard.press('Enter');
  await expect(input).toHaveValue(''); await expect(input).toBeFocused();
  await expect(panel.getByRole('listitem').filter({ hasText: '바로 이어서' })).toHaveCount(1);
  await expect(panel.getByRole('listitem')).toHaveText([/첫 메시지/, /바로 이어서/]);
  await expect(input).toBeFocused();
  expect(chat.posted).toEqual(['첫 메시지', '바로 이어서']);
  chat.state.failNext = true;
  await page.keyboard.type('실패할 메시지'); await page.keyboard.press('Enter');
  await expect(panel.getByRole('alert')).toBeVisible();
  await expect(input).toHaveValue('실패할 메시지'); await expect(input).toBeFocused();
});

test('my chat bubbles keep a gap from the message list scrollbar', async ({ page }) => {
  const server = new FixtureServer(); await server.attach(page);
  const chat = await chatServer(page);
  for (let index = 0; index < 20; index++) chat.add(`내 메시지 ${index + 1}`);
  await page.goto('/exhibitions/ex-1/editor');
  await page.getByRole('button', { name: /^전시 채팅/ }).click();
  const list = page.getByRole('list', { name: '전시 채팅 메시지' });
  await expect(list.getByRole('listitem')).toHaveCount(20);
  const gap = await list.evaluate(element => {
    const bubble = element.querySelector('li.mine p')!.getBoundingClientRect(), box = element.getBoundingClientRect();
    const scrollbarLeft = box.left + element.clientLeft + element.clientWidth;
    return { scrolls: element.scrollHeight > element.clientHeight, gap: Math.round(scrollbarLeft - bubble.right) };
  });
  expect(gap.scrolls).toBe(true);
  expect(gap.gap).toBeGreaterThanOrEqual(10);
});

test.describe('chat times in Seoul', () => {
  test.use({ timezoneId: 'Asia/Seoul', locale: 'ko-KR' });
  test('the date is printed once where the day changes and each message shows only the time', async ({ page }) => {
    const server = new FixtureServer(); await server.attach(page);
    const chat = await chatServer(page);
    chat.add('어제 밤', 'Bob', 'user-2', '2026-12-18T14:00:00Z');
    chat.add('자정 넘어', 'Bob', 'user-2', '2026-12-18T16:30:00Z');
    chat.add('오늘 낮', 'Alice', 'user-1', '2026-12-19T04:05:00Z');
    chat.add('조금 뒤', 'Alice', 'user-1', '2026-12-19T04:37:00Z');
    await page.goto('/exhibitions/ex-1/editor');
    await page.getByRole('button', { name: /^전시 채팅/ }).click();
    const list = page.getByRole('list', { name: '전시 채팅 메시지' });
    await expect(list.locator('.v3-chat-day')).toHaveText(['2026년 12월 18일 (금)', '2026년 12월 19일 (토)']);
    await expect(list.locator('.v3-chat-meta time')).toHaveText(['오후 11:00', '오전 1:30', '오후 1:05', '오후 1:37']);
    await expect(list.getByRole('listitem').nth(0).locator('.v3-chat-day')).toHaveCount(1);
    await expect(list.getByRole('listitem').nth(1).locator('.v3-chat-day')).toHaveCount(1);
    await expect(list.getByRole('listitem').nth(2).locator('.v3-chat-day')).toHaveCount(0);
    await expect(list.getByRole('listitem').nth(3).locator('.v3-chat-day')).toHaveCount(0);
    await expect(list.locator('.v3-chat-meta time').first()).toHaveAttribute('title', /2026\. 12\. 18\./);
  });
});
