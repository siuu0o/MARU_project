import { useQuery } from '@tanstack/react-query';
import { api } from '../../lib/api/client';
import type { Layout, Operations } from '../../lib/api/generated/contract';
type Result = Operations['get_api_simulations_runid_results']['response'];
export function ArtworkMetrics({ exhibitionId, result, layouts }: { exhibitionId: string; result: Result; layouts: Layout[] }) {
  const catalog = useQuery({ queryKey: ['observation-artworks', exhibitionId], queryFn: () => api.call('get_api_exhibitions_id_artworks', { params: { id: exhibitionId } }) });
  const ids = [...new Set(result.layouts.flatMap(layout => Object.keys(layout.metrics).filter(key => key.startsWith('visitRate_')).map(key => key.slice('visitRate_'.length))))];
  const value = (number: unknown, percent = false) => typeof number === 'number' && Number.isFinite(number) ? (number * (percent ? 100 : 1)).toFixed(2) : '미제공';
  return <section className="v3-artwork-metrics"><h3>작품별 예측 관람</h3><p className="hint">엔진 {result.engineVersion}의 같은 실행 결과입니다. 다른 엔진 버전 결과와 직접 비교하지 않습니다. 표준편차는 반복 간 편차이며 개인별 편차와 다릅니다.</p>
    {ids.length ? <div className="v3-table-scroll"><table><thead><tr><th>작품</th><th>시안</th><th>방문율</th><th>평균 감상 시간</th><th>방문율 표준편차</th><th>시간 표준편차</th></tr></thead><tbody>{ids.flatMap(id => result.layouts.map(layout => <tr key={`${layout.layoutId}:${id}`}>
      <td>{catalog.data?.items.find(art => art.id === id)?.title ?? id}</td><td>{layouts.find(item => item.id === layout.layoutId)?.name ?? layout.layoutId}</td>
      <td>{value(layout.metrics[`visitRate_${id}`], true)} %</td><td>{value(layout.metrics[`meanStaySec_${id}`])} 초</td><td>{value(layout.metrics[`std_visitRate_${id}`], true)} %p</td><td>{value(layout.metrics[`std_meanStaySec_${id}`])} 초</td>
    </tr>))}</tbody></table></div> : <p>이 실행에 작품별 지표가 제공되지 않았습니다.</p>}
  </section>;
}
