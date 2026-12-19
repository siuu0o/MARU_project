// ADR-0012 (B): pure layout math for the visitor gallery look (unit-tested in tests/v3/gallery.test.mjs).
import type { Geometry, PlacementDraft } from '../../lib/api/generated/contract';
import { placementTransform } from '../editor2d/coordinates';

/** Each spotlight costs shader time on every surface, so only the first placements get one. */
export const MAX_SPOTS = 12;
const SPOT_SETBACK_M = 1.1;

export const ceilingHeight = (geometry: Geometry) => Math.max(2.4, ...geometry.walls.map(wall => wall.heightM));

/** Where the ceiling spot of a placement hangs and what it aims at (pure, unit-tested). */
export function spotFor(placement: PlacementDraft, geometry: Geometry) {
  const t = placementTransform(placement, geometry), y = ceilingHeight(geometry) - .06;
  // Wall artworks face local +Z after yaw, so the lamp sits in front of them; floor pieces are lit from above.
  const back = placement.mode === 'wall' ? SPOT_SETBACK_M : 0;
  const clamp = (value: number, max: number) => Math.min(max - .1, Math.max(.1, value));
  return { position: [clamp(t.x + Math.sin(t.yaw) * back, geometry.widthM), y, clamp(t.z + Math.cos(t.yaw) * back, geometry.depthM)] as [number, number, number],
    target: [t.x, t.y, t.z] as [number, number, number] };
}

/** Frame bar sizes around a painting of the given size (pure, unit-tested). */
export function frameBars(widthM: number, heightM: number, depthM: number) {
  const bar = Math.min(.06, Math.max(.02, Math.min(widthM, heightM) * .06)), depth = depthM + .03;
  return [
    { position: [0, heightM / 2 + bar / 2, 0], size: [widthM + bar * 2, bar, depth] },
    { position: [0, -heightM / 2 - bar / 2, 0], size: [widthM + bar * 2, bar, depth] },
    { position: [-widthM / 2 - bar / 2, 0, 0], size: [bar, heightM, depth] },
    { position: [widthM / 2 + bar / 2, 0, 0], size: [bar, heightM, depth] },
  ] as Array<{ position: [number, number, number]; size: [number, number, number] }>;
}
