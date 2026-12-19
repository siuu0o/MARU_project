import { test, expect, type Page } from '@playwright/test';
import { FixtureServer, bob } from './mock';

// ADR-0016 stub on top of the fixture server: DELETE /api/exhibitions/ex-1 → 204, then the exhibition answers 404 and leaves the list.
async function deletion(page: Page) {
  const state = { deleted: false, calls: [] as string[] };
  await page.route(url => url.pathname === '/api/exhibitions', route => state.deleted && route.request().method() === 'GET' ? route.fulfill({ json: { items: [] } }) : route.fallback());
  await page.route(url => url.pathname === '/api/exhibitions/ex-1', route => {
    const method = route.request().method();
    if (method === 'DELETE') { state.calls.push(method); state.deleted = true; return route.fulfill({ status: 204, body: '' }); }
    if (state.deleted) return route.fulfill({ status: 404, json: { error: { code: 'NOT_FOUND', message: '전시를 찾을 수 없습니다.', details: {} }, requestId: 'test-request' } });
    return route.fallback();
  });
  return state;
}

async function openSheet(page: Page) {
  await page.goto('/mine');
  await page.getByRole('button', { name: '전시 관리', exact: true }).click();
  const sheet = page.getByRole('dialog', { name: '전시 상세 관리' });
  await expect(sheet.getByRole('heading', { name: '참여자 및 권한 관리' })).toBeVisible();
  return sheet;
}

test('the owner deletes an exhibition only after typing its name, then lands on an empty list', async ({ page }) => {
  const server = new FixtureServer(); await server.attach(page);
  const state = await deletion(page);
  const sheet = await openSheet(page);
  const zone = sheet.getByRole('region', { name: '전시 삭제' });
  await expect(zone).toContainText('영구히 지웁니다. 되돌릴 수 없습니다.');

  // Cancelling sends nothing.
  await zone.getByRole('button', { name: '전시 삭제' }).click();
  let dialog = page.getByRole('dialog', { name: '전시 삭제', exact: true });
  await expect(dialog).toContainText('MARU 검증 전시 전시를 영구히 삭제합니다.');
  await expect(dialog).toContainText('시뮬레이션 결과와 관람 기록');
  await dialog.getByRole('button', { name: '취소' }).click();
  await expect(dialog).toHaveCount(0);
  expect(state.calls).toEqual([]);

  await zone.getByRole('button', { name: '전시 삭제' }).click();
  dialog = page.getByRole('dialog', { name: '전시 삭제', exact: true });
  const confirm = dialog.getByRole('button', { name: '영구 삭제' }), name = dialog.getByLabel('삭제할 전시 이름');
  await expect(confirm).toBeDisabled();
  await name.fill('MARU 검증');
  await expect(confirm).toBeDisabled();
  await name.fill('MARU 검증 전시');
  await expect(confirm).toBeEnabled();
  await confirm.click();
  await expect.poll(() => state.calls).toEqual(['DELETE']);
  await expect(page).toHaveURL('/mine');
  await expect(page.getByRole('alert').filter({ hasText: '전시를 삭제했습니다.' })).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByText('참여 중인 전시가 없습니다.')).toBeVisible();
});

test('an edit member sees no delete area', async ({ page }) => {
  const server = new FixtureServer(); await server.attach(page, bob);
  const sheet = await openSheet(page);
  await expect(sheet.getByRole('region', { name: '전시 삭제' })).toHaveCount(0);
  await expect(sheet.getByRole('button', { name: '전시 삭제' })).toHaveCount(0);
});

test('a public exhibition must be made private before it can be deleted', async ({ page }) => {
  const server = new FixtureServer(); server.scenes['lay-A'].exhibition.visibility = 'public'; await server.attach(page);
  const sheet = await openSheet(page);
  const zone = sheet.getByRole('region', { name: '전시 삭제' });
  await expect(zone).toContainText('공개 중인 전시는 먼저 비공개로 바꿔야 삭제할 수 있습니다.');
  await expect(zone.getByRole('button', { name: '전시 삭제' })).toBeDisabled();
});

test('a participant in the editor is sent to the list when the exhibition is deleted (close 4404, then 404)', async ({ page }) => {
  const server = new FixtureServer(); await server.attach(page, bob);
  const state = await deletion(page);
  await page.goto('/exhibitions/ex-1/editor');
  await expect(page.getByRole('status').filter({ hasText: '실시간 연결됨' }).first()).toBeVisible();
  // The owner deleted it elsewhere: the server closes this exhibition's sockets with 4404 and REST answers 404.
  state.deleted = true;
  for (const connection of server.sockets) await connection.ws.close({ code: 4404, reason: 'exhibition deleted' });
  await expect(page).toHaveURL('/mine');
  await expect(page.getByRole('alert').filter({ hasText: '삭제되었거나 접근할 수 없는 전시입니다.' })).toBeVisible();
  await expect(page.getByText('참여 중인 전시가 없습니다.')).toBeVisible();
});
