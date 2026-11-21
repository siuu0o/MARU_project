import { test, expect, type Page } from '@playwright/test';
import type { Placement } from '../../../src/lib/api/generated/contract';
import { inspector } from '../3d-server-browser/helpers';
import { close, connected, draft, finish, save, select, team } from './helpers';

type Transform = { xM: number; zM: number; widthM: number; heightM: number; depthM: number; rotationDeg: number };
const values = { xM: '가로 위치 x (m)', zM: '깊이 위치 z (m)', widthM: '작품 폭 (m)', heightM: '작품 높이 (m)', depthM: '작품 깊이 (m)', rotationDeg: '회전 (°)' };
async function edit(page: Page, value: Partial<Transform>) {
  for (const [key, number] of Object.entries(value)) await page.getByLabel(values[key as keyof Transform], { exact: true }).fill(String(number));
}

// Read the actual R3F renderer's scene. This changes neither product state nor
// transport. Reuse Vite's already loaded module instance, including its hash.
async function three(page: Page) {
  return page.evaluate(async () => {
    const url = performance.getEntriesByType('resource').find(e => e.name.includes('/@react-three_fiber.js'))?.name;
    if (!url) return null;
    const { _roots } = await import(/* @vite-ignore */ url);
    const state = _roots.get(document.querySelector('canvas'))?.store.getState();
    let result = null;
    state?.scene.traverse((mesh: any) => {
      if (mesh.geometry?.type !== 'BoxGeometry' || mesh.material?.color?.getHexString() !== 'b99573') return;
      const outer = mesh.parent.parent, size = mesh.geometry.parameters;
      result = { xM: outer.position.x, zM: outer.position.z, yM: outer.position.y,
        widthM: size.width, heightM: size.height, depthM: size.depth, rotationDeg: outer.rotation.y * 180 / Math.PI };
    });
    return result;
  });
}

async function plan(page: Page, title: string) {
  return page.evaluate(title => {
    const stages = (window as any).Konva.stages;
    for (const stage of stages) {
      if (!stage.container().closest('.v3-plan')) continue;
      const label = stage.find('Text').find((node: any) => node.text() === title);
      if (!label) continue;
      const group = label.getParent(), rect = group.findOne('Rect');
      return { xM: group.x(), zM: group.y(), widthM: rect.width(), depthM: rect.height(), rotationDeg: -rect.getParent().rotation(), fill: rect.fill(), opacity: rect.opacity() };
    }
    return null;
  }, title);
}

test('cross-editor: real 2D ↔ 3D locks, bidirectional transforms, conflict, reconnect and SQLite reload', async ({ browser }) => {
  const t = await team(browser, '3D 편집');
  const see3d = async (phase: string, p: Transform) => {
    const expected = { ...p, yM: p.heightM / 2 };
    await expect.poll(() => three(t.b)).toEqual(expected);
    t.pb.renders.push({ phase, state: await three(t.b) });
  };
  const see2d = async (phase: string, p: Transform, preview = false) => {
    const { xM, zM, widthM, depthM, rotationDeg } = p;
    await expect.poll(() => plan(t.a, t.artwork.title)).toEqual({ xM, zM, widthM, depthM, rotationDeg, fill: preview ? '#8dbcc9' : '#c89d7c', opacity: preview ? .6 : 1 });
    t.pa.renders.push({ phase, state: await plan(t.a, t.artwork.title) });
  };
  const db = async (phase: string, p: Placement) => {
    const state = t.pa.db(phase, t.show.layoutId);
    expect(state.placements).toEqual([p]);
    expect(state.rawRows[0]).toMatchObject({ x_m: p.mode === 'floor' ? p.xM : null, z_m: p.mode === 'floor' ? p.zM : null,
      width_m: p.widthM, height_m: p.heightM, depth_m: p.depthM, rotation_deg: p.rotationDeg, version: p.version });
    expect((await t.pb.scene(t.show.layoutId)).placements).toEqual(state.placements);
  };
  try {
    await select(t.a, t.artwork); await edit(t.a, { xM: 3, zM: 3 });
    const original: Placement = (await save(t.a)).placement;
    expect(original.version).toBe(1);
    const shape = (p: Placement): Transform => {
      if (p.mode !== 'floor') throw new Error('Expected the existing sculpture fixture');
      return { xM: p.xM, zM: p.zM, widthM: p.widthM, heightM: p.heightM, depthM: p.depthM, rotationDeg: p.rotationDeg };
    };
    await see3d('initial actual 3D scene', shape(original)); await db('initial persisted', original);
    await select(t.a, t.artwork);
    await t.b.getByRole('button', { name: new RegExp(t.artwork.title) }).click();
    await expect(t.b.getByRole('alert')).toContainText('LOCK_HELD');
    await expect(t.b.getByLabel(values.xM)).toHaveCount(0); expect(t.pb.writes).toHaveLength(0);
    const forward = { xM: 5, zM: 3.5, widthM: 1.1, heightM: 1.8, depthM: .9, rotationDeg: 40 };
    await edit(t.a, forward); await see3d('2D preview rendered in 3D', forward);
    await expect(t.b.locator('.v3-three-help')).toContainText('다른 참여자의 미저장 미리보기');
    await db('2D preview not persisted', original);
    await t.b.screenshot({ path: test.info().outputPath('cross-preview.png'), fullPage: true });
    const first: Placement = (await save(t.a)).placement; expect(first.version).toBe(2);
    await see3d('2D commit rendered in 3D', forward);
    await expect(t.b.locator('.v3-three-help')).not.toContainText('다른 참여자의 미저장 미리보기'); await db('2D commit persisted', first);

    await select(t.b, t.artwork); await inspector(t.b, first);
    const reverse = { xM: 6, zM: 4, widthM: .8, heightM: 1.4, depthM: .6, rotationDeg: 70 };
    await edit(t.b, reverse); await see2d('3D preview rendered in 2D', reverse, true); await db('3D preview not persisted', first);
    const second: Placement = (await save(t.b)).placement; expect(second.version).toBe(3);
    await see2d('3D commit rendered in 2D', reverse); await db('3D commit persisted', second);

    // Reuse the existing genuine synchronous-XHR race, now with the 3D UI.
    // No intercepted frames, fabricated response or edited UI request version.
    await select(t.b, t.artwork); await edit(t.b, { xM: 7.5 });
    const path = `/api/layouts/${t.show.layoutId}/placements/${t.artwork.id}`;
    const rejected = t.b.waitForResponse(r => r.request().method() === 'PUT' && new URL(r.url()).pathname === path && r.status() === 409);
    const advance = await t.b.evaluate(({ path, body, headers }) => {
      const xhr = new XMLHttpRequest(); xhr.open('PUT', path, false); xhr.setRequestHeader('Content-Type', 'application/json');
      for (const [key, value] of Object.entries(headers)) xhr.setRequestHeader(key, value);
      xhr.send(JSON.stringify(body));
      const button = Array.from(document.querySelectorAll<HTMLButtonElement>('button')).find(b => b.textContent === '배치 저장');
      if (xhr.status !== 200 || !button?.form) throw new Error('Real concurrent PUT or React form missing');
      button.form.requestSubmit(button); return JSON.parse(xhr.responseText);
    }, { path, body: { expectedVersion: second.version, placement: { ...draft(second), xM: 7, zM: 4.5 } }, headers: t.pb.headers(t.artwork.id) });
    expect((await (await rejected).json()).error.code).toBe('VERSION_CONFLICT');
    await expect(t.b.getByRole('alert')).toContainText('VERSION_CONFLICT'); await expect(t.b.getByLabel(values.xM)).toHaveCount(0);
    expect(advance.placement.version).toBe(4);
    await see2d('concurrent commit received in 2D', shape(advance.placement));
    await see3d('stale 3D draft discarded', shape(advance.placement)); await db('conflict did not overwrite DB', advance.placement);

    await select(t.b, t.artwork); await edit(t.b, { xM: 8.5 });
    await see2d('3D draft before actual disconnect', { ...reverse, xM: 8.5, zM: 4.5 }, true);
    const writes = t.pb.writes.length, hellos = t.pb.frames.filter(f => f.type === 'system.hello').length;
    await t.bContext.setOffline(true);
    await t.b.evaluate(() => (window as any).closeExhibitionSockets());
    await expect(t.b.getByLabel(values.xM)).toHaveCount(0);
    await expect(t.b.getByRole('button', { name: new RegExp(t.artwork.title) })).toBeDisabled();
    await expect.poll(() => t.pa.db('real disconnect releases lease', t.show.layoutId).locks).toEqual([]);
    await select(t.a, t.artwork);
    const latest = { xM: 8, zM: 5, widthM: 1.2, heightM: 2, depthM: 1, rotationDeg: 90 };
    await edit(t.a, latest); const final: Placement = (await save(t.a)).placement; expect(final.version).toBe(5);
    await db('updated while 3D offline', final);
    await t.bContext.setOffline(false);
    await expect.poll(() => t.pb.frames.filter(f => f.type === 'system.hello').length, { timeout: 20000 }).toBeGreaterThan(hellos);
    await expect(connected(t.b)).toBeVisible(); await see3d('reconnected 3D recovered latest Scene', latest);
    const hello = t.pb.frames.filter(f => f.type === 'system.hello').at(-1)!;
    await expect.poll(() => t.pb.frames.some(f => f.direction === 'sent' && f.type === 'layout.subscribe' && f.connection === hello.connection)).toBe(true);
    const subscription = t.pb.frames.find(f => f.direction === 'sent' && f.type === 'layout.subscribe' && f.connection === hello.connection)!;
    for (const suffix of ['/scene', '/placements']) expect(t.pb.reads.some(r => r.path.endsWith(suffix) && r.order > hello.order && r.order < subscription.order)).toBe(true);
    expect(t.pb.writes).toHaveLength(writes);
    await t.b.reload(); await expect(connected(t.b)).toBeVisible(); await see3d('3D reload matches SQLite', latest);
    await select(t.b, t.artwork); await inspector(t.b, final); await t.b.getByRole('button', { name: '취소', exact: true }).click();
    await t.a.reload(); await expect(connected(t.a)).toBeVisible(); await see2d('2D reload matches SQLite', latest);
    await select(t.a, t.artwork); await inspector(t.a, final); await t.a.getByRole('button', { name: '취소', exact: true }).click();
    await db('both reloads preserve all fields and version', final);
    expect((await t.pa.scene(t.show.layoutId)).placements).toEqual([final]);
    await t.b.screenshot({ path: test.info().outputPath('cross-restored.png'), fullPage: true });
    await finish('cross-editor', t, { editors: { A: '2D', B: '3D' }, automaticWritesAfterReconnect: 0,
      assetMode: 'Existing ready Asset metadata seed; genuine read-url 503 with S3 unset; actual 3D fallback geometry. GLB bytes/rendering excluded.',
      finalPlacement: final });
  } catch (error) {
    await finish('cross-editor-failure', t, { failure: String(error), last3D: await three(t.b), last2D: await plan(t.a, t.artwork.title) });
    throw error;
  } finally { await t.bContext.setOffline(false); await close(t); }
});
