import type { Geometry, PlacementDraft, PointXZ, Wall } from '../../lib/api/generated/contract';

export function wallFrame(wall: Wall) {
  const dx = wall.p2.xM - wall.p1.xM, dz = wall.p2.zM - wall.p1.zM;
  const length = Math.hypot(dx, dz);
  if (length < 0.5 || (dx !== 0 && dz !== 0)) throw new Error('벽은 길이 0.5m 이상의 수평·수직선이어야 합니다.');
  return { length, tx: dx / length, tz: dz / length, nx: -dz / length, nz: dx / length };
}

export function wallHit(wall: Wall, point: PointXZ, yM = 1.55) {
  const f = wallFrame(wall);
  return { offsetM: (point.xM - wall.p1.xM) * f.tx + (point.zM - wall.p1.zM) * f.tz, centerYM: yM };
}

/** Project a dragged wall artwork onto the nearest finite wall segment. */
export function snapWallPlacement(placement: Extract<PlacementDraft, { mode: 'wall' }>, point: PointXZ, geometry: Geometry) {
  let nearest = placement, distance = Infinity;
  // Keep the current wall/side on an equal-distance corner or crossing.
  const walls = [...geometry.walls].sort((a, b) => Number(b.id === placement.wallId) - Number(a.id === placement.wallId));
  for (const wall of walls) {
    const frame = wallFrame(wall);
    const projected = Math.max(0, Math.min(frame.length, wallHit(wall, point).offsetM));
    const nextDistance = Math.hypot(point.xM - wall.p1.xM - projected * frame.tx, point.zM - wall.p1.zM - projected * frame.tz);
    if (nextDistance >= distance - 1e-9) continue;
    distance = nextDistance;
    nearest = { ...placement, wallId: wall.id, offsetM: Math.round(projected * 100) / 100,
      side: wall.id === placement.wallId ? placement.side : wall.frontSign };
  }
  // Boundary/doorway validation remains visible in the inspector and on the server.
  return nearest;
}

export function placementTransform(placement: PlacementDraft, geometry: Geometry) {
  if (placement.mode === 'floor') return { x: placement.xM, y: placement.heightM / 2, z: placement.zM, yaw: placement.rotationDeg * Math.PI / 180, roll: 0 };
  const wall = geometry.walls.find(w => w.id === placement.wallId);
  if (!wall) throw new Error('배치가 참조하는 벽이 없습니다.');
  const f = wallFrame(wall), side = placement.side, gap = wall.thicknessM / 2 + 0.012;
  return {
    x: wall.p1.xM + placement.offsetM * f.tx + gap * side * f.nx,
    y: placement.centerYM,
    z: wall.p1.zM + placement.offsetM * f.tz + gap * side * f.nz,
    yaw: Math.atan2(side * f.nx, side * f.nz), roll: placement.rotationDeg * Math.PI / 180,
  };
}

export function canvasToMeters(px: number, py: number, pixelsPerMeter: number, origin = { x: 0, y: 0 }): PointXZ {
  return { xM: (px - origin.x) / pixelsPerMeter, zM: (py - origin.y) / pixelsPerMeter };
}

export function validatePlacement(p: PlacementDraft, geometry: Geometry): string | undefined {
  if (Object.values(p).some(v => typeof v === 'number' && !Number.isFinite(v))) return '유한한 숫자를 입력하세요.';
  if (p.widthM < .05 || p.widthM > 15 || p.heightM < .05 || p.heightM > 8 || p.depthM < .01 || p.depthM > 8 || Math.abs(p.rotationDeg) > 360) return '작품 크기 또는 회전 범위를 확인하세요.';
  const r = p.rotationDeg * Math.PI / 180;
  if (p.mode === 'floor') {
    const halfX = (Math.abs(Math.cos(r)) * p.widthM + Math.abs(Math.sin(r)) * p.depthM) / 2;
    const halfZ = (Math.abs(Math.sin(r)) * p.widthM + Math.abs(Math.cos(r)) * p.depthM) / 2;
    if (p.xM < halfX || p.zM < halfZ || p.xM + halfX > geometry.widthM || p.zM + halfZ > geometry.depthM) return '조각이 전시장 경계를 벗어납니다.';
  } else {
    const wall = geometry.walls.find(w => w.id === p.wallId);
    if (!wall) return '벽을 선택하세요.';
    const halfW = (Math.abs(Math.cos(r)) * p.widthM + Math.abs(Math.sin(r)) * p.heightM) / 2;
    const halfH = (Math.abs(Math.sin(r)) * p.widthM + Math.abs(Math.cos(r)) * p.heightM) / 2;
    if (p.offsetM < halfW || p.offsetM + halfW > wallFrame(wall).length || p.centerYM < halfH || p.centerYM + halfH > wall.heightM) return '작품이 벽 경계를 벗어납니다.';
    if (geometry.doors.some(d => d.wallId === wall.id && p.offsetM + halfW > d.offsetM && p.offsetM - halfW < d.offsetM + d.widthM && p.centerYM - halfH < d.heightM)) return '작품이 출입구와 겹칩니다.';
  }
  return undefined; // Remaining wall/artwork collision and all-layout reference checks belong to the server.
}
