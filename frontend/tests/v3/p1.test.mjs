import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { MaruApi } from '../../src/lib/api/client.ts';
import { colliders, canStand, slide, spawn } from '../../src/features/visitor/movement.ts';
import { heatmap, paths } from '../../src/features/analysis/artifacts.ts';
import { VisitRecorder } from '../../src/features/visitor/session.ts';

const fixture = JSON.parse(readFileSync(new URL('../../../fixtures/scene.json', import.meta.url), 'utf8'));
const json = value => new Response(JSON.stringify(value), { headers: { 'Content-Type': 'application/json' } });
test('guest APIs omit member cookies and CSRF; visitor bearer never reaches member APIs', async () => {
  const calls = [], api = new MaruApi(async (path, options) => { calls.push({ path, options }); return json({}); });
  await api.call('post_api_visits_start', { body: { exhibitionId: 'ex-1', consent: { accepted: true, version: 'v1' } } });
  await api.call('get_api_visits_sessionid_scene', { params: { sessionId: 'v' }, visitToken: 'test-only-token' });
  assert.equal(calls.length, 2); assert.equal(calls[0].options.credentials, 'omit');
  assert.equal(calls[0].options.headers.has('Authorization'), false);
  assert.equal(calls[1].options.headers.get('Authorization'), 'Bearer test-only-token');
  assert.equal(calls[1].options.headers.has('X-CSRF-Token'), false);
  await assert.rejects(api.call('get_api_visits_sessionid_scene', { params: { sessionId: 'v' } }));
  await assert.rejects(api.call('get_api_exhibitions_id', { params: { id: 'private' }, visitToken: 'test-only-token' }));
  assert.equal(calls.length, 2);
});

test('visitor radius blocks walls/rotated sculptures, slides, and passes a wide doorway', () => {
  const scene = structuredClone(fixture), geometry = scene.geometry;
  geometry.walls = [{ id: 'internal', p1: { xM: 6, zM: 0 }, p2: { xM: 6, zM: 8 }, heightM: 2.8, thicknessM: .2, isBoundary: false, frontSign: 1 }];
  geometry.doors = [{ id: 'door', wallId: 'internal', offsetM: 3, widthM: 2, heightM: 2.2, role: 'both' }];
  scene.placements = [{ ...fixture.placements.find(p => p.mode === 'floor'), xM: 9, zM: 6, rotationDeg: 45, widthM: 2, depthM: 1 }];
  const boxes = colliders(scene);
  assert.equal(canStand({ xM: 6, zM: 2 }, geometry, boxes), false);
  assert.equal(canStand({ xM: 6, zM: 4 }, geometry, boxes), true);
  assert.equal(canStand({ xM: 6, zM: 3.1 }, geometry, boxes), false);
  assert.equal(canStand({ xM: 9, zM: 6 }, geometry, boxes), false);
  assert.equal(canStand({ xM: .1, zM: 1 }, geometry, boxes), false);
  const next = slide({ xM: 5.6, zM: 2 }, { xM: .2, zM: .1 }, geometry, boxes);
  assert.equal(next.xM, 5.6); assert.equal(next.zM, 2.1);
  assert.equal(canStand(spawn(scene), geometry, boxes), true);
});

test('heatmap validation accepts fractional repeat averages and rejects malformed grids or paths', () => {
  const grid = heatmap({ rows: 2, cols: 2, cellSizeM: .5, counts: [0, .5, 2, 0] });
  assert.equal(grid.counts[1], .5);
  assert.throws(() => heatmap({ ...grid, counts: [0] }));
  assert.throws(() => heatmap({ ...grid, counts: [0, NaN, 0, 0] }));
  assert.throws(() => heatmap({ ...grid, rows: 1000000 }));
  assert.deepEqual(paths({ repeatPaths: [{ samplePaths: [{ cells: [[0, 0], [1, 1]] }, { cells: [[9, 9]] }] }] }, grid), [[[0, 0], [1, 1]]]);
});

test('rapid artwork detail events are serialized into contract-sized batches and drained before exit', async t => {
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (_path, options) => {
    const body = JSON.parse(options.body); calls.push({ body, options }); await new Promise(resolve => setTimeout(resolve, 1));
    return json({ accepted: body.events.length });
  });
  const recorder = new VisitRecorder({ sessionId: 'visit', visitToken: 'unit-test-token', exhibitionId: 'ex-1', layoutId: 'lay-A', expiresAt: new Date(Date.now() + 60000).toISOString(), startedAt: Date.now(), finished: false }, () => ({ xM: 1, zM: 2 }), () => {});
  for (let i = 0; i < 80; i++) recorder.view(`art-${i}`);
  await recorder.settle();
  const events = calls.flatMap(call => call.body.events);
  assert.equal(events.length, 160);
  assert.ok(calls.every(call => call.body.events.length <= 60 && call.options.credentials === 'omit'));
  assert.equal(events[0].type, 'view_start'); assert.equal(events.at(-1).type, 'view_end');
  for (let i = 1; i < events.length; i++) assert.ok(events[i].tSec >= events[i - 1].tSec);
});

test('withdrawal discards an unsent backlog after a failed transmission and never replays it', async t => {
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async () => { calls++; throw new Error('network unavailable'); });
  const recorder = new VisitRecorder({ sessionId: 'visit', visitToken: 'unit-test-token', exhibitionId: 'ex-1', layoutId: 'lay-A', expiresAt: new Date(Date.now() + 60000).toISOString(), startedAt: Date.now(), finished: false }, () => ({ xM: 1, zM: 2 }), () => {});
  for (let i = 0; i < 80; i++) recorder.view(`art-${i}`);
  await recorder.settle().catch(() => {});
  recorder.discard();
  const before = calls;
  recorder.view('must-not-record'); await recorder.flush();
  assert.equal(calls, before);
});
