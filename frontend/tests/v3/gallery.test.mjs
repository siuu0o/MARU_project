// Visitor gallery look layout math (B, ADR-0012).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ceilingHeight, ceilingStrips, frameBars, MAX_SPOTS, spotFor } from '../../src/features/visitor/galleryLayout.ts';

const wall = (id, x1, z1, x2, z2, heightM = 3) => ({ id, p1: { xM: x1, zM: z1 }, p2: { xM: x2, zM: z2 }, heightM, thicknessM: .1, isBoundary: true, frontSign: 1 });
const geometry = { widthM: 12, depthM: 8, version: 1, doors: [],
  walls: [wall('north', 0, 0, 12, 0), wall('east', 12, 0, 12, 8), wall('south', 12, 8, 0, 8, 3.4), wall('west', 0, 8, 0, 0)] };

test('the public room has a gallery-height ceiling, at least a metre above the tallest wall', () => {
  assert.equal(ceilingHeight(geometry), 4.6);
  assert.equal(ceilingHeight({ ...geometry, walls: [wall('tall', 0, 0, 12, 0, 4.5)] }), 5.5);
});

test('ceiling light rows are spread over the depth and stay inside the room', () => {
  const strips = ceilingStrips(geometry);
  assert.deepEqual(strips.map(strip => strip.z), [8 / 6, 4, 8 * 5 / 6]);
  assert.ok(strips.every(strip => strip.x === 6 && strip.lengthM === 10));
  assert.equal(ceilingStrips({ ...geometry, widthM: 2, depthM: 1 }).length, 1);
});

test('a wall artwork is lit from the ceiling in front of it, inside the room, aiming at its centre', () => {
  const painting = { mode: 'wall', wallId: 'north', offsetM: 6, centerYM: 1.55, side: 1, widthM: 1.2, heightM: .8, depthM: .03, rotationDeg: 0 };
  const spot = spotFor(painting, geometry);
  assert.equal(spot.target[0], 6); assert.equal(spot.target[1], 1.55);
  assert.ok(spot.position[2] > spot.target[2] + 1, 'lamp stands off the north wall, into the room');
  assert.ok(Math.abs(spot.position[0] - 6) < 1e-9);
  assert.ok(Math.abs(spot.position[1] - 4.48) < 1e-9);
  assert.ok(Math.abs(spot.railYaw) < 1e-9, 'track runs parallel to the north wall');
  const south = spotFor({ ...painting, wallId: 'south' }, geometry);
  assert.ok(south.position[2] < south.target[2] - 1, 'south wall artwork is lit from the room side too');
  assert.ok(south.position[2] > 0 && south.position[2] < 8);
});

test('a floor piece is lit from straight above and lamps stay inside the room', () => {
  const sculpture = { mode: 'floor', xM: 11.99, zM: 4, widthM: .8, heightM: 1.3, depthM: .8, rotationDeg: 30 };
  const spot = spotFor(sculpture, geometry);
  assert.deepEqual(spot.target, [11.99, .65, 4]);
  assert.equal(spot.position[2], 4);
  assert.ok(spot.position[0] <= 11.9);
  assert.equal(MAX_SPOTS, 12);
});

test('frame bars surround the picture without covering it', () => {
  const bars = frameBars(1.2, .8, .03);
  assert.equal(bars.length, 4);
  const [top, bottom, left, right] = bars, bar = top.size[1];
  assert.ok(bar >= .015 && bar <= .035);
  assert.ok(Math.abs(top.position[1] - bar / 2 - .4) < 1e-9 && Math.abs(bottom.position[1] + bar / 2 + .4) < 1e-9);
  assert.ok(Math.abs(left.position[0] + bar / 2 + .6) < 1e-9 && Math.abs(right.position[0] - bar / 2 - .6) < 1e-9);
  assert.ok(Math.abs(top.size[0] - (1.2 + bar * 2)) < 1e-9 && left.size[1] === .8);
  assert.ok(top.size[2] > .03, 'frame stands slightly proud of the picture');
  assert.equal(frameBars(.1, .1, .01)[0].size[1], .015);
  assert.equal(frameBars(5, 4, .05)[0].size[1], .035);
});
