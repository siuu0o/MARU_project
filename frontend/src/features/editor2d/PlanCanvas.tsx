import { useEffect, useRef, useState } from 'react';
import { Group, Layer, Line, Rect, Stage, Text } from 'react-konva';
import type Konva from 'konva';
import type { Artwork, PlacementDraft, PointXZ, Scene } from '../../lib/api/generated/contract';
import { placementTransform, snapWallPlacement, wallFrame } from './coordinates';

export type EditorViewProps = {
  scene: Scene; selected: string; draft: PlacementDraft | null; previews: Record<string, PlacementDraft>;
  select: (artwork: Artwork) => void;
  place: (point: PointXZ, wallId?: string, centerYM?: number, side?: -1 | 1) => void;
};

export function PlanCanvas({ scene, selected, draft, previews, select, place, change }: EditorViewProps & { change: (draft: PlacementDraft) => void }) {
  const host = useRef<HTMLDivElement>(null), stageBox = useRef<HTMLDivElement>(null), group = useRef<Konva.Group>(null);
  const grabOffset = useRef({ x: 0, z: 0 });
  const [width, setWidth] = useState(600), [zoom, setZoom] = useState(1), [pan, setPan] = useState(false);
  const [height, setHeight] = useState(560);
  // The plan fills the space its block gives it (the editor fits the window), down to a usable minimum.
  useEffect(() => {
    const observer = new ResizeObserver(entries => { const box = entries[0].contentRect; setWidth(Math.max(200, box.width)); setHeight(Math.max(240, Math.round(box.height))); });
    observer.observe(stageBox.current!); return () => observer.disconnect();
  }, []);
  const { geometry } = scene, ppm = Math.min((width - 64) / geometry.widthM, (height - 64) / geometry.depthM);
  const origin = { x: (width - geometry.widthM * ppm) / 2, y: (height - geometry.depthM * ppm) / 2 };
  const hit = () => { const p = group.current?.getRelativePointerPosition(); return p ? { xM: Math.round(p.x * 100) / 100, zM: Math.round(p.y * 100) / 100 } : null; };
  const items = new Map<string, PlacementDraft>(scene.placements.map(p => [p.artworkId, p]));
  for (const [id, preview] of Object.entries(previews)) items.set(id, preview);
  if (selected && draft && Object.values(draft).every(v => typeof v !== 'number' || Number.isFinite(v))) items.set(selected, draft);
  return <div ref={host} className="v3-plan"><div className="v3-actions v3-section"><button className="button light" onClick={() => setZoom(z => Math.min(3, z + .25))} aria-label="확대">＋</button><button className="button light" onClick={() => setZoom(z => Math.max(.5, z - .25))} aria-label="축소">−</button><button className="button light" aria-pressed={pan} onClick={() => setPan(!pan)}>화면 이동 {pan ? '켜짐' : '꺼짐'}</button><span className="hint">좌표 단위 m · 1cm 단위 이동 · 벽 작품은 가까운 벽으로 드래그</span></div>
    <div ref={stageBox} className="v3-plan-stage"><Stage width={width} height={height} draggable={pan} scaleX={zoom} scaleY={zoom}>
      <Layer><Group ref={group} x={origin.x} y={origin.y} scaleX={ppm} scaleY={ppm}>
        <Rect width={geometry.widthM} height={geometry.depthM} fill="#fbf7ef" onClick={() => { const p = hit(); if (p) place(p); }} />
        {Array.from({ length: Math.floor(geometry.widthM) + 1 }, (_, x) => <Line key={`x${x}`} points={[x, 0, x, geometry.depthM]} stroke="#e5ddd1" strokeWidth={.008} listening={false} />)}
        {Array.from({ length: Math.floor(geometry.depthM) + 1 }, (_, z) => <Line key={`z${z}`} points={[0, z, geometry.widthM, z]} stroke="#e5ddd1" strokeWidth={.008} listening={false} />)}
        {geometry.walls.map(w => <Line key={w.id} points={[w.p1.xM, w.p1.zM, w.p2.xM, w.p2.zM]} stroke="#796657" strokeWidth={w.thicknessM} hitStrokeWidth={.45} onClick={() => { const p = hit(); if (p) place(p, w.id); }} />)}
        {geometry.doors.map(d => { const w = geometry.walls.find(w => w.id === d.wallId)!; const f = wallFrame(w); return <Line key={d.id} points={[w.p1.xM + d.offsetM * f.tx, w.p1.zM + d.offsetM * f.tz, w.p1.xM + (d.offsetM + d.widthM) * f.tx, w.p1.zM + (d.offsetM + d.widthM) * f.tz]} stroke="#6caea4" strokeWidth={w.thicknessM + .03} listening={false} />; })}
        {[...items].map(([id, p]) => {
          const art = scene.artworks.find(a => a.id === id); if (!art) return null;
          const t = placementTransform(p, geometry), active = id === selected && !!draft;
          const w = p.mode === 'wall' ? geometry.walls.find(w => w.id === p.wallId)! : null;
          const angle = w ? Math.atan2(w.p2.zM - w.p1.zM, w.p2.xM - w.p1.xM) * 180 / Math.PI : -p.rotationDeg;
          const markerWidth = p.mode === 'wall' ? Math.abs(Math.cos(p.rotationDeg * Math.PI / 180)) * p.widthM + Math.abs(Math.sin(p.rotationDeg * Math.PI / 180)) * p.heightM : p.widthM;
          const grab = () => {
            const pointer = group.current?.getRelativePointerPosition();
            grabOffset.current = pointer ? { x: pointer.x - t.x, z: pointer.y - t.z } : { x: 0, z: 0 };
          };
          const drag = (event: Konva.KonvaEventObject<DragEvent>) => {
            if (!draft) return;
            const node = event.target, pointer = group.current?.getRelativePointerPosition();
            if (!pointer) return;
            // The marker snaps on every frame; use the unsnapped pointer so it can leave its old wall.
            const point = { xM: Math.round((pointer.x - grabOffset.current.x) * 100) / 100, zM: Math.round((pointer.y - grabOffset.current.z) * 100) / 100 };
            if (p.mode === 'floor') { change({ ...p, ...point }); return; }
            const next = snapWallPlacement(p, point, geometry);
            const snapped = placementTransform(next, geometry);
            node.position({ x: snapped.x, y: snapped.z });
            if (next.wallId !== p.wallId || next.offsetM !== p.offsetM || next.side !== p.side) change(next);
          };
          return <Group key={id} x={t.x} y={t.z} draggable={active && !pan} onClick={event => { event.cancelBubble = true; if (!active) select(art); }} onMouseDown={grab} onTouchStart={grab} onDragMove={drag} onDragEnd={drag}>
            <Group rotation={angle}><Rect x={-markerWidth / 2} y={p.mode === 'wall' ? -.08 : -p.depthM / 2} width={markerWidth} height={p.mode === 'wall' ? .16 : p.depthM} fill={active ? '#d5aa79' : previews[id] ? '#8dbcc9' : '#c89d7c'} stroke={active ? '#71472f' : '#9e8574'} strokeWidth={.025} opacity={previews[id] ? .6 : 1} /></Group>
            <Text text={art.title} x={-.7} y={.2} width={1.5} fontSize={.19} fill="#514032" listening={false} />
          </Group>;
        })}
      </Group></Layer>
    </Stage></div>
  </div>;
}
