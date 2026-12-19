import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { api, ContractError, errorMessage } from '../../lib/api/client';
import type { Artwork, Layout, Placement, PlacementDraft, PointXZ, Scene } from '../../lib/api/generated/contract';
import { Dialog, NumberField, QueryError, useUi } from '../../components/ui';
import { CollaborationClient } from '../collaboration/client';
import { useExhibitionCollaboration } from '../collaboration/ExhibitionCollaboration';
import { publishPresence } from '../collaboration/presence';
import { GeometryEditor } from './GeometryEditor';
import { ArtworkActions } from './ArtworkActions';
import { PlanCanvas } from './PlanCanvas';
import { validatePlacement, wallFrame, wallHit } from './coordinates';

const Editor3D = lazy(() => import('../editor3d/Editor3D'));

/** Artworks per catalogue page. */
const CATALOG_PAGE = 5;
export function toDraft(p: Placement): PlacementDraft {
  const common = { widthM: p.widthM, heightM: p.heightM, depthM: p.depthM, rotationDeg: p.rotationDeg };
  return p.mode === 'wall' ? { ...common, mode: 'wall', wallId: p.wallId, offsetM: p.offsetM, centerYM: p.centerYM, side: p.side } : { ...common, mode: 'floor', xM: p.xM, zM: p.zM };
}

export function EditorWorkspace({ exhibitionId, layoutId, editable, view3d, refresh }: { exhibitionId: string; layoutId: string; editable: boolean; view3d: boolean; refresh: () => Promise<void> }) {
  const cache = useQueryClient(), { notify } = useUi();
  const collaboration = useExhibitionCollaboration();
  const key = ['scene', layoutId];
  const scene = useQuery({ queryKey: key, queryFn: () => api.call('get_api_layouts_id_scene', { params: { id: layoutId } }), refetchOnWindowFocus: false, refetchInterval: editable ? false : 10000 });
  const [selected, setSelected] = useState(''), [draft, setDraft] = useState<PlacementDraft | null>(null);
  const [version, setVersion] = useState(0), [ready, setReady] = useState(false), [status, setStatus] = useState('실시간 연결 대기');
  const [busy, setBusy] = useState(false), [upload, setUpload] = useState(false), [geometryOpen, setGeometryOpen] = useState(false);
  const [peers, setPeers] = useState<Array<{ userId: string; name: string }>>([]), [locks, setLocks] = useState<Record<string, boolean>>({});
  const [previews, setPreviews] = useState<Record<string, PlacementDraft>>({});
  const client = useRef<CollaborationClient | null>(null), selection = useRef(0), selectedRef = useRef(''), saving = useRef(false);
  // The three blocks end at the bottom of the window: the workspace gets the height left below its top (wide screens; CSS).
  const workspace = useRef<HTMLDivElement>(null), mounted = !!scene.data;
  // The catalogue shows five artworks a page. The blocks never get shorter than what shows a full page and its pager
  // (the page scrolls a little instead).
  const artworkCount = scene.data?.artworks.length ?? 0;
  const [catalogPage, setCatalogPage] = useState(0), [reveal, setReveal] = useState('');
  const catalogPages = Math.max(1, Math.ceil(artworkCount / CATALOG_PAGE)), shownPage = Math.min(catalogPage, catalogPages - 1);
  // Selecting an artwork (also on the canvas) turns to the page that holds it.
  useEffect(() => {
    const index = selected ? scene.data?.artworks.findIndex(art => art.id === selected) ?? -1 : -1;
    if (index >= 0) setCatalogPage(Math.floor(index / CATALOG_PAGE));
  }, [selected]); // eslint-disable-line react-hooks/exhaustive-deps
  // A just-registered artwork is shown once the refreshed scene holds it.
  useEffect(() => {
    const index = reveal ? scene.data?.artworks.findIndex(art => art.id === reveal) ?? -1 : -1;
    if (index >= 0) { setCatalogPage(Math.floor(index / CATALOG_PAGE)); setReveal(''); }
  }, [reveal, scene.data]);
  useLayoutEffect(() => {
    const element = workspace.current; if (!element) return;
    const shown = () => {
      const list = element.querySelector<HTMLElement>('.v3-catalog-panel .v3-catalog'), panel = list?.parentElement;
      const items = list ? [...list.querySelectorAll<HTMLElement>(':scope > .v3-catalog-item')].slice(0, 5) : [];
      if (!list || !panel || !items.length) return 0;
      const listBox = list.getBoundingClientRect(), last = items[items.length - 1].getBoundingClientRect();
      const listStyle = getComputedStyle(list), panelStyle = getComputedStyle(panel);
      // A short last page keeps room for a full page, so turning pages never changes the blocks' height.
      const slots = artworkCount > CATALOG_PAGE ? CATALOG_PAGE - items.length : 0;
      const spare = slots * (items[0].getBoundingClientRect().height + (parseFloat(listStyle.rowGap) || 0));
      const pager = panel.querySelector<HTMLElement>(':scope > .v3-catalog-pager');
      const pagerHeight = pager ? pager.getBoundingClientRect().height + parseFloat(getComputedStyle(pager).marginTop) : 0;
      return Math.ceil(listBox.top - element.getBoundingClientRect().top + last.bottom - listBox.top + list.scrollTop
        + spare + parseFloat(listStyle.paddingBottom) + pagerHeight + parseFloat(panelStyle.paddingBottom) + parseFloat(panelStyle.borderBottomWidth) + 2);
    };
    const fit = () => {
      const top = element.getBoundingClientRect().top + window.scrollY;
      element.style.setProperty('--v3-fit', `${Math.max(460, shown(), Math.floor(window.innerHeight - top - 20))}px`);
    };
    fit();
    const observer = new ResizeObserver(fit); observer.observe(document.body);
    element.querySelectorAll('.v3-catalog-panel .v3-catalog-item').forEach((item, index) => { if (index < 5) observer.observe(item); });
    window.addEventListener('resize', fit);
    return () => { observer.disconnect(); window.removeEventListener('resize', fit); };
  }, [mounted, artworkCount, shownPage]);
  // The header shows the live connection and participants (in place of the old status line under the toolbar).
  useEffect(() => {
    publishPresence('editor', { exhibitionId, status, ready, editable, peers, reconnect: () => { client.current?.stop(); client.current?.start(); } });
  }, [exhibitionId, status, ready, editable, peers]);
  useEffect(() => () => publishPresence('editor', null), []);

  const cancel = () => {
    selection.current++;
    if (selectedRef.current) client.current?.release(selectedRef.current);
    selectedRef.current = ''; setSelected(''); setDraft(null);
  };
  const sync = async () => {
    const [full, placements] = await Promise.all([api.call('get_api_layouts_id_scene', { params: { id: layoutId } }), api.call('get_api_layouts_id_placements', { params: { id: layoutId } })]);
    const next = placements.layoutVersion >= full.layout.version ? { ...full, placements: placements.items, layout: { ...full.layout, version: placements.layoutVersion } } : full;
    cache.setQueryData<Scene>(key, old => {
      if (!old) return next;
      return { ...next,
        geometry: old.geometry.geometryVersion > next.geometry.geometryVersion ? old.geometry : next.geometry,
        ...(old.layout.version > next.layout.version ? { layout: old.layout, placements: old.placements } : {}),
      };
    });
    await refresh();
  };
  useEffect(() => {
    if (!editable || !collaboration) {
      setReady(false); setStatus('조회 전용 · 편집 잠김'); setPeers([]);
      return;
    }
    const c = collaboration.client;
    client.current = c;
    const unsubscribe = collaboration.subscribe({
      sync,
      status: (message, connected) => { setStatus(message); setReady(connected); },
      accessChanged: () => {
        setGeometryOpen(false); setUpload(false);
        void Promise.all([
          cache.invalidateQueries({ queryKey: ['auth'] }),
          cache.invalidateQueries({ queryKey: key }),
          refresh(),
        ]);
      },
      interrupted: () => { selection.current++; selectedRef.current = ''; setSelected(''); setDraft(null); setPreviews({}); setLocks({}); },
      event: event => {
        const p = event.payload;
        if (event.type === 'presence.snapshot') setPeers([...new Map((p.members as typeof peers).map(member => [member.userId, member])).values()]);
        if (event.type === 'presence.join') setPeers(old => [...old.filter(x => x.userId !== p.userId), { userId: String(p.userId), name: String(p.name ?? '참여자') }]);
        if (event.type === 'presence.leave') setPeers(old => old.filter(x => x.userId !== p.userId));
        if (event.type === 'lock.changed') {
          setLocks(old => ({ ...old, [String(p.artworkId)]: p.locked === true }));
          if (!p.locked) setPreviews(old => { const next = { ...old }; delete next[String(p.artworkId)]; return next; });
        }
        if (event.type === 'placement.preview' && p.artworkId !== selectedRef.current) setPreviews(old => ({ ...old, [String(p.artworkId)]: p.placementDraft as PlacementDraft }));
        if (['placement.committed', 'geometry.committed', 'layout.committed'].includes(event.type)) {
          const current = cache.getQueryData<Scene>(key);
          if (event.type === 'placement.committed' && current && Number(p.layoutVersion) <= current.layout.version) return;
          if (event.type !== 'placement.committed' || p.artworkId === selectedRef.current && !saving.current) cancel();
          setPreviews({});
          void sync().catch(error => { notify(errorMessage(error)); c.stop(); });
        }
        if (event.type === 'server.error') notify(String(p.message ?? p.code));
      },
    });
    return () => { selection.current++; if (selectedRef.current) c.release(selectedRef.current); unsubscribe(); client.current = null; };
    // The page owns the channel; leaving the editor releases only its artwork lease.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [exhibitionId, layoutId, editable, collaboration]);

  const select = async (artwork: Artwork) => {
    if (saving.current) return;
    cancel();
    if (!editable || !ready || artwork.assetStatus === 'pending' || artwork.assetStatus === 'failed') { notify('편집 권한·파일 준비 상태·실시간 연결을 확인하세요.'); return; }
    const generation = selection.current;
    setBusy(true);
    try {
      await client.current!.acquire(artwork.id);
      if (generation !== selection.current) { client.current?.release(artwork.id); return; }
      const current = cache.getQueryData<Scene>(key)!;
      const old = current.placements.find(p => p.artworkId === artwork.id);
      const wall = current.geometry.walls[0];
      const initial: PlacementDraft = old ? toDraft(old) : artwork.kind === 'sculpture'
        ? { mode: 'floor', xM: current.geometry.widthM / 2, zM: current.geometry.depthM / 2, widthM: .8, heightM: 1.3, depthM: .8, rotationDeg: 0 }
        : { mode: 'wall', wallId: wall.id, offsetM: wallFrame(wall).length / 2, centerYM: 1.55, side: wall.frontSign, widthM: 1.2, heightM: .8, depthM: .03, rotationDeg: 0 };
      selectedRef.current = artwork.id; setSelected(artwork.id); setVersion(old?.version ?? 0); setDraft(initial);
    } catch (error) { notify(errorMessage(error)); } finally { setBusy(false); }
  };
  const change = (next: PlacementDraft) => {
    if (!selectedRef.current || saving.current) return;
    try { client.current!.token(selectedRef.current); setDraft(next); if (!scene.data || !validatePlacement(next, scene.data.geometry)) client.current!.preview(selectedRef.current, next); }
    catch (error) { cancel(); notify(errorMessage(error)); }
  };
  const place = (point: PointXZ, wallId?: string, centerYM?: number, side?: -1 | 1) => {
    if (!draft || !scene.data) return;
    if (draft.mode === 'floor' && !wallId) change({ ...draft, ...point });
    if (draft.mode === 'wall' && wallId) {
      const wall = scene.data.geometry.walls.find(w => w.id === wallId)!;
      change({ ...draft, wallId, side: side ?? wall.frontSign, ...wallHit(wall, point, centerYM ?? draft.centerYM) });
    }
  };
  const commit = async (remove = false) => {
    if (saving.current || !selected || !draft || !scene.data) return;
    const invalid = validatePlacement(draft, scene.data.geometry);
    if (!remove && invalid) { notify(invalid); return; }
    saving.current = true; setBusy(true);
    try {
      const token = client.current!.token(selected), params = { id: layoutId, artworkId: selected };
      if (remove) await api.call('delete_api_layouts_id_placements_artworkid', { params, body: { expectedVersion: version }, lockToken: token });
      else await api.call('put_api_layouts_id_placements_artworkid', { params, body: { expectedVersion: version, placement: draft }, lockToken: token });
      cancel(); await sync(); notify(remove ? '배치를 제거했습니다. 작품 원본은 유지됩니다.' : '서버 저장 완료');
    } catch (error) {
      notify(errorMessage(error));
      if (error instanceof ContractError && [401, 403, 409, 423].includes(error.status)) { cancel(); await sync().catch(() => client.current?.stop()); }
    } finally { saving.current = false; setBusy(false); }
  };
  // The exhibition header's 벽·문 편집 segment asks for the wall/door editor with ?geometry=1.
  const [search, setSearch] = useSearchParams(), geometryRequested = search.get('geometry') === '1';
  useEffect(() => {
    if (!geometryRequested || editable && (busy || !scene.data)) return;
    setSearch(old => { const next = new URLSearchParams(old); next.delete('geometry'); return next; }, { replace: true });
    if (editable) { cancel(); setGeometryOpen(true); }
  }, [geometryRequested, editable, busy, scene.data]);
  if (scene.isError) return <QueryError error={scene.error} retry={() => void scene.refetch()} />;
  if (!scene.data) return <p>Scene 불러오는 중…</p>;
  const data = scene.data, invalid = draft ? validatePlacement(draft, data.geometry) : undefined;
  return <>
    <div ref={workspace} className="workspace v3-workspace">
      <aside className="panel v3-section v3-catalog-panel"><h3>작품 카탈로그</h3><p className="hint">작품 선택 → 벽 또는 바닥 클릭 → 속성 조절 → 저장</p><button className="button" disabled={!editable || busy} onClick={() => { cancel(); setUpload(true); }}>＋ 작품 등록</button><div className="v3-catalog">{data.artworks.slice(shownPage * CATALOG_PAGE, (shownPage + 1) * CATALOG_PAGE).map(art => <div className={`v3-catalog-item ${selected === art.id ? 'selected' : ''}`} role="group" aria-label={`${art.title} 카탈로그 항목`} key={art.id}><button className={`v3-art ${selected === art.id ? 'selected' : ''}`} disabled={busy || !editable || !ready} onClick={() => void select(art)}><b>{art.title}</b><small>{art.kind === 'video' ? 'MP4 영상' : art.kind === 'sculpture' ? 'GLB 조각' : art.kind === 'photo' ? '사진' : '회화'} · {data.placements.some(p => p.artworkId === art.id) ? '배치됨' : '미배치'} {locks[art.id] ? '🔒' : ''}</small></button><ArtworkActions artwork={art} disabled={busy || !editable || !ready} changed={async deleted => {
        if (deleted && selectedRef.current === art.id) cancel();
        await Promise.all([cache.invalidateQueries({ queryKey: ['scene'] }), cache.invalidateQueries({ queryKey: ['observation-artworks', exhibitionId] }), sync()]);
      }} /></div>)}{!data.artworks.length && <p className="empty">등록된 작품이 없습니다.</p>}</div>{catalogPages > 1 && <nav className="v3-catalog-pager" aria-label="작품 카탈로그 페이지">
        <button type="button" className="button secondary" aria-label="이전 페이지" disabled={shownPage === 0} onClick={() => setCatalogPage(shownPage - 1)}>‹</button>
        <span aria-live="polite"><b>{shownPage + 1}</b> / {catalogPages}</span>
        <button type="button" className="button secondary" aria-label="다음 페이지" disabled={shownPage >= catalogPages - 1} onClick={() => setCatalogPage(shownPage + 1)}>›</button>
      </nav>}</aside>
      <div className="panel v3-canvas-panel"><div className="workhead"><b>{view3d ? '3D 전시 편집' : '2D 평면도'}</b><span className="hint">{data.geometry.widthM} × {data.geometry.depthM} m · 시안 {data.layout.name}</span></div>{view3d ? <Suspense fallback={<p className="empty">3D 편집기 불러오는 중…</p>}><Editor3D editable={editable} change={change} scene={data} selected={selected} draft={draft} previews={previews} place={place} select={art => void select(art)} /></Suspense> : <PlanCanvas scene={data} selected={selected} draft={draft} previews={previews} place={place} select={art => void select(art)} change={change} />}</div>
      <aside className="panel v3-section v3-props-panel"><h3>작품 속성</h3>{draft ? <form className="v3-form" onSubmit={event => { event.preventDefault(); void commit(); }}><b>{data.artworks.find(a => a.id === selected)?.title}</b><p className="hint">{version ? `배치 버전 ${version}` : '새 배치'} · 저장 전 초안</p><fieldset disabled={busy || !editable || !ready}>
        {draft.mode === 'wall' ? <><label>연결 벽<select value={draft.wallId} onChange={e => change({ ...draft, wallId: e.target.value })}>{data.geometry.walls.map((w, i) => <option value={w.id} key={w.id}>벽 {i + 1} {w.isBoundary ? '(외곽)' : '(내부)'}</option>)}</select></label><NumberField label="벽 시작에서 거리 (m)" value={draft.offsetM} min={0} change={v => change({ ...draft, offsetM: v })} /><NumberField label="작품 중심 높이 (m)" value={draft.centerYM} min={.05} max={6} change={v => change({ ...draft, centerYM: v })} /><label>부착 면<select value={draft.side} onChange={e => change({ ...draft, side: Number(e.target.value) as -1 | 1 })}><option value={1}>정면 (+1)</option><option value={-1}>뒷면 (-1)</option></select></label></> : <><NumberField label="가로 위치 x (m)" value={draft.xM} min={0} max={data.geometry.widthM} change={v => change({ ...draft, xM: v })} /><NumberField label="깊이 위치 z (m)" value={draft.zM} min={0} max={data.geometry.depthM} change={v => change({ ...draft, zM: v })} /></>}
        <NumberField label="작품 폭 (m)" value={draft.widthM} min={.05} max={15} change={v => change({ ...draft, widthM: v })} /><NumberField label="작품 높이 (m)" value={draft.heightM} min={.05} max={8} change={v => change({ ...draft, heightM: v })} /><NumberField label="작품 깊이 (m)" value={draft.depthM} min={.01} max={8} change={v => change({ ...draft, depthM: v })} /><NumberField label="회전 (°)" value={draft.rotationDeg} min={-360} max={360} change={v => change({ ...draft, rotationDeg: v })} />
        {invalid && <p role="alert">{invalid}</p>}<button className="button" disabled={!!invalid}>배치 저장</button><button className="button secondary" type="button" onClick={cancel}>취소</button>{version > 0 && <button className="button danger" type="button" onClick={() => void commit(true)}>배치만 제거</button>}
      </fieldset></form> : <p className="hint">카탈로그 또는 배치된 작품을 선택하세요. 2D와 3D는 같은 미터 좌표를 저장합니다.</p>}</aside>
    </div>
    {geometryOpen && <GeometryEditor geometry={data.geometry} exhibitionId={exhibitionId} layoutNames={Object.fromEntries((cache.getQueryData<{ items: Layout[] }>(['layouts', exhibitionId])?.items ?? []).map(l => [l.id, l.name]))} close={() => setGeometryOpen(false)} save={async body => { await api.call('put_api_exhibitions_id_geometry', { params: { id: exhibitionId }, body }); await sync(); }} />}
    {upload && <UploadArtwork exhibitionId={exhibitionId} close={() => setUpload(false)} uploaded={async id => { await sync(); setReveal(id); }} />}
  </>;
}

function UploadArtwork({ exhibitionId, close, uploaded }: { exhibitionId: string; close: () => void; uploaded: (id: string) => Promise<void> }) {
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const [kind, setKind] = useState<Artwork['kind']>('painting');
  return <Dialog title="작품 등록" close={() => !busy && close()}><form className="v3-form" onSubmit={event => {
    event.preventDefault(); const form = new FormData(event.currentTarget), file = form.get('file') as File;
    const kind = String(form.get('kind')) as Artwork['kind']; setError('');
    if (kind === 'sculpture' ? !/\.glb$/i.test(file.name) : kind === 'video' ? !/\.mp4$/i.test(file.name) : !/\.(png|jpe?g)$/i.test(file.name)) { setError('조각은 GLB, 영상은 MP4, 회화·사진은 PNG/JPEG를 선택하세요.'); return; }
    // Windows may provide an empty MIME for .glb; normalize from the supported extension.
    const normalized = !file.type && /\.(glb|mp4)$/i.test(file.name) ? new File([file], file.name, { type: kind === 'video' ? 'video/mp4' : 'model/gltf-binary' }) : file;
    setBusy(true);
    void (async () => { const assetId = await api.upload(normalized, exhibitionId); const created = await api.call('post_api_exhibitions_id_artworks', { params: { id: exhibitionId }, body: { title: String(form.get('title')).trim(), kind, assetId } }); await uploaded(created.id); close(); })().catch(err => setError(errorMessage(err))).finally(() => setBusy(false));
  }}><label>작품명<input name="title" required maxLength={120} /></label><label>작품 종류<select name="kind" value={kind} onChange={event => setKind(event.target.value as Artwork['kind'])}><option value="painting">회화</option><option value="photo">사진</option><option value="sculpture">GLB 조각</option><option value="video">MP4 영상</option></select></label><label>작품 파일<input name="file" type="file" accept={kind === 'video' ? 'video/mp4,.mp4' : kind === 'sculpture' ? '.glb' : 'image/png,image/jpeg'} required /></label><p className="hint">PNG/JPEG 최대 8MiB · GLB 최대 15MiB · MP4 최대 30MiB. 서버 파일 검증이 끝난 뒤 등록합니다.</p>{error && <p role="alert">{error}</p>}<button className="button" disabled={busy}>{busy ? '업로드·검증 중…' : '업로드하고 등록'}</button></form></Dialog>;
}
