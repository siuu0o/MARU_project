import { test, expect, type Page } from '@playwright/test';
import { FixtureServer, bob } from './mock';
import type { ChatMessage } from '../../../src/lib/api/generated/contract';
import type { ChatSummary } from '../../../src/features/chat/summary';

// Chat history stub: GET returns the seeded messages.
async function chatHistory(page: Page, bodies: Array<[string, string, string]>) {
  const messages: ChatMessage[] = bodies.map(([userId, userName, body], index) => ({ id: `msg-${index + 1}`, seq: index + 1, exhibitionId: 'ex-1', userId, userName, body, createdAt: new Date(Date.UTC(2026, 11, 19, 1, index)).toISOString() }));
  await page.route('**/api/exhibitions/ex-1/chat/messages**', route => {
    const after = Number(new URL(route.request().url()).searchParams.get('afterSeq') ?? 0);
    return route.fulfill({ json: { items: messages.filter(message => message.seq > after), hasMore: false } });
  });
}

// Final-layout request stub (ADR-0010): records POST bodies.
async function requests(page: Page) {
  const posted: Array<Record<string, unknown>> = [];
  await page.route('**/api/exhibitions/ex-1/final-layout/requests**', route => {
    if (route.request().method() === 'GET') return route.fulfill({ json: { items: [] } });
    const body = route.request().postDataJSON() as Record<string, unknown>; posted.push(body);
    return route.fulfill({ status: 201, json: { id: 'req-1', exhibitionId: 'ex-1', layoutId: 'lay-A', layoutName: 'A안', layoutVersion: 1, requestedBy: { userId: bob.id, name: bob.name }, message: '', status: 'pending', decisionNote: null, decidedBy: null, createdAt: '2026-12-19T02:00:00Z', decidedAt: null,
      report: { status: 'queued', source: null, summary: '', highlights: [], concerns: [], facts: null, includedChat: !!body.includeChat, generatedAt: null } } });
  });
  return posted;
}

const readySummary = (extra: Partial<ChatSummary> = {}): ChatSummary => ({
  id: 'sum-1', exhibitionId: 'ex-1', status: 'ready', source: 'ai', summary: '입구 쪽 작품을 옮겨 동선을 넓히자는 의견이 모였습니다.',
  highlights: ['조각을 가운데로 옮기는 데 모두 동의했습니다.'], concerns: ['북쪽 벽 조명이 어둡다는 의견이 있습니다.'],
  messageCount: 3, participantCount: 2, upToSeq: 3, requestedBy: { userId: 'user-1', name: 'Alice' }, createdAt: '2026-12-19T01:05:00Z', generatedAt: '2026-12-19T01:05:10Z', ...extra,
});

// Stands in for the ADR-0015 server in dev builds: `window.__summaryState` holds the newest summary and the request count.
async function summaryServer(page: Page, initial: ChatSummary | null = null) {
  await page.addInitScript(start => {
    const state = { current: start as unknown, requests: 0 };
    Object.assign(window, { __summaryState: state, __MARU_CHAT_SUMMARY_SOURCE__: {
      latest: async () => state.current,
      request: async () => {
        state.requests++;
        state.current = { id: `sum-${state.requests + 1}`, exhibitionId: 'ex-1', status: 'queued', source: null, summary: '', highlights: [], concerns: [], messageCount: 3, participantCount: 2, upToSeq: 3,
          requestedBy: { userId: 'user-2', name: 'Bob' }, createdAt: '2026-12-19T01:06:00Z', generatedAt: null };
        return state.current;
      },
    } });
  }, initial);
}

const seeded: Array<[string, string, string]> = [['user-1', 'Alice', '입구가 좁아 보여요.'], ['user-2', 'Bob', '조각을 가운데로 옮기면 어떨까요?'], ['user-1', 'Alice', '좋아요, 그렇게 해요.']];

async function openChat(page: Page) {
  await page.getByRole('button', { name: /^전시 채팅/ }).click();
  const panel = page.getByRole('region', { name: '전시 채팅' });
  await expect(panel).toBeVisible();
  return panel;
}

test('the summary button sits left of the input, asks first with the AI notice, and waits for the server until it offers summaries', async ({ page }) => {
  const server = new FixtureServer(); await server.attach(page);
  let empty = true;
  await page.route('**/api/exhibitions/ex-1/chat/messages**', route => route.fulfill({ json: { items: empty ? [] : [{ id: 'msg-1', seq: 1, exhibitionId: 'ex-1', userId: 'user-1', userName: 'Alice', body: '안녕하세요', createdAt: '2026-12-19T01:00:00Z' }], hasMore: false } }));
  const summaryCalls: string[] = [];
  page.on('request', request => { if (/\/api\/.*\/chat\/summar/.test(request.url())) summaryCalls.push(request.url()); });
  await page.goto('/exhibitions/ex-1/editor');
  let panel = await openChat(page);
  const button = panel.getByRole('button', { name: '채팅 내용 요약' }), input = panel.getByRole('textbox', { name: '채팅 메시지' });
  // Nothing to summarize yet.
  await expect(button).toBeDisabled();
  const [buttonBox, inputBox] = [(await button.boundingBox())!, (await input.boundingBox())!];
  expect(buttonBox.x + buttonBox.width).toBeLessThanOrEqual(inputBox.x);
  expect(Math.abs((buttonBox.y + buttonBox.height / 2) - (inputBox.y + inputBox.height / 2))).toBeLessThan(2);

  empty = false; await page.reload(); panel = await openChat(page);
  await expect(button).toBeEnabled();
  await button.click();
  const confirm = panel.getByRole('group', { name: '채팅 내용 요약 확인' });
  await expect(confirm).toContainText('지금까지의 채팅을 요약할까요?');
  await expect(confirm).toContainText('채팅 내용을 외부 AI 서비스(Google)에 보내 요약합니다.');
  await confirm.getByRole('button', { name: '취소' }).click();
  await expect(confirm).toBeHidden(); await expect(input).toBeFocused();
  await button.click(); await confirm.getByRole('button', { name: '요약하기' }).click();
  // No summary API in the contract yet: nothing is sent, and the chat says it waits for the server.
  await expect(panel.getByRole('status').filter({ hasText: '채팅 요약은 서버 연결 후 사용할 수 있습니다.' })).toBeVisible();
  await expect(panel.getByRole('article', { name: '채팅 요약' })).toHaveCount(0);
  expect(summaryCalls).toEqual([]);
});

test('an edit member summarizes the chat, sees the card under the chat and proposes the layout from it with the chat included', async ({ page }) => {
  const server = new FixtureServer(); await server.attach(page, bob);
  await chatHistory(page, seeded); await summaryServer(page); const posted = await requests(page);
  await page.goto('/exhibitions/ex-1/editor');
  const panel = await openChat(page), button = panel.getByRole('button', { name: '채팅 내용 요약' });
  await button.click(); await panel.getByRole('button', { name: '요약하기' }).click();
  const card = panel.getByRole('article', { name: '채팅 요약' });
  await expect(card).toContainText('요약 만드는 중'); await expect(card).toContainText('대화를 요약하고 있습니다');
  await expect(button).toBeDisabled();
  await expect(panel.getByRole('button', { name: '시안 제안하기' })).toHaveCount(0);
  expect(await page.evaluate(() => (window as unknown as { __summaryState: { requests: number } }).__summaryState.requests)).toBe(1);

  // The summary is ready on the next read (every 3 s while it is being made).
  await page.evaluate(summary => { (window as unknown as { __summaryState: { current: unknown } }).__summaryState.current = summary; }, readySummary({ id: 'sum-2', requestedBy: { userId: 'user-2', name: 'Bob' } }));
  await expect(card).toContainText('AI 요약', { timeout: 10000 });
  await expect(card).toContainText('입구 쪽 작품을 옮겨 동선을 넓히자는 의견이 모였습니다.');
  await expect(card).toContainText('좋은 점'); await expect(card).toContainText('조각을 가운데로 옮기는 데 모두 동의했습니다.');
  await expect(card).toContainText('우려'); await expect(card).toContainText('북쪽 벽 조명이 어둡다는 의견이 있습니다.');
  await expect(card).toContainText('Bob 요청 · 메시지 3개 · 참여자 2명');
  await expect(button).toBeEnabled();
  // The card follows the last summarized message, and the link sits right under the card, styled as a link.
  const order = await panel.locator('ol > li').evaluateAll(items => items.map(item => item.classList.contains('v3-chat-summary-item') ? 'summary' : item.getAttribute('data-message-seq')));
  expect(order).toEqual(['1', '2', '3', 'summary']);
  const link = panel.getByRole('button', { name: '시안 제안하기' });
  const [cardBox, linkBox] = [(await card.boundingBox())!, (await link.boundingBox())!];
  expect(linkBox.y).toBeGreaterThanOrEqual(cardBox.y + cardBox.height); expect(linkBox.y - (cardBox.y + cardBox.height)).toBeLessThan(12);
  expect(await link.evaluate(element => getComputedStyle(element).textDecorationLine)).toBe('underline');

  await link.click();
  const dialog = page.getByRole('dialog', { name: '최종 시안 승인 요청 보내기' });
  await expect(dialog).toContainText('A안'); await expect(dialog).toContainText('채팅 요약에서 시작한 제안입니다.');
  await expect(dialog.getByRole('checkbox', { name: '팀 채팅도 보고서 요약에 포함' })).toBeChecked();
  await dialog.getByRole('button', { name: '요청 보내기' }).click();
  await expect.poll(() => posted[0]).toEqual({ layoutId: 'lay-A', message: '', includeChat: true });
});

test('every participant sees the newest summary when the chat opens; only those who can request a final layout get the proposal link', async ({ page }) => {
  const server = new FixtureServer(); await server.attach(page);
  await chatHistory(page, seeded); await summaryServer(page, readySummary({ source: 'rule' }));
  await page.goto('/exhibitions/ex-1/editor');
  const panel = await openChat(page), card = panel.getByRole('article', { name: '채팅 요약' });
  // The owner (Alice) did not ask for this view of it, but sees it; owners confirm directly, so no proposal link.
  await expect(card).toContainText('기본 요약'); await expect(card).toContainText('Alice 요청');
  await expect(panel.getByRole('button', { name: '시안 제안하기' })).toHaveCount(0);
  await expect(panel.getByRole('button', { name: '채팅 내용 요약' })).toBeEnabled();
});

test('a summary that could not be made says so and can be asked for again', async ({ page }) => {
  const server = new FixtureServer(); await server.attach(page, bob);
  await chatHistory(page, seeded); await summaryServer(page, readySummary({ status: 'failed', source: null, summary: '', highlights: [], concerns: [] }));
  await page.goto('/exhibitions/ex-1/editor');
  const panel = await openChat(page), card = panel.getByRole('article', { name: '채팅 요약' });
  await expect(card).toContainText('요약을 만들지 못했습니다. 다시 요약해 주세요.');
  await expect(panel.getByRole('button', { name: '시안 제안하기' })).toHaveCount(0);
  await panel.getByRole('button', { name: '채팅 내용 요약' }).click(); await panel.getByRole('button', { name: '요약하기' }).click();
  await expect(card).toContainText('요약 만드는 중');
});
