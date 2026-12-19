import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, ContractError, errorMessage } from '../../lib/api/client';
import type { Lighting } from '../../lib/api/generated/contract';
import { defaults, fromLighting, toLighting, type Settings } from './lightingValues';
export { fromLighting } from './lightingValues';

export function useSavedLighting(layoutId: string, initial?: Lighting) {
  const cache = useQueryClient();
  const query = useQuery({ queryKey: ['lighting', layoutId], queryFn: () => api.call('get_api_layouts_id_lighting', { params: { id: layoutId } }), staleTime: 0 });
  const [settings, setSettings] = useState(() => fromLighting(initial)), [version, setVersion] = useState(-1);
  const [dirty, setDirty] = useState(false), [conflict, setConflict] = useState(false), [saving, setSaving] = useState(false), [error, setError] = useState('');
  useEffect(() => {
    if (!query.data) return;
    if (!dirty) { setSettings(fromLighting(query.data.lighting)); setVersion(query.data.version); setConflict(false); }
    else if (query.data.version !== version) setConflict(true);
  }, [query.data, dirty, version]);
  const reload = async () => {
    const fresh = await query.refetch();
    if (fresh.error) { setError(errorMessage(fresh.error)); return; }
    if (fresh.data) { setSettings(fromLighting(fresh.data.lighting)); setVersion(fresh.data.version); setDirty(false); setConflict(false); setError(''); }
  };
  const save = async () => {
    if (saving || version < 0 || conflict || !dirty) return;
    setSaving(true); setError('');
    try {
      const saved = await api.call('put_api_layouts_id_lighting', { params: { id: layoutId }, body: { expectedVersion: version, lighting: toLighting(settings) } });
      setDirty(false); setVersion(saved.version); cache.setQueryData(['lighting', layoutId], saved);
      await cache.invalidateQueries({ queryKey: ['scene', layoutId] });
    } catch (cause) {
      if (cause instanceof ContractError && cause.code === 'VERSION_CONFLICT') { await reload(); setError('다른 참여자가 먼저 조명을 저장했습니다. 서버 값을 다시 불러왔습니다. 확인 후 조절해 주세요.'); }
      else setError(errorMessage(cause));
    } finally { setSaving(false); }
  };
  return { settings, change: (next: Settings) => { setSettings(next); setDirty(true); setError(''); }, version, dirty, conflict, saving, loading: query.isPending || version < 0, error: error || (query.isError ? errorMessage(query.error) : ''), save, reload };
}
export function SceneLighting({ settings }: { settings: Settings }) {
  return <><ambientLight intensity={settings.ambient} /><directionalLight color={settings.color} position={[settings.x, settings.y, settings.z]} intensity={settings.intensity} /></>;
}
export function LightingControls({ state, editable }: { state: ReturnType<typeof useSavedLighting>; editable: boolean }) {
  const { settings, change } = state, disabled = !editable || state.loading || state.saving;
  return <details className="v3-lighting"><summary>조명 설정</summary><p className="hint">시안별 조명입니다. 조절 후 저장하면 참여자와 공개 관람 화면에도 반영됩니다. {state.loading ? '불러오는 중…' : `저장 버전 ${state.version}`}</p><fieldset disabled={disabled}>
    <label>주광 색상<input aria-label="조명 색상" type="color" value={settings.color} onChange={event => change({ ...settings, color: event.target.value })} /></label>
    {([['ambient', '주변광 밝기', 0, 3], ['intensity', '주광 밝기', 0, 5], ['x', '주광 가로 위치', -20, 20], ['y', '주광 높이', .5, 20], ['z', '주광 깊이 위치', -20, 20]] as const).map(([key, label, min, max]) => <label key={key}>{label} ({settings[key]})<input aria-label={label} type="range" min={min} max={max} step="0.1" value={settings[key]} onChange={event => change({ ...settings, [key]: Number(event.target.value) })} /></label>)}
    <label>작품 조명 색상<input aria-label="작품 조명 색상" type="color" value={settings.spotColor} onChange={event => change({ ...settings, spotColor: event.target.value })} /></label>
    <label>작품 조명 밝기 ({settings.spot}{settings.spot === 0 ? ' · 꺼짐' : ''})<input aria-label="작품 조명 밝기" type="range" min="0" max="3" step="0.1" value={settings.spot} onChange={event => change({ ...settings, spot: Number(event.target.value) })} /></label>
    <button className="button secondary" type="button" onClick={() => change(defaults)}>기본 조명 복원</button>
    </fieldset><div className="v3-actions"><button className="button" disabled={disabled || !state.dirty || state.conflict} onClick={() => void state.save()}>조명 저장</button><button className="button secondary" disabled={state.saving} onClick={() => void state.reload()}>서버 조명 불러오기</button></div>
    {state.conflict && <p role="alert">서버 조명이 변경됐습니다. 미리보기는 유지했습니다. 서버 조명을 불러온 뒤 다시 조절하세요.</p>}{state.error && <p role="alert">{state.error}</p>}{!editable && <p>조회 전용 · 조명을 저장할 수 없습니다.</p>}
  </details>;
}
