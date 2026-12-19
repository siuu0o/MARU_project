import { Component, Suspense, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Canvas, type ThreeEvent } from '@react-three/fiber';
import { OrbitControls, useGLTF, useTexture } from '@react-three/drei';
import { useQuery } from '@tanstack/react-query';
import { Box3, Plane, SRGBColorSpace, Vector3 } from 'three';
import type { Artwork, Geometry, PlacementDraft, Wall } from '../../lib/api/generated/contract';
import { api } from '../../lib/api/client';
import { placementTransform, validatePlacement, wallFrame, wallHit } from '../editor2d/coordinates';
import type { EditorViewProps } from '../editor2d/PlanCanvas';
import { LightingControls, useSavedLighting } from './Lighting';
import { publishLightingDraft } from './lightingDraft';
import { ExhibitionPreview } from './ExhibitionPreview';
import { FullscreenIcon } from '../visitor/ImmersiveStage';
import { ArtworkSpots, Frame, GalleryEnvironment, GalleryFloorMaterial, GalleryLighting } from '../visitor/GalleryLook';
import { VideoArtwork } from './VideoArtwork';

export class RenderBoundary extends Component<{ children: ReactNode; fallback: ReactNode; onError?: () => void }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch() { this.props.onError?.(); }
  render() { return this.state.failed ? this.props.fallback : this.props.children; }
}

export default function Editor3D({ scene, selected, draft, previews, select, place, change, editable }: EditorViewProps & { change: (draft: PlacementDraft) => void; editable: boolean }) {
  const { geometry } = scene;
  const lighting = useSavedLighting(scene.layout.id, scene.lighting);
  // The management sheet's 3D preview shows lighting that is adjusted here but not saved yet.
  useEffect(() => { publishLightingDraft(scene.layout.id, lighting.dirty ? lighting.settings : null); }, [scene.layout.id, lighting.dirty, lighting.settings]);
  useEffect(() => () => publishLightingDraft(scene.layout.id, null), [scene.layout.id]);
  const isNewPlacement = !scene.placements.some(placement => placement.artworkId === selected);
  const [cameraMode, setCameraMode] = useState(true), [tool, setTool] = useState<'move' | 'rotate'>('move'), [viewing, setViewing] = useState(false);
  const dragging = useRef<{ start: Vector3; plane: Plane; draft: PlacementDraft; clientX: number; clientY: number; rotate: boolean } | null>(null);
  const suppressDragClick = useRef(false);
  useEffect(() => { setCameraMode(!selected || !draft); dragging.current = null; }, [selected, !!draft]);
  const beginDrag = (event: ThreeEvent<PointerEvent>, id: string) => {
    if (event.button !== 0) return;
    event.stopPropagation();
    if (id !== selected || !draft) return;
    const transform = placementTransform(draft, geometry);
    const wall = draft.mode === 'wall' ? geometry.walls.find(w => w.id === draft.wallId) : undefined;
    const frame = wall ? wallFrame(wall) : null;
    const normal = frame ? new Vector3(frame.nx, 0, frame.nz) : new Vector3(0, 1, 0);
    const plane = new Plane().setFromNormalAndCoplanarPoint(normal, new Vector3(transform.x, transform.y, transform.z));
    const start = event.ray.intersectPlane(plane, new Vector3());
    if (!start) return;
    dragging.current = { start, plane, draft, clientX: event.clientX, clientY: event.clientY, rotate: tool === 'rotate' || event.shiftKey };
    setCameraMode(false); setHover(null);
    (event.target as Element).setPointerCapture(event.pointerId);
  };
  const moveDrag = (event: ThreeEvent<PointerEvent>) => {
    const drag = dragging.current;
    if (!drag) return;
    event.stopPropagation();
    if (Math.hypot(event.clientX - drag.clientX, event.clientY - drag.clientY) > 3) suppressDragClick.current = true;
    const initial = drag.draft;
    if (drag.rotate) {
      const angle = initial.rotationDeg + (event.clientX - drag.clientX) * .5;
      const rotationDeg = ((angle + 180) % 360 + 360) % 360 - 180;
      change({ ...initial, rotationDeg: Math.round(rotationDeg * 100) / 100 }); return;
    }
    const point = event.ray.intersectPlane(drag.plane, new Vector3());
    if (!point) return;
    const delta = point.sub(drag.start), round = (value: number) => Math.round(value * 100) / 100;
    if (initial.mode === 'floor') change({ ...initial, xM: round(initial.xM + delta.x), zM: round(initial.zM + delta.z) });
    else {
      const frame = wallFrame(geometry.walls.find(w => w.id === initial.wallId)!);
      change({ ...initial, offsetM: round(initial.offsetM + delta.x * frame.tx + delta.z * frame.tz), centerYM: round(initial.centerYM + delta.y) });
    }
  };
  const endDrag = (event: ThreeEvent<PointerEvent>) => {
    if (!dragging.current) return;
    event.stopPropagation(); dragging.current = null; setHover(null);
    (event.target as Element).releasePointerCapture(event.pointerId);
  };
  const [hover, setHover] = useState<{ artworkId: string; placement: PlacementDraft } | null>(null);
  const [assetStates, setAssetStates] = useState<Record<string, string>>({});
  const reportAsset = useCallback((id: string, message: string) => setAssetStates(old => old[id] === message ? old : { ...old, [id]: message }), []);
  const items = new Map<string, PlacementDraft>(scene.placements.map(p => [p.artworkId, p]));
  for (const [id, p] of Object.entries(previews)) items.set(id, p);
  const finiteDraft = draft && Object.values(draft).every(v => typeof v !== 'number' || Number.isFinite(v));
  if (selected && finiteDraft) items.set(selected, draft);
  const candidate = hover?.artworkId === selected && finiteDraft ? hover.placement : null;
  const hoverTransform = candidate ? placementTransform(candidate, geometry) : null;
  const clickWall = (event: ThreeEvent<MouseEvent>, wall: Wall) => {
    event.stopPropagation();
    if (suppressDragClick.current) return;
    setCameraMode(true);
    if (cameraMode || !isNewPlacement || draft?.mode !== 'wall') return;
    const f = wallFrame(wall), dot = (event.point.x - wall.p1.xM) * f.nx + (event.point.z - wall.p1.zM) * f.nz;
    place({ xM: event.point.x, zM: event.point.z }, wall.id, event.point.y, dot >= 0 ? 1 : -1);
    setHover(null);
  };
  return <div className="v3-three"><RenderBoundary fallback={<div className="notice">WebGL 또는 3D 파일을 불러오지 못했습니다. 2D 편집을 사용하거나 화면을 다시 여세요.</div>}>
    <Canvas onPointerDownCapture={() => { suppressDragClick.current = false; }} onCreated={({ camera }) => { camera.lookAt(geometry.widthM / 2, 0, geometry.depthM / 2); camera.updateMatrixWorld(); }} onPointerMissed={() => { if (!suppressDragClick.current) setCameraMode(true); }} camera={{ position: [geometry.widthM * .8, Math.max(geometry.widthM, geometry.depthM), geometry.depthM * 1.7], fov: 48 }} dpr={[1, 1.5]} gl={{ antialias: true }} shadows="soft">
      {/* ADR-0012: the editor shows the same gallery lighting as the public view (without ceiling and lamps), so lighting edits can be judged here. */}
      <color attach="background" args={['#f2ede6']} /><GalleryLighting settings={lighting.settings} geometry={geometry} /><GalleryEnvironment />
      <ArtworkSpots items={[...items].map(([id, placement]) => ({ id, placement }))} geometry={geometry} settings={lighting.settings} fixtures={false} />
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[geometry.widthM / 2, -.015, geometry.depthM / 2]} onClick={event => { event.stopPropagation(); if (suppressDragClick.current) return; if (!cameraMode && isNewPlacement && draft?.mode === 'floor') place({ xM: event.point.x, zM: event.point.z }); setHover(null); setCameraMode(true); }} onPointerMove={event => { if (!dragging.current && !cameraMode && isNewPlacement && draft?.mode === 'floor') setHover({ artworkId: selected, placement: { ...draft, xM: event.point.x, zM: event.point.z } }); }} onPointerOut={() => setHover(null)} receiveShadow><planeGeometry args={[geometry.widthM, geometry.depthM]} /><GalleryFloorMaterial geometry={geometry} reflect={false} /></mesh>
      {geometry.walls.map(w => <WallMesh key={w.id} wall={w} geometry={geometry} click={event => clickWall(event, w)} hover={event => {
        if (dragging.current || cameraMode || !isNewPlacement || draft?.mode !== 'wall') return;
        event.stopPropagation(); const f = wallFrame(w), dot = (event.point.x - w.p1.xM) * f.nx + (event.point.z - w.p1.zM) * f.nz;
        setHover({ artworkId: selected, placement: { ...draft, wallId: w.id, side: dot >= 0 ? 1 : -1, ...wallHit(w, { xM: event.point.x, zM: event.point.z }, event.point.y) } });
      }} leave={() => setHover(null)} />)}
      {candidate && hoverTransform && <group position={[hoverTransform.x, hoverTransform.y, hoverTransform.z]} rotation={[0, hoverTransform.yaw, 0]}><mesh rotation={[0, 0, hoverTransform.roll]} raycast={() => {}}><boxGeometry args={[candidate.widthM, candidate.heightM, candidate.depthM]} /><meshBasicMaterial color={validatePlacement(candidate, geometry) ? '#df5d55' : '#56b58a'} transparent opacity={.45} /></mesh></group>}
      {[...items].map(([id, p]) => {
        const art = scene.artworks.find(a => a.id === id); if (!art) return null;
        const t = placementTransform(p, geometry), invalid = selected === id && !!validatePlacement(p, geometry);
        return <group key={id} position={[t.x, t.y, t.z]} rotation={[0, t.yaw, 0]} onPointerDown={event => beginDrag(event, id)} onPointerMove={moveDrag} onPointerUp={endDrag} onPointerCancel={() => { dragging.current = null; }} onClick={event => { event.stopPropagation(); if (suppressDragClick.current) return; if (id !== selected) select(art); else setCameraMode(false); }}>
          <group rotation={[0, 0, t.roll]}><ArtworkMesh artwork={art} placement={p} report={reportAsset} />{art.kind !== 'sculpture' && art.kind !== 'video' && <Frame placement={p} />}
            {id === selected && <mesh><boxGeometry args={[p.widthM + .045, p.heightM + .045, p.depthM + .045]} /><meshBasicMaterial color={invalid ? '#e25650' : '#57a886'} wireframe /></mesh>}
          </group>
        </group>;
      })}
      <OrbitControls makeDefault enabled={cameraMode} target={[geometry.widthM / 2, 0, geometry.depthM / 2]} minDistance={1} maxDistance={100} />
    </Canvas><LightingControls state={lighting} editable={editable} />
    {/* The full-screen button opens the visitor's eye-level view of this layout (saved placements, current lighting). */}
    <button type="button" className="v3-three-expand" aria-label="전체 화면으로 3D 전시 보기" title="전체 화면으로 3D 전시 보기" onClick={() => setViewing(true)}><FullscreenIcon /></button>
    {viewing && <ExhibitionPreview exhibition={scene.exhibition} layouts={[scene.layout]} layoutId={scene.layout.id} close={() => setViewing(false)} />}
  </RenderBoundary>{draft && <div className="v3-three-tools"><button type="button" className={`button ${!cameraMode && tool === 'move' ? '' : 'secondary'}`} aria-pressed={!cameraMode && tool === 'move'} onClick={() => { setTool('move'); setCameraMode(false); }}>작품 이동</button><button type="button" className={`button ${!cameraMode && tool === 'rotate' ? '' : 'secondary'}`} aria-pressed={!cameraMode && tool === 'rotate'} onClick={() => { setTool('rotate'); setCameraMode(false); }}>작품 회전</button><button type="button" className={`button ${cameraMode ? '' : 'secondary'}`} aria-pressed={cameraMode} onClick={() => setCameraMode(true)}>전시장 조작</button></div>}<div className="v3-three-help">{cameraMode ? '전시장 조작: 마우스로 회전·휠 확대·오른쪽 드래그 이동' : '작품 편집: 작품을 드래그해 이동 · 작품 회전 또는 Shift+드래그로 회전 · 벽/바닥 클릭 시 카메라 조작 복귀'} · 우측 배치 저장으로 확정{Object.keys(previews).length > 0 && <div>다른 참여자의 미저장 미리보기</div>}{Object.entries(assetStates).filter(([, message]) => message).map(([id, message]) => <div key={id}>{scene.artworks.find(a => a.id === id)?.title}: {message}</div>)}</div></div>;
}

/** solid (ADR-0012, visitor view): opaque white gallery walls; the editor keeps see-through boundary walls. Only inner walls cast a shadow:
 *  the room is lit from its own ceiling, so the enclosing walls must not throw slanted sun-like shadows into it. */
export function WallMesh({ wall, geometry, click, hover, leave, solid = false }: { wall: Wall; geometry: Geometry; click: (event: ThreeEvent<MouseEvent>) => void; hover: (event: ThreeEvent<PointerEvent>) => void; leave: () => void; solid?: boolean }) {
  const f = wallFrame(wall), doors = geometry.doors.filter(d => d.wallId === wall.id).sort((a, b) => a.offsetM - b.offsetM);
  const segments: Array<{ from: number; to: number; bottom: number; top: number }> = [];
  let start = 0;
  for (const d of doors) {
    if (d.offsetM > start) segments.push({ from: start, to: d.offsetM, bottom: 0, top: wall.heightM });
    if (d.heightM < wall.heightM) segments.push({ from: d.offsetM, to: d.offsetM + d.widthM, bottom: d.heightM, top: wall.heightM });
    start = d.offsetM + d.widthM;
  }
  if (start < f.length) segments.push({ from: start, to: f.length, bottom: 0, top: wall.heightM });
  return <group>{segments.map((s, i) => <mesh key={i} position={[wall.p1.xM + (s.from + s.to) / 2 * f.tx, (s.top + s.bottom) / 2, wall.p1.zM + (s.from + s.to) / 2 * f.tz]} rotation={[0, Math.atan2(-f.tz, f.tx), 0]} onClick={click} onPointerMove={hover} onPointerOut={leave} castShadow={!wall.isBoundary} receiveShadow><boxGeometry args={[s.to - s.from, s.top - s.bottom, wall.thicknessM]} />{solid ? <meshStandardMaterial color="#f1efeb" roughness={.95} /> : <meshStandardMaterial color={wall.isBoundary ? '#e8e0d7' : '#d1c4b6'} transparent opacity={wall.isBoundary ? .65 : 1} />}</mesh>)}</group>;
}

function ArtworkMesh({ artwork, placement: p, report }: { artwork: Artwork; placement: PlacementDraft; report: (id: string, message: string) => void }) {
  const asset = useQuery({ queryKey: ['asset-url', artwork.assetId], queryFn: () => api.call('get_api_assets_assetid_read_url', { params: { assetId: artwork.assetId } }), staleTime: 0, refetchInterval: query => Math.max(1000, ((query.state.data?.expiresInSec ?? 600) - 30) * 1000) });
  const refreshAt = useRef(0);
  const refreshVideo = useCallback(() => { if (Date.now() - refreshAt.current < 30000) return; refreshAt.current = Date.now(); void asset.refetch(); }, [asset.refetch]);
  const fallback = <mesh><boxGeometry args={[p.widthM, p.heightM, p.depthM]} /><meshStandardMaterial color="#b99573" /></mesh>;
  useEffect(() => { report(artwork.id, asset.isError ? '파일 URL 조회 실패' : asset.data ? '' : '파일 불러오는 중…'); }, [artwork.id, asset.isError, asset.data, report]);
  if (!asset.data) return fallback;
  return <RenderBoundary key={asset.data.url} onError={() => report(artwork.id, '파일 로드 실패 · URL 재발급 대기')} fallback={fallback}><Suspense fallback={fallback}>{artwork.kind === 'video' ? <VideoArtwork url={asset.data.url} placement={p} refresh={refreshVideo} /> : artwork.kind === 'sculpture' ? <Sculpture url={asset.data.url} placement={p} /> : <Painting url={asset.data.url} placement={p} />}</Suspense></RenderBoundary>;
}

export function Painting({ url, placement }: { url: string; placement: PlacementDraft }) {
  const texture = useTexture(url, loaded => { loaded.colorSpace = SRGBColorSpace; });
  return <mesh castShadow><boxGeometry args={[placement.widthM, placement.heightM, placement.depthM]} /><meshStandardMaterial map={texture} /></mesh>;
}

export function Sculpture({ url, placement: p }: { url: string; placement: PlacementDraft }) {
  const gltf = useGLTF(url);
  const { object, size, center, minY } = useMemo(() => {
    const object = gltf.scene.clone(true), bounds = new Box3().setFromObject(object);
    object.traverse(child => { child.castShadow = true; });   // only matters where the canvas enables shadows (visitor view)
    return { object, size: bounds.getSize(new Vector3()), center: bounds.getCenter(new Vector3()), minY: bounds.min.y };
  }, [gltf.scene]);
  const scale: [number, number, number] = [p.widthM / Math.max(size.x, .0001), p.heightM / Math.max(size.y, .0001), p.depthM / Math.max(size.z, .0001)];
  // Parent origin is the placement center; normalize the GLB minY to floor level.
  return <group position={[-center.x * scale[0], -p.heightM / 2 - minY * scale[1], -center.z * scale[2]]}><primitive object={object} scale={scale} /></group>;
}
