// ADR-0012 (B): presentation only for the public visitor view. No server data, no contract field.
import { useMemo } from 'react';
import { CanvasTexture, Object3D, RepeatWrapping, SRGBColorSpace } from 'three';
import type { Geometry, Placement, PlacementDraft } from '../../lib/api/generated/contract';
import { ceilingHeight, frameBars, MAX_SPOTS, spotFor } from './galleryLayout';
import type { Settings } from '../editor3d/lightingValues';

/** Wood planks drawn once in the browser: no image file to host or license. One tile is 1.6 m × 1.6 m. */
function woodTexture() {
  const size = 512, rows = 10, canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const context = canvas.getContext('2d');
  if (!context) return null;
  let seed = 7;
  const random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };   // fixed seed: same floor every visit
  for (let row = 0; row < rows; row += 1) {
    const top = row * size / rows, height = size / rows, shift = random() * size;
    for (let start = -size; start < size * 2; start += size / 2) {
      const tone = 158 + Math.round(random() * 16);
      context.fillStyle = `rgb(${tone + 18},${tone - 8},${tone - 46})`;
      context.fillRect(start + shift, top, size / 2, height);
      context.fillStyle = 'rgba(70,45,25,.22)'; context.fillRect(start + shift, top, 1, height);
    }
    for (let grain = 0; grain < 14; grain += 1) {
      context.fillStyle = `rgba(80,50,25,${.04 + random() * .07})`;
      context.fillRect(0, top + random() * height, size, 1);
    }
    context.fillStyle = 'rgba(60,38,20,.28)'; context.fillRect(0, top, size, 1);
  }
  const texture = new CanvasTexture(canvas);
  texture.wrapS = texture.wrapT = RepeatWrapping; texture.colorSpace = SRGBColorSpace; texture.anisotropy = 8;
  return texture;
}

export function GalleryFloorAndCeiling({ geometry, fancy }: { geometry: Geometry; fancy: boolean }) {
  const wood = useMemo(() => {
    const texture = fancy ? woodTexture() : null;
    texture?.repeat.set(geometry.widthM / 1.6, geometry.depthM / 1.6);
    return texture;
  }, [fancy, geometry.widthM, geometry.depthM]);
  const center: [number, number] = [geometry.widthM / 2, geometry.depthM / 2];
  return <>
    <mesh rotation={[-Math.PI / 2, 0, 0]} position={[center[0], -.015, center[1]]} receiveShadow>
      <planeGeometry args={[geometry.widthM, geometry.depthM]} />
      {wood ? <meshStandardMaterial map={wood} roughness={.5} metalness={0} /> : <meshStandardMaterial color="#e5d4bb" />}
    </mesh>
    {fancy && <mesh rotation={[Math.PI / 2, 0, 0]} position={[center[0], ceilingHeight(geometry), center[1]]}>
      <planeGeometry args={[geometry.widthM, geometry.depthM]} /><meshStandardMaterial color="#f3f0ea" emissive="#f3f0ea" emissiveIntensity={.22} roughness={1} />
    </mesh>}
  </>;
}

/** Saved layout lighting (unchanged values) plus, in fancy mode, a shadow from the main light.
 *  The editor's light shines from its saved position toward the origin. A directional light only has a
 *  direction, so moving lamp and target together to the room centre keeps the same look while the
 *  shadow map only has to cover the room (sharper shadows for the same texture size). */
export function GalleryLighting({ settings, geometry, fancy }: { settings: Settings; geometry: Geometry; fancy: boolean }) {
  const reach = Math.hypot(geometry.widthM, geometry.depthM) / 2 + 1.5, cx = geometry.widthM / 2, cz = geometry.depthM / 2;
  const aim = useMemo(() => new Object3D(), []);
  if (!fancy) return <><ambientLight intensity={settings.ambient} /><directionalLight color={settings.color} position={[settings.x, settings.y, settings.z]} intensity={settings.intensity} /></>;
  return <>
    <ambientLight intensity={settings.ambient} />
    <primitive object={aim} position={[cx, 0, cz]} />
    <directionalLight color={settings.color} position={[cx + settings.x, settings.y, cz + settings.z]} target={aim} intensity={settings.intensity} castShadow
      shadow-mapSize={[2048, 2048]} shadow-bias={-.0004} shadow-normalBias={.04}
      shadow-camera-left={-reach} shadow-camera-right={reach} shadow-camera-top={reach} shadow-camera-bottom={-reach} shadow-camera-near={.1} shadow-camera-far={120} />
  </>;
}

function Spot({ position, target }: { position: [number, number, number]; target: [number, number, number] }) {
  const aim = useMemo(() => new Object3D(), []);
  return <>
    <primitive object={aim} position={target} />
    <spotLight position={position} target={aim} color="#ffe9cc" intensity={22} distance={9} angle={.5} penumbra={.85} decay={1.5} />
    <mesh position={[position[0], position[1] + .01, position[2]]}><cylinderGeometry args={[.045, .06, .1, 12]} /><meshStandardMaterial color="#26231f" roughness={.7} /></mesh>
  </>;
}

export function ArtworkSpots({ placements, geometry }: { placements: Placement[]; geometry: Geometry }) {
  const spots = useMemo(() => placements.slice(0, MAX_SPOTS).map(placement => ({ id: placement.id, ...spotFor(placement, geometry) })), [placements, geometry]);
  return <>{spots.map(spot => <Spot key={spot.id} position={spot.position} target={spot.target} />)}</>;
}

export function Frame({ placement }: { placement: PlacementDraft }) {
  return <>{frameBars(placement.widthM, placement.heightM, placement.depthM).map((bar, index) => <mesh key={index} position={bar.position} castShadow>
    <boxGeometry args={bar.size} /><meshStandardMaterial color="#2a2420" roughness={.55} /></mesh>)}</>;
}
