// ADR-0007/0008: side-by-side visitor replay with a growing heat map on the floor plan.
import { useEffect, useMemo, useRef, useState } from 'react';
import { useQueries } from '@tanstack/react-query';
import type { Layout, Scene } from '../../lib/api/generated/contract';
import { api } from '../../lib/api/client';
import { QueryError } from '../../components/ui';
import { artifact, heatmap, type Heatmap } from './artifacts';
import { agentSpans, finishedCount, HeatAccumulator, heatColor, parseReplay, positionsAt, type Replay } from './replay';

type LayoutResult = { layoutId: string; metrics: Record<string, number>; heatmapUrl: string; replay?: { url: string; tickSec: number; agentCount: number; durationSec: number } | null };
type Panel = { layoutId: string; name: string; metrics: Record<string, number>; replay: Replay; grid: Heatmap; scene: Scene };

const SPEEDS = [1, 10, 30, 60] as const;
const DOT_COLORS = { 0: '#2b2622', 1: '#2b2622', 2: '#c0392b' } as const;

export function ReplayComparison({ result, layouts }: { result: { layouts: LayoutResult[] }; layouts: Layout[] }) {
  const items = result.layouts;
  const missing = items.filter(item => !item.replay);
  const replays = useQueries({ queries: items.map(item => ({ queryKey: ['replay-artifact', item.replay?.url], enabled: !!item.replay,
    queryFn: async ({ signal }: { signal: AbortSignal }) => parseReplay(await artifact(item.replay!.url, signal)), retry: false, staleTime: 30 * 60 * 1000 })) });
  const grids = useQueries({ queries: items.map(item => ({ queryKey: ['heatmap-artifact', item.heatmapUrl],
    queryFn: async ({ signal }: { signal: AbortSignal }) => heatmap(await artifact(item.heatmapUrl, signal)), retry: false, staleTime: 5 * 60 * 1000 })) });
  const scenes = useQueries({ queries: items.map(item => ({ queryKey: ['replay-scene', item.layoutId],
    queryFn: () => api.call('get_api_layouts_id_scene', { params: { id: item.layoutId } }), staleTime: 60 * 1000 })) });

  if (missing.length === items.length) return <section className="v3-replay"><h4>관람객 이동 재생</h4>
    <p className="hint">이 실행에는 재생 데이터가 없습니다. 엔진 1.3.0 이후에 다시 실행하면 볼 수 있습니다.</p></section>;
  const error = [...replays, ...grids, ...scenes].find(query => query.isError);
  if (error) return <section className="v3-replay"><h4>관람객 이동 재생</h4><QueryError error={error.error} retry={() => void error.refetch()} /></section>;
  if ([...replays, ...grids, ...scenes].some(query => query.isPending && query.fetchStatus !== 'idle'))
    return <section className="v3-replay"><h4>관람객 이동 재생</h4><p role="status">재생 데이터 불러오는 중…</p></section>;
  const panels: Panel[] = items.flatMap((item, i) => replays[i].data && grids[i].data && scenes[i].data ? [{
    layoutId: item.layoutId, name: layouts.find(layout => layout.id === item.layoutId)?.name ?? item.layoutId,
    metrics: item.metrics, replay: replays[i].data!, grid: grids[i].data!, scene: scenes[i].data! }] : [])
    .sort((a, b) => layouts.findIndex(layout => layout.id === a.layoutId) - layouts.findIndex(layout => layout.id === b.layoutId));
  return <ReplayPlayer panels={panels} />;
}

function ReplayPlayer({ panels }: { panels: Panel[] }) {
  const duration = Math.max(0, ...panels.map(panel => panel.replay.durationSec));
  // Opens on the final result (the whole cumulative heat map); 새로 하기 replays from 0 s.
  const [time, setTime] = useState(duration), [playing, setPlaying] = useState(false), [speed, setSpeed] = useState<number>(30);
  const [smooth, setSmooth] = useState(true), [dots, setDots] = useState(true);
  // Both layouts share one colour scale: the largest cumulative value so far across them.
  const accumulators = useMemo(() => panels.map(panel => new HeatAccumulator(panel.grid, panel.replay)), [panels]);
  const heat = accumulators.map((accumulator, i) => accumulator.advanceTo(Math.floor(time / panels[i].replay.tickSec)));
  const maximum = heat.reduce((max, counts) => counts.reduce((value, count) => Math.max(value, count), max), 0);
  const clock = useRef({ time: duration, last: 0 });
  useEffect(() => {
    if (!playing) return;
    let frame = 0; clock.current.last = performance.now();
    const step = (now: number) => {
      const next = Math.min(duration, clock.current.time + (now - clock.current.last) / 1000 * speed);
      clock.current = { time: next, last: now }; setTime(next);
      if (next >= duration) { setPlaying(false); return; }
      frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [playing, speed, duration]);
  const ended = duration > 0 && time >= duration;
  const restart = () => { clock.current.time = 0; setTime(0); setPlaying(true); };
  const toggle = () => { if (playing) setPlaying(false); else if (ended) restart(); else { clock.current.time = time; setPlaying(true); } };
  return <section className="v3-replay" aria-label="관람객 이동 재생">
    <h4>관람객 이동 재생 <small>첫 번째 반복 · 1초 간격 기록</small></h4>
    <div className="v3-replay-controls">
      <button className="button secondary" onClick={toggle} disabled={duration === 0}>{playing ? '일시정지' : ended ? '다시 재생' : '재생'}</button>
      <button className="button secondary" onClick={restart} disabled={duration === 0}>새로 하기</button>
      <span className="v3-replay-gap" />
      <button className={`button${smooth ? ' secondary' : ''}`} aria-pressed={!smooth} onClick={() => setSmooth(false)}>칸 방식</button>
      <button className={`button${smooth ? '' : ' secondary'}`} aria-pressed={smooth} onClick={() => setSmooth(true)}>부드러운 방식</button>
      <label className="v3-inline-check"><input type="checkbox" checked={dots} onChange={event => setDots(event.target.checked)} />관람객 점</label>
      <label className="v3-replay-speed">속도<select value={speed} onChange={event => setSpeed(Number(event.target.value))}>{SPEEDS.map(value => <option key={value} value={value}>{value}배</option>)}</select></label>
      <span className="v3-replay-time" role="status">경과 {Math.floor(time)}초 / {Math.ceil(duration)}초{playing && speed > 1 ? ` (${speed}배 빨리감기)` : ended ? ' · 최종 결과' : ''}</span>
    </div>
    <input className="v3-replay-seek" type="range" min={0} max={Math.max(1, duration)} step={1} value={Math.min(time, duration)} aria-label="재생 위치"
      onChange={event => { const value = Number(event.target.value); clock.current.time = value; setTime(value); }} />
    <div className="v3-replay-grid">{panels.map((panel, i) => <ReplayCanvas key={panel.layoutId} panel={panel} time={time} counts={heat[i]} maximum={maximum} smooth={smooth} dots={dots} />)}</div>
    <div className="v3-replay-legend"><span>한산</span><i /><span>붐빔</span><small>지금까지의 누적 체류 시간 · 두 시안 같은 색 기준 · 붉은 점은 혼잡해서 기다리는 관람객</small></div>
  </section>;
}

function ReplayCanvas({ panel, time, counts, maximum, smooth, dots }: { panel: Panel; time: number; counts: Float64Array; maximum: number; smooth: boolean; dots: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const spans = useMemo(() => agentSpans(panel.replay), [panel.replay]);
  const { geometry, placements, artworks } = panel.scene;
  const finished = finishedCount(spans, time, panel.replay.tickSec);
  useEffect(() => {
    const surface = canvas.current, context = surface?.getContext('2d'); if (!surface || !context) return;
    const ratio = window.devicePixelRatio || 1, pad = 30, cssWidth = 640;
    const scale = (cssWidth - pad * 2) / geometry.widthM, cssHeight = geometry.depthM * scale + pad * 2;
    surface.width = Math.round(cssWidth * ratio); surface.height = Math.round(cssHeight * ratio);
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    const X = (x: number) => pad + x * scale, Z = (z: number) => pad + z * scale;
    context.fillStyle = '#f4f1ea'; context.fillRect(0, 0, cssWidth, cssHeight);
    // Heat: cumulative presence until now, shared colour scale across layouts.
    const { rows, cols, cellSizeM } = panel.grid;
    const image = new ImageData(cols, rows);
    counts.forEach((value, i) => image.data.set(heatColor(value, maximum), i * 4));
    const tile = document.createElement('canvas'); tile.width = cols; tile.height = rows; tile.getContext('2d')!.putImageData(image, 0, 0);
    context.imageSmoothingEnabled = smooth; context.imageSmoothingQuality = 'high';
    if (smooth) {   // two-step upscale gives a softer spread than one bilinear pass
      const mid = document.createElement('canvas'); mid.width = cols * 4; mid.height = rows * 4;
      const m = mid.getContext('2d')!; m.imageSmoothingEnabled = true; m.imageSmoothingQuality = 'high'; m.drawImage(tile, 0, 0, mid.width, mid.height);
      context.drawImage(mid, X(0), Z(0), cols * cellSizeM * scale, rows * cellSizeM * scale);
    } else context.drawImage(tile, X(0), Z(0), cols * cellSizeM * scale, rows * cellSizeM * scale);
    // Walls, doors, artworks.
    context.lineCap = 'square';
    for (const wall of geometry.walls) {
      context.strokeStyle = '#5b524b'; context.lineWidth = Math.max(3, wall.thicknessM * scale);
      context.beginPath(); context.moveTo(X(wall.p1.xM), Z(wall.p1.zM)); context.lineTo(X(wall.p2.xM), Z(wall.p2.zM)); context.stroke();
    }
    const along = (wallId: string, offset: number) => {
      const wall = geometry.walls.find(item => item.id === wallId); if (!wall) return null;
      const dx = wall.p2.xM - wall.p1.xM, dz = wall.p2.zM - wall.p1.zM, length = Math.hypot(dx, dz) || 1;
      return { x: wall.p1.xM + dx / length * offset, z: wall.p1.zM + dz / length * offset, tx: dx / length, tz: dz / length };
    };
    for (const door of geometry.doors) {
      const a = along(door.wallId, door.offsetM), b = along(door.wallId, door.offsetM + door.widthM); if (!a || !b) continue;
      context.strokeStyle = '#4fa58a'; context.lineWidth = 6; context.beginPath(); context.moveTo(X(a.x), Z(a.z)); context.lineTo(X(b.x), Z(b.z)); context.stroke();
      context.fillStyle = '#3e7f6b'; context.font = '12px sans-serif'; context.textAlign = 'center';
      context.fillText('입구', X((a.x + b.x) / 2 - a.tz * 0.35), Z((a.z + b.z) / 2 + a.tx * 0.35) + 4);
    }
    context.font = '600 12px sans-serif'; context.textAlign = 'center';
    for (const placement of placements) {
      const title = artworks.find(item => item.id === placement.artworkId)?.title ?? '';
      if (placement.mode === 'wall') {
        const a = along(placement.wallId, placement.offsetM - placement.widthM / 2), b = along(placement.wallId, placement.offsetM + placement.widthM / 2); if (!a || !b) continue;
        context.strokeStyle = '#5546b3'; context.lineWidth = 6; context.beginPath(); context.moveTo(X(a.x), Z(a.z)); context.lineTo(X(b.x), Z(b.z)); context.stroke();
        const nx = -a.tz * placement.side, nz = a.tx * placement.side;   // into the room (same normal as the engine)
        context.fillStyle = '#3d3290'; context.fillText(title, X((a.x + b.x) / 2 + nx * 0.45), Z((a.z + b.z) / 2 + nz * 0.45) + 4);
      } else {
        context.fillStyle = '#5546b355'; context.strokeStyle = '#5546b3'; context.lineWidth = 2;
        const w = placement.widthM * scale, d = placement.depthM * scale;
        context.save(); context.translate(X(placement.xM), Z(placement.zM)); context.rotate(-placement.rotationDeg * Math.PI / 180);
        context.fillRect(-w / 2, -d / 2, w, d); context.strokeRect(-w / 2, -d / 2, w, d); context.restore();
        context.fillStyle = '#3d3290'; context.fillText(title, X(placement.xM), Z(placement.zM) - d / 2 - 6);
      }
    }
    if (dots) for (const dot of positionsAt(panel.replay, time)) {
      context.beginPath(); context.arc(X(dot.x), Z(dot.z), 5.5, 0, Math.PI * 2);
      context.fillStyle = DOT_COLORS[dot.state]; context.fill(); context.lineWidth = 2; context.strokeStyle = '#ffffff'; context.stroke();
    }
    surface.style.aspectRatio = `${cssWidth} / ${cssHeight}`;
  }, [panel, time, counts, maximum, smooth, dots, geometry, placements, artworks]);
  const distance = panel.metrics.meanTravelDistanceM;
  return <figure className="v3-replay-panel">
    <figcaption><b>{panel.name}</b></figcaption>
    <canvas ref={canvas} role="img" aria-label={`${panel.name} 관람객 이동 재생`} />
    <p className="v3-replay-stat">관람 마친 사람 {finished}/{panel.replay.agentCount}명{Number.isFinite(distance) ? ` · 평균 이동 거리 ${distance.toFixed(1)} m` : ''}</p>
  </figure>;
}
