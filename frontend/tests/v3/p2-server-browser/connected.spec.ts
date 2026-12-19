import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { enter, exhibition, invite, mp4, publish, wallArtwork, write } from './helpers';
import { r3fState } from '../browser/r3f-state';

test('P2 server: server-side review rules without catalog review UI, real MP4 upload/playback, refreshed URL and server PDF', async ({ page, browser }) => {
  const show = await exhibition(page), context = await browser.newContext(), editor = await context.newPage();
  try {
    await invite(page, editor, show.id, 'edit');
    await editor.goto(`/exhibitions/${show.id}/editor`);
    await expect(editor.getByRole('status').filter({ hasText: '실시간 연결됨' })).toBeVisible();
    const clip = await mp4();
    await editor.getByRole('button', { name: '＋ 작품 등록' }).click();
    await editor.getByLabel('작품명', { exact: true }).fill('실제 MP4 영상');
    await editor.getByLabel('작품 종류').selectOption('video');
    await editor.getByLabel('작품 파일').setInputFiles({ name: 'real.mp4', mimeType: 'video/mp4', buffer: clip });
    await editor.getByRole('button', { name: '업로드하고 등록' }).click();
    await expect(editor.getByRole('dialog')).toHaveCount(0);
    const row = (target: typeof page) => target.getByRole('group', { name: '실제 MP4 영상 카탈로그 항목', exact: true });
    // ADR-0009: the catalog no longer shows review state or a review command; only edit and delete remain.
    await expect(row(editor)).not.toContainText('승인');
    await row(editor).getByRole('button', { name: '작품 더보기' }).click();
    await expect(row(editor).getByRole('group', { name: '실제 MP4 영상 작업' }).getByRole('button')).toHaveText(['작품 수정', '작품 삭제']);
    await editor.keyboard.press('Escape');
    await page.goto(`/exhibitions/${show.id}/editor`);
    await row(page).getByRole('button', { name: '작품 더보기' }).click();
    await expect(row(page).getByRole('group', { name: '실제 MP4 영상 작업' }).getByRole('button')).toHaveText(['작품 수정', '작품 삭제']);
    await page.keyboard.press('Escape');
    const scene = await (await page.request.get(`/api/layouts/${show.layoutId}/scene`)).json(), art = scene.artworks[0];
    // ADR-0009 (B): every upload, an edit member's included, is approved at once.
    expect(art.reviewStatus).toBe('approved');
    // The review API stays for contract compatibility and keeps its rules; drive them directly.
    expect((await write(editor, `/api/exhibitions/${show.id}/artworks/${art.id}/review`, { decision: 'approved' })).status()).toBe(403);
    expect((await write(page, `/api/exhibitions/${show.id}/artworks/${art.id}/review`, { decision: 'rejected', note: '작품 설명을 보완해 주세요.' })).status()).toBe(200);
    await editor.getByRole('button', { name: /실제 MP4 영상 MP4 영상/ }).click();
    await expect(editor.getByRole('button', { name: '배치 저장', exact: true })).toBeEnabled();
    await editor.getByRole('button', { name: '배치 저장', exact: true }).click();
    await expect(editor.getByRole('alert')).toContainText('ARTWORK_REJECTED');
    expect((await (await page.request.get(`/api/layouts/${show.layoutId}/scene`)).json()).placements).toHaveLength(0);
    expect((await write(page, `/api/exhibitions/${show.id}/artworks/${art.id}/review`, { decision: 'approved' })).status()).toBe(200);
    // A rejected write releases the draft and lock; select again after approval.
    await editor.getByRole('button', { name: /실제 MP4 영상 MP4 영상/ }).click();
    await editor.getByRole('button', { name: '배치 저장', exact: true }).click();
    await expect(editor.getByRole('button', { name: '배치 저장', exact: true })).toHaveCount(0);
    // A member asset URL fails once at the object store, then the real read-url endpoint refreshes it.
    let reads = 0;
    await editor.route(`**/api/assets/${art.assetId}/read-url`, async route => {
      reads++;
      if (reads === 1) { const response = await route.fetch(), data = await response.json(); const expired = new URL(data.url); expired.pathname += '-expired'; await route.fulfill({ json: { ...data, url: expired.href } }); }
      else await route.continue();
    });
    await editor.getByRole('link', { name: '3D 편집', exact: true }).click();
    await editor.bringToFront();
    try { await expect.poll(async () => (await r3fState(editor, '.v3-three canvas'))?.videos.some(video => video.ready >= 2 && video.width > 0 && video.time > 0)).toBe(true); }
    catch (error) { console.log('Video diagnostics', reads, await r3fState(editor, '.v3-three canvas'), await editor.locator('.v3-three').innerText()); throw error; }
    expect(reads).toBeGreaterThanOrEqual(2);
    const duplicate = await write(page, `/api/layouts/${show.layoutId}/duplicate`, { name: 'B 영상 시안' }); expect(duplicate.status()).toBe(201); const second = (await duplicate.json()).id;
    await page.goto(`/exhibitions/${show.id}/export?layout=${second}`);
    const downloaded = page.waitForEvent('download'); await page.getByRole('button', { name: '서버 PDF 다운로드' }).click();
    const download = await downloaded, bytes = await readFile((await download.path())!);
    expect(bytes.subarray(0, 4).toString()).toBe('%PDF'); expect(download.suggestedFilename()).toContain('B');
    expect((await (await page.request.get(`/api/exhibitions/${show.id}`)).json()).finalLayoutId).toBeNull();   // ADR-0016: nothing is final yet, and a PDF decides nothing
    const queued = await write(page, '/api/simulations/compare', { exhibitionId: show.id, layoutIds: [show.layoutId, second], visitorCount: 100, repetitions: 10, seed: 42, minStaySec: 15, maxStaySec: 60, arrivalsPerHour: 60, cellSizeM: .5 }); expect(queued.status()).toBe(202);
    const runId = (await queued.json()).runId;
    await page.getByLabel('PDF에 포함할 시뮬레이션 실행 ID (선택)', { exact: true }).fill(runId);
    const notReady = page.waitForResponse(response => response.url().includes('/report.pdf') && response.status() === 409);
    await page.getByRole('button', { name: '서버 PDF 다운로드' }).click(); await notReady;
    await expect(page.getByRole('alert')).toContainText('RESULTS_NOT_READY');
    await expect.poll(async () => (await (await page.request.get(`/api/simulations/${runId}`)).json()).status, { timeout: 90000 }).toBe('completed');
    const resultPDF = page.waitForEvent('download'); await page.getByRole('button', { name: '서버 PDF 다운로드' }).click();
    expect((await readFile((await (await resultPDF).path())!)).subarray(0, 4).toString()).toBe('%PDF');
    // An owner can reject an existing placement, but cannot publish that final layout.
    expect((await write(page, `/api/exhibitions/${show.id}/artworks/${art.id}/review`, { decision: 'rejected', note: '공개 전 확인' })).status()).toBe(200);
    await page.getByRole('button', { name: '관리', exact: true }).click();
    // ADR-0016: the owner picks the final layout first; a new exhibition has none.
    const finalPick = page.getByRole('combobox', { name: '최종 시안', exact: true });
    await finalPick.selectOption(show.layoutId); await expect(finalPick).toHaveValue(show.layoutId);
    await page.getByRole('button', { name: '확정 시안 공개', exact: true }).click();
    await expect(page.getByRole('dialog').getByRole('alert')).toContainText('ARTWORK_NOT_APPROVED');
    await page.getByRole('dialog').getByRole('button', { name: '닫기', exact: true }).click();
    expect((await write(page, `/api/exhibitions/${show.id}/artworks/${art.id}/review`, { decision: 'approved' })).status()).toBe(200);
    await publish(page, show);
    const guestContext = await browser.newContext(), guest = await guestContext.newPage(), paths: string[] = [];
    guest.on('request', request => { if (new URL(request.url()).pathname.startsWith('/api/')) paths.push(new URL(request.url()).pathname); });
    try {
      await enter(guest, show.id);
      await expect.poll(async () => (await r3fState(guest, '.v3-visitor-canvas canvas'))?.videos.some(video => video.ready >= 2 && video.width > 0)).toBe(true);
      await guest.getByRole('combobox', { name: '관람 작품 선택' }).selectOption(art.id);
      await expect(guest.getByRole('dialog', { name: '작품 정보' }).locator('video')).toBeVisible();
      await guest.getByRole('dialog', { name: '작품 정보' }).getByRole('button', { name: '닫기', exact: true }).click();
      await guest.getByRole('button', { name: '동의 철회·기록 삭제' }).click();
      expect(paths.some(path => path.startsWith('/api/assets') || path.includes('/lighting') || path.includes('/chat/'))).toBe(false);
    } finally { await guestContext.close(); }
    await test.info().attach('server-pdf.pdf', { body: bytes, contentType: 'application/pdf' });
  } finally { await context.close(); }
});

test('P2 server: view-member chat deduplicates POST/WS, pages history and catches up after reconnect', async ({ page, browser }) => {
  const show = await exhibition(page), context = await browser.newContext(), member = await context.newPage();
  try {
    await wallArtwork(page, show);
    await invite(page, member, show.id, 'view');
    for (let index = 0; index < 103; index++) expect((await write(page, `/api/exhibitions/${show.id}/chat/messages`, { body: `이력 ${index + 1}` })).status()).toBe(201);
    await member.addInitScript(() => { const Native = window.WebSocket, sockets: WebSocket[] = []; (window as any).closeChatSockets = () => sockets.forEach(socket => socket.close(1000)); window.WebSocket = class extends Native { constructor(url: string | URL, protocols?: string | string[]) { super(url, protocols); sockets.push(this); } }; });
    const cursors: number[] = []; member.on('request', request => { const url = new URL(request.url()); if (request.method() === 'GET' && url.pathname.endsWith('/chat/messages')) cursors.push(Number(url.searchParams.get('afterSeq'))); });
    await page.goto(`/exhibitions/${show.id}/editor`); await member.goto(`/exhibitions/${show.id}/editor`);
    const chat = (target: typeof page) => target.locator('.v3-chat');
    const openChat = (target: typeof page) => target.getByRole('button', { name: /^전시 채팅/ }).click();
    await openChat(page); await openChat(member);
    await expect(chat(member).locator('li')).toHaveCount(103); expect(cursors.some(cursor => cursor > 0)).toBe(true);
    await chat(page).getByLabel('채팅 메시지', { exact: true }).fill('소유자의 메시지'); await chat(page).getByRole('button', { name: '메시지 보내기' }).click();
    await expect(chat(member).locator('li').filter({ hasText: '소유자의 메시지' })).toHaveCount(1);
    await chat(member).getByLabel('채팅 메시지', { exact: true }).fill('<img src=x onerror=alert(1)>'); await chat(member).getByRole('button', { name: '메시지 보내기' }).click();
    await expect(chat(page).locator('li').filter({ hasText: '<img src=x onerror=alert(1)>' })).toHaveCount(1);
    await expect(chat(page).locator('li img')).toHaveCount(0);
    await member.evaluate(() => (window as any).closeChatSockets());
    const missed = await write(page, `/api/exhibitions/${show.id}/chat/messages`, { body: '재연결 보충 메시지' }); expect(missed.status()).toBe(201); const message = await missed.json();
    await expect(chat(member).locator('li').filter({ hasText: '재연결 보충 메시지' })).toHaveCount(1);
    expect(cursors.some(cursor => cursor > 0 && cursor < message.seq)).toBe(true);
    await publish(page, show);
    await expect(chat(member)).toContainText('공개 전시 · 채팅 자동 새로고침');
    if (!await chat(member).getByLabel('채팅 메시지', { exact: true }).isVisible()) await openChat(member);
    if (!await chat(page).getByLabel('채팅 메시지', { exact: true }).isVisible()) await openChat(page);
    await chat(member).getByLabel('채팅 메시지', { exact: true }).fill('공개 중 조회자 채팅'); await chat(member).getByRole('button', { name: '메시지 보내기' }).click();
    await expect(chat(page).locator('li').filter({ hasText: '공개 중 조회자 채팅' })).toHaveCount(1, { timeout: 10000 });
    const outsider = await browser.newContext();
    try { expect((await outsider.request.get(new URL(`/api/exhibitions/${show.id}/chat/messages`, page.url()).href)).status()).toBe(401); } finally { await outsider.close(); }
    await page.screenshot({ path: test.info().outputPath('member-chat.png'), fullPage: true });
  } finally { await context.close(); }
});

test('P2 server: lighting save, view synchronization, CAS conflict, duplicate and guest scene', async ({ page, browser }) => {
  const show = await exhibition(page), context = await browser.newContext(), viewer = await context.newPage();
  try {
    await wallArtwork(page, show);
    await invite(page, viewer, show.id, 'view');
    await page.goto(`/exhibitions/${show.id}/3d`); await viewer.goto(`/exhibitions/${show.id}/3d`);
    await page.locator('.v3-lighting summary').click(); await viewer.locator('.v3-lighting summary').click();
    const intensity = page.getByRole('slider', { name: '주광 밝기', exact: true });
    await expect(intensity).toBeEnabled(); await intensity.focus(); await intensity.press('End');
    const saved = page.waitForResponse(response => response.request().method() === 'PUT' && response.url().endsWith('/lighting'));
    await page.getByRole('button', { name: '조명 저장', exact: true }).click(); const first = await saved;
    expect(first.status()).toBe(200); expect(first.request().postDataJSON()).toMatchObject({ expectedVersion: 0, lighting: { directional: { intensity: 5 } } });
    await expect(viewer.getByRole('slider', { name: '주광 밝기', exact: true })).toHaveValue('5');
    await expect(viewer.getByRole('slider', { name: '주광 밝기', exact: true })).toBeDisabled();
    const lighting = await (await page.request.get(`/api/layouts/${show.layoutId}/lighting`)).json();
    expect((await write(viewer, `/api/layouts/${show.layoutId}/lighting`, { expectedVersion: lighting.version, lighting: lighting.lighting }, 'PUT')).status()).toBe(403);
    await page.reload(); await page.locator('.v3-lighting summary').click(); await expect(intensity).toHaveValue('5');
    let raced = false;
    await page.route(`**/api/layouts/${show.layoutId}/lighting`, async route => {
      if (route.request().method() === 'PUT' && !raced) {
        raced = true;
        const latest = await (await page.request.get(`/api/layouts/${show.layoutId}/lighting`)).json();
        expect((await page.request.put(`/api/layouts/${show.layoutId}/lighting`, { data: { expectedVersion: latest.version, lighting: { ...latest.lighting, directional: { ...latest.lighting.directional, intensity: 1 } } }, headers: { 'X-CSRF-Token': route.request().headers()['x-csrf-token'] } })).status()).toBe(200);
      }
      await route.continue();
    });
    await intensity.focus(); await intensity.press('Home');
    const conflict = page.waitForResponse(response => response.request().method() === 'PUT' && response.url().endsWith('/lighting') && response.status() === 409);
    await page.getByRole('button', { name: '조명 저장', exact: true }).click(); await conflict;
    await expect(page.locator('.v3-lighting').getByRole('alert')).toContainText('다른 참여자가 먼저');
    await expect(intensity).toHaveValue('1');
    await expect(page.getByRole('button', { name: '조명 저장', exact: true })).toBeDisabled();
    const copy = await write(page, `/api/layouts/${show.layoutId}/duplicate`, { name: '조명 복제 시안' }); expect(copy.status()).toBe(201);
    const duplicated = await (await page.request.get(`/api/layouts/${(await copy.json()).id}/lighting`)).json(); expect(duplicated.version).toBe(1); expect(duplicated.lighting.directional.intensity).toBe(1);
    await publish(page, show);
    const guestContext = await browser.newContext(), guest = await guestContext.newPage();
    try { await enter(guest, show.id); await expect.poll(async () => (await r3fState(guest, '.v3-visitor-canvas canvas'))?.directional[0]).toBe(1); await guest.getByRole('button', { name: '동의 철회·기록 삭제' }).click(); } finally { await guestContext.close(); }
    await expect(page.getByRole('button', { name: '조명 저장', exact: true })).toBeDisabled();
  } finally { await context.close(); }
});
