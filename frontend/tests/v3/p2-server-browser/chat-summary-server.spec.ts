import { test, expect } from '@playwright/test';
import { exhibition, invite, write } from './helpers';

// ADR-0015 against the real API, DB and worker. No AI provider is set in tests, so the worker makes the basic summary.
test('P2 server: an edit member summarizes the chat through the worker and proposes the layout with that summary', async ({ page, browser }) => {
  const show = await exhibition(page), context = await browser.newContext(), editor = await context.newPage();
  try {
    await invite(page, editor, show.id, 'edit');
    const second = await write(page, `/api/exhibitions/${show.id}/layouts`, { name: 'B안', empty: true }); expect(second.status()).toBe(201);
    const layoutId = (await second.json()).id as string;
    expect((await write(page, `/api/exhibitions/${show.id}/chat/messages`, { body: 'B안 동선이 더 짧아 보여요' })).status()).toBe(201);
    await editor.goto(`/exhibitions/${show.id}/editor?layout=${layoutId}`);
    await editor.getByRole('button', { name: /^전시 채팅/ }).click();
    const chat = editor.locator('.v3-chat');
    await expect(chat.locator('li').filter({ hasText: 'B안 동선이 더 짧아 보여요' })).toHaveCount(1);
    const asked = editor.waitForResponse(r => r.request().method() === 'POST' && new URL(r.url()).pathname.endsWith('/chat/summaries'));
    await chat.getByRole('button', { name: '채팅 내용 요약' }).click();
    await chat.getByRole('button', { name: '요약하기' }).click();
    const made = await asked; expect(made.status()).toBe(202);
    const summaryId = (await made.json()).summary.id as string;
    const card = chat.getByRole('article', { name: '채팅 요약' });
    await expect(card).toContainText('기본 요약', { timeout: 20000 });   // the worker finished it
    await expect(card).toContainText('메시지 1개');
    const proposed = editor.waitForRequest(r => r.method() === 'POST' && new URL(r.url()).pathname.endsWith('/final-layout/requests'));
    await chat.getByRole('button', { name: '시안 제안하기' }).click();   // the link sits right under the summary card
    const dialog = editor.getByRole('dialog').filter({ hasText: '채팅 요약에서 시작한 제안입니다' });
    await dialog.getByRole("button", { name: "요청 보내기", exact: true }).click();
    expect((await proposed).postDataJSON()).toMatchObject({ chatSummaryId: summaryId });
    // The report the worker then writes counts the chat from the summary, without reading the chat again.
    await expect.poll(async () => {
      const list = await (await page.request.get(`/api/exhibitions/${show.id}/final-layout/requests`)).json();
      return list.items[0]?.report?.facts?.chat ?? null;
    }, { timeout: 20000 }).toEqual({ messageCount: 1, participantCount: 1 });
  } finally { await context.close(); }
});
