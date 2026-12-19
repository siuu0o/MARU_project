// ADR-0012 (B): pure layout math for the visitor gallery look (unit-tested in tests/v3/gallery.test.mjs).
import type { Geometry, PlacementDraft } from '../../lib/api/generated/contract';
import { placementTransform } from '../editor2d/coordinates';

/** Each spotlight costs shader time on every surface, so only the first placements get one. */
export const MAX_SPOTS = 12;
const SPOT_SETBACK_M = 1.5;
const MIN_CEILING_M = 4.6;

/** The public room is shown with a gallery-height ceiling. Stored wall heights (placement limits) do not change. */
export const ceilingHeight = (geometry: Geometry) => Math.max(MIN_CEILING_M, ...geometry.walls.map(wall => wall.heightM + 1));

/** Where the ceiling-track spot of a placement hangs and what it aims at. */
export function spotFor(placement: PlacementDraft, geometry: Geometry) {
  const t = placementTransform(placement, geometry), y = ceilingHeight(geometry) - .12;
  // Wall artworks face local +Z after yaw, so the lamp sits in front of them; floor pieces are lit from above.
  const back = placement.mode === 'wall' ? SPOT_SETBACK_M : 0;
  const clamp = (value: number, max: number) => Math.min(max - .1, Math.max(.1, value));
  return { position: [clamp(t.x + Math.sin(t.yaw) * back, geometry.widthM), y, clamp(t.z + Math.cos(t.yaw) * back, geometry.depthM)] as [number, number, number],
    target: [t.x, t.y, t.z] as [number, number, number],
    railYaw: t.yaw };   // the track runs across the viewing direction, i.e. parallel to the wall
}

/** Thin frame bar sizes around a picture of the given size. */
export function frameBars(widthM: number, heightM: number, depthM: number) {
  const bar = Math.min(.035, Math.max(.015, Math.min(widthM, heightM) * .035)), depth = depthM + .03;
  return [
    { position: [0, heightM / 2 + bar / 2, 0], size: [widthM + bar * 2, bar, depth] },
    { position: [0, -heightM / 2 - bar / 2, 0], size: [widthM + bar * 2, bar, depth] },
    { position: [-widthM / 2 - bar / 2, 0, 0], size: [bar, heightM, depth] },
    { position: [widthM / 2 + bar / 2, 0, 0], size: [bar, heightM, depth] },
  ] as Array<{ position: [number, number, number]; size: [number, number, number] }>;
}

/** Rows of linear ceiling lights along the room's width, about one row every 3 m of depth. */
export function ceilingStrips(geometry: Geometry) {
  const rows = Math.max(1, Math.round(geometry.depthM / 3));
  return Array.from({ length: rows }, (_, row) => ({ x: geometry.widthM / 2, z: geometry.depthM * (row + .5) / rows, lengthM: Math.max(1, geometry.widthM - 2) }));
}
