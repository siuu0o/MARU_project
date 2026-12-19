import { useState } from 'react';
import { useQueries, useQuery } from '@tanstack/react-query';
import { api } from '../../lib/api/client';
import { QueryError } from '../../components/ui';
import { heatmap, object, type Heatmap } from './artifacts';
import { HeatmapView } from './ResultMap';

function normalized(source: Record<string, unknown>, unit: 'share' | 'dwell'): Heatmap | null {
  try {
    const grid = heatmap(source.heatmap), values = source[unit === 'share' ? 'heatmapShare' : 'heatmapDwellSecPerVisitor'];
    if (!Array.isArray(values) || values.length !== grid.counts.length || !values.every(v => typeof v === 'number' && Number.isFinite(v) && v >= 0)) return null;
    return { ...grid, counts: values };
  } catch { return null; }
}
export function ObservationPanel({ exhibitionId, runId, layoutIds }: { exhibitionId: string; runId: string; layoutIds: Array<{ id: string; name: string }> }) {
  const [chosen, setChosen] = useState(''), [unit, setUnit] = useState<'share' | 'dwell'>('share');
  const compareQuery = (layoutId: string) => ({ queryKey: ['observation-compare', exhibitionId, runId, layoutId], queryFn: () => api.call('get_api_exhibitions_id_observations_compare', {
    params: { id: exhibitionId }, query: { layoutId, runId },
  }), enabled: !!layoutId && !!runId, retry: false });
  // Every layout's session count (same cache keys as the detail query): open and pick a layout that has records,
  // whatever order the run lists its layouts in.
  const counts = useQueries({ queries: layoutIds.map(layout => compareQuery(layout.id)) }).map(query => query.data?.sessionCount);
  const withRecords = layoutIds.find((_, i) => (counts[i] ?? 0) > 0)?.id;
  const layoutId = layoutIds.some(layout => layout.id === chosen) ? chosen : withRecords ?? layoutIds[0]?.id ?? '';
  const comparison = useQuery(compareQuery(layoutId));
  const observed = object(comparison.data?.observed), simulated = object(comparison.data?.simulated);
  const observedMap = normalized(observed, unit), simulatedMap = normalized(simulated, unit);
  const maximum = [...(observedMap?.counts ?? []), ...(simulatedMap?.counts ?? [])].reduce((max, value) => Math.max(max, value), 0);
  const durations = object(observed.meanViewDurationSecByArtwork);
  const catalog = useQuery({ queryKey: ['observation-artworks', exhibitionId], queryFn: () => api.call('get_api_exhibitions_id_artworks', { params: { id: exhibitionId } }), enabled: Object.keys(durations).length > 0 });
  const total = counts.every(count => typeof count === 'number') ? counts.reduce<number>((sum, count) => sum + (count ?? 0), 0) : undefined;
  // Open by default only when some layout has records; the user's own toggle wins afterwards.
  const [toggled, setToggled] = useState<boolean | null>(null);
  const open = toggled ?? (typeof total === 'number' && total > 0);
  const empty = total === 0;
  return <details className="panel v3-section v3-observations" open={open} onToggle={event => { const next = event.currentTarget.open; if (next !== open) setToggled(next); }}>
    <summary><h3>실제 관람 기록과 비교</h3><span className="hint">{total === undefined ? '불러오는 중…' : empty ? '아직 동의한 관람 기록이 없어요' : `관람 기록 ${total}개`}</span></summary>
    {empty ? <><p>아직 동의한 관람 기록이 없어요. 관람객이 공개 전시를 둘러보면 여기에서 예측과 비교할 수 있어요.</p>
      <button className="button secondary" onClick={() => void comparison.refetch()}>관측 결과 새로고침</button></> : <>
    <p className="hint">원시 기록 수와 시뮬레이션 점유 tick은 단위가 다릅니다. 아래 지도는 같은 단위로 정규화해 비교합니다.</p>
    <div className="v3-fields"><label>관측 비교 시안<select value={layoutId} onChange={event => setChosen(event.target.value)}>{layoutIds.map(layout => <option key={layout.id} value={layout.id}>{layout.name}</option>)}</select></label>
      <label>히트맵 비교 단위<select value={unit} onChange={event => setUnit(event.target.value as 'share' | 'dwell')}><option value="share">칸별 점유 비율</option><option value="dwell">관람객 1명당 체류 초</option></select></label></div>
    {comparison.isPending && <p role="status">실제 관측 비교 불러오는 중…</p>}{comparison.isError && <QueryError error={comparison.error} retry={() => void comparison.refetch()} />}
    {comparison.data && <><p role="status">관측 표본 {comparison.data.sessionCount}개 세션 · 시뮬레이션 {typeof simulated.visitorCount === 'number' ? simulated.visitorCount : '알 수 없는 수의'}명</p>
      <p className="notice">{comparison.data.limitations}</p>
      <dl className="v3-observed-stats"><dt>위치 기록 수</dt><dd>{String(observed.positionEventCount ?? '미제공')}</dd><dt>작품 상세 관람 횟수</dt><dd>{String(observed.artworkViewCount ?? '미제공')}</dd><dt>위치 표본 간격 중앙값</dt><dd>{typeof observed.positionSampleIntervalSec === 'number' ? `${observed.positionSampleIntervalSec.toFixed(3)} 초` : '계산할 표본 부족'}</dd></dl>
      <div className="v3-result-grid">{observedMap ? <HeatmapView data={observedMap} scaleMax={maximum} label={`온라인 관측 · ${unit === 'share' ? '칸별 점유 비율' : '세션당 체류 초'}`} /> : <p>관측 지도를 계산할 표본이 부족합니다.</p>}
        {simulatedMap ? <HeatmapView data={simulatedMap} scaleMax={maximum} label={`시뮬레이션 · ${unit === 'share' ? '칸별 점유 비율' : '관람객당 체류 초'}`} /> : <p>시뮬레이션 정규화 지도가 제공되지 않았습니다.</p>}</div>
      {Object.keys(durations).length > 0 && <table><caption>작품 상세 창의 평균 관람 시간</caption><thead><tr><th>작품</th><th>평균 시간</th></tr></thead><tbody>{Object.entries(durations).map(([id, value]) => <tr key={id}><td>{catalog.data?.items.find(art => art.id === id)?.title ?? id}</td><td>{typeof value === 'number' ? `${value.toFixed(2)} 초` : '미제공'}</td></tr>)}</tbody></table>}
      <button className="button secondary" onClick={() => void comparison.refetch()}>관측 결과 새로고침</button>
    </>}</>}
  </details>;
}
