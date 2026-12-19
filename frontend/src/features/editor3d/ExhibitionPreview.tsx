import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { ImmersiveStage } from '../visitor/ImmersiveStage';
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
 * "3D 전시 보기": walk through a layout at eye level exactly as a visitor would see it (ADR-0012 gallery look), from the
 * management sheet or the 3D editor's full-screen button. It reads the members' editing scene, so no visit session,
 * consent or movement recording is involved, and it never writes anything. It opens straight into full screen with the
 * visitor's loading screen and controls guide. Lighting adjusted in the 3D editor but not saved yet is shown when present.
 */
export function ExhibitionPreview({ exhibition, layouts, layoutId: initial, close }: { exhibition: Exhibition; layouts: Layout[]; layoutId: string; close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [layoutId, setLayoutId] = useState(initial), [artwork, setArtwork] = useState<Artwork | null>(null);
  const [ready, setReady] = useState(false), [moved, setMoved] = useState(false);
  const markReady = useCallback(() => setReady(true), []), markMoved = useCallback(() => setMoved(true), []);
  const scene = useQuery({ queryKey: ['preview-scene', layoutId], queryFn: () => previewScene(layoutId), staleTime: 0, gcTime: 0 });
  const saved = useQuery({ queryKey: ['lighting', layoutId], queryFn: () => api.call('get_api_layouts_id_lighting', { params: { id: layoutId } }), staleTime: 0 });
  const draft = useLightingDraft(layoutId);
  const lighting = draft ?? (saved.data ? fromLighting(saved.data.lighting) : undefined);
  const refresh = useCallback(() => { void scene.refetch(); }, [scene.refetch]);
  useEffect(() => {
    const dialog = ref.current, previous = document.activeElement as HTMLElement | null;
    dialog?.showModal();
    return () => { previous?.focus(); };
  }, []);
  // Esc never closes the preview (전시 보기 닫기 does): the key is taken before the dialog sees it, because browsers ignore a
  // cancelled close after repeated presses. The artwork information dialog on top still closes on Esc.
  const artworkOpen = !!artwork;
  useEffect(() => {
    if (artworkOpen) return;
    const keep = (event: KeyboardEvent) => { if (event.key === 'Escape') event.preventDefault(); };
    window.addEventListener('keydown', keep, true);
    return () => window.removeEventListener('keydown', keep, true);
  }, [artworkOpen]);
  const layout = layouts.find(item => item.id === layoutId) ?? (scene.data?.layout.id === layoutId ? scene.data.layout : undefined);
  const layoutName = `${layout?.name ?? '시안'}${exhibition.finalLayoutId === layoutId ? ' (확정 시안)' : ''}`;
  const switchLayout = (next: string) => { setArtwork(null); setReady(false); setLayoutId(next); };
  return <dialog ref={ref} className="v3-preview" aria-label="3D 전시 보기"
    onCancel={event => { if (event.target !== event.currentTarget) return; event.preventDefault(); }}>
    <ImmersiveStage label="3D 전시 보기 미리보기" kicker="MARU · 3D EXHIBITION · 미리보기" title={exhibition.title} poster={exhibition.posterUrl}
      subtitle={`선택된 배치: ${layoutName} · 관람객이 보는 모습 그대로이며, 미리보기라서 이동 기록을 남기지 않습니다`}
      ready={ready || scene.isError} active={moved} exitLabel="전시 보기 닫기" onExit={close}
      hud={<><span>{layoutName}</span>{draft && <span className="v3-immersive-badge">저장하지 않은 조명 적용 중</span>}</>}
      actions={layouts.length > 1 ? <label className="v3-immersive-select"><span>시안</span><select aria-label="미리 볼 시안" value={layoutId} onChange={event => switchLayout(event.target.value)}>{layouts.map(item => <option key={item.id} value={item.id}>{item.name}{exhibition.finalLayoutId === item.id ? ' · 확정' : ''}</option>)}</select></label> : undefined}
      notices={(scene.isError || saved.isError && !draft) && <>
        {scene.isError && <QueryError error={scene.error} retry={refresh} />}
        {saved.isError && !draft && <p className="notice" role="status">조명 값을 불러오지 못해 시안에 저장된 기본 값으로 보여 줍니다. {errorMessage(saved.error)}</p>}
      </>}>
      {scene.data && (lighting || !saved.isPending) && <Suspense fallback={null}>
        <VisitorViewer key={layoutId} scene={scene.data} paused={!!artwork} onPosition={noPosition} onArtwork={setArtwork} onRefreshScene={refresh} lighting={lighting} preview onReady={markReady} onActivity={markMoved} />
      </Suspense>}
    </ImmersiveStage>
    {artwork && <Dialog title="작품 정보" close={() => setArtwork(null)}>
      <h3>{artwork.title}</h3><p className="hint">{KIND[artwork.kind]}</p>
      {artwork.kind === 'video' && artwork.assetUrl && <video className="v3-artwork-video" src={artwork.assetUrl} crossOrigin="anonymous" controls playsInline />}
      {artwork.description && <p>{artwork.description}</p>}
    </Dialog>}
  </dialog>;
}
