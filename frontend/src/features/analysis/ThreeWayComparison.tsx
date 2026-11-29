import { useState } from 'react';
import { useQueries } from '@tanstack/react-query';
import { api, errorMessage } from '../../lib/api/client';
import type { Layout, SimulationCompareRequest } from '../../lib/api/generated/contract';
import { ResultMap, ResultMaps } from './ResultMap';
import { ArtworkMetrics } from './ArtworkMetrics';
import { combineThreeWay } from './threeWay';

export function ThreeWayComparison({ exhibitionId, layouts, editable, settings }: { exhibitionId: string; layouts: Layout[]; editable: boolean; settings: Omit<SimulationCompareRequest, 'exhibitionId' | 'layoutIds'> }) {
  const [ids, setIds] = useState(layouts.slice(0, 3).map(layout => layout.id));
  const [runs, setRuns] = useState<string[]>([]), [captured, setCaptured] = useState<Layout[]>([]);
  const [starting, setStarting] = useState(false), [error, setError] = useState('');
  const statuses = useQueries({ queries: runs.map(runId => ({ queryKey: ['simulation-status', runId], queryFn: () => api.call('get_api_simulations_runid', { params: { runId } }),
    refetchInterval: (query: { state: { data?: { status: string } } }) => ['queued', 'running'].includes(query.state.data?.status ?? '') ? 2000 : false })) });
  const completed = runs.length === 3 && statuses.every(query => query.data?.status === 'completed');
  const results = useQueries({ queries: runs.map(runId => ({ queryKey: ['simulation-result', runId], queryFn: () => api.call('get_api_simulations_runid_results', { params: { runId } }), enabled: completed })) });
  const failed = statuses.some(query => query.isError || query.data?.status === 'failed') || results.some(query => query.isError);
  const busy = starting || !failed && runs.length > 0 && statuses.some(query => !['completed', 'failed'].includes(query.data?.status ?? ''));
  let combined, invalid = '';
  if (!starting && !error && completed && results.every(query => query.data)) {
    try { combined = combineThreeWay(results.map(query => query.data!), captured.map(layout => layout.id)); } catch (cause) { invalid = errorMessage(cause); }
  }
  const start = async () => {
    if (busy || !editable || ids.length !== 3 || new Set(ids).size !== 3) return;
    setStarting(true); setError(''); setRuns([]);
    try {
      const before = await Promise.all(ids.map(id => api.call('get_api_layouts_id_scene', { params: { id } })));
      setCaptured(before.map(scene => scene.layout));
      const queued: string[] = [];
      for (const pair of [[ids[0], ids[1]], [ids[0], ids[2]], [ids[1], ids[2]]]) {
        const job = await api.call('post_api_simulations_compare', { body: { exhibitionId, layoutIds: pair, ...settings } });
        queued.push(job.runId); setRuns([...queued]);
      }
      const after = await Promise.all(ids.map(id => api.call('get_api_layouts_id_scene', { params: { id } })));
      if (after.some((scene, index) => scene.layout.version !== before[index].layout.version || scene.geometry.geometryVersion !== before[index].geometry.geometryVersion))
        throw new Error('비교 요청 중 배치·공간이 변경됐습니다. 완료된 작업은 보존되지만 세 시안 비교에는 사용하지 않습니다. 편집을 마친 뒤 다시 실행하세요.');
    } catch (cause) { setError(errorMessage(cause)); } finally { setStarting(false); }
  };
  return <details className="panel v3-section v3-three-comparison"><summary>A/B/C 세 시안 비교</summary><p>위의 같은 조건으로 A/B·A/C·B/C를 계산합니다. 같은 엔진·배치 버전의 일치하는 결과만 함께 표시합니다. 실행 전에 세 시안의 편집을 마쳐 두세요.</p>
    <div className="v3-fields">{[0, 1, 2].map(index => <label key={index}>세 시안 비교 {['A', 'B', 'C'][index]}<select disabled={busy} value={ids[index] ?? ''} onChange={event => { setIds(previous => { const next = [...previous]; next[index] = event.target.value; return next; }); setRuns([]); setError(''); }}><option value="">선택</option>{layouts.map(layout => <option key={layout.id} value={layout.id}>{layout.name}</option>)}</select></label>)}</div>
    <button className="button" disabled={!editable || busy || ids.length !== 3 || ids.some(id => !id) || new Set(ids).size !== 3} onClick={() => void start()}>세 시안 비교 실행</button>
    {layouts.length < 3 && <p>시안을 세 개 이상 만든 뒤 선택하세요.</p>}{busy && <p role="status">세 시안 비교 계산 중…</p>}
    {(error || invalid || failed) && <p role="alert">{error || invalid || '비교 작업을 완료하지 못했습니다. 작업 ID로 상태를 확인하거나 다시 실행하세요.'}</p>}
    {runs.length > 0 && <ul>{runs.map((runId, index) => <li key={runId}>{['A/B', 'A/C', 'B/C'][index]} · {runId} · {statuses[index]?.data?.status ?? '조회 중'}</li>)}</ul>}
    {combined && <><p>엔진 {combined.engineVersion} · 세 실행에서 시안별 지표 일치 확인</p><ResultMaps urls={combined.layouts.map(layout => layout.heatmapUrl)}><div className="v3-result-grid">{combined.layouts.map(layout => <article key={layout.layoutId} className="v3-result-card"><h4>{captured.find(item => item.id === layout.layoutId)?.name ?? layout.layoutId}</h4><p>평균 이동 거리 {layout.metrics.meanTravelDistanceM} m · 평균 이동 시간 {layout.metrics.meanTravelTimeSec} 초</p><ResultMap heatmapUrl={layout.heatmapUrl} pathUrl={layout.pathUrl} /></article>)}</div></ResultMaps><ArtworkMetrics exhibitionId={exhibitionId} result={combined} layouts={captured} /></>}
  </details>;
}
