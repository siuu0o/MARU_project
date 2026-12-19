// ADR-0008: replay view helpers (B). Mirrors the SimulationReplay contract (ADR-0007).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { agentSpans, finalMaximum, finishedCount, frameIndexAt, HeatAccumulator, heatColor, parseReplay, positionsAt } from '../../src/features/analysis/replay.ts';

const body = { version: 1, layoutId: 'L', repetition: 0, tickSec: 1, agentCount: 2, durationSec: 3, frames: [
  { t: 0, p: [] },
  { t: 1, p: [[0, 0.25, 0.25, 0]] },
  { t: 2, p: [[0, 1.25, 0.25, 1], [1, 0.25, 0.75, 2]] },
  { t: 3, p: [] }] };
const grid = { rows: 2, cols: 4, cellSizeM: 0.5 };

test('parseReplay accepts the contract shape and rejects malformed tuples', () => {
  const replay = parseReplay(body);
  assert.equal(replay.frames.length, 4); assert.equal(replay.agentCount, 2);
  for (const bad of [{ ...body, version: 2 }, { ...body, frames: [{ t: 0, p: [[0, 1, 1]] }] }, { ...body, frames: [{ t: 0, p: [[0, 1, 1, 3]] }] }, { ...body, tickSec: 0 }])
    assert.throws(() => parseReplay(bad), /재생 데이터/);
});

test('positions interpolate between 1 s frames and stay put when a visitor leaves next frame', () => {
  const replay = parseReplay(body);
  assert.deepEqual(positionsAt(replay, 1.5), [{ id: 0, x: 0.75, z: 0.25, state: 0 }]);
  assert.deepEqual(positionsAt(replay, 2.5), [{ id: 0, x: 1.25, z: 0.25, state: 1 }, { id: 1, x: 0.25, z: 0.75, state: 2 }]);
  assert.deepEqual(positionsAt(replay, 9), []);
  assert.equal(frameIndexAt(replay, -1), 0); assert.equal(frameIndexAt(replay, 99), 3);
});

test('finished visitors count only after they have left', () => {
  const replay = parseReplay(body), spans = agentSpans(replay);
  assert.deepEqual([...spans.entries()], [[0, { first: 1, last: 2 }], [1, { first: 2, last: 2 }]]);
  assert.equal(finishedCount(spans, 2, 1), 0); assert.equal(finishedCount(spans, 3, 1), 2);
});

test('heat spreads each second along the walked segment, resets when seeking back, and shares one maximum', () => {
  const replay = parseReplay(body), heat = new HeatAccumulator(grid, replay);
  // t=1: visitor 0 appears at (0,0). t=2: walks 1 m along row 0; samples at x=.5,.75,1,1.25 put 0.5 s in cols 1 and 2; visitor 1 appears at (1,0).
  assert.deepEqual([...heat.advanceTo(2)], [1, 0.5, 0.5, 0, 1, 0, 0, 0]);
  assert.equal([...heat.counts].reduce((a, b) => a + b, 0), 3);   // total visitor-seconds unchanged
  assert.deepEqual([...heat.advanceTo(1)], [1, 0, 0, 0, 0, 0, 0, 0]);
  assert.equal(finalMaximum(grid, replay), 1);
  heat.advanceTo(3); assert.deepEqual([...heat.counts], [1, 0.5, 0.5, 0, 1, 0, 0, 0]);   // empty last frame adds nothing
});

test('colour ramp is transparent at zero and runs light blue to red with sqrt emphasis', () => {
  assert.deepEqual(heatColor(0, 10), [0, 0, 0, 0]);
  const low = heatColor(0.1, 10), high = heatColor(10, 10);
  assert.ok(low[2] > low[0], 'low values are blue-ish'); assert.deepEqual(high.slice(0, 3), [214, 88, 70]);
  assert.ok(heatColor(2.5, 10)[3] > heatColor(1, 10)[3]);
});
