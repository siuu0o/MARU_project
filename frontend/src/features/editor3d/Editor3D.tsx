import { Component, Suspense, useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Canvas, type ThreeEvent } from '@react-three/fiber';
import { OrbitControls, useGLTF, useTexture } from '@react-three/drei';
import { useQuery } from '@tanstack/react-query';
import { Box3, DoubleSide, SRGBColorSpace, Vector3 } from 'three';
import type { Artwork, Geometry, PlacementDraft, Wall } from '../../lib/api/generated/contract';
import { api } from '../../lib/api/client';
import { placementTransform, validatePlacement, wallFrame, wallHit } from '../editor2d/coordinates';
import type { EditorViewProps } from '../editor2d/PlanCanvas';

class RenderBoundary extends Component<{ children: ReactNode; fallback: ReactNode; onError?: () => void }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch() { this.props.onError?.(); }
  render() { return this.state.failed ? this.props.fallback : this.props.children; }
}

export default function Editor3D({ scene, selected, draft, previews, select, place }: EditorViewProps) {
  const { geometry } = scene;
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
    if (draft?.mode !== 'wall') return;
    const f = wallFrame(wall), dot = (event.point.x - wall.p1.xM) * f.nx + (event.point.z - wall.p1.zM) * f.nz;
    place({ xM: event.point.x, zM: event.point.z }, wall.id, event.point.y, dot >= 0 ? 1 : -1);
    setHover(null);
  };
  return <div className="v3-three"><RenderBoundary fallback={<div className="notice">WebGL 또는 3D 파일을 불러오지 못했습니다. 2D 편집을 사용하거나 화면을 다시 여세요.</div>}>
    <Canvas camera={{ position: [geometry.widthM * .8, Math.max(geometry.widthM, geometry.depthM), geometry.depthM * 1.7], fov: 48 }} dpr={[1, 1.5]} gl={{ antialias: true }}>
      <color attach="background" args={['#f2ede6']} /><ambientLight intensity={1.4} /><directionalLight position={[4, 12, 3]} intensity={2} />
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[geometry.widthM / 2, -.015, geometry.depthM / 2]} onClick={event => { event.stopPropagation(); if (draft?.mode === 'floor') place({ xM: event.point.x, zM: event.point.z }); setHover(null); }} onPointerMove={event => { if (draft?.mode === 'floor') setHover({ artworkId: selected, placement: { ...draft, xM: event.point.x, zM: event.point.z } }); }} onPointerOut={() => setHover(null)}><planeGeometry args={[geometry.widthM, geometry.depthM]} /><meshStandardMaterial color="#e5d4bb" side={DoubleSide} /></mesh>
      {geometry.walls.map(w => <WallMesh key={w.id} wall={w} geometry={geometry} click={event => clickWall(event, w)} hover={event => {
        if (draft?.mode !== 'wall') return;
        event.stopPropagation(); const f = wallFrame(w), dot = (event.point.x - w.p1.xM) * f.nx + (event.point.z - w.p1.zM) * f.nz;
        setHover({ artworkId: selected, placement: { ...draft, wallId: w.id, side: dot >= 0 ? 1 : -1, ...wallHit(w, { xM: event.point.x, zM: event.point.z }, event.point.y) } });
      }} leave={() => setHover(null)} />)}
      {candidate && hoverTransform && <group position={[hoverTransform.x, hoverTransform.y, hoverTransform.z]} rotation={[0, hoverTransform.yaw, 0]}><mesh rotation={[0, 0, hoverTransform.roll]} raycast={() => {}}><boxGeometry args={[candidate.widthM, candidate.heightM, candidate.depthM]} /><meshBasicMaterial color={validatePlacement(candidate, geometry) ? '#df5d55' : '#56b58a'} transparent opacity={.45} /></mesh></group>}
      {[...items].map(([id, p]) => {
        const art = scene.artworks.find(a => a.id === id); if (!art) return null;
        const t = placementTransform(p, geometry), invalid = selected === id && !!validatePlacement(p, geometry);
        return <group key={id} position={[t.x, t.y, t.z]} rotation={[0, t.yaw, 0]} onClick={event => { event.stopPropagation(); if (id !== selected) select(art); }}>
          <group rotation={[0, 0, t.roll]}><ArtworkMesh artwork={art} placement={p} report={reportAsset} />
            {id === selected && <mesh><boxGeometry args={[p.widthM + .045, p.heightM + .045, p.depthM + .045]} /><meshBasicMaterial color={invalid ? '#e25650' : '#57a886'} wireframe /></mesh>}
          </group>
        </group>;
      })}
      <OrbitControls makeDefault target={[geometry.widthM / 2, 0, geometry.depthM / 2]} minDistance={1} maxDistance={100} />
    </Canvas>
  </RenderBoundary><div className="v3-three-help">마우스로 회전·확대·이동 · 카탈로그 선택 후 벽/바닥 클릭 · 우측에서 높이·회전·크기 조절 후 저장{Object.keys(previews).length > 0 && <div>다른 참여자의 미저장 미리보기</div>}{Object.entries(assetStates).filter(([, message]) => message).map(([id, message]) => <div key={id}>{scene.artworks.find(a => a.id === id)?.title}: {message}</div>)}</div></div>;
}

function WallMesh({ wall, geometry, click, hover, leave }: { wall: Wall; geometry: Geometry; click: (event: ThreeEvent<MouseEvent>) => void; hover: (event: ThreeEvent<PointerEvent>) => void; leave: () => void }) {
  const f = wallFrame(wall), doors = geometry.doors.filter(d => d.wallId === wall.id).sort((a, b) => a.offsetM - b.offsetM);
  const segments: Array<{ from: number; to: number; bottom: number; top: number }> = [];
  let start = 0;
  for (const d of doors) {
    if (d.offsetM > start) segments.push({ from: start, to: d.offsetM, bottom: 0, top: wall.heightM });
    if (d.heightM < wall.heightM) segments.push({ from: d.offsetM, to: d.offsetM + d.widthM, bottom: d.heightM, top: wall.heightM });
    start = d.offsetM + d.widthM;
  }
  if (start < f.length) segments.push({ from: start, to: f.length, bottom: 0, top: wall.heightM });
  return <group>{segments.map((s, i) => <mesh key={i} position={[wall.p1.xM + (s.from + s.to) / 2 * f.tx, (s.top + s.bottom) / 2, wall.p1.zM + (s.from + s.to) / 2 * f.tz]} rotation={[0, Math.atan2(-f.tz, f.tx), 0]} onClick={click} onPointerMove={hover} onPointerOut={leave}><boxGeometry args={[s.to - s.from, s.top - s.bottom, wall.thicknessM]} /><meshStandardMaterial color={wall.isBoundary ? '#e8e0d7' : '#d1c4b6'} transparent opacity={wall.isBoundary ? .65 : 1} /></mesh>)}</group>;
}

function ArtworkMesh({ artwork, placement: p, report }: { artwork: Artwork; placement: PlacementDraft; report: (id: string, message: string) => void }) {
  const asset = useQuery({ queryKey: ['asset-url', artwork.assetId], queryFn: () => api.call('get_api_assets_assetid_read_url', { params: { assetId: artwork.assetId } }), staleTime: 0, refetchInterval: query => Math.max(1000, ((query.state.data?.expiresInSec ?? 600) - 30) * 1000) });
  const fallback = <mesh><boxGeometry args={[p.widthM, p.heightM, p.depthM]} /><meshStandardMaterial color="#b99573" /></mesh>;
  useEffect(() => { report(artwork.id, asset.isError ? '파일 URL 조회 실패' : asset.data ? '' : '파일 불러오는 중…'); }, [artwork.id, asset.isError, asset.data, report]);
  if (!asset.data) return fallback;
  return <RenderBoundary key={asset.data.url} onError={() => report(artwork.id, '파일 로드 실패 · URL 재발급 대기')} fallback={fallback}><Suspense fallback={fallback}>{artwork.kind === 'sculpture' ? <Sculpture url={asset.data.url} placement={p} /> : <Painting url={asset.data.url} placement={p} />}</Suspense></RenderBoundary>;
}

function Painting({ url, placement }: { url: string; placement: PlacementDraft }) {
  const texture = useTexture(url, loaded => { loaded.colorSpace = SRGBColorSpace; });
  return <mesh><boxGeometry args={[placement.widthM, placement.heightM, placement.depthM]} /><meshStandardMaterial map={texture} /></mesh>;
}

function Sculpture({ url, placement: p }: { url: string; placement: PlacementDraft }) {
  const gltf = useGLTF(url);
  const { object, size, center, minY } = useMemo(() => {
    const object = gltf.scene.clone(true), bounds = new Box3().setFromObject(object);
    return { object, size: bounds.getSize(new Vector3()), center: bounds.getCenter(new Vector3()), minY: bounds.min.y };
  }, [gltf.scene]);
  const scale: [number, number, number] = [p.widthM / Math.max(size.x, .0001), p.heightM / Math.max(size.y, .0001), p.depthM / Math.max(size.z, .0001)];
  // Parent origin is the placement center; normalize the GLB minY to floor level.
  return <group position={[-center.x * scale[0], -p.heightM / 2 - minY * scale[1], -center.z * scale[2]]}><primitive object={object} scale={scale} /></group>;
}
