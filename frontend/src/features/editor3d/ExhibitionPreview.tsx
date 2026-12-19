import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api, errorMessage } from '../../lib/api/client';
import type { Artwork, Exhibition, Layout, Scene } from '../../lib/api/generated/contract';
import { Dialog, QueryError } from '../../components/ui';
import { fromLighting } from './lightingValues';
import { useLightingDraft } from './lightingDraft';

const VisitorViewer = lazy(() => import('../visitor/VisitorViewer'));
const KIND: Record<Artwork['kind'], string> = { painting: '회화', photo: '사진', sculpture: '입체 작품', video: '영상 작품' };
const noPosition = () => {};

/** The editing scene with read URLs for the placed artworks, in the shape the visitor view expects. */
async function previewScene(layoutId: string): Promise<Scene> {
  const scene = await api.call('get_api_layouts_id_scene', { params: { id: layoutId } });
  const placed = new Set(scene.placements.map(placement => placement.artworkId));
  const artworks = await Promise.all(scene.artworks.map(async artwork => {
    if (!placed.has(artwork.id) || artwork.assetUrl) return artwork;
    try { return { ...artwork, assetUrl: (await api.call('get_api_assets_assetid_read_url', { params: { assetId: artwork.assetId } })).url }; }
    catch { return artwork; }   // shown as an outline, as in the visitor view
  }));
  return { ...scene, artworks };
}

/**
 * "3D 전시 보기": walk through a layout at eye level exactly as a visitor would see it (ADR-0012 gallery look), straight
 * from the management sheet. It reads the members' editing scene, so no visit session, consent or movement recording is
 * involved, and it never writes anything. Lighting adjusted in the 3D editor but not saved yet is shown when present.
 */
export function ExhibitionPreview({ exhibition, layouts, layoutId: initial, close }: { exhibition: Exhibition; layouts: Layout[]; layoutId: string; close: () => void }) {
  // A modal <dialog> itself cannot go full screen, so the frame inside it does.
  const ref = useRef<HTMLDialogElement>(null), frame = useRef<HTMLDivElement>(null);
  const [layoutId, setLayoutId] = useState(initial), [artwork, setArtwork] = useState<Artwork | null>(null);
  const [fullscreen, setFullscreen] = useState(false), [fullscreenError, setFullscreenError] = useState('');
  const scene = useQuery({ queryKey: ['preview-scene', layoutId], queryFn: () => previewScene(layoutId), staleTime: 0, gcTime: 0 });
  const saved = useQuery({ queryKey: ['lighting', layoutId], queryFn: () => api.call('get_api_layouts_id_lighting', { params: { id: layoutId } }), staleTime: 0 });
  const draft = useLightingDraft(layoutId);
  const lighting = draft ?? (saved.data ? fromLighting(saved.data.lighting) : undefined);
  const refresh = useCallback(() => { void scene.refetch(); }, [scene.refetch]);
  useEffect(() => {
    const dialog = ref.current, box = frame.current, previous = document.activeElement as HTMLElement | null;
    dialog?.showModal();
    const changed = () => setFullscreen(!!box && document.fullscreenElement === box);
    document.addEventListener('fullscreenchange', changed);
    return () => {
      document.removeEventListener('fullscreenchange', changed);
      if (box && document.fullscreenElement === box) void document.exitFullscreen().catch(() => {});
      previous?.focus();
    };
  }, []);
  const toggleFullscreen = async () => {
    setFullscreenError('');
    try { if (document.fullscreenElement) await document.exitFullscreen(); else await frame.current?.requestFullscreen(); }
    catch { setFullscreenError('이 브라우저에서는 전체 화면을 켤 수 없습니다. 창 크기로 계속 볼 수 있습니다.'); }
  };
  const layout = layouts.find(item => item.id === layoutId);
  return <dialog ref={ref} className="v3-preview" aria-label="3D 전시 보기"
    onCancel={event => { if (event.target !== event.currentTarget) return; event.preventDefault(); close(); }}><div ref={frame} className="v3-preview-frame">
    <header className="v3-preview-bar">
      <div className="v3-preview-title"><span className="manage-kicker">VISITOR PREVIEW</span><h2>3D 전시 보기</h2><p>{exhibition.title}{layout ? ` · ${layout.name}` : ''}{exhibition.finalLayoutId === layoutId ? ' · 확정 시안' : ''}</p></div>
      <div className="v3-preview-actions">
        {layouts.length > 1 && <label>시안<select aria-label="미리 볼 시안" value={layoutId} onChange={event => { setArtwork(null); setLayoutId(event.target.value); }}>{layouts.map(item => <option key={item.id} value={item.id}>{item.name}{exhibition.finalLayoutId === item.id ? ' · 확정' : ''}</option>)}</select></label>}
        <button type="button" className="button secondary" aria-pressed={fullscreen} onClick={() => void toggleFullscreen()}>{fullscreen ? '전체 화면 끝내기' : '전체 화면'}</button>
        <button type="button" className="button light" onClick={close}>닫기</button>
      </div>
      <p className="v3-preview-note">관람객이 보는 모습 그대로입니다. 미리보기라서 이동 기록을 남기지 않습니다.{draft ? ' 3D 편집에서 저장하지 않은 조명이 적용되어 있습니다.' : ''}</p>
      {fullscreenError && <p role="alert" className="v3-preview-note">{fullscreenError}</p>}
    </header>
    <div className="v3-preview-stage">
      {scene.isError ? <QueryError error={scene.error} retry={refresh} />
        : !scene.data || !lighting && saved.isPending ? <p role="status" className="v3-preview-loading">전시장 불러오는 중…</p>
        : <Suspense fallback={<p role="status" className="v3-preview-loading">3D 관람 화면 준비 중…</p>}>
          <VisitorViewer key={layoutId} scene={scene.data} paused={!!artwork} onPosition={noPosition} onArtwork={setArtwork} onRefreshScene={refresh} lighting={lighting} preview />
        </Suspense>}
      {saved.isError && !draft && <p className="v3-preview-note" role="status">조명 값을 불러오지 못해 시안에 저장된 기본 값으로 보여 줍니다. {errorMessage(saved.error)}</p>}
    </div></div>
    {artwork && <Dialog title="작품 정보" close={() => setArtwork(null)}>
      <h3>{artwork.title}</h3><p className="hint">{KIND[artwork.kind]}</p>
      {artwork.kind === 'video' && artwork.assetUrl && <video className="v3-artwork-video" src={artwork.assetUrl} crossOrigin="anonymous" controls playsInline />}
      {artwork.description && <p>{artwork.description}</p>}
    </Dialog>}
  </dialog>;
}
