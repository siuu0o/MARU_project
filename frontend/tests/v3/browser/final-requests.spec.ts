import { test, expect, type Page } from '@playwright/test';
import { FixtureServer, alice, bob } from './mock';
import type { ChatSummary, FinalLayoutRequest, FinalRequestReport, User } from '../../../src/lib/api/generated/contract';

const queued = (): FinalRequestReport => ({ status: 'queued', source: null, summary: '', highlights: [], concerns: [], facts: null, includedChat: false, generatedAt: null });
const ready = (source: 'ai' | 'rule'): FinalRequestReport => ({
  status: 'ready', source, summary: '입구 쪽 혼잡이 줄어드는 배치입니다.', highlights: ['동선이 짧아졌습니다.'], concerns: ['구석 작품의 방문이 적습니다.'],
  facts: { placementCount: 3, observation: null, chat: null, simulation: { runId: 'run-1', engineVersion: 'maru-a-star-1.3.0', visitorCount: 80, repetitions: 3, meanTravelDistanceM: 42.36, meanTravelTimeSec: 135.6, meanCongestionWaitSec: 12,
    artworks: [{ artworkId: 'art-1', title: '테스트 벽면 회화', visitRate: 0.734, meanStaySec: 31 }] } },
  includedChat: false, generatedAt: '2026-12-19T05:00:00Z',
});

function addLayoutB(server: FixtureServer) {
  const scene = structuredClone(server.scenes['lay-A']); scene.layout = { ...scene.layout, id: 'lay-B', name: 'B안', version: 1 }; server.scenes['lay-B'] = scene;
}

// A chat with one message and a finished summary of it (ADR-0015): requests start from its "시안 제안하기".
async function summarizedChat(page: Page) {
  await page.route('**/api/exhibitions/ex-1/chat/messages**', route => route.fulfill({ json: { items: [{ id: 'msg-1', seq: 1, exhibitionId: 'ex-1', userId: bob.id, userName: bob.name, body: '입구 쪽을 넓히면 좋겠어요.', createdAt: '2026-12-19T01:00:00Z' }], hasMore: false } }));
  const summary: ChatSummary = { id: 'sum-1', exhibitionId: 'ex-1', status: 'ready', source: 'ai', summary: '입구 쪽 동선을 넓히자는 의견입니다.', highlights: [], concerns: [],
    messageCount: 1, participantCount: 1, upToSeq: 1, requestedBy: { userId: bob.id, name: bob.name }, createdAt: '2026-12-19T01:05:00Z', generatedAt: '2026-12-19T01:05:10Z' };
  await page.route('**/api/exhibitions/ex-1/chat/summaries**', route => route.fulfill({ json: { summary } }));
  await page.getByRole('button', { name: /^전시 채팅/ }).click();
  return page.getByRole('region', { name: '전시 채팅' });
}

// In-memory stub of the ADR-0010/0011 endpoints on top of the fixture server.
async function requestServer(page: Page, server: FixtureServer) {
  const items: FinalLayoutRequest[] = [], calls: Array<{ method: string; path: string; body: Record<string, unknown> | null }> = [];
  const make = (layoutId: string, by: User, extra: Partial<FinalLayoutRequest> = {}) => {
    const layout = server.scenes[layoutId].layout;
    const item: FinalLayoutRequest = { id: `req-${items.length + 1}`, exhibitionId: 'ex-1', layoutId, layoutName: layout.name, layoutVersion: layout.version, requestedBy: { userId: by.id, name: by.name },
      message: '', status: 'pending', decisionNote: null, decidedBy: null, createdAt: new Date(Date.UTC(2026, 11, 19, 1, items.length)).toISOString(), decidedAt: null, report: queued(), ...extra };
    items.push(item); return item;
  };
  await page.route('**/api/exhibitions/ex-1/final-layout/requests**', async route => {
    const request = route.request(), method = request.method(), path = new URL(request.url()).pathname, body = method === 'GET' || method === 'DELETE' ? null : request.postDataJSON() as Record<string, unknown>;
    if (method !== 'GET') calls.push({ method, path, body });
    if (method === 'GET') return route.fulfill({ json: { items } });
    if (method === 'POST' && path.endsWith('/requests')) return route.fulfill({ status: 201, json: make(String(body!.layoutId), bob, { message: String(body!.message ?? ''), report: { ...queued(), includedChat: !!body!.includeChat } }) });
    const item = items.find(entry => entry.id === path.split('/')[6])!;
    if (method === 'DELETE') { item.status = 'withdrawn'; return route.fulfill({ json: { request: item } }); }
    if (path.endsWith('/report')) { item.report = { ...queued(), includedChat: !!body!.includeChat }; return route.fulfill({ status: 202, json: { request: item } }); }
    const show = server.scenes['lay-A'].exhibition;
    Object.assign(item, { status: body!.decision, decisionNote: body!.decision === 'rejected' ? body!.note : null, decidedBy: { userId: alice.id, name: alice.name }, decidedAt: '2026-12-19T06:00:00Z' });
    if (body!.decision === 'approved') { show.finalLayoutId = item.layoutId; show.version++; }
    return route.fulfill({ json: { request: item, exhibition: show } });
  });
  return { items, calls, make };
}

test('an edit member proposes the layout from the chat summary, sees the report arrive and can withdraw', async ({ page }) => {
  const server = new FixtureServer(); await server.attach(page, bob);
  const api = await requestServer(page, server);
  await page.goto('/exhibitions/ex-1/editor');
  // ADR-0015: the editor has no request button; the only way in is the chat summary's "시안 제안하기".
  const bar = page.getByRole('region', { name: '최종 시안 승인' });
  await expect(bar).toHaveCount(0);
  await expect(page.getByRole('button', { name: '최종 시안으로 요청' })).toHaveCount(0);
  const chatPanel = await summarizedChat(page);
  await chatPanel.getByRole('button', { name: '시안 제안하기' }).click();
  const dialog = page.getByRole('dialog', { name: '최종 시안 승인 요청 보내기' });
  await expect(dialog).toContainText('A안');
  await expect(dialog).toContainText('채팅 원문은 다시 보내지 않고, 채팅창의 요약만 보고서 자료로 씁니다.');
  await expect(dialog.getByRole('checkbox', { name: '채팅 요약을 보고서에 함께 넣기' })).toBeChecked();
  await dialog.getByRole('textbox', { name: /요청 메시지/ }).fill('입구 혼잡이 줄었습니다.');
  await dialog.getByRole('button', { name: '요청 보내기' }).click();
  await expect.poll(() => api.calls[0]).toEqual({ method: 'POST', path: '/api/exhibitions/ex-1/final-layout/requests', body: { layoutId: 'lay-A', message: '입구 혼잡이 줄었습니다.', chatSummaryId: 'sum-1' } });

  const sheet = page.getByRole('dialog', { name: '최종 시안 승인 요청' }), detail = sheet.getByRole('article');
  const report = detail.getByRole('region', { name: '요약 보고서' });
  await expect(report).toContainText('보고서 만드는 중');
  api.items[0].report = ready('rule');
  await expect(report).toContainText('기본 요약', { timeout: 10000 });
  await expect(report).toContainText('입구 쪽 혼잡이 줄어드는 배치입니다.');
  await expect(detail.getByRole('button', { name: '승인', exact: true })).toHaveCount(0);
  await detail.getByRole('button', { name: '요청 철회' }).click();
  await expect(detail).toContainText('철회됨');
  expect(api.calls.at(-1)).toMatchObject({ method: 'DELETE', path: '/api/exhibitions/ex-1/final-layout/requests/req-1' });
  await sheet.getByRole('button', { name: '닫기' }).click();
  // After withdrawing, the bar keeps only the history; a new request again starts from the chat.
  await expect(bar.getByRole('button', { name: '요청 기록 1건' })).toBeVisible();
  await expect(page.getByRole('button', { name: '최종 시안으로 요청' })).toHaveCount(0);
  await expect(chatPanel.getByRole('button', { name: '시안 제안하기' })).toBeVisible();
});

test('the owner reviews requests in the management sheet, needs a reason to reject and approving makes the layout final', async ({ page }) => {
  const server = new FixtureServer(); addLayoutB(server); await server.attach(page);
  const api = await requestServer(page, server);
  api.make('lay-A', bob, { message: 'A안으로 해 주세요', report: ready('ai') });
  api.make('lay-B', bob, { report: ready('rule') });
  await page.goto('/exhibitions/ex-1/editor');
  // The owner no longer gets a review bar over the editor; the 관리 button carries the pending count.
  await expect(page.getByRole('region', { name: '최종 시안 승인', exact: true })).toHaveCount(0);
  const manage = page.getByRole('button', { name: '관리, 최종 시안 승인 요청 2건 대기' });
  await expect(manage).toContainText('2');
  await manage.click();
  const management = page.getByRole('dialog', { name: '전시 상세 관리' });
  const card = management.getByRole('region', { name: '최종 시안 승인 요청' });
  await expect(card).toContainText('대기 2건');
  await expect(card.getByRole('listitem')).toHaveCount(2);
  await page.screenshot({ path: test.info().outputPath('management-final-requests.png') });
  await card.getByRole('button', { name: 'B안 승인 요청 검토하기' }).click();

  const sheet = page.getByRole('dialog', { name: '최종 시안 승인 요청' }), detail = sheet.getByRole('article');
  await expect(detail.getByRole('heading', { name: 'B안' })).toBeVisible();
  await detail.getByRole('button', { name: '반려', exact: true }).click();
  const reject = detail.getByRole('button', { name: '반려하기' });
  await expect(reject).toBeDisabled();
  await detail.getByRole('textbox', { name: '반려 사유' }).fill('동선이 깁니다.'); await reject.click();
  await expect(detail).toContainText('반려됨'); await expect(detail).toContainText('동선이 깁니다.');
  expect(api.calls.at(-1)).toEqual({ method: 'POST', path: '/api/exhibitions/ex-1/final-layout/requests/req-2/decision', body: { decision: 'rejected', note: '동선이 깁니다.', expectedVersion: 1 } });

  await sheet.getByRole('navigation', { name: '승인 요청 목록' }).getByRole('button', { name: /A안/ }).click();
  await expect(detail.getByRole('heading', { name: 'A안' })).toBeVisible();
  await expect(detail).toContainText('A안으로 해 주세요');
  const report = detail.getByRole('region', { name: '요약 보고서' });
  await expect(report).toContainText('AI 요약');
  for (const text of ['입구 쪽 혼잡이 줄어드는 배치입니다.', '동선이 짧아졌습니다.', '구석 작품의 방문이 적습니다.', '42.4 m', '2분 16초', '12초', '관람객 80명 · 3회 반복', '기록 없음', '포함하지 않음']) await expect(report).toContainText(text);
  await expect(report.getByRole('row', { name: /테스트 벽면 회화/ })).toContainText('73%');
  await detail.getByRole('button', { name: '승인', exact: true }).click();
  await expect(detail).toContainText('승인됨');
  expect(api.calls.at(-1)).toEqual({ method: 'POST', path: '/api/exhibitions/ex-1/final-layout/requests/req-1/decision', body: { decision: 'approved', expectedVersion: 1 } });
  // Escape closes only the review sheet stacked on the management sheet.
  await page.keyboard.press('Escape');
  await expect(sheet).toHaveCount(0);
  await expect(management).toBeVisible();
  await expect(card.getByRole('listitem').filter({ hasText: 'A안' })).toContainText('승인됨');
  await expect(card.getByRole('listitem').filter({ hasText: 'B안' })).toContainText('반려됨');
  await expect(card).not.toContainText('대기');
  await expect(management.locator('.manage-info-grid')).toContainText('A안');
  await management.getByRole('button', { name: '닫기', exact: true }).click();
  await expect(page.getByRole('group', { name: '배치 시안' }).getByRole('button', { name: 'A안 · 확정' })).toBeVisible();
  await expect(page.getByRole('button', { name: '관리', exact: true })).toBeVisible();
});

test('a request that arrives over WS shows up at once and approval is blocked when the layout changed since', async ({ page }) => {
  const server = new FixtureServer(); await server.attach(page);
  const api = await requestServer(page, server);
  await page.goto('/exhibitions/ex-1/editor');
  await expect(page.getByRole('status').filter({ hasText: '실시간 연결됨' })).toBeVisible();
  await expect(page.getByRole('button', { name: '관리', exact: true })).toBeVisible();
  const item = api.make('lay-A', bob, { report: ready('rule'), layoutVersion: 2 });
  server['broadcast']('finalRequest.changed', { request: item });
  await page.getByRole('button', { name: '관리, 최종 시안 승인 요청 1건 대기' }).click();
  const management = page.getByRole('dialog', { name: '전시 상세 관리' });
  await management.getByRole('region', { name: '최종 시안 승인 요청' }).getByRole('button', { name: 'A안 승인 요청 검토하기' }).click();
  const detail = page.getByRole('dialog', { name: '최종 시안 승인 요청' }).getByRole('article');
  await expect(detail.getByRole('note')).toContainText('배치가 바뀌었습니다');
  await expect(detail.getByRole('button', { name: '승인', exact: true })).toBeDisabled();
  await expect(detail.getByRole('button', { name: '반려', exact: true })).toBeEnabled();
  await detail.getByRole('button', { name: '보고서 다시 만들기' }).click();
  await expect.poll(() => api.calls.at(-1)).toEqual({ method: 'POST', path: '/api/exhibitions/ex-1/final-layout/requests/req-1/report', body: { includeChat: false } });
  await expect(detail.getByRole('region', { name: '요약 보고서' })).toContainText('보고서 만드는 중');
  // 시안 보기 leaves both sheets for the requested layout.
  await detail.getByRole('button', { name: '시안 보기' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(new URL(page.url()).searchParams.get('layout')).toBe('lay-A');
});

test('while public the edit member cannot send a request', async ({ page }) => {
  const server = new FixtureServer(); server.scenes['lay-A'].exhibition.visibility = 'public'; server.scenes['lay-A'].exhibition.finalLayoutId = null;
  addLayoutB(server); await server.attach(page, bob);
  await requestServer(page, server);
  await page.goto('/exhibitions/ex-1/editor');
  const chatPanel = await summarizedChat(page);
  await expect(chatPanel.getByRole('article', { name: '채팅 요약' })).toBeVisible();
  await expect(chatPanel.getByRole('button', { name: '시안 제안하기' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: '최종 시안으로 요청' })).toHaveCount(0);
});

test('several layouts go up for approval at once, also while the final layout is the one open', async ({ page }) => {
  const server = new FixtureServer(); addLayoutB(server);
  const third = structuredClone(server.scenes['lay-A']); third.layout = { ...third.layout, id: 'lay-C', name: 'C안', version: 1 }; server.scenes['lay-C'] = third;
  server.scenes['lay-A'].exhibition.finalLayoutId = 'lay-A';
  await server.attach(page, bob);
  const api = await requestServer(page, server);
  await page.goto('/exhibitions/ex-1/editor?layout=lay-A');
  const chatPanel = await summarizedChat(page);
  // The open layout is already final; the proposal link stays because other layouts can still be put up.
  await chatPanel.getByRole('button', { name: '시안 제안하기' }).click();
  const dialog = page.getByRole('dialog', { name: '최종 시안 승인 요청 보내기' }), pick = dialog.getByRole('group', { name: /보고서에 올릴 시안/ });
  await expect(pick.getByRole('checkbox')).toHaveCount(2);
  await expect(pick.getByRole('checkbox', { name: 'A안' })).toHaveCount(0);
  await expect(dialog.getByRole('button', { name: '요청 보내기' })).toBeDisabled();
  await pick.getByRole('checkbox', { name: 'B안' }).check(); await pick.getByRole('checkbox', { name: 'C안' }).check();
  await dialog.getByRole('button', { name: '시안 2개 요청 보내기' }).click();
  await expect.poll(() => api.calls.map(call => call.body)).toEqual([{ layoutId: 'lay-B', message: '', chatSummaryId: 'sum-1' }, { layoutId: 'lay-C', message: '', chatSummaryId: 'sum-1' }]);
  const sheet = page.getByRole('dialog', { name: '최종 시안 승인 요청' });
  await expect(sheet.getByRole('navigation', { name: '승인 요청 목록' }).getByRole('button')).toHaveCount(2);
  await sheet.getByRole('button', { name: '닫기' }).click().catch(() => page.keyboard.press('Escape'));
  // Both wait for a decision now, so the link shows the open requests instead of asking again.
  await chatPanel.getByRole('button', { name: '시안 제안하기' }).click();
  await expect(page.getByRole('dialog', { name: '최종 시안 승인 요청', exact: true })).toBeVisible();
  expect(api.calls).toHaveLength(2);
});

test('the owner can go back to no final layout from the management sheet (ADR-0017)', async ({ page }) => {
  const server = new FixtureServer(); addLayoutB(server); server.scenes['lay-A'].exhibition.finalLayoutId = 'lay-A'; await server.attach(page);
  await requestServer(page, server);
  const sent: unknown[] = [];
  await page.route('**/api/exhibitions/ex-1/final-layout', async route => {
    sent.push(route.request().postDataJSON());
    const show = server.scenes['lay-A'].exhibition; show.finalLayoutId = null; show.version++;
    await route.fulfill({ json: show });
  });
  await page.goto('/exhibitions/ex-1/editor');
  await page.getByRole('button', { name: /^관리/ }).click();
  const pick = page.getByRole('combobox', { name: '최종 시안', exact: true });
  await expect(pick).toHaveValue('lay-A');
  await pick.selectOption({ label: '선택 안 함' });
  await expect.poll(() => sent).toEqual([{ expectedVersion: 1, layoutId: null }]);
});
