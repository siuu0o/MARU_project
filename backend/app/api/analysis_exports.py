import csv
import io
import json
from datetime import datetime, timezone
from statistics import median
from typing import Annotated

from fastapi import APIRouter, Depends, Path as ApiPath, Query, Response
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.geometry_layout import fail, get_layout_for_user, placement_dto
from app.database import get_db
from app.models import Artwork, Exhibition, Layout, Placement, SimulationResult, SimulationRun, VisitEvent, VisitSession
from app.security import current_user
from app.models import User
from app.simulation.engine import TICK_SEC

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
    simulated = json.loads(simulation.metrics_json)
    heat = json.loads(simulation.heatmap_json)
    observed_counts = _observed_heatmap(positions, heat["rows"], heat["cols"], heat["cellSizeM"])
    # Raw counts use different units (simulation: 0.5 s ticks for visitorCount agents, averaged
    # over repeats; observed: position samples summed over all sessions). Keep raw values and add
    # unit-aligned views: per-cell share (sums to 1) and per-visitor dwell seconds.
    interval = _sample_interval_sec(positions)
    visitor_count = json.loads(run.params_json or "{}").get("visitorCount")
    return {"layoutId": layout.id, "sessionCount": len(visits),
            "observed": {"positionEventCount": len(positions), "artworkViewCount": sum(len(v) for v in views.values()),
                         "meanViewDurationSecByArtwork": {art_id: sum(vals) / len(vals) for art_id, vals in views.items()},
                         "heatmap": {"rows": heat["rows"], "cols": heat["cols"], "cellSizeM": heat["cellSizeM"],
                                     "counts": observed_counts},
                         "positionSampleIntervalSec": interval,
                         "heatmapShare": _share(observed_counts),
                         "heatmapDwellSecPerVisitor": ([round(c * interval / len(visits), 4) for c in observed_counts]
                                                       if interval and visits else None),
                         "heatmapUnits": OBSERVED_UNITS},
            "simulated": {"metrics": simulated, "heatmap": heat,
                          "tickSec": TICK_SEC, "visitorCount": visitor_count,
                          "heatmapShare": _share(heat["counts"]),
                          "heatmapDwellSecPerVisitor": ([round(c * TICK_SEC / visitor_count, 4) for c in heat["counts"]]
                                                        if visitor_count else None),
                          "heatmapUnits": SIMULATED_UNITS},
            "limitations": "온라인 동의 관람 표본과 에이전트 시뮬레이션은 서로 다른 모집단입니다. 1~9개 세션 결과는 탐색용이며 통계적으로 일반화할 수 없습니다."}


OBSERVED_UNITS = {"counts": "위치 기록 수(전체 세션 합). 시뮬레이션 counts와 직접 비교 금지.",
                  "heatmapShare": "칸별 비율(합계 1). 분포 비교용.",
                  "heatmapDwellSecPerVisitor": "세션 1개당 칸별 체류 초 = counts × 위치 기록 간격 중앙값 ÷ 세션 수."}
SIMULATED_UNITS = {"counts": "0.5초 tick 점유 합(반복 평균, visitorCount명 기준). 관측 counts와 직접 비교 금지.",
                   "heatmapShare": "칸별 비율(합계 1). 분포 비교용.",
                   "heatmapDwellSecPerVisitor": "에이전트 1명당 칸별 체류 초 = counts × tickSec ÷ visitorCount."}


def _share(counts):
    total = sum(counts)
    return [round(c / total, 6) for c in counts] if total > 0 else [0.0] * len(counts)


def _sample_interval_sec(positions):
    """Median gap between consecutive position samples of the same session (None if unknown)."""
    gaps, last = [], {}
    for event in positions:
        previous = last.get(event.session_id)
        if previous is not None and event.t_sec > previous:
            gaps.append(event.t_sec - previous)
        last[event.session_id] = event.t_sec
    return float(median(gaps)) if gaps else None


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


@router.get("/api/layouts/{id}/report.pdf")
def export_report(layout_id: Annotated[str, ApiPath(alias="id", min_length=1)],
                  run_id: Annotated[str | None, Query(alias="runId", min_length=1)] = None,
                  user: User = Depends(current_user), db: Session = Depends(get_db)):
    """ADR-0005: installation report PDF for the selected layout; finalLayout is untouched."""
    from app.api.geometry_layout import geometry_dto, layout_dto
    from app.services.report_pdf import build_layout_report
    layout, exhibition, placements, arts = _export_data(layout_id, user, db)
    simulation = None
    if run_id:
        run = db.get(SimulationRun, run_id)
        if not run or run.exhibition_id != exhibition.id:
            fail(404, "NOT_FOUND", "시뮬레이션을 찾을 수 없습니다.")
        if run.status != "completed":
            fail(409, "RESULTS_NOT_READY", "시뮬레이션이 완료되지 않았습니다.")
        result = db.scalar(select(SimulationResult).where(SimulationResult.run_id == run.id,
                                                          SimulationResult.layout_id == layout.id))
        if not result:
            fail(404, "NOT_FOUND", "선택한 시안의 시뮬레이션 결과가 없습니다.")
        simulation = {"runId": run.id, "engineVersion": run.engine_version, "params": json.loads(run.params_json or "{}"),
                      "metrics": json.loads(result.metrics_json), "heatmap": json.loads(result.heatmap_json or "null")}
    rows = [{"no": i + 1, "title": arts[p.artwork_id].title if p.artwork_id in arts else None,
             "kind": arts[p.artwork_id].kind if p.artwork_id in arts else None, "placement": placement_dto(p)}
            for i, p in enumerate(placements)]
    pdf = build_layout_report(exhibition_title=exhibition.title, layout=layout_dto(layout),
                              geometry=geometry_dto(db, exhibition), rows=rows, simulation=simulation)
    return Response(pdf, media_type="application/pdf",
                    headers={"Content-Disposition": f'attachment; filename="maru-layout-{layout.id}.pdf"'})
