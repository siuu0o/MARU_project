import { Suspense, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { Canvas } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import type { Artwork, Placement } from '../../lib/api/generated/contract';
import { RenderBoundary, Sculpture } from '../editor3d/Editor3D';

const KIND = { painting: '회화', photo: '사진', sculpture: '입체 작품', video: '영상 작품' } as const;

const MAX_ZOOM = 6, STEP = 1.5;

// A sculpture alone on a dark plinth under one warm light, slowly turning; the visitor can drag to turn it and scroll to come closer.
function SculptureStage({ url, placement }: { url: string; placement: Placement }) {
  const h = placement.heightM, reach = Math.max(placement.widthM, h, placement.depthM), foot = Math.max(placement.widthM, placement.depthM);
  const plinth = h * .45, base = -h / 2;
  return <Canvas shadows="soft" gl={{ alpha: true }} dpr={[1, 2]} camera={{ fov: 30, position: [0, reach * .55, reach * 4.6], near: .01, far: 200 }}>
    <ambientLight intensity={.22} color="#ffd9b0" />
    <spotLight position={[reach * .5, h * 2.6, reach * 1.3]} angle={.5} penumbra={.9} decay={0} intensity={5.5} color="#ffe6c4" castShadow shadow-mapSize={[1024, 1024]} shadow-bias={-.0004} />
    <pointLight position={[-reach * 2, h * .4, -reach * 2]} decay={0} intensity={1.1} color="#c98a5a" />
    <Suspense fallback={null}><Sculpture url={url} placement={placement} /></Suspense>
    <mesh position={[0, base - plinth / 2, 0]} receiveShadow castShadow><cylinderGeometry args={[foot * .72, foot * .72, plinth, 64]} /><meshStandardMaterial color="#14100d" roughness={.55} metalness={.1} /></mesh>
    <OrbitControls enablePan={false} autoRotate autoRotateSpeed={.9} target={[0, -plinth * .5, 0]} minDistance={reach * 1.2} maxDistance={reach * 7} maxPolarAngle={Math.PI * .56} />
  </Canvas>;
}

// The work alone under a light, with the gallery blurred behind it and its details underneath.
// Opened from the visitor view so a work can be looked at closely.
export default function ArtworkCloseup({ artwork, placement, refresh, close }: {
  artwork: Artwork; placement?: Placement; refresh: () => void; close: () => void;
}) {
  const [view, setView] = useState({ scale: 1, x: 0, y: 0 }), [broken, setBroken] = useState(false);
  const drag = useRef<{ x: number; y: number; moved: boolean } | null>(null);
  const zoomed = view.scale > 1;
  // Zoom keeps the pan offset in proportion, and going back to full view recentres the work.
  const zoom = (factor: number) => setView(now => {
    const scale = Math.min(MAX_ZOOM, Math.max(1, now.scale * factor));
    return scale === 1 ? { scale: 1, x: 0, y: 0 } : { scale, x: now.x * scale / now.scale, y: now.y * scale / now.scale };
  });
  const press = (event: ReactPointerEvent<HTMLButtonElement>) => { drag.current = { x: event.clientX, y: event.clientY, moved: false }; event.currentTarget.setPointerCapture(event.pointerId); };
  const move = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const from = drag.current; if (!from) return;
    const dx = event.clientX - from.x, dy = event.clientY - from.y;
    if (!from.moved && Math.hypot(dx, dy) < 4) return;
    drag.current = { x: event.clientX, y: event.clientY, moved: true };
    if (zoomed) setView(now => ({ ...now, x: now.x + dx, y: now.y + dy }));
  };
  // A press that turned into a drag moved the work; only a plain press toggles the zoom.
  const toggle = () => { const moved = drag.current?.moved; drag.current = null; if (!moved) setView(now => now.scale > 1 ? { scale: 1, x: 0, y: 0 } : { scale: 2.5, x: 0, y: 0 }); };
  const url = artwork.assetUrl, missing = <p className="v3-closeup-missing" role="status">작품 파일을 불러오지 못했습니다.</p>;
  const failed = () => { setBroken(true); refresh(); };
  const flat = artwork.kind === 'painting' || artwork.kind === 'photo';
  return <div className={`v3-closeup ${zoomed ? 'zoomed' : ''}`}>
    <div className="v3-closeup-light" aria-hidden="true" />
    <div className="v3-closeup-stage" onClick={event => { if (event.target === event.currentTarget) close(); }} onWheel={flat ? event => zoom(Math.exp(-event.deltaY * .0016)) : undefined}>
      {!url || broken ? missing : artwork.kind === 'video'
        ? <video className="v3-closeup-video" src={url} crossOrigin="anonymous" controls playsInline preload="metadata" onError={refresh} />
        : artwork.kind === 'sculpture'
          ? placement ? <RenderBoundary fallback={missing}><SculptureStage url={url} placement={placement} /></RenderBoundary> : missing
          : <button type="button" className="v3-closeup-image" aria-pressed={zoomed} aria-label={zoomed ? '작품 전체 보기' : '작품 더 크게 보기'} onPointerDown={press} onPointerMove={move} onPointerCancel={() => { drag.current = null; }} onClick={toggle}
              style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})` }}>
              <img src={url} alt={artwork.title} draggable={false} onError={failed} />
            </button>}
      {flat && url && !broken && <div className="v3-closeup-zoom" role="group" aria-label="작품 확대·축소">
        <button type="button" aria-label="축소" disabled={!zoomed} onClick={() => zoom(1 / STEP)}>－</button>
        <output aria-label="확대 배율">{Math.round(view.scale * 100)}%</output>
        <button type="button" aria-label="확대" disabled={view.scale >= MAX_ZOOM} onClick={() => zoom(STEP)}>＋</button>
      </div>}
    </div>
    <div className="v3-closeup-info">
      <h3>{artwork.title}</h3>
      <p className="v3-closeup-kind">{KIND[artwork.kind]}{placement && ` · ${placement.widthM} × ${placement.heightM}${artwork.kind === 'sculpture' ? ` × ${placement.depthM}` : ''} m`}</p>
      {artwork.description && <p className="v3-closeup-text">{artwork.description}</p>}
      <p className="v3-closeup-hint">{artwork.kind === 'sculpture' ? '끌어서 돌려 보고 휠로 다가갈 수 있습니다 · ' : flat ? '휠이나 ＋/－로 확대·축소하고, 끌어서 옮겨 볼 수 있습니다 · ' : ''}이 화면을 연 시간만 작품 관람 시간으로 기록합니다</p>
      <button className="v3-closeup-close" onClick={close}>작품 정보 닫기</button>
    </div>
  </div>;
}
