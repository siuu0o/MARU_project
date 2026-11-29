import { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { PointerLockControls } from '@react-three/drei';
import { DoubleSide, Vector3 } from 'three';
import type { Artwork, PointXZ, Scene } from '../../lib/api/generated/contract';
import { Painting, RenderBoundary, Sculpture, WallMesh } from '../editor3d/Editor3D';
import { placementTransform } from '../editor2d/coordinates';
import { colliders, EYE_HEIGHT, slide, spawn, WALK_SPEED } from './movement';

function Walk({ scene, paused, position }: { scene: Scene; paused: boolean; position: (point: PointXZ) => void }) {
  const { camera, gl } = useThree(), keys = useRef(new Set<string>());
  const boxes = useMemo(() => colliders(scene), [scene]);
  useEffect(() => {
    const start = spawn(scene); camera.position.set(start.xM, EYE_HEIGHT, start.zM);
    camera.lookAt(scene.geometry.widthM / 2, EYE_HEIGHT, scene.geometry.depthM / 2); position(start);
    // Public geometry is immutable. URL refreshes must not teleport the player.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scene.layout.id]);
  useEffect(() => {
    const down = (event: KeyboardEvent) => {
      if (paused || document.pointerLockElement !== gl.domElement || !['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.code)) return;
      event.preventDefault(); keys.current.add(event.code);
    };
    const up = (event: KeyboardEvent) => { keys.current.delete(event.code); };
    const clear = () => keys.current.clear();
    const pointerChange = () => { if (document.pointerLockElement !== gl.domElement) clear(); };
    document.addEventListener('keydown', down); document.addEventListener('keyup', up);
    document.addEventListener('pointerlockchange', pointerChange); window.addEventListener('blur', clear);
    return () => { document.removeEventListener('keydown', down); document.removeEventListener('keyup', up);
      document.removeEventListener('pointerlockchange', pointerChange); window.removeEventListener('blur', clear); keys.current.clear(); };
  }, [gl, paused]);
  useEffect(() => { if (paused && document.pointerLockElement === gl.domElement) document.exitPointerLock(); }, [paused, gl]);
  const forward = useMemo(() => new Vector3(), []), right = useMemo(() => new Vector3(), []), up = useMemo(() => new Vector3(0, 1, 0), []);
  useFrame((_, elapsed) => {
    if (paused || document.hidden || document.pointerLockElement !== gl.domElement) return;
    const held = keys.current, axisZ = Number(held.has('KeyW') || held.has('ArrowUp')) - Number(held.has('KeyS') || held.has('ArrowDown'));
    const axisX = Number(held.has('KeyD') || held.has('ArrowRight')) - Number(held.has('KeyA') || held.has('ArrowLeft'));
    if (!axisX && !axisZ) return;
    camera.getWorldDirection(forward); forward.y = 0; forward.normalize(); right.crossVectors(forward, up).normalize();
    const distance = WALK_SPEED * Math.min(elapsed, .05) / Math.max(1, Math.hypot(axisX, axisZ));
    const next = slide({ xM: camera.position.x, zM: camera.position.z }, {
      xM: (forward.x * axisZ + right.x * axisX) * distance, zM: (forward.z * axisZ + right.z * axisX) * distance,
    }, scene.geometry, boxes);
    camera.position.set(next.xM, EYE_HEIGHT, next.zM); position(next);
  });
  return null;
}

export default function VisitorViewer({ scene, paused, onPosition, onArtwork }: {
  scene: Scene; paused: boolean; onPosition: (point: PointXZ) => void; onArtwork: (artwork: Artwork) => void;
}) {
  const [locked, setLocked] = useState(false), [lockError, setLockError] = useState('');
  const host = useRef<HTMLDivElement>(null);
  const geometry = scene.geometry;
  const unavailable = scene.artworks.filter(art => scene.placements.some(p => p.artworkId === art.id) && !art.assetUrl);
  useEffect(() => {
    const error = () => setLockError('마우스 시점을 시작하지 못했습니다. 브라우저 권한을 확인한 뒤 다시 눌러 주세요.');
    const changed = () => setLocked(!!document.pointerLockElement && !!host.current?.contains(document.pointerLockElement));
    const escape = (event: KeyboardEvent) => {
      if (event.code === 'Escape' && document.pointerLockElement && host.current?.contains(document.pointerLockElement)) {
        document.exitPointerLock(); setLocked(false);
      }
    };
    document.addEventListener('pointerlockerror', error);
    document.addEventListener('pointerlockchange', changed); document.addEventListener('keydown', escape);
    return () => { document.removeEventListener('pointerlockerror', error); document.removeEventListener('pointerlockchange', changed);
      document.removeEventListener('keydown', escape); if (document.pointerLockElement) document.exitPointerLock(); };
  }, []);
  const showArtwork = (artwork: Artwork) => { document.exitPointerLock?.(); onArtwork(artwork); };
  return <>
    <div ref={host} className="v3-visitor-canvas" aria-label="공개 전시 1인칭 관람 화면">
      <RenderBoundary fallback={<p className="notice" role="alert">3D 화면을 불러오지 못했습니다. 퇴장 또는 동의 철회를 이용해 주세요.</p>}>
        <Canvas camera={{ fov: 65, near: .05, far: 200 }} dpr={[1, 1.5]} frameloop={locked && !paused ? 'always' : 'demand'}>
          <color attach="background" args={['#f2ede6']} /><ambientLight intensity={1.4} /><directionalLight position={[4, 12, 3]} intensity={2} />
          <mesh rotation={[-Math.PI / 2, 0, 0]} position={[geometry.widthM / 2, -.015, geometry.depthM / 2]}>
            <planeGeometry args={[geometry.widthM, geometry.depthM]} /><meshStandardMaterial color="#e5d4bb" side={DoubleSide} />
          </mesh>
          {geometry.walls.map(wall => <WallMesh key={wall.id} wall={wall} geometry={geometry} click={() => {}} hover={() => {}} leave={() => {}} />)}
          {scene.placements.map(placement => {
            const art = scene.artworks.find(art => art.id === placement.artworkId); if (!art) return null;
            const t = placementTransform(placement, geometry);
            const fallback = <mesh><boxGeometry args={[placement.widthM, placement.heightM, placement.depthM]} /><meshStandardMaterial color="#b99573" /></mesh>;
            return <group key={placement.id} position={[t.x, t.y, t.z]} rotation={[0, t.yaw, 0]} onClick={event => { event.stopPropagation(); if (!paused) showArtwork(art); }}>
              <group rotation={[0, 0, t.roll]}><RenderBoundary key={art.assetUrl} fallback={fallback}>
                <Suspense fallback={fallback}>{art.assetUrl ? art.kind === 'sculpture' ? <Sculpture url={art.assetUrl} placement={placement} /> : <Painting url={art.assetUrl} placement={placement} /> : fallback}</Suspense>
              </RenderBoundary></group>
            </group>;
          })}
          <PointerLockControls makeDefault selector="#visitor-look" enabled={!paused} onLock={() => { setLocked(true); setLockError(''); }} onUnlock={() => setLocked(false)} />
          <Walk scene={scene} paused={paused} position={onPosition} />
        </Canvas>
      </RenderBoundary>
      {locked && <div className="v3-crosshair" aria-hidden="true">＋</div>}
    </div>
    <div className="v3-visitor-controls"><button id="visitor-look" type="button" className="button" disabled={paused}>마우스 시점 시작</button>
      <span className="hint">WASD·방향키 이동 · 마우스로 둘러보기 · ESC로 마우스 해제 · 작품 클릭으로 상세 열기</span>
      <label>작품 선택<select aria-label="관람 작품 선택" defaultValue="" disabled={paused} onChange={event => {
        const artwork = scene.artworks.find(art => art.id === event.target.value); if (artwork) showArtwork(artwork); event.target.value = '';
      }}><option value="">작품 정보를 열려면 선택</option>{scene.artworks.filter(art => scene.placements.some(p => p.artworkId === art.id)).map(art => <option key={art.id} value={art.id}>{art.title}</option>)}</select></label>
      {lockError && <p role="alert">{lockError}</p>}{unavailable.length > 0 && <p role="status">일부 작품 파일이 준비되지 않아 임시 윤곽으로 표시합니다.</p>}
    </div>
  </>;
}
