import { useEffect, useMemo, useState } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import { Line, OrbitControls } from '@react-three/drei';
import type { Heatmap } from './artifacts';

function Clock({ playing, frames, update }: { playing: boolean; frames: number; update: (next: (old: number) => number) => void }) {
  useFrame((_, delta) => { if (playing) update(old => Math.min(1, old + Math.min(delta, .1) * 2 / frames)); });
  return null;
}
export default function PathReplay({ grid, paths }: { grid: Heatmap; paths: number[][][] }) {
  const [playing, setPlaying] = useState(false), [progress, setProgress] = useState(0);
  const width = grid.cols * grid.cellSizeM, depth = grid.rows * grid.cellSizeM;
  const frames = Math.max(1, ...paths.map(path => path.length - 1));
  const lines = useMemo(() => paths.filter(path => path.length > 0).map((path, index) => ({ path,
    color: ['#185b91', '#245f37', '#7036a3'][index % 3],
    points: path.map(([row, col]) => [(col + .5) * grid.cellSizeM, .015, (row + .5) * grid.cellSizeM] as [number, number, number]),
  })), [paths, grid.cellSizeM]);
  useEffect(() => { if (progress >= 1) setPlaying(false); }, [progress]);
  return <section className="v3-path-replay"><h4>3D 표본 경로 재생</h4><p className="hint">첫 반복의 최대 3명 이동 경로입니다. 전체 군중·도착/체류 시간은 재현하지 않습니다. 벽·작품을 제외한 격자 좌표를 초당 2칸씩 재생합니다.</p>
    {paths.length ? <><div className="v3-replay-canvas"><Canvas dpr={[1, 1.5]} frameloop={playing ? 'always' : 'demand'} camera={{ position: [width * 1.2, Math.max(width, depth), depth * 1.5], fov: 45 }}>
      <ambientLight intensity={2} /><directionalLight position={[4, 10, 3]} intensity={2} />
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[width / 2, -.02, depth / 2]}><planeGeometry args={[width, depth]} /><meshStandardMaterial color="#eee1cb" /></mesh>
      {lines.map(({ path, points, color }, index) => {
        const position = progress * (path.length - 1), step = Math.floor(position), fraction = position - step;
        const from = path[step], to = path[Math.min(path.length - 1, step + 1)];
        const x = (from[1] + (to[1] - from[1]) * fraction + .5) * grid.cellSizeM, z = (from[0] + (to[0] - from[0]) * fraction + .5) * grid.cellSizeM;
        return <group key={index}>{path.length > 1 && <Line points={points} color={color} lineWidth={2} />}<mesh position={[x, .3, z]}><capsuleGeometry args={[.12, .35, 4, 8]} /><meshStandardMaterial color={color} /></mesh></group>;
      })}
      <Clock playing={playing} frames={frames} update={setProgress} /><OrbitControls target={[width / 2, 0, depth / 2]} />
    </Canvas></div><div className="v3-actions"><button className="button secondary" aria-pressed={playing} onClick={() => { if (progress >= 1) setProgress(0); setPlaying(value => !value); }}>{playing ? '경로 일시정지' : '경로 재생'}</button><label>경로 진행률<input type="range" min="0" max="100" step="1" value={Math.round(progress * 100)} onChange={event => { setPlaying(false); setProgress(Number(event.target.value) / 100); }} /></label><output>{Math.round(progress * 100)}%</output></div></> : <p>이 실행에 표시할 표본 경로가 없습니다.</p>}
  </section>;
}
