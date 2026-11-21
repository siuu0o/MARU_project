import { test, expect, type Page } from '@playwright/test';

async function account(page: Page, name: string) {
  const email = `${crypto.randomUUID()}@example.com`, password = 'invite-real-password-123';
  expect((await page.request.post('/api/auth/register', { data: { email, password, name } })).status()).toBe(201);
  expect((await page.request.post('/api/auth/login', { data: { email, password } })).status()).toBe(200);
}

test('real server invitePath opens UI acceptance; missing token is disabled and reuse is rejected', async ({ browser }) => {
  const owner = await browser.newContext(), guest = await browser.newContext();
  const a = await owner.newPage(), b = await guest.newPage();
  try {
    await account(a, '초대 관리자'); await account(b, '초대 참여자');
    const csrf = (await (await a.request.get('/api/auth/csrf')).json()).csrfToken;
    const created = await a.request.post('/api/exhibitions', { data: { title: '실제 초대 확인', widthM: 12, depthM: 8 }, headers: { 'X-CSRF-Token': csrf } });
    expect(created.status()).toBe(201); const show = await created.json();
    await a.goto(`/exhibitions/${show.id}/manage`); await a.getByRole('button', { name: '초대 링크 생성' }).click();
    const link = await a.getByLabel('1회용 초대 링크').inputValue();
    expect(new URL(link).pathname).toBe('/invitations/accept');
    await b.goto(link); await expect(b.getByRole('heading', { name: '전시 참여 초대', exact: true })).toBeVisible();
    const accepted = b.waitForResponse(r => new URL(r.url()).pathname === '/api/invitations/accept');
    await b.getByRole('button', { name: '초대 수락', exact: true }).click(); expect((await accepted).status()).toBe(200);
    await expect(b).toHaveURL(new RegExp(`/exhibitions/${show.id}/manage$`));
    await b.goto(link); await b.getByRole('button', { name: '초대 수락', exact: true }).click();
    await expect(b.getByRole('alert')).toContainText('INVITATION_EXPIRED');
    await b.goto('/invitations/accept');
    await expect(b.getByRole('button', { name: '초대 수락', exact: true })).toBeDisabled();
    await expect(b.getByRole('alert')).toContainText('초대 링크가 올바르지 않습니다.');
  } finally { await owner.close(); await guest.close(); }
});
