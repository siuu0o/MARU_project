import { useQuery } from '@tanstack/react-query';
import { api } from '../../lib/api/client';
import type { Layout, Operations } from '../../lib/api/generated/contract';
import { pivotArtworkVisits } from './comparison';
import { orderedRunLayouts } from './ConclusionSummary';
type Result = Operations['get_api_simulations_runid_results']['response'];

const artworkIds = (result: Result) => [...new Set(result.layouts.flatMap(layout => Object.keys(layout.metrics)
  .filter(key => key.startsWith('visitRate_')).map(key => key.slice('visitRate_'.length))))];
const useCatalog = (exhibitionId: string) => useQuery({ queryKey: ['observation-artworks', exhibitionId], queryFn: () => api.call('get_api_exhibitions_id_artworks', { params: { id: exhibitionId } }) });
const finite = (value: unknown) => typeof value === 'number' && Number.isFinite(value) ? value : undefined;
const percent = (value: number | undefined) => value === undefined ? '–' : `${(value * 100).toFixed(1)}%`;

/** One row per artwork: baseline → comparison visit rate, change in %p, sorted by the size of the change. */
export function ArtworkMetrics({ exhibitionId, result, layouts }: { exhibitionId: string; result: Result; layouts: Layout[] }) {
  const catalog = useCatalog(exhibitionId), ids = artworkIds(result), ordered = orderedRunLayouts(result, layouts);
  if (ordered.length !== 2) return null;
  const [base, compare] = ordered;
  const rows = pivotArtworkVisits(ids.map(id => ({ id, title: catalog.data?.items.find(art => art.id === id)?.title ?? id,
    base: finite(base.metrics[`visitRate_${id}`]), compare: finite(compare.metrics[`visitRate_${id}`]),
    baseStd: finite(base.metrics[`std_visitRate_${id}`]), compareStd: finite(compare.metrics[`std_visitRate_${id}`]) })));
  const widest = Math.max(1, ...rows.map(row => Math.abs(row.diffPp ?? 0)));
  return <section className="v3-artwork-metrics" aria-label="작품별 방문율 비교"><h3>작품별 방문율</h3>
    <p className="hint">{base.name} → {compare.name}. 차이가 반복 사이의 흔들림보다 클 때만 '뚜렷한 차이'로 표시해요.</p>
    {rows.length ? <div className="v3-table-scroll"><table className="v3-artwork-pivot"><thead><tr><th>작품</th><th>{base.name} → {compare.name}</th><th>차이</th><th>판단</th></tr></thead><tbody>{rows.map(row => <tr key={row.id}>
      <td>{row.title}</td><td>{percent(row.base)} → {percent(row.compare)}</td>
      <td><span className="v3-diff" role="img" aria-label={row.diffPp === null ? '비교 불가' : `${row.diffPp > 0 ? '+' : ''}${row.diffPp.toFixed(1)}%p`}>
        <i className={(row.diffPp ?? 0) >= 0 ? 'up' : 'down'} style={{ width: `${Math.abs(row.diffPp ?? 0) / widest * 50}%` }} /></span>
        <small>{row.diffPp === null ? '–' : `${row.diffPp > 0 ? '+' : ''}${row.diffPp.toFixed(1)}%p`}</small></td>
      <td><span className={`v3-badge ${row.significant ? 'strong' : 'same'}`}>{row.label}</span></td>
    </tr>)}</tbody></table></div> : <p>이 실행에 작품별 지표가 제공되지 않았습니다.</p>}
  </section>;
}

/** The full per-layout table (visit rate, stay time, repeat-to-repeat spread), shown inside 자세한 정보. */
export function ArtworkMetricsRaw({ exhibitionId, result, layouts }: { exhibitionId: string; result: Result; layouts: Layout[] }) {
  const catalog = useCatalog(exhibitionId), ids = artworkIds(result);
  const value = (number: unknown, percent = false) => typeof number === 'number' && Number.isFinite(number) ? (number * (percent ? 100 : 1)).toFixed(2) : '미제공';
  return <div className="v3-artwork-metrics"><h4>작품별 예측 관람 전체 표</h4><p className="hint">엔진 {result.engineVersion}의 같은 실행 결과입니다. 다른 엔진 버전 결과와 직접 비교하지 않습니다. 표준편차는 반복 간 편차이며 개인별 편차와 다릅니다.</p>
    {ids.length ? <div className="v3-table-scroll"><table><thead><tr><th>작품</th><th>시안</th><th>방문율</th><th>평균 감상 시간</th><th>방문율 표준편차</th><th>시간 표준편차</th></tr></thead><tbody>{ids.flatMap(id => result.layouts.map(layout => <tr key={`${layout.layoutId}:${id}`}>
      <td>{catalog.data?.items.find(art => art.id === id)?.title ?? id}</td><td>{layouts.find(item => item.id === layout.layoutId)?.name ?? layout.layoutId}</td>
      <td>{value(layout.metrics[`visitRate_${id}`], true)} %</td><td>{value(layout.metrics[`meanStaySec_${id}`])} 초</td><td>{value(layout.metrics[`std_visitRate_${id}`], true)} %p</td><td>{value(layout.metrics[`std_meanStaySec_${id}`])} 초</td>
    </tr>))}</tbody></table></div> : <p>이 실행에 작품별 지표가 제공되지 않았습니다.</p>}
  </div>;
}
