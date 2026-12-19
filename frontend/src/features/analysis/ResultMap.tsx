import { createContext, lazy, Suspense, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { useQueries, useQuery } from '@tanstack/react-query';
import { QueryError } from '../../components/ui';
import { artifact, heatmap, paths, type Heatmap } from './artifacts';

const CommonScale = createContext<number | undefined>(undefined);
const PathReplay = lazy(() => import('./PathReplay'));
const mapQuery = (url: string) => ({ queryKey: ['heatmap-artifact', url], queryFn: async ({ signal }: { signal: AbortSignal }) => heatmap(await artifact(url, signal)), retry: false, staleTime: 5 * 60 * 1000 });
export function ResultMaps({ urls, children }: { urls: string[]; children: ReactNode }) {
  const maps = useQueries({ queries: urls.map(mapQuery) });
  const maximum = maps.reduce((max, item) => item.data ? item.data.counts.reduce((value, count) => Math.max(value, count), max) : max, 0);
  return <CommonScale.Provider value={maximum}>{children}</CommonScale.Provider>;
}

export function HeatmapView({ data, label, lines = [], scaleMax }: { data: Heatmap; label: string; lines?: number[][][]; scaleMax?: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const maximum = scaleMax ?? data.counts.reduce((maximum, value) => Math.max(maximum, value), 0);
  useEffect(() => {
    const surface = canvas.current, context = surface?.getContext('2d'); if (!surface || !context) return;
    const unit = Math.min(20, 1000 / Math.max(data.rows, data.cols));
    surface.width = Math.max(1, Math.ceil(data.cols * unit)); surface.height = Math.max(1, Math.ceil(data.rows * unit));
    for (let row = 0; row < data.rows; row++) for (let col = 0; col < data.cols; col++) {
      const value = maximum > 0 ? data.counts[row * data.cols + col] / maximum : 0;
      // Empty cells are lighter than the area around the map, so the room is visible even with only a few records.
      context.fillStyle = value > 0 ? `hsl(${42 - Math.min(1, value) * 37} 72% ${94 - Math.min(1, value) * 48}%)` : '#fdfbf7';
      context.fillRect(col * unit, row * unit, unit + .5, unit + .5);
    }
    context.strokeStyle = '#8a6f58'; context.lineWidth = 2; context.strokeRect(1, 1, data.cols * unit - 2, data.rows * unit - 2);   // room outline
    lines.forEach((line, index) => {
      context.strokeStyle = ['#185b91', '#245f37', '#7036a3'][index % 3]; context.lineWidth = 2; context.beginPath();
      line.forEach(([row, col], point) => { if (point) context.lineTo((col + .5) * unit, (row + .5) * unit); else context.moveTo((col + .5) * unit, (row + .5) * unit); }); context.stroke();
    });
  }, [data, lines, maximum]);
  return <figure className="v3-heatmap"><canvas ref={canvas} role="img" aria-label={label} /><figcaption>{label}<br />가로 x {data.cols * data.cellSizeM} m · 깊이 z {data.rows * data.cellSizeM} m · 격자 {data.cellSizeM} m<br />밝음 0 → 진함 {maximum.toFixed(3)}{maximum === 0 && ' · 기록된 점유 없음'}</figcaption></figure>;
}

/** samplePaths=false hides the first-3-arrivals path overlays (not representative); the path JSON link stays with the caller. */
export function ResultMap({ heatmapUrl, pathUrl, samplePaths = true }: { heatmapUrl: string; pathUrl: string; samplePaths?: boolean }) {
  const [showPaths, setShowPaths] = useState(false);
  const [showReplay, setShowReplay] = useState(false);
  const maximum = useContext(CommonScale);
  const map = useQuery(mapQuery(heatmapUrl));
  const route = useQuery({ queryKey: ['path-artifact', pathUrl], queryFn: ({ signal }) => artifact(pathUrl, signal), enabled: showPaths || showReplay, retry: false, staleTime: 5 * 60 * 1000 });
  return <div className="v3-result-map">
    {map.isPending && <p role="status">히트맵 불러오는 중…</p>}{map.isError && <QueryError error={map.error} retry={() => void map.refetch()} />}
    {map.data && <HeatmapView data={map.data} scaleMax={maximum} label="시안 공통 색 스케일 · 상대 혼잡도 (0.5초 tick 점유 합의 반복 평균)" lines={showPaths && route.data ? paths(route.data, map.data) : []} />}
    {samplePaths && <><label className="v3-inline-check"><input type="checkbox" checked={showPaths} onChange={event => setShowPaths(event.target.checked)} />표본 경로 겹쳐 보기</label>
    <label className="v3-inline-check"><input type="checkbox" checked={showReplay} onChange={event => setShowReplay(event.target.checked)} />3D 표본 경로 보기</label></>}
    {showReplay && map.data && route.data !== undefined && <Suspense fallback={<p>3D 표본 경로 불러오는 중…</p>}><PathReplay grid={map.data} paths={paths(route.data, map.data)} /></Suspense>}
    {showPaths && <p className="hint">첫 반복의 최대 3명 표본 경로입니다. 전체 관람객 경로를 뜻하지 않습니다.</p>}
    {(showPaths || showReplay) && route.isPending && <p role="status">표본 경로 불러오는 중…</p>}{(showPaths || showReplay) && route.isError && <QueryError error={route.error} retry={() => void route.refetch()} />}
  </div>;
}
