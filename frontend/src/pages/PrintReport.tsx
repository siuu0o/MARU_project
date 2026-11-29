import { useQuery } from '@tanstack/react-query';
import { createPortal } from 'react-dom';
import { api } from '../lib/api/client';
import { Dialog, QueryError } from '../components/ui';
import { placementTransform } from '../features/editor2d/coordinates';

export function PrintReport({ layoutId, close }: { layoutId: string; close: () => void }) {
  const report = useQuery({ queryKey: ['print-report', layoutId], staleTime: 0, gcTime: 0, queryFn: async () => {
    const [scene, summary] = await Promise.all([
      api.call('get_api_layouts_id_scene', { params: { id: layoutId } }),
      api.call('get_api_layouts_id_summary_json', { params: { id: layoutId } }),
    ]);
    if (scene.layout.version !== summary.layoutVersion || scene.geometry.geometryVersion !== summary.geometryVersion)
      throw new Error('출력 준비 중 시안이 변경됐습니다. 다시 불러와 주세요.');
    return { scene, summary };
  } });
  const scene = report.data?.scene, geometry = scene?.geometry;
  return createPortal(<Dialog title="설치안 인쇄 / PDF 저장" close={close}>
    {report.isPending && <p role="status">서버 저장값으로 보고서 준비 중…</p>}
    {report.isError && <QueryError error={report.error} retry={() => void report.refetch()} />}
    {scene && geometry && <>
      <div className="v3-report-actions"><p>인쇄 창에서 ‘PDF로 저장’을 선택하세요. 선택 시안의 현재 저장값이며 시뮬레이션 보고서가 아닙니다.</p><button className="button" onClick={() => window.print()}>인쇄 / PDF로 저장</button></div>
      <article className="v3-print-report">
        <h1>{scene.exhibition.title}</h1><h2>{scene.layout.name} · 설치안</h2>
        <p>공간 {geometry.widthM} × {geometry.depthM} m · 공간 버전 {geometry.geometryVersion} · 시안 버전 {scene.layout.version}</p>
        <p>서버 출력 시각: {report.data!.summary.exportedAt}</p>
        <svg role="img" aria-label="설치안 미터 평면도" viewBox={`-0.5 -0.5 ${geometry.widthM + 1} ${geometry.depthM + 1}`}>
          <rect width={geometry.widthM} height={geometry.depthM} fill="#faf7f0" stroke="#666" strokeWidth={.03} />
          {geometry.walls.map(wall => <line key={wall.id} x1={wall.p1.xM} y1={wall.p1.zM} x2={wall.p2.xM} y2={wall.p2.zM} stroke="#74624f" strokeWidth={wall.thicknessM} />)}
          {geometry.doors.map(door => {
            const wall = geometry.walls.find(wall => wall.id === door.wallId)!;
            const length = Math.hypot(wall.p2.xM - wall.p1.xM, wall.p2.zM - wall.p1.zM), x = (wall.p2.xM - wall.p1.xM) / length, z = (wall.p2.zM - wall.p1.zM) / length;
            return <line key={door.id} x1={wall.p1.xM + door.offsetM * x} y1={wall.p1.zM + door.offsetM * z} x2={wall.p1.xM + (door.offsetM + door.widthM) * x} y2={wall.p1.zM + (door.offsetM + door.widthM) * z} stroke="#78b4a3" strokeWidth={wall.thicknessM + .03} />;
          })}
          {scene.placements.map((placement, index) => {
            const point = placementTransform(placement, geometry), wall = placement.mode === 'wall' ? geometry.walls.find(wall => wall.id === placement.wallId) : undefined;
            const angle = wall ? Math.atan2(wall.p2.zM - wall.p1.zM, wall.p2.xM - wall.p1.xM) * 180 / Math.PI : -placement.rotationDeg;
            const depth = placement.mode === 'wall' ? .15 : placement.depthM;
            const projectedWidth = placement.mode === 'wall' ? Math.abs(Math.cos(placement.rotationDeg * Math.PI / 180)) * placement.widthM + Math.abs(Math.sin(placement.rotationDeg * Math.PI / 180)) * placement.heightM : placement.widthM;
            return <g key={placement.id}><rect x={point.x - projectedWidth / 2} y={point.z - depth / 2} width={projectedWidth} height={depth} transform={`rotate(${angle} ${point.x} ${point.z})`} fill="#c69c70" stroke="#513e2b" strokeWidth={.025} /><text x={point.x} y={point.z + .45} textAnchor="middle" fontSize=".3">{index + 1}</text></g>;
          })}
        </svg><p>좌상단 원점 · x 오른쪽 / z 아래쪽 · 좌표·크기 단위 m · 회전 단위 °</p>
        <table><thead><tr><th>번호 / 작품</th><th>설치 위치</th><th>크기 W×H×D</th><th>회전 / 버전</th></tr></thead><tbody>{scene.placements.map((placement, index) => <tr key={placement.id}>
          <td>{index + 1}. {scene.artworks.find(art => art.id === placement.artworkId)?.title ?? placement.artworkId}</td>
          <td>{placement.mode === 'floor' ? `바닥 x=${placement.xM}, z=${placement.zM}` : `벽 ${geometry.walls.findIndex(wall => wall.id === placement.wallId) + 1}, offset=${placement.offsetM}, 중심 높이=${placement.centerYM}, 면=${placement.side}`}</td>
          <td>{placement.widthM} × {placement.heightM} × {placement.depthM}</td><td>{placement.rotationDeg}° / v{placement.version}</td>
        </tr>)}</tbody></table>
        {!scene.placements.length && <p>저장된 작품 배치가 없습니다.</p>}<p>선택 시안: {layoutId} · 출력으로 공개 확정 시안은 변경되지 않습니다.</p>
      </article>
    </>}
  </Dialog>, document.body);
}
