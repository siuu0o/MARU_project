import { expect, type Page } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import { readFile } from 'node:fs/promises';
import { r3fState } from '../browser/r3f-state';
const tokens = new WeakMap<Page, string>();
const watched = new WeakSet<Page>();
export async function account(page: Page, name: string) {
  tokens.delete(page);
  if (!watched.has(page)) { watched.add(page); page.on('response', response => { if (new URL(response.url()).pathname === '/api/auth/csrf' && response.ok()) void response.json().then(data => tokens.set(page, data.csrfToken)); }); }
  const email = `${crypto.randomUUID()}@example.com`, password = 'p2-connected-password-123';
  expect((await page.request.post('/api/auth/register', { data: { email, password, name } })).status()).toBe(201);
  return { email, password };
}
export async function write(page: Page, path: string, data: object, method = 'POST') {
  let csrf = tokens.get(page);
  if (!csrf) { csrf = (await (await page.request.get('/api/auth/csrf')).json()).csrfToken as string; tokens.set(page, csrf); }
  return page.request.fetch(path, { method, data, headers: { 'X-CSRF-Token': csrf } });
}
export async function exhibition(page: Page) {
  const credentials = await account(page, 'P2 소유자');
  const response = await write(page, '/api/exhibitions', { title: 'P2 연결 검증 전시', widthM: 12, depthM: 8 });
  expect(response.status()).toBe(201);
  return { ...await response.json() as { id: string; layoutId: string }, credentials };
}
export async function invite(owner: Page, member: Page, id: string, role: 'view' | 'edit') {
  await account(member, role === 'view' ? 'P2 조회자' : 'P2 편집자');
  const response = await write(owner, `/api/exhibitions/${id}/invitations`, { role, expiresInDays: 7 });
  expect(response.status()).toBe(201);
  const token = new URL((await response.json()).invitePath, 'http://localhost').searchParams.get('token');
  expect((await write(member, '/api/invitations/accept', { inviteToken: token })).status()).toBe(200);
}
export async function publish(page: Page, show: { id: string; layoutId: string }) {
  let data = await (await page.request.get(`/api/exhibitions/${show.id}`)).json();
  const final = await write(page, `/api/exhibitions/${show.id}/final-layout`, { expectedVersion: data.version, layoutId: show.layoutId }, 'PUT');
  expect(final.status()).toBe(200); data = await final.json();
  const response = await write(page, `/api/exhibitions/${show.id}/visibility`, { expectedVersion: data.version, visibility: 'public' }, 'PATCH');
  expect(response.status()).toBe(200);
}
export async function enter(page: Page, id: string) {
  await page.bringToFront();
  await page.goto(`/public/exhibitions/${id}`); await page.getByRole('button', { name: '관람 동의 안내' }).click();
  await page.getByRole('checkbox').check();
  await page.getByRole('button', { name: '동의하고 3D 관람 시작' }).click();
  await expect(page.locator('.v3-visitor-canvas canvas')).toBeVisible();
  await expect.poll(async () => (await r3fState(page, '.v3-visitor-canvas canvas'))?.position[1]).toBe(1.65);
}
export async function wallArtwork(page: Page, show: { id: string }) {
  await page.goto(`/exhibitions/${show.id}/editor`);
  await expect(page.getByRole('status').filter({ hasText: '실시간 연결됨' })).toBeVisible();
  await page.getByRole('button', { name: '＋ 작품 등록' }).click();
  await page.getByLabel('작품명', { exact: true }).fill('공개 가능한 회화');
  await page.getByLabel('작품 파일').setInputFiles(fileURLToPath(new URL('../../../../fixtures/artwork_sample.png', import.meta.url)));
  await page.getByRole('button', { name: '업로드하고 등록' }).click(); await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByRole('button', { name: /공개 가능한 회화/ }).click();
  await expect(page.getByRole('button', { name: '배치 저장', exact: true })).toBeEnabled();
  await page.getByRole('button', { name: '배치 저장', exact: true }).click(); await expect(page.getByRole('button', { name: '배치 저장', exact: true })).toHaveCount(0);
}
export async function mp4(): Promise<Buffer> {
  return readFile(fileURLToPath(new URL('../media/flower.mp4', import.meta.url)));
}
