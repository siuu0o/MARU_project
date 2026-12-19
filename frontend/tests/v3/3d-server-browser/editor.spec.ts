import { test, expect } from '@playwright/test';
import { clickFixtureWorld } from '../browser/editor3d-helpers';
import { Probe, DeliveryGate, account, connected, draft, exhibition, inspector, open3D, save, select, upload } from './helpers';

test('real 3D: image+GLB raycast, edit/save, Scene/Placement equality, reload, 2D and independent A/B', async ({ page }) => {
  const probe = new Probe(page), show = await exhibition(page);
  await open3D(page, show.id); await upload(page, 'painting'); await upload(page, 'sculpture');
  const initial = await probe.scene(show.layoutId), wall = initial.artworks.find(a => a.kind === 'painting')!, floor = initial.artworks.find(a => a.kind === 'sculpture')!;
  await select(page, wall); await clickFixtureWorld(page, 3.25, 1.5, .06);
  await expect.poll(async () => Number(await page.getByLabel('벽 시작에서 거리 (m)').inputValue())).toBeCloseTo(3.25, 1);
  await page.getByLabel('작품 중심 높이 (m)').fill('1.7'); await page.getByLabel('작품 폭 (m)').fill('1.1');
  await page.getByLabel('작품 높이 (m)').fill('0.7'); await page.getByLabel('회전 (°)').fill('12');
  expect((await save(probe)).placement.version).toBe(1);
  await select(page, floor); await clickFixtureWorld(page, 3, -.015, 3);
  await expect.poll(async () => Number(await page.getByLabel('가로 위치 x (m)').inputValue())).toBeCloseTo(3, 1);
  await expect.poll(async () => Number(await page.getByLabel('깊이 위치 z (m)').inputValue())).toBeCloseTo(3, 1);
  await page.getByLabel('회전 (°)').fill('25'); expect((await save(probe)).placement.version).toBe(1);
  await select(page, wall); await page.getByLabel('작품 중심 높이 (m)').fill('1.85');
  await page.getByLabel('작품 폭 (m)').fill('1.25'); await page.getByLabel('회전 (°)').fill('15');
  expect((await save(probe)).placement.version).toBe(2);
  await select(page, floor); await page.getByLabel('가로 위치 x (m)').fill('4'); await page.getByLabel('깊이 위치 z (m)').fill('3.5');
  await page.getByLabel('작품 폭 (m)').fill('1.1'); await page.getByLabel('작품 높이 (m)').fill('1.8');
  await page.getByLabel('작품 깊이 (m)').fill('0.9'); await page.getByLabel('회전 (°)').fill('40');
  expect((await save(probe)).placement.version).toBe(2);
  const a = await probe.scene(show.layoutId), aWall = a.placements.find(p => p.artworkId === wall.id)!, aFloor = a.placements.find(p => p.artworkId === floor.id)!;
  expect(aWall).toMatchObject(probe.writes[2].body.placement); expect(aFloor).toMatchObject(probe.writes[3].body.placement);
  expect((await probe.placements(show.layoutId)).items.sort((x: { artworkId: string }, y: { artworkId: string }) => x.artworkId.localeCompare(y.artworkId))).toEqual([...a.placements].sort((x, y) => x.artworkId.localeCompare(y.artworkId)));
  await page.reload(); await select(page, wall); await inspector(page, aWall); await page.getByRole('button', { name: '취소', exact: true }).click();
  await select(page, floor); await inspector(page, aFloor);
  await expect.poll(() => probe.assets.some(a => a.mime === 'image/png' && a.fixtureBytesMatch)).toBe(true);
  await expect.poll(() => probe.assets.some(a => a.mime === 'model/gltf-binary' && a.fixtureBytesMatch)).toBe(true);
  await expect(page.getByText(/파일 URL 조회 실패|파일 로드 실패/)).toHaveCount(0);
  await page.screenshot({ path: test.info().outputPath('3d-real-image-glb.png'), fullPage: true });
  await page.getByRole('link', { name: '2D 편집', exact: true }).click();
  await select(page, wall); await inspector(page, aWall); await page.getByRole('button', { name: '취소', exact: true }).click();
  await select(page, floor); await inspector(page, aFloor);
  await page.screenshot({ path: test.info().outputPath('2d-same-placement.png'), fullPage: true });
  await page.getByRole('link', { name: '3D 편집', exact: true }).click();
  await expect(connected(page)).toBeVisible(); await page.getByRole('button', { name: '시안 복제', exact: true }).click();
  await page.getByLabel('시안 이름').fill('B 3D 독립 시안'); await page.getByRole('button', { name: '만들기', exact: true }).click();
  await expect(page.getByText('12 × 8 m · 시안 B 3D 독립 시안', { exact: true })).toBeVisible();
  const bId = new URL(page.url()).searchParams.get('layout')!; expect(bId).not.toBe(show.layoutId);
  const copied = await probe.scene(bId);
  for (const p of copied.placements) expect(draft(p)).toEqual(draft(a.placements.find(original => original.artworkId === p.artworkId)!));
  await select(page, wall); await page.getByLabel('벽 시작에서 거리 (m)').fill('5'); await save(probe);
  await select(page, floor); await page.getByLabel('가로 위치 x (m)').fill('6'); await page.getByLabel('깊이 위치 z (m)').fill('4'); await save(probe);
  const b = await probe.scene(bId); expect((await probe.scene(show.layoutId)).placements).toEqual(a.placements);
  await page.reload(); await select(page, wall); await inspector(page, b.placements.find(p => p.artworkId === wall.id)!);
  await page.getByRole('button', { name: '취소', exact: true }).click(); await select(page, floor); await inspector(page, b.placements.find(p => p.artworkId === floor.id)!);
  await page.screenshot({ path: test.info().outputPath('3d-independent-b.png'), fullPage: true });
  expect(probe.writes.map(w => w.body.expectedVersion)).toEqual([0, 0, 1, 1, 1, 1]);
  await probe.finish('roundtrip', { aLayoutId: show.layoutId, bLayoutId: bId });
});

test('real 3D: pre-ready click is ignored while genuine lock.granted delivery is held', async ({ page }) => {
  const probe = new Probe(page, false), gate = new DeliveryGate(); await gate.attach(page, probe);
  const show = await exhibition(page); await open3D(page, show.id); await upload(page, 'sculpture');
  const artwork = (await probe.scene(show.layoutId)).artworks[0];
  gate.hold('lock.granted');
  try {
    const button = page.getByRole('button', { name: new RegExp(artwork.title) }); await button.click();
    await expect.poll(() => gate.held).toBe(1);
    await expect(button).toBeDisabled(); await expect(page.getByLabel('가로 위치 x (m)')).toHaveCount(0);
    await clickFixtureWorld(page, 3, -.015, 3);
    expect(probe.writes).toHaveLength(0); expect((await probe.scene(show.layoutId)).placements).toEqual([]);
    gate.release(); await expect(button).toHaveClass(/\bselected\b/); await expect(button).toBeEnabled();
    await expect(page.getByLabel('가로 위치 x (m)')).toHaveValue('6');
    await expect(page.getByLabel('깊이 위치 z (m)')).toHaveValue('4');
    expect(probe.writes).toHaveLength(0);
    await clickFixtureWorld(page, 3, -.015, 3);
    await expect.poll(async () => Number(await page.getByLabel('가로 위치 x (m)').inputValue())).toBeCloseTo(3, 1);
    const saved = await save(probe); expect(saved.placement).toMatchObject(probe.writes[0].body.placement);
    expect(saved.placement.version).toBe(1);
    await probe.finish('readiness', { faultInjection: 'only original B lock.granted delivery held; no fabricated messages', preReadyWrites: 0 });
  } finally { gate.release(); }
});

test('real 3D: other editor holds lock, UI denies draft/save and recovers after release', async ({ page, browser }) => {
  const probe = new Probe(page), show = await exhibition(page); await open3D(page, show.id); await upload(page, 'sculpture');
  const artwork = (await probe.scene(show.layoutId)).artworks[0], peer = await browser.newContext();
  try {
    const second = await peer.newPage(); await account(second, '잠금 보유 편집자');
    const invitation = await page.request.post(`/api/exhibitions/${show.id}/invitations`, { data: { role: 'edit', expiresInDays: 7 }, headers: probe.headers() });
    expect(invitation.status()).toBe(201);
    const inviteToken = new URL((await invitation.json()).invitePath, page.url()).searchParams.get('token');
    expect(inviteToken).toBeTruthy();
    const csrf = (await (await second.request.get('/api/auth/csrf')).json()).csrfToken;
    expect((await second.request.post('/api/invitations/accept', { data: { inviteToken }, headers: { 'X-CSRF-Token': csrf } })).status()).toBe(200);
    await second.goto(`/exhibitions/${show.id}/editor`); await select(second, artwork);
    await page.getByRole('button', { name: new RegExp(artwork.title) }).click();
    await expect(page.getByRole('alert')).toContainText('LOCK_HELD'); await expect(page.getByLabel('가로 위치 x (m)')).toHaveCount(0);
    await clickFixtureWorld(page, 3, -.015, 3); expect(probe.writes).toHaveLength(0);
    expect((await probe.scene(show.layoutId)).placements).toEqual([]);
    expect(probe.events.some(e => e.type === 'lock.denied')).toBe(true);
    await second.getByRole('button', { name: '취소', exact: true }).click();
    await select(page, artwork); await clickFixtureWorld(page, 3, -.015, 3);
    await expect.poll(async () => Number(await page.getByLabel('가로 위치 x (m)').inputValue())).toBeCloseTo(3, 1);
    await save(probe); expect((await probe.scene(show.layoutId)).placements[0]).toMatchObject(probe.writes[0].body.placement);
    await probe.finish('denial', { deniedDraftCreated: false, deniedWrites: 0, otherUserConnection: 'actual second browser context, edit membership' });
  } finally { await peer.close(); }
});

test('real 3D: actual stale PUT 409 discards draft, reloads authoritative scene and saves with new version', async ({ page }) => {
  const probe = new Probe(page, false), gate = new DeliveryGate(); await gate.attach(page, probe);
  const show = await exhibition(page); await open3D(page, show.id); await upload(page, 'sculpture');
  const artwork = (await probe.scene(show.layoutId)).artworks[0]; await select(page, artwork); await clickFixtureWorld(page, 3, -.015, 3);
  await expect.poll(async () => Number(await page.getByLabel('가로 위치 x (m)').inputValue())).toBeCloseTo(3, 1); await save(probe);
  const original = (await probe.scene(show.layoutId)).placements[0]; await select(page, artwork);
  await page.getByLabel('가로 위치 x (m)').fill('5.5');
  gate.hold('placement.committed');
  try {
    const path = `/api/layouts/${show.layoutId}/placements/${artwork.id}`;
    const body = { expectedVersion: original.version, placement: { ...draft(original), mode: 'floor', xM: 4.5, zM: 3.5 } };
    const advanced = await page.request.put(path, { data: body, headers: probe.headers(artwork.id) }); expect(advanced.status()).toBe(200);
    const newer = await probe.record(advanced, 'PUT', path, body); expect(newer.placement.version).toBe(2);
    await expect.poll(() => gate.held).toBe(1); await expect(page.getByLabel('가로 위치 x (m)')).toHaveValue('5.5');
    const conflict = await save(probe, 409); expect(conflict.error.code).toBe('VERSION_CONFLICT');
    await expect(page.getByRole('alert')).toContainText('VERSION_CONFLICT');
    await expect(page.getByLabel('가로 위치 x (m)')).toHaveCount(0);
    expect((await probe.scene(show.layoutId)).placements[0]).toEqual(newer.placement);
    gate.release(); await select(page, artwork); await inspector(page, newer.placement);
    await page.getByLabel('가로 위치 x (m)').fill('4.75'); const recovered = await save(probe); expect(recovered.placement.version).toBe(3);
    expect(probe.writes.map(w => w.body.expectedVersion)).toEqual([0, 1, 2]);
    await page.reload(); await select(page, artwork); await inspector(page, recovered.placement);
    await page.screenshot({ path: test.info().outputPath('3d-conflict-recovered.png'), fullPage: true });
    await probe.finish('conflict', { faultInjection: 'genuine commit notification delayed while a valid real REST PUT advances DB version; no fabricated 409' });
  } finally { gate.release(); }
});
