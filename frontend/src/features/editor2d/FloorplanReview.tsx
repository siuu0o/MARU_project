import { useEffect, useState } from 'react';
import type { Geometry, PointXZ, Wall } from '../../lib/api/generated/contract';
import { api, errorMessage } from '../../lib/api/client';
import { NumberField } from '../../components/ui';
import { wallFrame } from './coordinates';

type Bounds = { x: number; y: number; width: number; height: number };
type Candidate = { id: string; p1: PointXZ; p2: PointXZ; confidence: number; selected: boolean };

export function FloorplanReview({ exhibitionId, geometry, disabled, addWalls }: {
  exhibitionId: string; geometry: Geometry; disabled: boolean; addWalls: (walls: Wall[]) => void;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [url, setUrl] = useState('');
  const [imageSize, setImageSize] = useState({ width: 0, height: 0 });
  const [bounds, setBounds] = useState<Bounds>({ x: 0, y: 0, width: 0, height: 0 });
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!file) { setUrl(''); return; }
    const next = URL.createObjectURL(file);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [file]);

  const analyze = async () => {
    if (!file || !imageSize.width || !imageSize.height) return;
    if ([bounds.x, bounds.y, bounds.width, bounds.height].some(v => !Number.isFinite(v)) || bounds.x < 0 || bounds.y < 0 || bounds.width <= 0 || bounds.height <= 0 || bounds.x + bounds.width > imageSize.width || bounds.y + bounds.height > imageSize.height) {
      setError('분석할 이미지 영역이 원본 범위를 벗어났습니다.'); return;
    }
    setBusy(true); setError(''); setCandidates([]); setWarnings([]);
    try {
      const assetId = await api.upload(file, exhibitionId, 'floorplan');
      const result = await api.call('post_api_exhibitions_id_floorplans_analyze', { params: { id: exhibitionId }, body: {
        assetId, widthM: geometry.widthM, depthM: geometry.depthM, imageBoundsPx: bounds,
      } });
      setCandidates(result.wallCandidates.map(w => ({ ...w, id: crypto.randomUUID(), selected: true })));
      setWarnings(result.warnings);
    } catch (cause) { setError(errorMessage(cause)); }
    finally { setBusy(false); }
  };

  const update = (id: string, endpoint: 'p1' | 'p2', axis: 'xM' | 'zM', value: number) => setCandidates(old => old.map(candidate => candidate.id === id
    ? { ...candidate, [endpoint]: { ...candidate[endpoint], [axis]: value } } : candidate));
  const accept = () => {
    const selected = candidates.filter(candidate => candidate.selected);
    if (!selected.length) { setError('추가할 벽 후보를 선택하세요.'); return; }
    try {
      const walls = selected.map(({ id, p1, p2 }): Wall => {
        if ([p1.xM, p1.zM, p2.xM, p2.zM].some(v => !Number.isFinite(v)) || [p1, p2].some(p => p.xM < 0 || p.xM > geometry.widthM || p.zM < 0 || p.zM > geometry.depthM)) throw new Error('벽 좌표가 공간 범위를 벗어났습니다.');
        const wall: Wall = { id, p1, p2, heightM: 3, thicknessM: .12, isBoundary: false, frontSign: 1 };
        wallFrame(wall);
        return wall;
      });
      addWalls(walls);
      setCandidates(old => old.filter(candidate => !candidate.selected));
      setError('');
    } catch (cause) { setError(errorMessage(cause)); }
  };

  const imagePoint = (point: PointXZ) => ({ x: bounds.x + point.xM / geometry.widthM * bounds.width, y: bounds.y + point.zM / geometry.depthM * bounds.height });
  return <section className="v3-floorplan-review" aria-label="도면 분석과 후보 보정">
    <h3>도면 분석과 후보 보정</h3>
    <p className="hint">도면을 분석한 뒤 잘못 잡힌 선을 제외하거나 좌표를 보정하세요. 후보는 아래 편집 목록에 추가한 뒤 ‘공통 공간 저장’을 눌러야 저장됩니다.</p>
    <label>도면 이미지<input type="file" accept="image/png,image/jpeg,image/webp" disabled={disabled || busy} onChange={event => {
      setFile(event.target.files?.[0] ?? null); setImageSize({ width: 0, height: 0 }); setCandidates([]); setWarnings([]); setError('');
    }} /></label>
    {url && <><img src={url} alt="분석할 도면 원본" hidden onLoad={event => {
      const { naturalWidth: width, naturalHeight: height } = event.currentTarget;
      setImageSize({ width, height }); setBounds({ x: 0, y: 0, width, height });
    }} />
      <div className="v3-fields"><NumberField label="영역 시작 x (px)" value={bounds.x} min={0} disabled={disabled || busy} change={x => setBounds(old => ({ ...old, x }))} /><NumberField label="영역 시작 y (px)" value={bounds.y} min={0} disabled={disabled || busy} change={y => setBounds(old => ({ ...old, y }))} /><NumberField label="영역 폭 (px)" value={bounds.width} min={1} disabled={disabled || busy} change={width => setBounds(old => ({ ...old, width }))} /><NumberField label="영역 높이 (px)" value={bounds.height} min={1} disabled={disabled || busy} change={height => setBounds(old => ({ ...old, height }))} /></div>
      {imageSize.width > 0 && <svg className="v3-floorplan-preview" viewBox={`0 0 ${imageSize.width} ${imageSize.height}`} role="img" aria-label="도면과 감지된 벽 후보"><image href={url} width={imageSize.width} height={imageSize.height} />{candidates.map(candidate => {
        const a = imagePoint(candidate.p1), b = imagePoint(candidate.p2);
        return <line key={candidate.id} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={candidate.selected ? '#bf6537' : '#777'} strokeWidth={Math.max(3, imageSize.width / 220)} opacity={candidate.selected ? .9 : .4} />;
      })}</svg>}
      <button type="button" className="button secondary" disabled={disabled || busy || !imageSize.width} onClick={() => void analyze()}>{busy ? '분석 중…' : '도면 분석'}</button></>}
    {warnings.map((warning, index) => <p className="hint" key={`${index}:${warning}`}>{warning}</p>)}
    {candidates.length > 0 && <><p>{candidates.length}개 후보 · 체크를 풀면 제외됩니다.</p><div className="v3-candidate-grid">{candidates.map((candidate, index) => <fieldset key={candidate.id} disabled={disabled || busy}><legend>후보 {index + 1} · 신뢰도 {Math.round(candidate.confidence * 100)}%</legend><label className="v3-candidate-check"><input type="checkbox" checked={candidate.selected} onChange={event => setCandidates(old => old.map(c => c.id === candidate.id ? { ...c, selected: event.target.checked } : c))} /> 벽으로 추가</label><div className="v3-fields">{(['p1', 'p2'] as const).flatMap(endpoint => (['xM', 'zM'] as const).map(axis => <NumberField key={`${endpoint}.${axis}`} label={`${endpoint} ${axis} (m)`} value={candidate[endpoint][axis]} min={0} max={axis === 'xM' ? geometry.widthM : geometry.depthM} change={value => update(candidate.id, endpoint, axis, value)} />))}</div></fieldset>)}</div>
      <button type="button" className="button secondary" disabled={disabled || busy || !candidates.some(c => c.selected)} onClick={accept}>선택한 후보를 편집 목록에 추가</button></>}
    {error && <p role="alert">{error}</p>}
  </section>;
}
