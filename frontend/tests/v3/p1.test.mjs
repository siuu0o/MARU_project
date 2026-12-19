import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { MaruApi, validateUpload } from '../../src/lib/api/client.ts';
import { advancePosture, colliders, canStand, RUN_SPEED, slide, spawn, WALK_SPEED } from '../../src/features/visitor/movement.ts';
import { heatmap, paths } from '../../src/features/analysis/artifacts.ts';
import { VisitRecorder } from '../../src/features/visitor/session.ts';
import { combineThreeWay } from '../../src/features/analysis/threeWay.ts';
import { mergeMessages } from '../../src/features/chat/messages.ts';
import { defaults, fromLighting, toLighting } from '../../src/features/editor3d/lightingValues.ts';

const fixture = JSON.parse(readFileSync(new URL('../../../fixtures/scene.json', import.meta.url), 'utf8'));
const json = value => new Response(JSON.stringify(value), { headers: { 'Content-Type': 'application/json' } });

test('chat seq deduplication preserves global gaps, ordering and exhibition boundaries', () => {
  const message = (seq, exhibitionId = 'one') => ({ id: `m${seq}`, seq, exhibitionId, body: 'text', userId: 'u', userName: 'member', createdAt: '2026-11-29T00:00:00Z' });
  const result = mergeMessages([message(10)], [message(30), message(10), message(20, 'other')], 'one');
  assert.deepEqual(result.map(item => item.seq), [10, 30]);
  const many = Array.from({ length: 1100 }, (_, index) => message(index + 1));
  const capped = mergeMessages([], many, 'one'); assert.equal(capped.length, 1000); assert.equal(capped[0].seq, 101);
});

test('server PDF is a member Blob download and unfinished runs preserve their error code', async () => {
  const calls = [], client = new MaruApi(async (url, options) => { calls.push({ url, options }); return new Response('%PDF-1.7 sample', { headers: { 'Content-Type': 'application/pdf' } }); });
  const blob = await client.call('get_api_layouts_id_report_pdf', { params: { id: 'B/id' }, query: { runId: 'run/42' } });
  assert.ok(blob instanceof Blob); assert.match(await blob.text(), /^%PDF/);
  assert.equal(calls[0].url, '/api/layouts/B%2Fid/report.pdf?runId=run%2F42'); assert.equal(calls[0].options.credentials, 'include');
  assert.equal(calls[0].options.headers.has('X-CSRF-Token'), false);
  const pending = new MaruApi(async () => new Response(JSON.stringify({ error: { code: 'RESULTS_NOT_READY', message: 'pending' } }), { status: 409, headers: { 'Content-Type': 'application/json' } }));
  await assert.rejects(pending.call('get_api_layouts_id_report_pdf', { params: { id: 'B' } }), error => error.code === 'RESULTS_NOT_READY');
});

test('MP4 is artwork-only and respects 30MiB MIME/extension limits', () => {
  const video = { name: 'clip.mp4', type: 'video/mp4', size: 30 * 1024 * 1024 };
  assert.equal(validateUpload(video, 'artwork'), undefined);
  assert.throws(() => validateUpload({ ...video, size: video.size + 1 }, 'artwork'), /30MiB/);
  assert.throws(() => validateUpload({ ...video, name: 'clip.mov' }, 'artwork'), /형식/);
  assert.throws(() => validateUpload(video, 'poster'), /형식/);
  assert.throws(() => validateUpload(video, 'floorplan'), /형식/);
});

test('lighting editor values map to the approved scene fields without losing meters or color', () => {
  const values = { ambient: .4, intensity: 4.3, color: '#aabbcc', x: -8, y: .5, z: 20, spotColor: '#ffe8c9', spot: 1 };
  assert.deepEqual(fromLighting(toLighting(values)), values); assert.deepEqual(fromLighting(), defaults);
  // ADR-0014: the optional spot is left out while it equals the built-in look, and read back as that default.
  assert.equal('spot' in toLighting(values), false); assert.equal(fromLighting(toLighting(values)).spot, 1);
  const spot = { ...values, spotColor: '#ffd9a0', spot: 0 };
  assert.deepEqual(toLighting(spot).spot, { color: '#ffd9a0', intensity: 0 }); assert.deepEqual(fromLighting(toLighting(spot)), spot);
  assert.deepEqual(toLighting(values).directional, { color: '#aabbcc', intensity: 4.3, xM: -8, yM: .5, zM: 20 });
});

test('visitor jump lands at normal eye height and crouch/run keep placement coordinates separate', () => {
  assert.equal(WALK_SPEED, 1.2); assert.equal(RUN_SPEED, 2.4);
  let state = advancePosture({ offset: 0, velocity: 0 }, 1 / 60, true, false), peak = state.eyeHeight;
  for (let frame = 0; frame < 90; frame++) { state = advancePosture(state, 1 / 60, false, false); peak = Math.max(peak, state.eyeHeight); }
  assert.ok(peak > 1.85 && peak < 1.95); assert.equal(state.offset, 0); assert.equal(state.velocity, 0); assert.equal(state.eyeHeight, 1.65);
  assert.equal(advancePosture(state, .016, true, true).eyeHeight, 1.1);
  assert.equal(advancePosture(state, .016, false, false).eyeHeight, 1.65);
});

test('three-way comparison rejects different engines, changed metrics and missing layout results', () => {
  const layout = id => ({ layoutId: id, metrics: { meanTravelDistanceM: 12, completedVisitors: 3 }, heatmapUrl: 'local', pathUrl: 'local' });
  const runs = [['A', 'B'], ['A', 'C'], ['B', 'C']].map((ids, index) => ({ runId: String(index), engineVersion: '1.2.0', layouts: ids.map(layout) }));
  assert.deepEqual(combineThreeWay(runs, ['A', 'B', 'C']).layouts.map(layout => layout.layoutId), ['A', 'B', 'C']);
  const differentEngine = structuredClone(runs); differentEngine[2].engineVersion = '1.1.0';
  assert.throws(() => combineThreeWay(differentEngine, ['A', 'B', 'C']), /엔진/);
  const drift = structuredClone(runs); drift[1].layouts[0].metrics.meanTravelDistanceM = 13;
  assert.throws(() => combineThreeWay(drift, ['A', 'B', 'C']), /결과가 다릅니다/);
  const missing = structuredClone(runs); missing[1].layouts.pop();
  assert.throws(() => combineThreeWay(missing, ['A', 'B', 'C']), /두 번/);
});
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
