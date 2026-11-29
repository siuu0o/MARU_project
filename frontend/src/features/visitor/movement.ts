import type { Geometry, PointXZ, Scene } from '../../lib/api/generated/contract';
import { wallFrame } from '../editor2d/coordinates';

export const PLAYER_RADIUS = .25;
export const EYE_HEIGHT = 1.65;
export const WALK_SPEED = 1.2;
export const RUN_SPEED = 2.4;
export type Posture = { offset: number; velocity: number };
export function advancePosture(state: Posture, elapsed: number, jump: boolean, crouch: boolean) {
  const dt = Math.min(.05, Math.max(0, elapsed));
  let velocity = jump && state.offset === 0 && !crouch ? 2.2 : state.velocity;
  let offset = state.offset;
  if (offset > 0 || velocity > 0) { offset = Math.max(0, offset + velocity * dt - 4.9 * dt * dt); velocity -= 9.8 * dt; }
  if (offset === 0) velocity = 0;
  return { offset, velocity, eyeHeight: (crouch && offset === 0 ? 1.1 : EYE_HEIGHT) + offset };
}
type Box = { x: number; z: number; halfX: number; halfZ: number; angle: number };
export function colliders(scene: Scene): Box[] {
  const boxes: Box[] = [];
  for (const wall of scene.geometry.walls) {
    const f = wallFrame(wall);
    const doors = scene.geometry.doors.filter(door => door.wallId === wall.id && door.heightM >= 1.8).sort((a, b) => a.offsetM - b.offsetM);
    let start = 0;
    const add = (end: number) => { if (end > start) boxes.push({ x: wall.p1.xM + (start + end) / 2 * f.tx, z: wall.p1.zM + (start + end) / 2 * f.tz,
      halfX: (end - start) / 2, halfZ: wall.thicknessM / 2, angle: Math.atan2(f.tz, f.tx) }); };
    for (const door of doors) { add(door.offsetM); start = door.offsetM + door.widthM; }
    add(f.length);
  }
  for (const placement of scene.placements) if (placement.mode === 'floor') boxes.push({ x: placement.xM, z: placement.zM,
    halfX: placement.widthM / 2, halfZ: placement.depthM / 2, angle: -placement.rotationDeg * Math.PI / 180 });
  return boxes;
}
export function canStand(point: PointXZ, geometry: Geometry, boxes: Box[]) {
  if (point.xM < PLAYER_RADIUS || point.zM < PLAYER_RADIUS || point.xM > geometry.widthM - PLAYER_RADIUS || point.zM > geometry.depthM - PLAYER_RADIUS) return false;
  return boxes.every(box => {
    const dx = point.xM - box.x, dz = point.zM - box.z, c = Math.cos(box.angle), s = Math.sin(box.angle);
    const x = dx * c + dz * s, z = -dx * s + dz * c;
    return Math.hypot(Math.max(0, Math.abs(x) - box.halfX), Math.max(0, Math.abs(z) - box.halfZ)) >= PLAYER_RADIUS;
  });
}
export function slide(point: PointXZ, delta: PointXZ, geometry: Geometry, boxes: Box[]) {
  const next = { ...point };
  if (canStand({ ...next, xM: next.xM + delta.xM }, geometry, boxes)) next.xM += delta.xM;
  if (canStand({ ...next, zM: next.zM + delta.zM }, geometry, boxes)) next.zM += delta.zM;
  return next;
}
export function spawn(scene: Scene): PointXZ {
  const boxes = colliders(scene), geometry = scene.geometry;
  for (const door of geometry.doors.filter(door => door.role !== 'exit')) {
    const wall = geometry.walls.find(wall => wall.id === door.wallId);
    if (!wall) continue;
    const f = wallFrame(wall);
    for (const sign of [1, -1]) {
      const point = { xM: wall.p1.xM + (door.offsetM + door.widthM / 2) * f.tx + sign * f.nx * (wall.thicknessM / 2 + .4),
        zM: wall.p1.zM + (door.offsetM + door.widthM / 2) * f.tz + sign * f.nz * (wall.thicknessM / 2 + .4) };
      if (canStand(point, geometry, boxes)) return point;
    }
  }
  for (let zM = .5; zM < geometry.depthM; zM += .5) for (let xM = .5; xM < geometry.widthM; xM += .5)
    if (canStand({ xM, zM }, geometry, boxes)) return { xM, zM };
  throw new Error('관람을 시작할 빈 공간이 없습니다. 전시 관리자에게 문의해 주세요.');
}
