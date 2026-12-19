import { useMemo, useState } from 'react';
import { useQueries, useQuery } from '@tanstack/react-query';
import { api } from '../../lib/api/client';
import { QueryError } from '../../components/ui';
import { heatmap, object, type Heatmap } from './artifacts';
import type { Geometry } from '../../lib/api/generated/contract';
import { placementTransform, wallFrame } from '../editor2d/coordinates';
import { coarsen, FEW_SESSIONS, nearSpots, overlap, verdict, type Spot } from './observation';

function shares(source: Record<string, unknown>): Heatmap | null {
  try {
    const grid = heatmap(source.heatmap), values = source.heatmapShare;
    if (!Array.isArray(values) || values.length !== grid.counts.length || !values.every(v => typeof v === 'number' && Number.isFinite(v) && v >= 0)) return null;
    return { ...grid, counts: values };
  } catch { return null; }
}
const percent = (value: number) => `${(value * 100).toFixed(value > 0 && value < .1 ? 1 : 0)}%`;

/** Floor plan with walls, entrance and numbered artworks; darker = more time spent there. Each plan uses its own darkest cell:
 *  the two sources differ too much in size to share one scale, and the question is where people stay, not how many. */
function PlanHeat({ grid, geometry, spots, label, caption }: { grid: Heatmap; geometry: Geometry; spots: Spot[]; label: string; caption: string }) {
  const peak = grid.counts.reduce((max, value) => Math.max(max, value), 0), pad = .35;
  return <figure className="v3-heatplan-figure"><figcaption><strong>{label}</strong><span>{caption}</span></figcaption>
    <svg className="v3-heatplan" role="img" aria-label={label} viewBox={`${-pad} ${-pad} ${geometry.widthM + pad * 2} ${geometry.depthM + pad * 2}`}>
      <rect x={0} y={0} width={geometry.widthM} height={geometry.depthM} fill="#fdfbf7" />
      {peak > 0 && grid.counts.map((value, index) => { if (!value) return null; const level = value / peak, row = Math.floor(index / grid.cols), col = index % grid.cols;
        return <rect key={index} x={col * grid.cellSizeM} y={row * grid.cellSizeM} width={grid.cellSizeM} height={grid.cellSizeM} fill={`hsl(${40 - level * 32} 78% ${93 - level * 45}%)`} />; })}
      {geometry.walls.map(wall => <line key={wall.id} x1={wall.p1.xM} y1={wall.p1.zM} x2={wall.p2.xM} y2={wall.p2.zM} stroke="#4b3d33" strokeWidth={wall.isBoundary ? .16 : .12} strokeLinecap="square" />)}
      {geometry.doors.map(door => { const wall = geometry.walls.find(item => item.id === door.wallId); if (!wall) return null; const f = wallFrame(wall);
        const x1 = wall.p1.xM + door.offsetM * f.tx, z1 = wall.p1.zM + door.offsetM * f.tz, x2 = x1 + door.widthM * f.tx, z2 = z1 + door.widthM * f.tz;
        return <g key={door.id}><line x1={x1} y1={z1} x2={x2} y2={z2} stroke="#fdfbf7" strokeWidth={.2} /><line x1={x1} y1={z1} x2={x2} y2={z2} stroke="#9a6448" strokeWidth={.07} strokeDasharray=".18 .12" />
          <text x={(x1 + x2) / 2} y={Math.min(geometry.depthM - .3, Math.max(.45, (z1 + z2) / 2 - .28))} textAnchor="middle" fontSize={.3} fill="#9a6448">{door.role === 'exit' ? '출구' : '입구'}</text></g>; })}
      {spots.map((spot, index) => <g key={spot.id}><circle cx={spot.x} cy={spot.z} r={.24} fill="#fff" stroke="#342920" strokeWidth={.05} />
        <text x={spot.x} y={spot.z + .095} textAnchor="middle" fontSize={.27} fontWeight={700} fill="#342920">{index + 1}</text></g>)}
    </svg></figure>;
}

export function ObservationPanel({ exhibitionId, runId, layoutIds }: { exhibitionId: string; runId: string; layoutIds: Array<{ id: string; name: string }> }) {
  const [chosen, setChosen] = useState('');
  const compareQuery = (layoutId: string) => ({ queryKey: ['observation-compare', exhibitionId, runId, layoutId], queryFn: () => api.call('get_api_exhibitions_id_observations_compare', {
    params: { id: exhibitionId }, query: { layoutId, runId },
  }), enabled: !!layoutId && !!runId, retry: false });
  // Every layout's session count (same cache keys as the detail query): open and pick a layout that has records,
  // whatever order the run lists its layouts in.
  const counts = useQueries({ queries: layoutIds.map(layout => compareQuery(layout.id)) }).map(query => query.data?.sessionCount);
  const withRecords = layoutIds.find((_, i) => (counts[i] ?? 0) > 0)?.id;
  const layoutId = layoutIds.some(layout => layout.id === chosen) ? chosen : withRecords ?? layoutIds[0]?.id ?? '';
  const comparison = useQuery(compareQuery(layoutId));
  const total = counts.every(count => typeof count === 'number') ? counts.reduce<number>((sum, count) => sum + (count ?? 0), 0) : undefined;
  // Open by default only when some layout has records; the user's own toggle wins afterwards.
  const [toggled, setToggled] = useState<boolean | null>(null);
  const open = toggled ?? (typeof total === 'number' && total > 0);
  const empty = total === 0;
  const scene = useQuery({ queryKey: ['observation-scene', layoutId], queryFn: () => api.call('get_api_layouts_id_scene', { params: { id: layoutId } }), enabled: open && !empty && !!layoutId, staleTime: 60 * 1000 });
  const observed = object(comparison.data?.observed), simulated = object(comparison.data?.simulated);
  const sessions = comparison.data?.sessionCount ?? 0;
  const view = useMemo(() => {
    const real = shares(observed), predicted = shares(simulated);
    if (!real || !predicted || !scene.data) return null;
    const geometry = scene.data.geometry;
    const works = scene.data.placements.flatMap(placement => {
      try { const at = placementTransform(placement, geometry); return [{ id: placement.artworkId, x: at.x, z: at.z, title: scene.data.artworks.find(art => art.id === placement.artworkId)?.title ?? '작품' }]; } catch { return []; }
    });
    const nearReal = nearSpots(real, works), nearPredicted = nearSpots(predicted, works);
    const rows = works.map((work, index) => ({ ...work, no: index + 1, real: nearReal.get(work.id) ?? 0, predicted: nearPredicted.get(work.id) ?? 0 }));
    // Score on 2 m blocks: on finer cells a few records can never line up with a smooth prediction.
    return { geometry, works, rows, real: coarsen(real, 2), predicted: coarsen(predicted, 2), score: overlap(coarsen(real, 4).counts, coarsen(predicted, 4).counts),
      longest: rows.reduce((max, row) => Math.max(max, row.real, row.predicted), 0) };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [comparison.data, scene.data]);
  const result = view && view.score !== null ? verdict(view.score) : null;
  const more = view?.rows.filter(row => row.real - row.predicted >= .05).sort((a, b) => (b.real - b.predicted) - (a.real - a.predicted))[0];
  const less = view?.rows.filter(row => row.predicted - row.real >= .05).sort((a, b) => (b.predicted - b.real) - (a.predicted - a.real))[0];
  const durations = object(observed.meanViewDurationSecByArtwork);
  const few = sessions < FEW_SESSIONS;
  return <details className="panel v3-section v3-observations" open={open} onToggle={event => { const next = event.currentTarget.open; if (next !== open) setToggled(next); }}>
    <summary><h3>실제 관람 기록과 비교</h3><span className="hint">{total === undefined ? '불러오는 중…' : empty ? '아직 동의한 관람 기록이 없어요' : `관람 기록 ${total}개`}</span></summary>
    {empty ? <><p>아직 동의한 관람 기록이 없어요. 관람객이 공개 전시를 둘러보면 여기에서 예측과 비교할 수 있어요.</p>
      <button className="button secondary" onClick={() => void comparison.refetch()}>관측 결과 새로고침</button></> : <>
    <div className="v3-observed-head">
      <label>관측 비교 시안<select value={layoutId} onChange={event => setChosen(event.target.value)}>{layoutIds.map(layout => <option key={layout.id} value={layout.id}>{layout.name}</option>)}</select></label>
      <button className="button secondary" onClick={() => void comparison.refetch()}>관측 결과 새로고침</button>
    </div>
    {(comparison.isPending || scene.isPending) && <p role="status">실제 관측 비교 불러오는 중…</p>}
    {comparison.isError && <QueryError error={comparison.error} retry={() => void comparison.refetch()} />}{scene.isError && <QueryError error={scene.error} retry={() => void scene.refetch()} />}
    {comparison.data && sessions === 0 && <p>이 시안에는 아직 동의한 관람 기록이 없어요. 다른 시안을 골라 보세요.</p>}
    {comparison.data && sessions > 0 && scene.data && !view && <p>비교할 지도를 만들 수 없습니다. 시뮬레이션을 다시 실행해 주세요.</p>}
    {comparison.data && sessions > 0 && view && <>
      <section className={`v3-observed-verdict ${few ? 'few' : result?.tone ?? ''}`} aria-label="예측과 실제 비교 결론">
        <div className="v3-observed-score"><strong>{view.score === null ? '–' : percent(view.score)}</strong><span>겹치는 정도</span></div>
        <div><h4>{few ? `관람 기록이 ${sessions}명뿐이라 아직 참고용이에요` : result?.title ?? '비교할 기록이 부족해요'}</h4>
          <p>실제 관람 {sessions}명 · 예측 {typeof simulated.visitorCount === 'number' ? `${simulated.visitorCount}명` : '인원 미상'}. 머문 시간이 전시장 어디에 나뉘었는지를 비교했어요. 100%면 같은 곳에 같은 비율로 머문 것입니다.</p>
          {(more || less) && <ul>{more && <li>예측보다 <b>더</b> 머문 곳: {more.no}번 {more.title} 앞 (예측 {percent(more.predicted)} → 실제 {percent(more.real)})</li>}
            {less && <li>예측보다 <b>덜</b> 머문 곳: {less.no}번 {less.title} 앞 (예측 {percent(less.predicted)} → 실제 {percent(less.real)})</li>}</ul>}
        </div>
      </section>
      <div className="v3-heatplan-pair">
        <PlanHeat grid={view.real} geometry={view.geometry} spots={view.works} label="실제 관람" caption={`${sessions}명 · 위치 기록 ${String(observed.positionEventCount ?? '?')}개`} />
        <PlanHeat grid={view.predicted} geometry={view.geometry} spots={view.works} label="시뮬레이션 예측" caption={typeof simulated.visitorCount === 'number' ? `가상 관람객 ${simulated.visitorCount}명` : '가상 관람객'} />
      </div>
      <p className="hint v3-heatplan-legend"><span className="v3-heatplan-ramp" aria-hidden="true" />연함 → 진함: 머문 시간이 많은 곳(1m 칸). 각 지도에서 가장 오래 머문 칸이 가장 진합니다. 숫자는 작품 번호입니다.</p>
      {view.rows.length > 0 && <section className="v3-observed-works" aria-label="작품 앞에 머문 비율">
        <h4>작품 앞에 머문 비율</h4><p className="hint">전체 관람 시간 중 각 작품에서 2m 안에 있던 비율입니다. 두 작품이 가까우면 더 가까운 쪽으로 셉니다.</p>
        <div className="v3-observed-key"><span className="real">실제</span><span className="predicted">예측</span></div>
        <ol>{view.rows.map(row => <li key={row.id}><span className="v3-observed-no">{row.no}</span><span className="v3-observed-title">{row.title}</span>
          <span className="v3-observed-bars">
            <span className="bar real" style={{ width: `${view.longest > 0 ? row.real / view.longest * 100 : 0}%` }} /><em>{percent(row.real)}</em>
            <span className="bar predicted" style={{ width: `${view.longest > 0 ? row.predicted / view.longest * 100 : 0}%` }} /><em>{percent(row.predicted)}</em>
          </span></li>)}</ol>
      </section>}
      <details className="v3-observed-raw"><summary>자세한 수치</summary>
        <p role="status">관측 표본 {sessions}개 세션 · 시뮬레이션 {typeof simulated.visitorCount === 'number' ? simulated.visitorCount : '알 수 없는 수의'}명</p>
        <dl className="v3-observed-stats"><dt>위치 기록 수</dt><dd>{String(observed.positionEventCount ?? '미제공')}</dd><dt>작품 상세 관람 횟수</dt><dd>{String(observed.artworkViewCount ?? '미제공')}</dd><dt>위치 표본 간격 중앙값</dt><dd>{typeof observed.positionSampleIntervalSec === 'number' ? `${observed.positionSampleIntervalSec.toFixed(3)} 초` : '계산할 표본 부족'}</dd></dl>
        {Object.keys(durations).length > 0 && <table><caption>작품 상세 창의 평균 관람 시간</caption><thead><tr><th>작품</th><th>평균 시간</th></tr></thead><tbody>{Object.entries(durations).map(([id, value]) => <tr key={id}><td>{scene.data?.artworks.find(art => art.id === id)?.title ?? id}</td><td>{typeof value === 'number' ? `${value.toFixed(2)} 초` : '미제공'}</td></tr>)}</tbody></table>}
      </details>
      <p className="hint">{comparison.data.limitations}</p>
    </>}</>}
  </details>;
}
