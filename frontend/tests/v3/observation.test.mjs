import test from 'node:test';
import assert from 'node:assert/strict';
import { coarsen, nearSpots, overlap, verdict } from '../../src/features/analysis/observation.ts';

const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} != ${expected}`);

test('coarsen adds up cells, keeps the total and handles odd sizes', () => {
  const grid = { rows: 3, cols: 4, cellSizeM: .5, counts: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] };
  const merged = coarsen(grid, 2);
  assert.deepEqual(merged, { rows: 2, cols: 2, cellSizeM: 1, counts: [14, 22, 19, 23] });
  assert.equal(merged.counts.reduce((a, b) => a + b), 78);
});

test('overlap compares shares, not sizes', () => {
  near(overlap([1, 1, 0, 0], [50, 50, 0, 0]), 1);          // same pattern, very different sample sizes
  near(overlap([1, 0, 0, 0], [0, 0, 0, 9]), 0);
  near(overlap([3, 1, 0, 0], [1, 1, 1, 1]), .5);
  assert.equal(overlap([0, 0], [1, 1]), null); assert.equal(overlap([1], [1, 1]), null);
});

test('time near an artwork: nearest artwork wins, far cells count for nobody', () => {
  const grid = { rows: 1, cols: 6, cellSizeM: 1, counts: [4, 2, 2, 0, 1, 1] };   // cell centres at x = .5 … 5.5, z = .5
  const shares = nearSpots(grid, [{ id: 'a', x: .5, z: .5 }, { id: 'b', x: 2.5, z: .5 }], 1.2);
  near(shares.get('a'), .4); near(shares.get('b'), .4);    // x=1.5 is equally far: first listed wins; x=4.5 and 5.5 are too far
  near([...shares.values()].reduce((a, b) => a + b), .8);
  assert.deepEqual([...nearSpots({ ...grid, counts: [0, 0, 0, 0, 0, 0] }, [{ id: 'a', x: 0, z: 0 }]).values()], [0]);
});

test('verdict wording follows the overlap', () => {
  assert.equal(verdict(.6).tone, 'close'); assert.equal(verdict(.59).tone, 'partly'); assert.equal(verdict(.35).tone, 'partly'); assert.equal(verdict(.34).tone, 'apart');
});
