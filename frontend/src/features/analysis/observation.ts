// Pure helpers for "real visits vs prediction": both maps are compared as shares of time, never as raw counts.
import type { Heatmap } from './artifacts';

export type Spot = { id: string; x: number; z: number };

/** Merge factor×factor cells into one (values add up). A handful of visit records is unreadable on a 0.5 m grid. */
export function coarsen(grid: Heatmap, factor: number): Heatmap {
  const rows = Math.ceil(grid.rows / factor), cols = Math.ceil(grid.cols / factor), counts = new Array<number>(rows * cols).fill(0);
  for (let row = 0; row < grid.rows; row += 1) for (let col = 0; col < grid.cols; col += 1)
    counts[Math.floor(row / factor) * cols + Math.floor(col / factor)] += grid.counts[row * grid.cols + col];
  return { rows, cols, cellSizeM: grid.cellSizeM * factor, counts };
}

const total = (values: number[]) => values.reduce((sum, value) => sum + value, 0);

/** How much two distributions share: 1 = same places for the same share of time, 0 = nothing in common. null when either is empty. */
export function overlap(a: number[], b: number[]): number | null {
  const sumA = total(a), sumB = total(b);
  if (a.length !== b.length || sumA <= 0 || sumB <= 0) return null;
  return a.reduce((sum, value, index) => sum + Math.min(value / sumA, b[index] / sumB), 0);
}

/** Share of all time spent within radiusM of each spot. A cell counts for its nearest spot only, so shares never add up past 1. */
export function nearSpots(grid: Heatmap, spots: Spot[], radiusM = 2): Map<string, number> {
  const sums = new Map(spots.map(spot => [spot.id, 0])), all = total(grid.counts);
  if (all <= 0) return sums;
  for (let row = 0; row < grid.rows; row += 1) for (let col = 0; col < grid.cols; col += 1) {
    const value = grid.counts[row * grid.cols + col]; if (!value) continue;
    const x = (col + .5) * grid.cellSizeM, z = (row + .5) * grid.cellSizeM;
    let nearest: Spot | null = null, best = radiusM;
    for (const spot of spots) { const distance = Math.hypot(spot.x - x, spot.z - z); if (distance <= best) { best = distance; nearest = spot; } }
    if (nearest) sums.set(nearest.id, (sums.get(nearest.id) ?? 0) + value / all);
  }
  return sums;
}

export type Verdict = { tone: 'close' | 'partly' | 'apart'; title: string };
export function verdict(share: number): Verdict {
  if (share >= .6) return { tone: 'close', title: '실제 관람객이 예측과 비슷하게 움직였어요' };
  if (share >= .35) return { tone: 'partly', title: '실제 동선이 예측과 절반쯤 겹쳐요' };
  return { tone: 'apart', title: '실제 관람객은 예측과 다르게 움직였어요' };
}

/** Fewer sessions than this: the comparison is shown as a hint, not a finding. */
export const FEW_SESSIONS = 10;
