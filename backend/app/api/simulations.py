import json
from typing import Annotated
from uuid import uuid4

from fastapi import APIRouter, Depends, Path as ApiPath
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.geometry_layout import edit_access, fail, view_access
from app.database import get_db
from app.models import Artwork, Asset, Door, Exhibition, Layout, Member, Placement, SimulationResult, SimulationRun, User, UserSession, Wall
from app.schemas import SimulationCompareRequest
from app.security import current_user, csrf_session
from app.simulation.engine import ENGINE_VERSION
from app.config import get_settings

router = APIRouter(tags=["Simulations"])


def _snapshot(db: Session, exhibition: Exhibition, layout_ids: list[str]) -> dict:
    walls = db.scalars(select(Wall).where(Wall.exhibition_id == exhibition.id).order_by(Wall.id)).all()
    doors = db.scalars(select(Door).where(Door.exhibition_id == exhibition.id).order_by(Door.id)).all()
    layouts = db.scalars(select(Layout).where(Layout.id.in_(layout_ids), Layout.exhibition_id == exhibition.id)).all()
    if len(layouts) != 2:
        fail(404, "NOT_FOUND", "같은 전시에 속한 두 시안이 필요합니다.")
    placements_by_layout = {}
    artwork_ids = set()
    for layout in layouts:
        placements = db.scalars(select(Placement).where(Placement.layout_id == layout.id).order_by(Placement.artwork_id)).all()
        placements_by_layout[layout.id] = placements
        artwork_ids.update(p.artwork_id for p in placements)
    artwork_rows = db.scalars(select(Artwork).where(Artwork.id.in_(artwork_ids)).order_by(Artwork.id)).all() if artwork_ids else []
    artwork_map = {art.id: art for art in artwork_rows}
    if len(artwork_map) != len(artwork_ids):
        fail(409, "INVALID_LAYOUT", "시안에 유효하지 않은 작품이 있습니다.")
    for art in artwork_rows:
        asset = db.get(Asset, art.asset_id)
        if not asset or asset.status != "ready":
            fail(409, "ASSET_NOT_READY", "시뮬레이션에 사용할 작품 파일이 준비되지 않았습니다.")
    catalog = sorted((art.id, art.kind) for art in artwork_rows)
    normalized = []
    for layout in layouts:
        values = placements_by_layout[layout.id]
        if sorted(p.artwork_id for p in values) != sorted(art.id for art in artwork_rows):
            fail(409, "INCOMPATIBLE_LAYOUTS", "두 시안의 작품 구성이 같아야 합니다.")
        normalized.append({"layoutId": layout.id, "version": layout.version, "placements": [
            {"artworkId": p.artwork_id, "mode": p.mode, "wallId": p.wall_id, "offsetM": p.offset_m,
             "centerYM": p.center_y_m, "side": p.side, "xM": p.x_m, "zM": p.z_m,
             "widthM": p.width_m, "heightM": p.height_m, "depthM": p.depth_m, "rotationDeg": p.rotation_deg}
            for p in values]})
    return {"exhibition": {"id": exhibition.id, "widthM": exhibition.width_m, "depthM": exhibition.depth_m,
                           "geometryVersion": exhibition.geometry_version},
            "geometry": {"walls": [{"id": w.id, "p1": {"xM": w.x1_m, "zM": w.z1_m},
                                     "p2": {"xM": w.x2_m, "zM": w.z2_m}, "thicknessM": w.thickness_m,
                                     "isBoundary": w.is_boundary} for w in walls],
                         "doors": [{"id": d.id, "wallId": d.wall_id, "offsetM": d.offset_m,
                                    "widthM": d.width_m, "role": d.role} for d in doors]},
            "artworks": [{"id": a.id, "kind": a.kind} for a in artwork_rows], "layouts": normalized}


@router.post("/api/simulations/compare", status_code=202)
def compare(body: SimulationCompareRequest, _: UserSession = Depends(csrf_session), user: User = Depends(current_user), db: Session = Depends(get_db)):
    exhibition = db.get(Exhibition, body.exhibitionId)
    if not exhibition:
        fail(404, "NOT_FOUND", "전시를 찾을 수 없습니다.")
    edit_access(db, exhibition, user)
    snapshot = _snapshot(db, exhibition, body.layoutIds)
    run_id = str(uuid4())
    run = SimulationRun(id=run_id, exhibition_id=exhibition.id, requested_by=user.id,
                       input_snapshot_json=json.dumps(snapshot, separators=(",", ":"), sort_keys=True),
                       params_json=json.dumps(body.model_dump(), separators=(",", ":"), sort_keys=True),
                       engine_version=ENGINE_VERSION)
    db.add(run)
    db.commit()
    return {"runId": run_id, "status": "queued"}


def _authorized_run(db: Session, run_id: str, user: User) -> SimulationRun:
    run = db.get(SimulationRun, run_id)
    if not run:
        fail(404, "NOT_FOUND", "시뮬레이션 작업을 찾을 수 없습니다.")
    exhibition = db.get(Exhibition, run.exhibition_id)
    view_access(db, exhibition, user)
    return run


@router.get("/api/simulations/{runId}")
def status(run_id: Annotated[str, ApiPath(alias="runId", min_length=1)], user: User = Depends(current_user), db: Session = Depends(get_db)):
    run = _authorized_run(db, run_id, user)
    result = {"runId": run.id, "status": run.status, "progress": run.progress}
    if run.error_code:
        result["errorCode"] = run.error_code
    return result


@router.get("/api/simulations/{runId}/results")
def results(run_id: Annotated[str, ApiPath(alias="runId", min_length=1)], user: User = Depends(current_user), db: Session = Depends(get_db)):
    run = _authorized_run(db, run_id, user)
    if run.status != "completed":
        fail(409, "RESULTS_NOT_READY", "시뮬레이션이 완료되지 않았습니다.")
    rows = db.scalars(select(SimulationResult).where(SimulationResult.run_id == run.id).order_by(SimulationResult.layout_id)).all()
    import base64
    from app.api.assets_artworks import _s3
    bucket = get_settings().s3_bucket
    s3 = _s3() if bucket and any(row.heatmap_s3_key and row.path_s3_key for row in rows) else None
    layouts = []
    for row in rows:
        if s3 and row.heatmap_s3_key and row.path_s3_key:
            heat_url = s3.generate_presigned_url("get_object", Params={"Bucket": bucket, "Key": row.heatmap_s3_key}, ExpiresIn=3600)
            path_url = s3.generate_presigned_url("get_object", Params={"Bucket": bucket, "Key": row.path_s3_key}, ExpiresIn=3600)
        else:
            heat = json.dumps(json.loads(row.heatmap_json), separators=(",", ":")).encode()
            path = json.dumps(json.loads(row.path_json), separators=(",", ":")).encode()
            heat_url = "data:application/json;base64," + base64.b64encode(heat).decode()
            path_url = "data:application/json;base64," + base64.b64encode(path).decode()
        replay = None   # ADR-0007: runs recorded before replay support stay null
        if row.replay_meta_json and (row.replay_s3_key or row.replay_json):
            if s3 and row.replay_s3_key:
                replay_url = s3.generate_presigned_url("get_object", Params={"Bucket": bucket, "Key": row.replay_s3_key}, ExpiresIn=3600)
            elif row.replay_json:
                replay_url = "data:application/json;base64," + base64.b64encode(row.replay_json.encode()).decode()
            else:
                replay_url = None
            if replay_url:
                replay = {"url": replay_url, **json.loads(row.replay_meta_json)}
        layouts.append({"layoutId": row.layout_id, "metrics": json.loads(row.metrics_json),
                        "heatmapUrl": heat_url, "pathUrl": path_url, "replay": replay})
    return {"runId": run.id, "engineVersion": run.engine_version, "layouts": layouts}
