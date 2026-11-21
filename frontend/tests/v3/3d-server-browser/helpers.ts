import { expect, test, type Page, type APIResponse } from '@playwright/test';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Artwork, Placement, PlacementDraft, Scene } from '../../../src/lib/api/generated/contract';

export type Exchange = { method: string; path: string; status: number; body: unknown; response: unknown };
const fixture = (name: string) => fileURLToPath(new URL(`../../../../fixtures/${name}`, import.meta.url));
const digest = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');
export const connected = (page: Page) => page.getByRole('status').filter({ hasText: '실시간 연결됨' });

export class Probe {
  private order = 0;
  private leases = new Map<string, { token: string; order: number }>();
  private csrf = '';
  private seen = new Set<string>();
  private downloads: Promise<void>[] = [];
  readonly events: Array<{ type: string; artworkId?: string; order: number }> = [];
  readonly writes: Array<{ body: { expectedVersion: number; placement: PlacementDraft }; path: string; grantBeforeRequest: boolean; lockMatched: boolean; csrfPresent: boolean }> = [];
  readonly assets: Array<{ mime: string; status: number; bytes: number; fixtureBytesMatch: boolean }> = [];
  readonly errors: string[] = [];
  readonly exchanges: Exchange[] = [];
  constructor(readonly page: Page, observeSocket = true) {
    page.on('pageerror', error => this.errors.push(error.message.replace(/https?:\/\/[^\s"'<>]+/g, raw => { const url = new URL(raw); return url.origin + url.pathname; })));
    if (observeSocket) page.on('websocket', socket => {
      if (new URL(socket.url()).pathname.startsWith('/ws/exhibitions/')) socket.on('framereceived', event => this.receive(event.payload));
    });
    page.on('request', request => {
      if (request.headers()['x-csrf-token']) this.csrf = request.headers()['x-csrf-token'];
      const path = new URL(request.url()).pathname;
      if (request.method() !== 'PUT' || !path.includes('/placements/')) return;
      const lease = this.leases.get(path.split('/').at(-1)!);
      this.writes.push({ path, body: request.postDataJSON(), grantBeforeRequest: !!lease && lease.order < ++this.order,
        lockMatched: !!lease && lease.token === request.headers()['x-edit-lock'], csrfPresent: !!request.headers()['x-csrf-token'] });
    });
    page.on('response', response => {
      const mime = response.headers()['content-type']?.split(';')[0];
      if (!new URL(response.url()).pathname.startsWith('/maru-3d-test/') || !['image/png', 'model/gltf-binary'].includes(mime)) return;
      this.downloads.push((async () => {
        const bytes = await response.body();
        const original = readFileSync(fixture(mime === 'image/png' ? 'artwork_sample.png' : 'sculpture_sample.glb'));
        this.assets.push({ mime, status: response.status(), bytes: bytes.length, fixtureBytesMatch: digest(bytes) === digest(original) });
      })());
    });
  }
  receive(raw: string | Buffer) {
    const message = JSON.parse(String(raw));
    if (this.seen.has(message.eventId)) return;
    this.seen.add(message.eventId);
    const order = ++this.order;
    if (message.type === 'lock.granted') this.leases.set(message.payload.artworkId, { token: message.payload.lockToken, order });
    this.events.push({ type: message.type, artworkId: message.payload.artworkId, order });
  }
  headers(artworkId?: string): Record<string, string> {
    if (!this.csrf) throw new Error('The UI has not acquired its CSRF token');
    return { 'X-CSRF-Token': this.csrf, ...(artworkId ? { 'X-Edit-Lock': this.leases.get(artworkId)?.token ?? '' } : {}) };
  }
  async record(response: APIResponse, method: string, path: string, body?: unknown) {
    const data = await response.json();
    this.exchanges.push({ method, path, status: response.status(), body: body ?? null, response: data });
    return data;
  }
  async scene(layoutId: string): Promise<Scene> {
    const path = `/api/layouts/${layoutId}/scene`, response = await this.page.request.get(path);
    expect(response.status()).toBe(200); return this.record(response, 'GET', path);
  }
  async placements(layoutId: string) {
    const path = `/api/layouts/${layoutId}/placements`, response = await this.page.request.get(path);
    expect(response.status()).toBe(200); return this.record(response, 'GET', path);
  }
  async finish(name: string, extra: object = {}) {
    await Promise.all(this.downloads);
    expect(this.errors).toEqual([]);
    for (const write of this.writes) expect(write).toMatchObject({ grantBeforeRequest: true, lockMatched: true, csrfPresent: true });
    for (const asset of this.assets) expect(asset).toMatchObject({ status: 200, fixtureBytesMatch: true });
    writeFileSync(test.info().outputPath(`${name}-evidence.json`), JSON.stringify({
      source: JSON.parse(process.env.MARU_3D_SOURCE!), transport: 'real FastAPI/SQLite/WS; loopback object-store transport double; not AWS',
      exchanges: this.exchanges, writes: this.writes, events: this.events, assets: this.assets, errors: this.errors, ...extra,
    }, null, 2));
  }
}

/** Transparent forwarding of real B frames; never fabricates a grant or commit. */
export class DeliveryGate {
  private type?: string;
  private queue: Array<() => void> = [];
  get held() { return this.queue.length; }
  hold(type: string) { this.type = type; }
  release() { this.type = undefined; for (const forward of this.queue.splice(0)) forward(); }
  async attach(page: Page, probe: Probe) {
    await page.routeWebSocket('**/ws/exhibitions/*', socket => {
      const server = socket.connectToServer();
      server.onMessage(raw => {
        const forward = () => { probe.receive(raw); socket.send(raw); };
        if (JSON.parse(String(raw)).type === this.type) this.queue.push(forward);
        else forward();
      });
    });
  }
}

export async function account(page: Page, name = '3D 실서버 검증자') {
  const email = `${crypto.randomUUID()}@example.com`, password = 'actual-3d-password-123';
  expect((await page.request.post('/api/auth/register', { data: { email, password, name } })).status()).toBe(201);
  expect((await page.request.post('/api/auth/login', { data: { email, password } })).status()).toBe(200);
}

export async function exhibition(page: Page) {
  await account(page);
  const csrf = (await (await page.request.get('/api/auth/csrf')).json()).csrfToken;
  const response = await page.request.post('/api/exhibitions', { data: { title: 'Day8 실제 3D 전시', widthM: 12, depthM: 8 }, headers: { 'X-CSRF-Token': csrf } });
  expect(response.status()).toBe(201);
  return await response.json() as { id: string; layoutId: string };
}

export async function upload(page: Page, kind: 'painting' | 'sculpture') {
  const title = kind === 'painting' ? '실서버 벽면 이미지' : '실서버 바닥 GLB';
  await page.getByRole('button', { name: '＋ 작품 등록' }).click();
  await page.getByLabel('작품명', { exact: true }).fill(title);
  await page.getByLabel('작품 종류').selectOption(kind);
  await page.getByLabel('작품 파일').setInputFiles(fixture(kind === 'painting' ? 'artwork_sample.png' : 'sculpture_sample.glb'));
  const completed = page.waitForResponse(r => new URL(r.url()).pathname.endsWith('/complete'));
  await page.getByRole('button', { name: '업로드하고 등록' }).click();
  const response = await completed; expect(response.status()).toBe(200); expect((await response.json()).status).toBe('ready');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('button', { name: new RegExp(title) })).toBeVisible();
}

export async function open3D(page: Page, id: string, layoutId?: string) {
  await page.goto(`/exhibitions/${id}/3d${layoutId ? `?layout=${layoutId}` : ''}`);
  await expect(connected(page)).toBeVisible(); await expect(page.locator('.v3-three canvas')).toBeVisible();
}

export async function select(page: Page, artwork: Artwork) {
  await expect(connected(page)).toBeVisible();
  const button = page.getByRole('button', { name: new RegExp(artwork.title) });
  await button.click(); await expect(button).toHaveClass(/\bselected\b/); await expect(button).toBeEnabled();
  await expect(page.getByLabel(artwork.kind === 'sculpture' ? '가로 위치 x (m)' : '벽 시작에서 거리 (m)')).toBeEnabled();
}

export async function save(probe: Probe, expectedStatus = 200) {
  const page = probe.page, pending = page.waitForResponse(r => r.request().method() === 'PUT' && new URL(r.url()).pathname.includes('/placements/'));
  await page.getByRole('button', { name: '배치 저장', exact: true }).click();
  const response = await pending; expect(response.status()).toBe(expectedStatus);
  const data = await response.json();
  probe.exchanges.push({ method: 'PUT', path: new URL(response.url()).pathname, status: response.status(), body: response.request().postDataJSON(), response: data });
  await expect(page.getByRole('button', { name: '배치 저장', exact: true })).toHaveCount(0);
  return data;
}

export function draft(p: Placement): PlacementDraft {
  const common = { widthM: p.widthM, heightM: p.heightM, depthM: p.depthM, rotationDeg: p.rotationDeg };
  return p.mode === 'wall' ? { ...common, mode: 'wall', wallId: p.wallId, offsetM: p.offsetM, centerYM: p.centerYM, side: p.side }
    : { ...common, mode: 'floor', xM: p.xM, zM: p.zM };
}

export async function inspector(page: Page, p: Placement) {
  const values: Record<string, number> = { '작품 폭 (m)': p.widthM, '작품 높이 (m)': p.heightM, '작품 깊이 (m)': p.depthM, '회전 (°)': p.rotationDeg,
    ...(p.mode === 'wall' ? { '벽 시작에서 거리 (m)': p.offsetM, '작품 중심 높이 (m)': p.centerYM } : { '가로 위치 x (m)': p.xM, '깊이 위치 z (m)': p.zM }) };
  for (const [label, value] of Object.entries(values)) await expect(page.getByLabel(label, { exact: true })).toHaveValue(String(value));
}
