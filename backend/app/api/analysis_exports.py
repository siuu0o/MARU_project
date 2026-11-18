import csv
import io
from datetime import datetime, timezone
from typing import Annotated

from fastapi import APIRouter, Depends, Path as ApiPath, Query, Response
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.geometry_layout import fail, get_layout_for_user, placement_dto
from app.database import get_db
from app.models import Artwork, Exhibition, Layout, Placement, SimulationResult, SimulationRun, VisitEvent, VisitSession
from app.security import current_user
from app.models import User

router = APIRouter(tags=["Analysis", "Export"])


@router.get("/api/exhibitions/{id}/observations/compare")
def compare_observations(exhibition_id: Annotated[str, ApiPath(alias="id", min_length=1)],
                        layout_id: Annotated[str, Query(alias="layoutId")],
                        run_id: Annotated[str, Query(alias="runId")],
                        user: User = Depends(current_user), db: Session = Depends(get_db)):
    exhibition = db.get(Exhibition, exhibition_id)
    if not exhibition:
        fail(404, "NOT_FOUND", "전시를 찾을 수 없습니다.")
    from app.api.geometry_layout import view_access
    view_access(db, exhibition, user)
    layout = db.get(Layout, layout_id)
    run = db.get(SimulationRun, run_id)
    if not layout or layout.exhibition_id != exhibition.id or not run or run.exhibition_id != exhibition.id:
        fail(404, "NOT_FOUND", "전시, 시안 또는 시뮬레이션을 찾을 수 없습니다.")
    if run.status != "completed":
        fail(409, "RESULTS_NOT_READY", "비교할 시뮬레이션이 완료되지 않았습니다.")
    simulation = db.scalar(select(SimulationResult).where(SimulationResult.run_id == run.id,
                                    SimulationResult.layout_id == layout.id))
    if not simulation:
        fail(404, "NOT_FOUND", "선택한 시안의 시뮬레이션 결과가 없습니다.")
    visits = db.scalars(select(VisitSession).where(VisitSession.exhibition_id == exhibition.id,
                              VisitSession.layout_id == layout.id)).all()
    session_ids = [visit.id for visit in visits]
    events = db.scalars(select(VisitEvent).where(VisitEvent.session_id.in_(session_ids)).order_by(
                        VisitEvent.session_id, VisitEvent.t_sec)).all() if session_ids else []
    positions = [event for event in events if event.event_type == "position"]
    views = {}
    active = {}
    for event in events:
        if event.event_type == "view_start" and event.artwork_id:
            active[(event.session_id, event.artwork_id)] = event.t_sec
        elif event.event_type == "view_end" and event.artwork_id:
            key = (event.session_id, event.artwork_id)
            start = active.pop(key, None)
            if start is not None and event.t_sec >= start:
                views.setdefault(event.artwork_id, []).append(event.t_sec - start)
    simulated = __import__("json").loads(simulation.metrics_json)
    heat = __import__("json").loads(simulation.heatmap_json)
    return {"layoutId": layout.id, "sessionCount": len(visits),
            "observed": {"positionEventCount": len(positions), "artworkViewCount": sum(len(v) for v in views.values()),
                         "meanViewDurationSecByArtwork": {art_id: sum(vals) / len(vals) for art_id, vals in views.items()},
                         "heatmap": {"rows": heat["rows"], "cols": heat["cols"], "cellSizeM": heat["cellSizeM"],
                                     "counts": _observed_heatmap(positions, heat["rows"], heat["cols"], heat["cellSizeM"])}},
            "simulated": {"metrics": simulated, "heatmap": heat},
            "limitations": "온라인 동의 관람 표본과 에이전트 시뮬레이션은 서로 다른 모집단입니다. 1~9개 세션 결과는 탐색용이며 통계적으로 일반화할 수 없습니다."}


def _observed_heatmap(events, rows, cols, cell_size):
    counts = [0] * (rows * cols)
    for event in events:
        col, row = int(event.x_m / cell_size), int(event.z_m / cell_size)
        if 0 <= row < rows and 0 <= col < cols:
            counts[row * cols + col] += 1
    return counts


def _export_data(layout_id: str, user: User, db: Session):
    layout, exhibition = get_layout_for_user(db, layout_id, user)
    placements = db.scalars(select(Placement).where(Placement.layout_id == layout.id).order_by(Placement.artwork_id)).all()
    arts = {art.id: art for art in db.scalars(select(Artwork).where(Artwork.exhibition_id == exhibition.id))}
    return layout, exhibition, placements, arts


@router.get("/api/layouts/{id}/export.csv")
def export_csv(layout_id: Annotated[str, ApiPath(alias="id", min_length=1)],
               user: User = Depends(current_user), db: Session = Depends(get_db)):
    layout, exhibition, placements, arts = _export_data(layout_id, user, db)
    output = io.StringIO(newline="")
    writer = csv.writer(output)
    writer.writerow(["layoutId", "layoutName", "layoutVersion", "geometryVersion", "artworkId", "title", "kind",
                     "mode", "wallId", "offsetM", "centerYM", "side", "xM", "zM", "widthM", "heightM", "depthM", "rotationDeg"])
    for placement in placements:
        art = arts.get(placement.artwork_id)
        writer.writerow([layout.id, layout.name, layout.version, exhibition.geometry_version, placement.artwork_id,
                         art.title if art else "", art.kind if art else "", placement.mode, placement.wall_id,
                         placement.offset_m, placement.center_y_m, placement.side, placement.x_m, placement.z_m,
                         placement.width_m, placement.height_m, placement.depth_m, placement.rotation_deg])
    payload = "\ufeff" + output.getvalue()
    return Response(payload, media_type="text/csv; charset=utf-8",
                    headers={"Content-Disposition": f'attachment; filename="maru-layout-{layout.id}.csv"'})


@router.get("/api/layouts/{id}/summary.json")
def export_summary(layout_id: Annotated[str, ApiPath(alias="id", min_length=1)],
                   user: User = Depends(current_user), db: Session = Depends(get_db)):
    layout, exhibition, placements, arts = _export_data(layout_id, user, db)
    rows = []
    for placement in placements:
        art = arts.get(placement.artwork_id)
        rows.append({"artworkId": placement.artwork_id, "title": art.title if art else None,
                     "kind": art.kind if art else None, "placement": placement_dto(placement)})
    return {"layoutId": layout.id, "geometryVersion": exhibition.geometry_version,
            "layoutVersion": layout.version, "artworks": rows,
            "exportedAt": datetime.now(timezone.utc).isoformat()}
