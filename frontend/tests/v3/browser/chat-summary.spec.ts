import { test, expect, type Page } from '@playwright/test';
import { FixtureServer, bob } from './mock';
import type { ChatMessage, ChatSummary } from '../../../src/lib/api/generated/contract';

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
      report: { status: 'queued', source: null, summary: '', highlights: [], concerns: [], facts: null, includedChat: !!body.includeChat || !!body.chatSummaryId, generatedAt: null } } });
  });
  return posted;
}

const readySummary = (extra: Partial<ChatSummary> = {}): ChatSummary => ({
  id: 'sum-1', exhibitionId: 'ex-1', status: 'ready', source: 'ai', summary: '입구 쪽 작품을 옮겨 동선을 넓히자는 의견이 모였습니다.',
  highlights: ['조각을 가운데로 옮기는 데 모두 동의했습니다.'], concerns: ['북쪽 벽 조명이 어둡다는 의견이 있습니다.'],
  messageCount: 3, participantCount: 2, upToSeq: 3, requestedBy: { userId: 'user-1', name: 'Alice' }, createdAt: '2026-12-19T01:05:00Z', generatedAt: '2026-12-19T01:05:10Z', ...extra,
});

// ADR-0015 stub: GET …/chat/summaries/latest returns `state.current`; POST …/chat/summaries queues a new one (or answers `state.fail`).
async function summaryServer(page: Page, initial: ChatSummary | null = null) {
  const state = { current: initial, posts: [] as unknown[], fail: null as null | { status: number; code: string; message: string } };
  await page.route('**/api/exhibitions/ex-1/chat/summaries**', route => {
    const request = route.request();
    if (request.method() === 'GET') return route.fulfill({ json: { summary: state.current } });
    state.posts.push(request.postDataJSON());
    if (state.fail) return route.fulfill({ status: state.fail.status, json: { error: { code: state.fail.code, message: state.fail.message } } });
    state.current = { ...readySummary({ id: `sum-${state.posts.length + 1}`, requestedBy: { userId: 'user-2', name: 'Bob' } }), status: 'queued', source: null, summary: '', highlights: [], concerns: [], generatedAt: null };
    return route.fulfill({ status: 202, json: { summary: state.current } });
  });
  return state;
}

const seeded: Array<[string, string, string]> = [['user-1', 'Alice', '입구가 좁아 보여요.'], ['user-2', 'Bob', '조각을 가운데로 옮기면 어떨까요?'], ['user-1', 'Alice', '좋아요, 그렇게 해요.']];

async function openChat(page: Page) {
  await page.getByRole('button', { name: /^전시 채팅/ }).click();
  const panel = page.getByRole('region', { name: '전시 채팅' });
  await expect(panel).toBeVisible();
  return panel;
}

test('the summary button sits left of the input, needs messages, and asks first with the AI notice', async ({ page }) => {
  const server = new FixtureServer(); await server.attach(page);
  const summaries = await summaryServer(page);
  let empty = true;
  await page.route('**/api/exhibitions/ex-1/chat/messages**', route => route.fulfill({ json: { items: empty ? [] : [{ id: 'msg-1', seq: 1, exhibitionId: 'ex-1', userId: 'user-1', userName: 'Alice', body: '안녕하세요', createdAt: '2026-12-19T01:00:00Z' }], hasMore: false } }));
  await page.goto('/exhibitions/ex-1/editor');
  let panel = await openChat(page);
  const button = panel.getByRole('button', { name: '채팅 내용 요약' }), input = panel.getByRole('textbox', { name: '채팅 메시지' });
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
  // Cancelling sends nothing.
  expect(summaries.posts).toEqual([]);
});

test('an edit member summarizes the chat, sees the card under the chat and proposes the layout with that summary', async ({ page }) => {
  const server = new FixtureServer(); await server.attach(page, bob);
  await chatHistory(page, seeded); const summaries = await summaryServer(page); const posted = await requests(page);
  await page.goto('/exhibitions/ex-1/editor');
  const panel = await openChat(page), button = panel.getByRole('button', { name: '채팅 내용 요약' });
  await button.click(); await panel.getByRole('button', { name: '요약하기' }).click();
  await expect.poll(() => summaries.posts).toEqual([{}]);
  const card = panel.getByRole('article', { name: '채팅 요약' });
  await expect(card).toContainText('요약 만드는 중'); await expect(card).toContainText('대화를 요약하고 있습니다');
  await expect(button).toBeDisabled();
  await expect(panel.getByRole('button', { name: '시안 제안하기' })).toHaveCount(0);

  // The worker finishes; the chat reads the newest summary again every 3 s while one is being made.
  summaries.current = readySummary({ id: 'sum-2', requestedBy: { userId: 'user-2', name: 'Bob' } });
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
  await expect(dialog).toContainText('A안');
  await expect(dialog).toContainText('채팅 원문은 다시 보내지 않고, 채팅창의 요약만 보고서 자료로 씁니다.');
  await expect(dialog.getByRole('checkbox', { name: '채팅 요약을 보고서에 함께 넣기' })).toBeChecked();
  await dialog.getByRole('button', { name: '요청 보내기' }).click();
  // ADR-0015: the request names the summary instead of sending the chat again.
  await expect.poll(() => posted[0]).toEqual({ layoutId: 'lay-A', message: '', chatSummaryId: 'sum-2' });
});

test('a proposal from the summary can leave the chat out of the report', async ({ page }) => {
  const server = new FixtureServer(); await server.attach(page, bob);
  await chatHistory(page, seeded); await summaryServer(page, readySummary()); const posted = await requests(page);
  await page.goto('/exhibitions/ex-1/editor');
  const panel = await openChat(page);
  await panel.getByRole('button', { name: '시안 제안하기' }).click();
  const dialog = page.getByRole('dialog', { name: '최종 시안 승인 요청 보내기' });
  await dialog.getByRole('checkbox', { name: '채팅 요약을 보고서에 함께 넣기' }).uncheck();
  await dialog.getByRole('button', { name: '요청 보내기' }).click();
  await expect.poll(() => posted[0]).toEqual({ layoutId: 'lay-A', message: '', includeChat: false });
});

test('every participant sees the newest summary when the chat opens; only those who can request a final layout get the proposal link', async ({ page }) => {
  const server = new FixtureServer(); await server.attach(page);
  await chatHistory(page, seeded); await summaryServer(page, readySummary({ source: 'rule', summary: '메시지 3개, 참여자 2명의 대화입니다.', highlights: [], concerns: [] }));
  await page.goto('/exhibitions/ex-1/editor');
  const panel = await openChat(page), card = panel.getByRole('article', { name: '채팅 요약' });
  // The owner (Alice) sees it; owners confirm directly, so no proposal link.
  await expect(card).toContainText('기본 요약'); await expect(card).toContainText('메시지 3개, 참여자 2명의 대화입니다.'); await expect(card).toContainText('Alice 요청');
  await expect(card).not.toContainText('좋은 점'); await expect(card).not.toContainText('우려');
  await expect(panel.getByRole('button', { name: '시안 제안하기' })).toHaveCount(0);
  await expect(panel.getByRole('button', { name: '채팅 내용 요약' })).toBeEnabled();
});

test('a failed summary says so and can be asked for again; the daily limit is explained', async ({ page }) => {
  const server = new FixtureServer(); await server.attach(page, bob);
  await chatHistory(page, seeded); const summaries = await summaryServer(page, readySummary({ status: 'failed', source: null, summary: '', highlights: [], concerns: [] }));
  await page.goto('/exhibitions/ex-1/editor');
  const panel = await openChat(page), card = panel.getByRole('article', { name: '채팅 요약' });
  await expect(card).toContainText('요약을 만들지 못했습니다. 다시 요약해 주세요.');
  await expect(panel.getByRole('button', { name: '시안 제안하기' })).toHaveCount(0);
  summaries.fail = { status: 429, code: 'SUMMARY_LIMIT', message: '채팅 요약은 24시간에 20회까지 만들 수 있습니다.' };
  await panel.getByRole('button', { name: '채팅 내용 요약' }).click(); await panel.getByRole('button', { name: '요약하기' }).click();
  await expect(panel.getByRole('status').filter({ hasText: '24시간에 20회' })).toBeVisible();
  await expect(card).toContainText('요약을 만들지 못했습니다');
  summaries.fail = null;
  await panel.getByRole('button', { name: '채팅 내용 요약' }).click(); await panel.getByRole('button', { name: '요약하기' }).click();
  await expect(card).toContainText('요약 만드는 중');
});
