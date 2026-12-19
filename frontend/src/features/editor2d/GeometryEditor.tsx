import { useState } from 'react';
import { Link } from 'react-router-dom';
import type { Door, Geometry, GeometryWrite, Wall } from '../../lib/api/generated/contract';
import { Dialog, NumberField } from '../../components/ui';
import { ContractError, errorMessage } from '../../lib/api/client';
import { wallFrame } from './coordinates';
import { FloorplanReview } from './FloorplanReview';

export function GeometryEditor({ geometry, close, save, exhibitionId, layoutNames = {} }: { geometry: Geometry; close: () => void; save: (write: GeometryWrite) => Promise<void>; exhibitionId: string; layoutNames?: Record<string, string> }) {
  const [draft, setDraft] = useState<Geometry>(() => structuredClone(geometry)), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const [affectedLayouts, setAffectedLayouts] = useState<string[]>([]);
  const updateWall = (id: string, patch: Partial<Wall>) => setDraft(g => ({ ...g, walls: g.walls.map(w => w.id === id ? { ...w, ...patch } : w) }));
  const updateDoor = (id: string, patch: Partial<Door>) => setDraft(g => ({ ...g, doors: g.doors.map(d => d.id === id ? { ...d, ...patch } : d) }));
  const resize = (field: 'widthM' | 'depthM', value: number) => setDraft(g => ({ ...g, [field]: value, walls: g.walls.map(w => w.isBoundary ? { ...w,
    p1: { xM: field === 'widthM' && w.p1.xM === g.widthM ? value : w.p1.xM, zM: field === 'depthM' && w.p1.zM === g.depthM ? value : w.p1.zM },
    p2: { xM: field === 'widthM' && w.p2.xM === g.widthM ? value : w.p2.xM, zM: field === 'depthM' && w.p2.zM === g.depthM ? value : w.p2.zM },
  } : w) }));
  return <Dialog title="공통 공간 · 벽과 문 편집" variant="bottom-sheet" close={() => !busy && close()}><form className="v3-form" onSubmit={event => {
    event.preventDefault(); setError(''); setAffectedLayouts([]);
    try {
      draft.walls.forEach(w => { wallFrame(w); if ([w.p1, w.p2].some(p => p.xM < 0 || p.zM < 0 || p.xM > draft.widthM || p.zM > draft.depthM)) throw new Error('벽이 전시장 경계를 벗어납니다.'); });
      if (!draft.doors.some(d => d.role === 'entrance' || d.role === 'both') || !draft.doors.some(d => d.role === 'exit' || d.role === 'both')) throw new Error('입구와 출구를 한 개 이상 지정하세요.');
      for (const d of draft.doors) { const wall = draft.walls.find(w => w.id === d.wallId); if (!wall || d.offsetM + d.widthM > wallFrame(wall).length || d.heightM > wall.heightM) throw new Error('출입구가 벽 범위를 벗어납니다.'); }
    } catch (err) { setError(err instanceof Error ? err.message : '공간을 확인하세요.'); return; }
    setBusy(true); const { widthM, depthM, walls, doors } = draft;
    void save({ expectedVersion: geometry.geometryVersion, widthM, depthM, walls, doors }).then(close).catch(err => {
      setError(errorMessage(err));
      if (err instanceof ContractError && err.code === 'WALL_HAS_PLACEMENTS' && err.details && typeof err.details === 'object' && 'affectedLayouts' in err.details) {
        const affected = err.details.affectedLayouts;
        if (Array.isArray(affected)) setAffectedLayouts(affected.filter((id): id is string => typeof id === 'string'));
      }
    }).finally(() => setBusy(false));
  }}>
    <p className="hint">모든 시안이 공유합니다. 어느 시안에라도 작품이 연결된 벽의 변경·삭제·문 변경은 서버에서 거절됩니다. 관련 배치부터 제거하세요. 작품 원본은 유지됩니다.</p>
    <div className="v3-fields"><NumberField label="가로 (m)" value={draft.widthM} change={v => resize('widthM', v)} min={4} max={50} /><NumberField label="깊이 (m)" value={draft.depthM} change={v => resize('depthM', v)} min={4} max={50} /></div>
    <FloorplanReview exhibitionId={exhibitionId} geometry={draft} disabled={busy} addWalls={walls => setDraft(g => ({ ...g, walls: [...g.walls, ...walls] }))} />
    {draft.walls.map((w, i) => <fieldset key={w.id} disabled={busy}><legend>{w.isBoundary ? '외곽 벽' : '내부 벽'} {i + 1}</legend><div className="v3-fields">{(['p1', 'p2'] as const).flatMap(point => (['xM', 'zM'] as const).map(axis => <NumberField key={`${point}${axis}`} label={`${point === 'p1' ? '시작점' : '끝점'} ${axis === 'xM' ? 'x (왼쪽 벽에서 거리, m)' : 'z (위쪽 벽에서 거리, m)'}`} value={w[point][axis]} min={0} max={axis === 'xM' ? draft.widthM : draft.depthM} disabled={w.isBoundary} change={v => updateWall(w.id, { [point]: { ...w[point], [axis]: v } })} />))}<NumberField label="높이 (m)" value={w.heightM} min={2} max={6} change={v => updateWall(w.id, { heightM: v })} /><NumberField label="두께 (m)" value={w.thicknessM} min={.05} max={.5} change={v => updateWall(w.id, { thicknessM: v })} /></div>{!w.isBoundary && <button type="button" className="button danger" onClick={() => setDraft(g => ({ ...g, walls: g.walls.filter(x => x.id !== w.id), doors: g.doors.filter(d => d.wallId !== w.id) }))}>벽 삭제</button>}</fieldset>)}
    <button type="button" className="button secondary" disabled={busy} onClick={() => setDraft(g => ({ ...g, walls: [...g.walls, { id: crypto.randomUUID(), p1: { xM: 1, zM: 1 }, p2: { xM: 3, zM: 1 }, heightM: 3, thicknessM: .12, isBoundary: false, frontSign: 1 }] }))}>＋ 내부 벽</button>
    {draft.doors.map((d, i) => <fieldset key={d.id} disabled={busy}><legend>출입구 {i + 1}</legend><label>연결 벽<select value={d.wallId} onChange={e => updateDoor(d.id, { wallId: e.target.value })}>{draft.walls.map((w, j) => <option key={w.id} value={w.id}>벽 {j + 1}</option>)}</select></label><div className="v3-fields"><NumberField label="시작 거리 (m)" value={d.offsetM} min={0} change={v => updateDoor(d.id, { offsetM: v })} /><NumberField label="문 폭 (m)" value={d.widthM} min={.6} max={3} change={v => updateDoor(d.id, { widthM: v })} /><NumberField label="문 높이 (m)" value={d.heightM} min={1.8} max={3} change={v => updateDoor(d.id, { heightM: v })} /></div><label>역할<select value={d.role} onChange={e => updateDoor(d.id, { role: e.target.value as Door['role'] })}><option value="both">입구·출구</option><option value="entrance">입구</option><option value="exit">출구</option></select></label><button type="button" className="button danger" onClick={() => setDraft(g => ({ ...g, doors: g.doors.filter(x => x.id !== d.id) }))}>문 삭제</button></fieldset>)}
    <button type="button" className="button secondary" disabled={busy} onClick={() => setDraft(g => ({ ...g, doors: [...g.doors, { id: crypto.randomUUID(), wallId: g.walls[0].id, offsetM: 1, widthM: 1.2, heightM: 2.2, role: 'both' }] }))}>＋ 출입구</button>
    {error && <p role="alert">{error}</p>}
    {affectedLayouts.length > 0 && <div className="notice"><p>아래 시안에서 이 벽에 연결된 배치를 먼저 제거하세요. 시안으로 이동하면 현재 공간 수정 입력은 취소됩니다.</p><div className="v3-actions">{affectedLayouts.map(id => <Link className="button secondary" key={id} to={`/exhibitions/${encodeURIComponent(exhibitionId)}/editor?layout=${encodeURIComponent(id)}`} onClick={close}>{layoutNames[id] ?? id} 배치 확인</Link>)}</div></div>}
    <button className="button" disabled={busy}>{busy ? '저장 중…' : '공통 공간 저장'}</button>
  </form></Dialog>;
}
