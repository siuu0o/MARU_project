import { test, expect } from '@playwright/test';
import { exhibition, invite, wallArtwork, write } from './helpers';

// A description one account writes must be what another account sees when it opens 작품 수정, without a reload.
test('P2 server: an artwork description written by the owner shows up in an edit member\'s edit form', async ({ page, browser }) => {
  const show = await exhibition(page), context = await browser.newContext(), editor = await context.newPage();
  try {
    await invite(page, editor, show.id, 'edit');
    await wallArtwork(page, show);
    await editor.goto(`/exhibitions/${show.id}/editor`);
    await expect(editor.getByRole('status').filter({ hasText: '실시간 연결됨' })).toBeVisible();
    const row = editor.getByRole('group', { name: '공개 가능한 회화 카탈로그 항목', exact: true });
    await expect(row).toBeVisible();
    const art = (await (await page.request.get(`/api/exhibitions/${show.id}/artworks`)).json()).items[0];
    const refreshed = editor.waitForResponse(r => r.request().method() === 'GET' && new URL(r.url()).pathname.endsWith('/scene'));
    expect((await write(page, `/api/exhibitions/${show.id}/artworks/${art.id}`, { title: art.title, description: '캔버스에 유채, 소유자가 쓴 설명' }, 'PATCH')).status()).toBe(200);
    await refreshed;
    await row.getByRole('button', { name: '작품 더보기' }).click();
    await row.getByRole('button', { name: '작품 수정' }).click();
    await expect(editor.getByLabel('작품 설명')).toHaveValue('캔버스에 유채, 소유자가 쓴 설명');
  } finally { await context.close(); }
});
