// ADR-0007/0008: pure helpers for the simulation replay view (no DOM), unit-tested in tests/v3/p1.test.mjs.
import { object, type Heatmap } from './artifacts';

export type ReplayDot = { id: number; x: number; z: number; state: 0 | 1 | 2 };
export type ReplayFrame = { t: number; p: [number, number, number, 0 | 1 | 2][] };
export type Replay = { layoutId: string; tickSec: number; agentCount: number; durationSec: number; frames: ReplayFrame[] };
export type Span = { first: number; last: number };

const MAX_FRAMES = 50000, MAX_ENTRIES = 3_000_000;

/** Validates the SimulationReplay body (the generator types `p` loosely as unknown[][]). */
export function parseReplay(value: unknown): Replay {
  const data = object(value), frames = data.frames;
  const fail = () => { throw new Error('재생 데이터 형식을 확인할 수 없습니다.'); };
  if (data.version !== 1 || typeof data.layoutId !== 'string' || typeof data.tickSec !== 'number' || !(data.tickSec > 0)
    || !Number.isInteger(data.agentCount) || typeof data.durationSec !== 'number' || !Array.isArray(frames) || frames.length > MAX_FRAMES) fail();
  let entries = 0;
  const parsed = (frames as unknown[]).map(frame => {
    const { t, p } = object(frame);
    if (typeof t !== 'number' || !Array.isArray(p)) fail();
    entries += (p as unknown[]).length; if (entries > MAX_ENTRIES) fail();
    for (const dot of p as unknown[]) {
      if (!Array.isArray(dot) || dot.length !== 4 || !Number.isInteger(dot[0]) || typeof dot[1] !== 'number' || typeof dot[2] !== 'number'
        || ![0, 1, 2].includes(dot[3] as number)) fail();
    }
    return { t: t as number, p: p as ReplayFrame['p'] };
  });
  return { layoutId: data.layoutId as string, tickSec: data.tickSec as number, agentCount: data.agentCount as number,
    durationSec: data.durationSec as number, frames: parsed };
}

/** First and last frame time at which each visitor is inside the room. */
export function agentSpans(replay: Replay): Map<number, Span> {
  const spans = new Map<number, Span>();
  for (const frame of replay.frames) for (const [id] of frame.p) {
    const span = spans.get(id);
    if (span) span.last = frame.t; else spans.set(id, { first: frame.t, last: frame.t });
  }
  return spans;
}

/** Visitors who have already left by time t (seen inside, last seen at least one frame ago). */
export function finishedCount(spans: Map<number, Span>, t: number, tickSec: number): number {
  let count = 0;
  for (const span of spans.values()) if (t >= span.last + tickSec) count++;
  return count;
}

export function frameIndexAt(replay: Replay, t: number): number {
  if (!replay.frames.length) return -1;
  return Math.max(0, Math.min(replay.frames.length - 1, Math.floor(t / replay.tickSec)));
}

/** Dots at time t, moving smoothly between 1 s frames when the same visitor is in both. */
export function positionsAt(replay: Replay, t: number): ReplayDot[] {
  const index = frameIndexAt(replay, t);
  if (index < 0) return [];
  const current = replay.frames[index], next = replay.frames[index + 1];
  const fraction = next ? Math.max(0, Math.min(1, (t - current.t) / (next.t - current.t || 1))) : 0;
  const ahead = new Map((next?.p ?? []).map(dot => [dot[0], dot] as const));
  return current.p.map(([id, x, z, state]) => {
    const target = ahead.get(id);
    return target ? { id, x: x + (target[1] - x) * fraction, z: z + (target[2] - z) * fraction, state } : { id, x, z, state };
  });
}

/** Cumulative presence per grid cell (visitor-seconds), added frame by frame as playback advances. */
export class HeatAccumulator {
  counts: Float64Array;
  private added = -1;
  constructor(private grid: Pick<Heatmap, 'rows' | 'cols' | 'cellSizeM'>, private replay: Replay) {
    this.counts = new Float64Array(grid.rows * grid.cols);
  }
  /** Bring the counts to include frames 0..frameIndex (resets when going back in time). */
  advanceTo(frameIndex: number): Float64Array {
    if (frameIndex < this.added) { this.counts.fill(0); this.added = -1; }
    const { rows, cols, cellSizeM } = this.grid, tick = this.replay.tickSec;
    const add = (x: number, z: number, amount: number) => {
      const col = Math.min(cols - 1, Math.max(0, Math.floor(x / cellSizeM)));
      const row = Math.min(rows - 1, Math.max(0, Math.floor(z / cellSizeM)));
      this.counts[row * cols + col] += amount;
    };
    for (let i = this.added + 1; i <= frameIndex && i < this.replay.frames.length; i++) {
      const before = new Map(i > 0 ? this.replay.frames[i - 1].p.map(dot => [dot[0], dot] as const) : []);
      for (const [id, x, z] of this.replay.frames[i].p) {
        const from = before.get(id);
        // Spread the second along the walked segment so 1 s samples of a fast walker leave a continuous trail.
        const steps = from ? Math.max(1, Math.ceil(Math.hypot(x - from[1], z - from[2]) / (cellSizeM / 2))) : 1;
        for (let s = 1; s <= steps; s++) {
          const k = s / steps;
          add(from ? from[1] + (x - from[1]) * k : x, from ? from[2] + (z - from[2]) * k : z, tick / steps);
        }
      }
      this.added = i;
    }
    return this.counts;
  }
}

/** Largest final cell value; both layouts use the larger one so colours are comparable. */
export function finalMaximum(grid: Pick<Heatmap, 'rows' | 'cols' | 'cellSizeM'>, replay: Replay): number {
  const counts = new HeatAccumulator(grid, replay).advanceTo(replay.frames.length - 1);
  return counts.reduce((max, value) => Math.max(max, value), 0);
}

const STOPS: [number, [number, number, number]][] = [[0, [168, 201, 232]], [0.35, [64, 160, 115]], [0.65, [236, 162, 74]], [1, [214, 88, 70]]];

/** 한산(light blue) → 붐빔(red). Square-root scale so a few dwell hot spots do not wash out the paths. */
export function heatColor(value: number, maximum: number): [number, number, number, number] {
  if (!(value > 0) || !(maximum > 0)) return [0, 0, 0, 0];
  const v = Math.sqrt(Math.min(1, value / maximum));
  let i = 1; while (i < STOPS.length - 1 && v > STOPS[i][0]) i++;
  const [a, ca] = STOPS[i - 1], [b, cb] = STOPS[i], k = (v - a) / (b - a || 1);
  return [0, 1, 2].map(c => Math.round(ca[c] + (cb[c] - ca[c]) * k)).concat(Math.round(255 * (0.5 + 0.45 * v))) as [number, number, number, number];
}
