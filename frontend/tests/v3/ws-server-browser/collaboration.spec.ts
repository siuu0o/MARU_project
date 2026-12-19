import { test, expect } from '@playwright/test';
import { close, connected, draft, finish, initial, save, select, team } from './helpers';

test('two actual users: invite, subscribe, lock denial, DB-free preview, commit and editing handoff', async ({ browser }) => {
  const t = await team(browser);
  try {
    await initial(t); await select(t.a, t.artwork);
    await expect(t.b.getByRole('button', { name: new RegExp(t.artwork.title) })).toContainText('🔒');
    await t.b.getByRole('button', { name: new RegExp(t.artwork.title) }).click();
    await expect(t.b.getByRole('alert')).toContainText('LOCK_HELD');
    await expect(t.b.getByLabel('가로 위치 x (m)')).toHaveCount(0); expect(t.pb.writes).toHaveLength(0);
    expect(t.pb.frames.some(f => f.direction === 'received' && f.type === 'lock.denied')).toBe(true);
    await t.a.getByLabel('가로 위치 x (m)').fill('5');
    await t.pb.inspect('A preview visible to B', t.artwork, 5, 3, 'preview');
    const previewDb = t.pa.db('preview not persisted', t.show.layoutId);
    expect(previewDb.placements[0]).toMatchObject({ mode: 'floor', xM: 3, zM: 3, version: 1 });
    expect(previewDb.locks).toEqual([{ artworkId: t.artwork.id, userId: t.aId }]);
    expect((await t.pb.scene(t.show.layoutId)).placements[0]).toMatchObject({ mode: 'floor', xM: 3, version: 1 });
    await t.b.screenshot({ path: test.info().outputPath('b-receives-preview.png'), fullPage: true });
    expect((await save(t.a)).placement.version).toBe(2);
    await t.pb.inspect('A committed visible to B', t.artwork, 5, 3, 'committed');
    expect(t.pb.frames.some(f => f.direction === 'received' && f.type === 'placement.committed' && (f.payload.placement as { version?: number })?.version === 2)).toBe(true);
    expect(t.pa.db('A commit persisted', t.show.layoutId).placements[0]).toMatchObject({ mode: 'floor', xM: 5, version: 2 });
    await select(t.b, t.artwork); await expect(t.b.getByLabel('가로 위치 x (m)')).toHaveValue('5');
    expect(t.pb.db('B now owns the lease', t.show.layoutId).locks).toEqual([{ artworkId: t.artwork.id, userId: t.bId }]);
    await t.b.getByLabel('가로 위치 x (m)').fill('7'); await t.pa.inspect('B preview visible to A', t.artwork, 7, 3, 'preview');
    expect((await save(t.b)).placement.version).toBe(3);
    await t.pa.inspect('B committed visible to A', t.artwork, 7, 3, 'committed');
    const database = t.pa.db('handoff persisted', t.show.layoutId);
    expect((await t.pa.scene(t.show.layoutId)).placements).toEqual(database.placements);
    expect((await t.pb.scene(t.show.layoutId)).placements).toEqual(database.placements);
    expect(database.placements[0]).toMatchObject({ mode: 'floor', xM: 7, zM: 3, version: 3 });
    await t.a.screenshot({ path: test.info().outputPath('a-receives-b-commit.png'), fullPage: true });
    await finish('handoff', t);
  } finally { await close(t); }
});

test('actual close/offline/reconnect: discard draft and leases, full DB resync before subscribe, no automatic save', async ({ browser }) => {
  const t = await team(browser);
  try {
    await initial(t); await select(t.b, t.artwork); await t.b.getByLabel('가로 위치 x (m)').fill('6.5');
    await t.pa.inspect('B unsaved preview', t.artwork, 6.5, 3, 'preview');
    const beforeWrites = t.pb.writes.length;
    const beforeHello = t.pb.frames.filter(f => f.type === 'system.hello').length;
    await t.bContext.setOffline(true);
    await t.b.evaluate(() => (window as unknown as { closeExhibitionSockets(): void }).closeExhibitionSockets());
    await expect(t.b.getByLabel('가로 위치 x (m)')).toHaveCount(0);
    await expect(t.b.getByRole('button', { name: /공동 편집 작품/ })).toBeDisabled();
    await expect.poll(() => t.pa.db('lock release after real disconnect', t.show.layoutId).locks).toEqual([]);
    await select(t.a, t.artwork); await expect(t.a.getByLabel('가로 위치 x (m)')).toHaveValue('3');
    await t.a.getByLabel('가로 위치 x (m)').fill('7'); const saved = await save(t.a); expect(saved.placement.version).toBe(2);
    expect(t.pa.db('latest DB while B offline', t.show.layoutId).placements[0]).toEqual(saved.placement);
    expect(t.pb.writes).toHaveLength(beforeWrites);
    await t.bContext.setOffline(false);
    await expect.poll(() => t.pb.frames.filter(f => f.type === 'system.hello').length, { timeout: 20000 }).toBeGreaterThan(beforeHello);
    await expect(connected(t.b)).toBeVisible(); await t.pb.inspect('reconnected latest DB state', t.artwork, 7, 3, 'committed');
    const hello = t.pb.frames.filter(f => f.type === 'system.hello').at(-1)!;
    const subscription = t.pb.frames.find(f => f.direction === 'sent' && f.type === 'layout.subscribe' && f.connection === hello.connection)!;
    expect(subscription.order).toBeGreaterThan(hello.order);
    for (const suffix of ['/scene', '/placements']) expect(t.pb.reads.some(r => r.path.endsWith(suffix) && r.order > hello.order && r.order < subscription.order)).toBe(true);
    expect(t.pb.writes).toHaveLength(beforeWrites);
    await select(t.b, t.artwork); await expect(t.b.getByLabel('가로 위치 x (m)')).toHaveValue('7');
    await t.b.getByLabel('가로 위치 x (m)').fill('8'); expect((await save(t.b)).placement.version).toBe(3);
    await t.pa.inspect('B new explicit commit after reconnect', t.artwork, 8, 3, 'committed');
    const db = t.pb.db('reconnect final DB', t.show.layoutId); expect(db.placements).toEqual((await t.pb.scene(t.show.layoutId)).placements);
    expect(db.placements[0]).toMatchObject({ mode: 'floor', xM: 8, version: 3 });
    await t.b.screenshot({ path: test.info().outputPath('b-reconnected-latest.png'), fullPage: true });
    await finish('reconnect', t, { networkControl: 'context offline + close(1000) on genuine native WebSocket; no mocked frames', automaticWrites: 0 });
  } finally { await t.bContext.setOffline(false); await close(t); }
});

test('actual version race: real concurrent PUT and stale UI submit yield 409, resync both users, then save current version', async ({ browser }) => {
  const t = await team(browser);
  try {
    await initial(t); await select(t.a, t.artwork); await t.a.getByLabel('가로 위치 x (m)').fill('5.5');
    const original = (await t.pa.scene(t.show.layoutId)).placements[0];
    const path = `/api/layouts/${t.show.layoutId}/placements/${t.artwork.id}`;
    const body = { expectedVersion: original.version, placement: { ...draft(original), mode: 'floor', xM: 4.5, zM: 3.5 } };
    const stale = t.a.waitForResponse(r => r.request().method() === 'PUT' && new URL(r.url()).pathname === path && r.status() === 409);
    // Block only this browser's JS task with a genuine synchronous XHR. The B
    // server commits normally and sends unmodified WS frames. Submit the real
    // React form in the same task, before queued browser WS handlers can run.
    // No HTTP/WS route interception, fabricated response or expectedVersion edit.
    const advance = await t.a.evaluate(({ path, body, headers }) => {
      const xhr = new XMLHttpRequest(); xhr.open('PUT', path, false); xhr.setRequestHeader('Content-Type', 'application/json');
      for (const [name, value] of Object.entries(headers)) xhr.setRequestHeader(name, value);
      xhr.send(JSON.stringify(body));
      const button = Array.from(document.querySelectorAll<HTMLButtonElement>('button')).find(b => b.textContent === '배치 저장');
      if (xhr.status !== 200 || !button?.form) throw new Error('The genuine advance or UI form is missing');
      button.form.requestSubmit(button);
      return { status: xhr.status, response: JSON.parse(xhr.responseText) };
    }, { path, body, headers: t.pa.headers(t.artwork.id) });
    expect(advance.status).toBe(200); expect(advance.response.placement.version).toBe(2);
    const rejected = await stale; expect((await rejected.json()).error.code).toBe('VERSION_CONFLICT');
    await expect(t.a.getByRole('alert')).toContainText('VERSION_CONFLICT'); await expect(t.a.getByLabel('가로 위치 x (m)')).toHaveCount(0);
    await t.pb.inspect('concurrent real commit visible to B', t.artwork, 4.5, 3.5, 'committed');
    await t.pa.inspect('stale draft discarded at A', t.artwork, 4.5, 3.5, 'committed');
    const unchanged = t.pa.db('stale UI write did not overwrite DB', t.show.layoutId); expect(unchanged.placements[0]).toEqual(advance.response.placement);
    await select(t.a, t.artwork); await expect(t.a.getByLabel('가로 위치 x (m)')).toHaveValue('4.5');
    await t.a.getByLabel('가로 위치 x (m)').fill('4.75'); expect((await save(t.a)).placement.version).toBe(3);
    await t.pb.inspect('recovered current-version commit', t.artwork, 4.75, 3.5, 'committed');
    expect(t.pa.db('version recovery DB', t.show.layoutId).placements).toEqual((await t.pb.scene(t.show.layoutId)).placements);
    await t.a.screenshot({ path: test.info().outputPath('real-ui-conflict-recovered.png'), fullPage: true });
    await finish('version-conflict', t, { concurrencyControl: 'synchronous real XHR + real React requestSubmit in one browser task; no transport interception or modified messages' });
  } finally { await close(t); }
});
