import { Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { PointerLockControls } from '@react-three/drei';
import { Vector3 } from 'three';
import type { Artwork, PointXZ, Scene } from '../../lib/api/generated/contract';
import { Painting, RenderBoundary, Sculpture, WallMesh } from '../editor3d/Editor3D';
import { placementTransform } from '../editor2d/coordinates';
import { advancePosture, colliders, EYE_HEIGHT, RUN_SPEED, slide, spawn, WALK_SPEED } from './movement';
import { VideoArtwork } from '../editor3d/VideoArtwork';
import { fromLighting } from '../editor3d/Lighting';
import type { Settings } from '../editor3d/lightingValues';
import { ArtworkSpots, Frame, GalleryEnvironment, GalleryFloorMaterial, GalleryLighting, GalleryShell } from './GalleryLook';

function Walk({ scene, paused, position, ready }: { scene: Scene; paused: boolean; position: (point: PointXZ) => void; ready: () => void }) {
  const { camera, gl, invalidate } = useThree(), keys = useRef(new Set<string>());
  const posture = useRef({ offset: 0, velocity: 0 }), jump = useRef(false);
  const boxes = useMemo(() => colliders(scene), [scene]);
  // The mouse look may lock the canvas or the element around it (which one depends on when the controls attach; it differed in Safari).
  // Either way the visitor is walking, so both count.
  const walking = useCallback(() => { const held = document.pointerLockElement; return !!held && (held === gl.domElement || held.contains(gl.domElement)); }, [gl]);
  useLayoutEffect(() => {
    const start = spawn(scene); camera.position.set(start.xM, EYE_HEIGHT, start.zM);
    camera.lookAt(scene.geometry.widthM / 2, EYE_HEIGHT, scene.geometry.depthM / 2); position(start);
    // Public geometry is immutable. URL refreshes must not teleport the player.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scene.layout.id]);
  useLayoutEffect(() => {
    const down = (event: KeyboardEvent) => {
      if (paused || !walking() || !['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ShiftLeft', 'ShiftRight', 'ControlLeft', 'ControlRight', 'Space'].includes(event.code)) return;
      event.preventDefault(); keys.current.add(event.code);
      if (event.code === 'Space' && !event.repeat) jump.current = true;
    };
    const up = (event: KeyboardEvent) => { keys.current.delete(event.code); };
    const clear = () => { keys.current.clear(); jump.current = false; posture.current = { offset: 0, velocity: 0 }; camera.position.y = EYE_HEIGHT; invalidate(); };
    const pointerChange = () => { if (!walking()) clear(); };
    document.addEventListener('keydown', down); document.addEventListener('keyup', up);
    document.addEventListener('pointerlockchange', pointerChange); window.addEventListener('blur', clear);
    ready(); invalidate();
    return () => { document.removeEventListener('keydown', down); document.removeEventListener('keyup', up);
      document.removeEventListener('pointerlockchange', pointerChange); window.removeEventListener('blur', clear); keys.current.clear(); };
  }, [walking, paused, camera, invalidate, ready]);
  useEffect(() => { if (paused && walking()) document.exitPointerLock(); }, [paused, walking]);
  const forward = useMemo(() => new Vector3(), []), right = useMemo(() => new Vector3(), []), up = useMemo(() => new Vector3(0, 1, 0), []);
  useFrame((_, elapsed) => {
    if (paused || document.hidden) return;
    const held = walking() ? keys.current : new Set<string>();
    const crouch = held.has('ControlLeft') || held.has('ControlRight');
    const nextPosture = advancePosture(posture.current, elapsed, jump.current, crouch);
    posture.current = nextPosture; jump.current = false; camera.position.y = nextPosture.eyeHeight;
    const axisZ = Number(held.has('KeyW') || held.has('ArrowUp')) - Number(held.has('KeyS') || held.has('ArrowDown'));
    const axisX = Number(held.has('KeyD') || held.has('ArrowRight')) - Number(held.has('KeyA') || held.has('ArrowLeft'));
    if (!axisX && !axisZ) return;
    camera.getWorldDirection(forward); forward.y = 0; forward.normalize(); right.crossVectors(forward, up).normalize();
    const speed = crouch ? WALK_SPEED / 2 : held.has('ShiftLeft') || held.has('ShiftRight') ? RUN_SPEED : WALK_SPEED;
    const distance = speed * Math.min(elapsed, .05) / Math.max(1, Math.hypot(axisX, axisZ));
    const next = slide({ xM: camera.position.x, zM: camera.position.z }, {
      xM: (forward.x * axisZ + right.x * axisX) * distance, zM: (forward.z * axisZ + right.z * axisX) * distance,
    }, scene.geometry, boxes);
    camera.position.set(next.xM, nextPosture.eyeHeight, next.zM); position(next);
  });
  return null;
}

const MOVE_KEYS = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'];

/** preview: the editors' eye-level check of an editing layout (no visit session, nothing recorded).
 *  lighting: show these values instead of the scene's saved lighting (the editor's unsaved adjustments).
 *  onReady: the view can be used; onActivity: the viewer first moved or looked around (once). */
export default function VisitorViewer({ scene, paused, onPosition, onArtwork, onRefreshScene, lighting, preview = false, onReady, onActivity }: {
  scene: Scene; paused: boolean; onPosition: (point: PointXZ) => void; onArtwork: (artwork: Artwork) => void; onRefreshScene: () => void; lighting?: Settings; preview?: boolean;
  onReady?: () => void; onActivity?: () => void;
}) {
  const look = useMemo(() => lighting ?? fromLighting(scene.lighting), [lighting, scene.lighting]);
  const [locked, setLocked] = useState(false), [lockError, setLockError] = useState('');
  const [ready, setReady] = useState(false);
  const prepared = useCallback(() => setReady(true), []);
  const host = useRef<HTMLDivElement>(null);
  // The controls stop listening while paused (artwork information open), so the browser's late "unlocked" can be missed and
  // leave them thinking the mouse view is still on: the view would then follow the free cursor. Released here, always.
  const controls = useRef<ComponentRef<typeof PointerLockControls>>(null);
  const releaseMouse = useCallback(() => {
    if (controls.current) controls.current.isLocked = false;
    if (document.pointerLockElement) document.exitPointerLock();
    setLocked(false);
  }, []);
  const geometry = scene.geometry;
  const unavailable = scene.artworks.filter(art => scene.placements.some(p => p.artworkId === art.id) && !art.assetUrl);
  useEffect(() => {
    const error = () => {
      // A quiet try to return to the mouse view (after Esc closed the artwork information) may be refused: the button still works.
      if (resuming.current) { resuming.current = false; return; }
      setLockError('마우스 시점을 시작하지 못했습니다. 브라우저 권한을 확인한 뒤 다시 눌러 주세요.');
    };
    const changed = () => {
      const held = !!document.pointerLockElement && !!host.current?.contains(document.pointerLockElement);
      if (!held && controls.current) controls.current.isLocked = false;
      setLocked(held);
    };
    const escape = (event: KeyboardEvent) => {
      // Q releases only the mouse view (browsers may also end full screen on Esc, which still releases it).
      if ((event.code === 'KeyQ' || event.code === 'Escape') && document.pointerLockElement && host.current?.contains(document.pointerLockElement)) {
        // This press is spent on the mouse view: it must not also close the preview or leave the visit.
        event.preventDefault();
        document.exitPointerLock(); setLocked(false);
      }
    };
    document.addEventListener('pointerlockerror', error);
    document.addEventListener('pointerlockchange', changed); document.addEventListener('keydown', escape);
    return () => { document.removeEventListener('pointerlockerror', error); document.removeEventListener('pointerlockchange', changed);
      document.removeEventListener('keydown', escape); if (document.pointerLockElement) document.exitPointerLock(); };
  }, []);
  useEffect(() => { if (ready) onReady?.(); }, [ready, onReady]);
  const acted = useRef(false);
  const activity = useCallback(() => { if (acted.current) return; acted.current = true; onActivity?.(); }, [onActivity]);
  useEffect(() => {
    if (!locked) return;
    const look = (event: MouseEvent) => { if (event.movementX || event.movementY) activity(); };
    const move = (event: KeyboardEvent) => { if (MOVE_KEYS.includes(event.code)) activity(); };
    document.addEventListener('mousemove', look); document.addEventListener('keydown', move);
    return () => { document.removeEventListener('mousemove', look); document.removeEventListener('keydown', move); };
  }, [locked, activity]);
  // Clicking an artwork in the scene opens it only while 조작 is on (aimed with the crosshair); 작품 선택 works either way.
  const holding = () => !!document.pointerLockElement && !!host.current?.contains(document.pointerLockElement);
  // Artwork information needs the cursor, so the mouse view is released while it is open and taken back when it closes.
  const resume = useRef(false), resuming = useRef(false);
  const showArtwork = (artwork: Artwork) => {
    resume.current = !!document.pointerLockElement && !!host.current?.contains(document.pointerLockElement);
    releaseMouse(); onArtwork(artwork);
  };
  useEffect(() => {
    if (paused || !resume.current) return;
    // Closing is a click, so the browser lets the page lock the mouse again right away.
    const frame = requestAnimationFrame(() => { resume.current = false; resuming.current = true; controls.current?.lock(); });
    return () => cancelAnimationFrame(frame);
  }, [paused]);
  return <>
    <div ref={host} className="v3-visitor-canvas" aria-label={preview ? '전시 1인칭 미리보기 화면' : '공개 전시 1인칭 관람 화면'}>
      <RenderBoundary fallback={<p className="notice" role="alert">{preview ? '3D 화면을 불러오지 못했습니다. 미리보기를 닫고 다시 열어 주세요.' : '3D 화면을 불러오지 못했습니다. 퇴장 또는 동의 철회를 이용해 주세요.'}</p>}>
        <Canvas shadows="soft" camera={{ fov: 65, near: .05, far: 200 }} dpr={[1, 1.5]} frameloop={locked && !paused ? 'always' : 'demand'}>
          <color attach="background" args={['#dedbd5']} /><GalleryLighting settings={look} geometry={geometry} />
          <GalleryEnvironment /><GalleryShell geometry={geometry} />
          <mesh rotation={[-Math.PI / 2, 0, 0]} position={[geometry.widthM / 2, -.015, geometry.depthM / 2]} receiveShadow>
            <planeGeometry args={[geometry.widthM, geometry.depthM]} /><GalleryFloorMaterial geometry={geometry} />
          </mesh>
          <ArtworkSpots items={scene.placements.map(placement => ({ id: placement.id, placement }))} geometry={geometry} settings={look} />
          {geometry.walls.map(wall => <WallMesh key={wall.id} wall={wall} geometry={geometry} click={() => {}} hover={() => {}} leave={() => {}} solid />)}
          {scene.placements.map(placement => {
            const art = scene.artworks.find(art => art.id === placement.artworkId); if (!art) return null;
            const t = placementTransform(placement, geometry);
            const fallback = <mesh><boxGeometry args={[placement.widthM, placement.heightM, placement.depthM]} /><meshStandardMaterial color="#b99573" /></mesh>;
            return <group key={placement.id} position={[t.x, t.y, t.z]} rotation={[0, t.yaw, 0]} onClick={event => { event.stopPropagation(); if (!paused && holding()) showArtwork(art); }}>
              <group rotation={[0, 0, t.roll]}><RenderBoundary key={art.assetUrl} fallback={fallback}>
                <Suspense fallback={fallback}>{art.assetUrl ? art.kind === 'video' ? <VideoArtwork url={art.assetUrl} placement={placement} paused={paused} refresh={onRefreshScene} /> : art.kind === 'sculpture' ? <Sculpture url={art.assetUrl} placement={placement} /> : <Painting url={art.assetUrl} placement={placement} /> : fallback}</Suspense>
              </RenderBoundary>{art.kind !== 'sculpture' && art.kind !== 'video' && <Frame placement={placement} />}</group>
            </group>;
          })}
          <PointerLockControls ref={controls} makeDefault selector="#visitor-look" enabled={!paused} onLock={() => { resuming.current = false; setLocked(true); setLockError(''); }} onUnlock={() => setLocked(false)} />
          <Walk scene={scene} paused={paused} position={onPosition} ready={prepared} />
        </Canvas>
      </RenderBoundary>
      {locked && <><div className="v3-crosshair" aria-hidden="true">＋</div><p className="v3-lock-hint" aria-hidden="true"><kbd>Q</kbd> 조작 끄기</p></>}
    </div>
    {!ready && <p role="status">관람 위치와 조작 준비 중…</p>}
    <div className="v3-visitor-controls">
      {/* One switch for the mouse view: the controls lock the mouse on click (selector); when it is on, the same button (from the
          keyboard, since the cursor is held) or Q turns it off. */}
      <button id="visitor-look" type="button" className="button v3-look-toggle" aria-pressed={locked} disabled={paused || !ready}
        onClick={() => { if (document.pointerLockElement && host.current?.contains(document.pointerLockElement)) releaseMouse(); }}>
        <span className="v3-look-dot" aria-hidden="true" />조작 {locked ? '켜짐' : '꺼짐'}</button>
      <label>작품 선택<select aria-label="관람 작품 선택" defaultValue="" disabled={paused} onChange={event => {
        const artwork = scene.artworks.find(art => art.id === event.target.value); if (artwork) showArtwork(artwork); event.target.value = '';
      }}><option value="">작품 정보를 열려면 선택</option>{scene.artworks.filter(art => scene.placements.some(p => p.artworkId === art.id)).map(art => <option key={art.id} value={art.id}>{art.title}</option>)}</select></label>
      {lockError && <p role="alert">{lockError}</p>}{unavailable.length > 0 && <p role="status">일부 작품 파일이 준비되지 않아 임시 윤곽으로 표시합니다.</p>}
    </div>
  </>;
}
