import { useState, type FormEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { Layout, SimulationCompareRequest } from '../lib/api/generated/contract';
import { api, errorMessage } from '../lib/api/client';
import { NumberField, QueryError } from '../components/ui';
import { ResultMap, ResultMaps } from '../features/analysis/ResultMap';
import { ObservationPanel } from '../features/analysis/ObservationPanel';
import { ArtworkMetrics } from '../features/analysis/ArtworkMetrics';
import { ThreeWayComparison } from '../features/analysis/ThreeWayComparison';
import { ReplayComparison } from '../features/analysis/ReplayComparison';

const metrics = [
  ['meanTravelDistanceM', '평균 이동 거리', 'm'],
  ['meanTravelTimeSec', '평균 이동 시간', '초'],
  ['meanCongestionWaitSec', '평균 혼잡 대기', '초'],
  ['completedVisitors', '완료 관람객', '명'],
] as const;

export function SimulationPanel({ exhibitionId, layouts, editable, runId, setRunId, mode }: {
  exhibitionId: string; layouts: Layout[]; editable: boolean; runId: string; setRunId: (id: string) => void; mode: 'simulation' | 'analysis';
}) {
  const [layoutIds, setLayoutIds] = useState<[string, string]>([layouts[0]?.id ?? '', layouts[1]?.id ?? '']);
  const [settings, setSettings] = useState({ visitorCount: 100, repetitions: 10, minStaySec: 15, maxStaySec: 60, arrivalsPerHour: 60, seed: 42, cellSizeM: 0.5 as 0.5 | 1.0 });
  const [lookup, setLookup] = useState('');
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const status = useQuery({ queryKey: ['simulation-status', runId], queryFn: () => api.call('get_api_simulations_runid', { params: { runId } }), enabled: !!runId,
    refetchInterval: query => ['queued', 'running'].includes(query.state.data?.status ?? '') ? 2000 : false });
  const result = useQuery({ queryKey: ['simulation-result', runId], queryFn: () => api.call('get_api_simulations_runid_results', { params: { runId } }), enabled: !!runId && status.data?.status === 'completed' });
  const valid = layoutIds[0] && layoutIds[1] && layoutIds[0] !== layoutIds[1]
    && Number.isInteger(settings.visitorCount) && settings.visitorCount >= 1 && settings.visitorCount <= 100
    && Number.isInteger(settings.repetitions) && settings.repetitions >= 1 && settings.repetitions <= 10
    && Number.isInteger(settings.seed) && settings.seed >= 0 && settings.seed <= 2147483647
    && settings.minStaySec >= .1 && settings.maxStaySec >= settings.minStaySec && settings.maxStaySec <= 3600
    && settings.arrivalsPerHour >= .1 && settings.arrivalsPerHour <= 10000;

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); if (!valid || !editable) return;
    setBusy(true); setError('');
    try {
      const body: SimulationCompareRequest = { exhibitionId, layoutIds, ...settings };
      const next = await api.call('post_api_simulations_compare', { body });
      setRunId(next.runId);
    } catch (cause) { setError(errorMessage(cause)); }
    finally { setBusy(false); }
  };

  return <div className={`v3-simulation ${mode === 'analysis' ? 'v3-analysis' : ''}`}>
    {mode === 'simulation' && <form className="panel v3-section v3-form" onSubmit={event => void submit(event)}><h3>A/B 시안 비교 실행</h3><p className="hint">서버가 두 시안의 현재 배치를 스냅샷으로 계산합니다. 두 시안의 작품 구성이 같아야 합니다.</p>
      {layouts.length < 2 && <p role="alert">시안이 두 개 이상 필요합니다. 시안을 먼저 만들거나 복제하세요.</p>}
      <div className="v3-fields">{([0, 1] as const).map(index => <label key={index}>비교 시안 {index === 0 ? 'A' : 'B'}<select value={layoutIds[index]} disabled={!editable || busy} onChange={event => setLayoutIds(old => index === 0 ? [event.target.value, old[1]] : [old[0], event.target.value])}><option value="">선택</option>{layouts.map(layout => <option key={layout.id} value={layout.id}>{layout.name}</option>)}</select></label>)}</div>
      <div className="v3-fields"><NumberField label="관람객 수" value={settings.visitorCount} min={1} max={100} disabled={!editable || busy} change={visitorCount => setSettings(old => ({ ...old, visitorCount }))} /><NumberField label="반복 횟수" value={settings.repetitions} min={1} max={10} disabled={!editable || busy} change={repetitions => setSettings(old => ({ ...old, repetitions }))} /><NumberField label="최소 작품 관람 시간 (초)" value={settings.minStaySec} min={.1} max={3600} disabled={!editable || busy} change={minStaySec => setSettings(old => ({ ...old, minStaySec }))} /><NumberField label="최대 작품 관람 시간 (초)" value={settings.maxStaySec} min={.1} max={3600} disabled={!editable || busy} change={maxStaySec => setSettings(old => ({ ...old, maxStaySec }))} /><NumberField label="시간당 입장 수" value={settings.arrivalsPerHour} min={.1} max={10000} disabled={!editable || busy} change={arrivalsPerHour => setSettings(old => ({ ...old, arrivalsPerHour }))} /><NumberField label="공통 시드" value={settings.seed} min={0} max={2147483647} disabled={!editable || busy} change={seed => setSettings(old => ({ ...old, seed }))} /></div>
      <label>격자 크기<select value={settings.cellSizeM} disabled={!editable || busy} onChange={event => setSettings(old => ({ ...old, cellSizeM: Number(event.target.value) as .5 | 1 }))}><option value="0.5">0.5 m</option><option value="1">1 m</option></select></label>
      {error && <p role="alert">{error}</p>}<button className="button" disabled={!editable || busy || !valid}>{busy ? '요청 중…' : 'A/B 비교 시작'}</button>
    </form>}
    <section className="panel v3-section"><form className="v3-run-lookup" onSubmit={event => { event.preventDefault(); if (lookup.trim()) setRunId(lookup.trim()); }}><label htmlFor="run-lookup">실행 ID</label><input id="run-lookup" aria-label="실행 ID" value={lookup} onChange={event => setLookup(event.target.value)} required /><button className="button secondary" type="submit">실행 조회</button></form><h3>실행 상태와 결과</h3>{!runId ? <p className="hint">아직 선택한 실행이 없습니다. 비교를 시작하면 실제 서버 결과가 여기에 표시됩니다.</p> : <><p className="hint">실행 ID: <code>{runId}</code></p>
      {status.isError && <QueryError error={status.error} retry={() => void status.refetch()} />}
      {status.data && <div role="status"><b>{status.data.status === 'queued' ? '대기 중' : status.data.status === 'running' ? '계산 중' : status.data.status === 'completed' ? '완료' : '실패'}</b> · {Math.round(status.data.progress * 100)}%{status.data.errorCode && <> · {status.data.errorCode}</>}<progress value={status.data.progress} max={1} aria-label="시뮬레이션 진행률" /></div>}
      {status.data?.status === 'queued' && <p className="hint">백엔드 시뮬레이션 worker가 실행되면 계산이 시작됩니다.</p>}
      {result.isError && <QueryError error={result.error} retry={() => void result.refetch()} />}
      {result.data && <button className="button secondary" disabled={result.isFetching} onClick={() => void result.refetch()}>결과 다시 불러오기</button>}
      {result.data && <><p className="hint">엔진 버전 {result.data.engineVersion} · 서버 계산 결과</p>{mode === 'analysis' && <ReplayComparison result={result.data} layouts={layouts} />}<ResultMaps urls={result.data.layouts.map(item => item.heatmapUrl)}><div className="v3-result-grid">{result.data.layouts.map(layout => <div className="v3-result-card" key={layout.layoutId}><h4>{layouts.find(item => item.id === layout.layoutId)?.name ?? layout.layoutId}</h4>{metrics.filter(([key]) => Number.isFinite(layout.metrics[key])).map(([key, label, unit]) => {
        const value = layout.metrics[key], largest = Math.max(...result.data.layouts.map(item => item.metrics[key] ?? 0), 0);
        return <div className="v3-metric" key={key}><div><span>{label}</span><b>{value.toFixed(2)} {unit}</b></div><div className="v3-metric-track" role="img" aria-label={`${label} ${value.toFixed(2)} ${unit}`}><span style={{ width: `${largest > 0 ? Math.max(0, value / largest * 100) : 0}%` }} /></div></div>;
      })}<ResultMap heatmapUrl={layout.heatmapUrl} pathUrl={layout.pathUrl} /><div className="v3-actions"><a className="button secondary" href={layout.heatmapUrl} target="_blank" rel="noreferrer">히트맵 JSON</a><a className="button secondary" href={layout.pathUrl} target="_blank" rel="noreferrer">경로 JSON</a></div></div>)}</div></ResultMaps>{mode === 'analysis' && <ArtworkMetrics exhibitionId={exhibitionId} result={result.data} layouts={layouts} />}</>}
    </>}</section>
    {mode === 'analysis' && result.data && status.data?.status === 'completed' && <ObservationPanel exhibitionId={exhibitionId} runId={runId} layoutIds={result.data.layouts.map(layout => ({ id: layout.layoutId, name: layouts.find(item => item.id === layout.layoutId)?.name ?? layout.layoutId }))} />}
    {mode === 'simulation' && <ThreeWayComparison exhibitionId={exhibitionId} layouts={layouts} editable={editable && !!valid && !busy} settings={settings} />}
  </div>;
}
