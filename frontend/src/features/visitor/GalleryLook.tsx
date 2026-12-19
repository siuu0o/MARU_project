// ADR-0012 (B): the gallery look of the public visitor view, also shown in the 3D editor so lighting edits can be judged.
// Presentation only; the one saved value is the artwork spot colour and brightness (ADR-0013).
import { useMemo } from 'react';
import { Environment, Lightformer, MeshReflectorMaterial } from '@react-three/drei';
import { CanvasTexture, Object3D, RepeatWrapping, SRGBColorSpace } from 'three';
import type { Geometry, PlacementDraft } from '../../lib/api/generated/contract';
import { wallFrame } from '../editor2d/coordinates';
import type { Settings } from '../editor3d/lightingValues';
import { ceilingHeight, ceilingStrips, frameBars, MAX_SPOTS, spotFor } from './galleryLayout';

const WALL_WHITE = '#f1efeb';
/** Flat ambient light hides every form; in gallery mode most of it is replaced by soft light from above. */
const AMBIENT_SHARE = .3;
/** Light power of one artwork spot when the saved multiplier is 1 (ADR-0013). */
const SPOT_POWER = 70;

function canvasTexture(size: number, draw: (context: CanvasRenderingContext2D, random: () => number) => void) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const context = canvas.getContext('2d');
  if (!context) return null;
  let seed = 11;
  draw(context, () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; });   // fixed seed: same look every visit
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

/** Polished concrete drawn once in the browser: no image file to host or license. One tile is 6 m. */
function concreteTexture() {
  return canvasTexture(1024, (context, random) => {
    context.fillStyle = '#c9c6c0'; context.fillRect(0, 0, 1024, 1024);
    for (let blot = 0; blot < 260; blot += 1) {   // large soft clouds, drawn wrapped so tiles do not show seams
      const x = random() * 1024, y = random() * 1024, radius = 40 + random() * 170, light = random() > .5;
      for (const dx of [-1024, 0, 1024]) for (const dy of [-1024, 0, 1024]) {
        const gradient = context.createRadialGradient(x + dx, y + dy, 0, x + dx, y + dy, radius);
        gradient.addColorStop(0, light ? 'rgba(255,255,255,.028)' : 'rgba(70,66,60,.028)'); gradient.addColorStop(1, 'rgba(0,0,0,0)');
        context.fillStyle = gradient; context.fillRect(x + dx - radius, y + dy - radius, radius * 2, radius * 2);
      }
    }
    for (let speck = 0; speck < 9000; speck += 1) {
      context.fillStyle = random() > .5 ? 'rgba(255,255,255,.05)' : 'rgba(40,38,34,.05)';
      context.fillRect(random() * 1024, random() * 1024, 1.5, 1.5);
    }
  });
}

/** Dark-to-clear strip: the soft darkening where a wall meets the floor. */
function edgeShadeTexture() {
  return canvasTexture(64, context => {
    const gradient = context.createLinearGradient(0, 0, 0, 64);
    gradient.addColorStop(0, 'rgba(20,18,15,.2)'); gradient.addColorStop(.4, 'rgba(20,18,15,.06)'); gradient.addColorStop(1, 'rgba(20,18,15,0)');
    context.fillStyle = gradient; context.fillRect(0, 0, 64, 64);
  });
}

/** Blurred dark rectangle: the shadow a framed picture throws on the wall behind it. */
function dropShadowTexture() {
  return canvasTexture(128, context => {
    context.shadowColor = 'rgba(0,0,0,.6)'; context.shadowBlur = 16; context.fillStyle = 'rgba(0,0,0,.5)';
    context.fillRect(24, 24, 80, 80);
  });
}

/** Soft light from the ceiling and a little bounce from the floor, rendered once into an environment map. */
export function GalleryEnvironment() {
  return <Environment resolution={128} frames={1} environmentIntensity={.55}>
    <color attach="background" args={['#8b8983']} />
    <Lightformer form="rect" intensity={3.2} color="#fff8ee" position={[0, 6, 0]} rotation={[Math.PI / 2, 0, 0]} scale={[14, 14, 1]} />
    <Lightformer form="rect" intensity={.9} color="#d8d2c8" position={[0, -6, 0]} rotation={[-Math.PI / 2, 0, 0]} scale={[14, 14, 1]} />
  </Environment>;
}

/** Polished concrete. Put it inside the floor mesh (the editor keeps its own mesh for clicks).
 *  reflect: mirror the room faintly — for a visitor at eye level; from the editor's bird's-eye view a mirror only adds clutter. */
export function GalleryFloorMaterial({ geometry, reflect = true }: { geometry: Geometry; reflect?: boolean }) {
  const concrete = useMemo(() => {
    const texture = concreteTexture();
    if (texture) { texture.wrapS = texture.wrapT = RepeatWrapping; texture.repeat.set(geometry.widthM / 6, geometry.depthM / 6); texture.anisotropy = 8; }
    return texture;
  }, [geometry.widthM, geometry.depthM]);
  if (!reflect) return <meshStandardMaterial map={concrete} color="#d6d3cd" roughness={.7} metalness={0} />;
  return <MeshReflectorMaterial map={concrete} color="#d6d3cd" roughness={.62} metalness={0} resolution={1024} blur={[420, 140]} mixBlur={1.1} mixStrength={.75} mirror={.45}
    depthScale={1} minDepthThreshold={.5} maxDepthThreshold={1.3} />;
}

/** What only a visitor standing inside sees: ceiling with linear lights, boundary walls up to it, shade where walls meet the floor. */
export function GalleryShell({ geometry }: { geometry: Geometry }) {
  const height = ceilingHeight(geometry), cx = geometry.widthM / 2, cz = geometry.depthM / 2;
  const edgeShade = useMemo(() => edgeShadeTexture(), []);
  const strips = useMemo(() => ceilingStrips(geometry), [geometry]);
  return <>
    <mesh rotation={[Math.PI / 2, 0, 0]} position={[cx, height, cz]}>
      <planeGeometry args={[geometry.widthM, geometry.depthM]} /><meshStandardMaterial color="#f4f2ee" emissive="#f4f2ee" emissiveIntensity={.3} roughness={1} />
    </mesh>
    {strips.map((strip, index) => <mesh key={index} position={[strip.x, height - .02, strip.z]}>
      <boxGeometry args={[strip.lengthM, .03, .14]} /><meshBasicMaterial color="#fffdf6" toneMapped={false} /></mesh>)}
    {geometry.walls.map(wall => {
      const f = wallFrame(wall), mx = (wall.p1.xM + wall.p2.xM) / 2, mz = (wall.p1.zM + wall.p2.zM) / 2, yaw = Math.atan2(-f.tz, f.tx);
      return <group key={wall.id}>
        {/* The stored wall height is kept for placements; the public room only shows boundary walls up to its higher ceiling. */}
        {wall.isBoundary && height > wall.heightM && <mesh position={[mx, (height + wall.heightM) / 2, mz]} rotation={[0, yaw, 0]} receiveShadow>
          <boxGeometry args={[f.length + wall.thicknessM, height - wall.heightM, wall.thicknessM]} /><meshStandardMaterial color={WALL_WHITE} roughness={.95} /></mesh>}
        {[1, -1].map(side => <mesh key={side} position={[mx + f.nx * side * (wall.thicknessM / 2 + .25), .004, mz + f.nz * side * (wall.thicknessM / 2 + .25)]}
          rotation={[-Math.PI / 2, 0, yaw + (side === 1 ? Math.PI : 0)]} raycast={() => {}}>
          <planeGeometry args={[f.length, .5]} /><meshBasicMaterial map={edgeShade} transparent depthWrite={false} /></mesh>)}
      </group>;
    })}
  </>;
}

/** Saved layout lighting with a shadow from the main light.
 *  The saved light shines from its position toward the origin. A directional light only has a
 *  direction, so moving lamp and target together to the room centre keeps the same look while the
 *  shadow map only has to cover the room (sharper shadows for the same texture size). */
export function GalleryLighting({ settings, geometry }: { settings: Settings; geometry: Geometry }) {
  const reach = Math.hypot(geometry.widthM, geometry.depthM) / 2 + 1.5, cx = geometry.widthM / 2, cz = geometry.depthM / 2;
  const aim = useMemo(() => new Object3D(), []);
  return <>
    <ambientLight intensity={settings.ambient * AMBIENT_SHARE} />
    <primitive object={aim} position={[cx, 0, cz]} />
    <directionalLight color={settings.color} position={[cx + settings.x, settings.y, cz + settings.z]} target={aim} intensity={settings.intensity} castShadow
      shadow-mapSize={[2048, 2048]} shadow-bias={-.0004} shadow-normalBias={.04} shadow-radius={6}
      shadow-camera-left={-reach} shadow-camera-right={reach} shadow-camera-top={reach} shadow-camera-bottom={-reach} shadow-camera-near={.1} shadow-camera-far={120} />
  </>;
}

function Spot({ position, target, railYaw, fixture, color, intensity }: { position: [number, number, number]; target: [number, number, number]; railYaw: number; fixture: boolean; color: string; intensity: number }) {
  const aim = useMemo(() => new Object3D(), []);
  return <>
    <primitive object={aim} position={target} />
    <spotLight position={position} target={aim} color={color} intensity={SPOT_POWER * intensity} distance={12} angle={.34} penumbra={.9} decay={1.6} />
    {fixture && <>
      <mesh position={[position[0], position[1] + .045, position[2]]} rotation={[0, railYaw, 0]}><boxGeometry args={[1.6, .03, .04]} /><meshStandardMaterial color="#1d1b19" roughness={.6} /></mesh>
      <mesh position={[position[0], position[1] - .05, position[2]]}><cylinderGeometry args={[.04, .05, .14, 14]} /><meshStandardMaterial color="#1d1b19" roughness={.6} /></mesh>
    </>}
  </>;
}

/** fixtures=false (editor): only the light, no lamp or track floating above the open room. */
export function ArtworkSpots({ items, geometry, settings, fixtures = true }: { items: Array<{ id: string; placement: PlacementDraft }>; geometry: Geometry; settings: Settings; fixtures?: boolean }) {
  const spots = items.slice(0, MAX_SPOTS).map(item => {
    try { return { id: item.id, ...spotFor(item.placement, geometry) }; } catch { return null; }   // a draft may point at a wall that was just removed
  });
  return <>{spots.map(spot => spot && <Spot key={spot.id} position={spot.position} target={spot.target} railYaw={spot.railYaw} fixture={fixtures} color={settings.spotColor} intensity={settings.spot} />)}</>;
}

export function Frame({ placement }: { placement: PlacementDraft }) {
  const shadow = useMemo(() => dropShadowTexture(), []);
  return <>
    {frameBars(placement.widthM, placement.heightM, placement.depthM).map((bar, index) => <mesh key={index} position={bar.position} castShadow>
      <boxGeometry args={bar.size} /><meshStandardMaterial color="#1f1c19" roughness={.45} /></mesh>)}
    {/* The wall surface is 12 mm behind the placement centre (see placementTransform); the shadow lies just in front of it. */}
    {placement.mode === 'wall' && <mesh position={[0, -.035, -.0105]} raycast={() => {}}>
      <planeGeometry args={[placement.widthM * 1.6, placement.heightM * 1.6]} /><meshBasicMaterial map={shadow} transparent depthWrite={false} /></mesh>}
  </>;
}
