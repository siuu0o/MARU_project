from datetime import datetime, timezone
from functools import lru_cache
from math import cos, hypot, radians, sin
import json
from pathlib import Path
from typing import Annotated
from uuid import uuid4

from fastapi import APIRouter, Depends, Header, HTTPException, Response, Path as ApiPath
from sqlalchemy import select, update, delete
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import Artwork, Door, EditLock, Exhibition, Layout, Member, Placement, User, UserSession, Wall
from app.schemas import GeometryWrite, LayoutCreate, LayoutDuplicate, LayoutRename, LightingWrite, PlacementDelete, PlacementWrite
from app.security import current_user, csrf_session, hash_token
from app.ws.hub import hub

router = APIRouter(tags=["Geometry", "Layouts"])


def fail(status: int, code: str, message: str, details=None):
    raise HTTPException(status_code=status, detail={"code": code, "message": message, "details": details})


def edit_access(db: Session, exhibition: Exhibition, user: User):
    if exhibition.visibility == "public":
        fail(409, "PUBLIC_LOCKED", "공개 중인 전시는 편집할 수 없습니다.")
    if exhibition.owner_id == user.id:
        return
    member = db.scalar(select(Member).where(Member.exhibition_id == exhibition.id, Member.user_id == user.id))
    if not member:
        fail(404, "NOT_FOUND", "전시를 찾을 수 없습니다.")
    if member.role != "edit":
        fail(403, "FORBIDDEN", "편집 권한이 필요합니다.")


def view_access(db: Session, exhibition: Exhibition, user: User):
    if exhibition.owner_id != user.id and not db.scalar(select(Member.id).where(Member.exhibition_id == exhibition.id, Member.user_id == user.id)):
        fail(404, "NOT_FOUND", "전시를 찾을 수 없습니다.")


def wall_dto(w: Wall):
    return {"id": w.id, "p1": {"xM": w.x1_m, "zM": w.z1_m}, "p2": {"xM": w.x2_m, "zM": w.z2_m},
            "heightM": w.height_m, "thicknessM": w.thickness_m, "isBoundary": w.is_boundary, "frontSign": w.front_sign}


def door_dto(d: Door):
    return {"id": d.id, "wallId": d.wall_id, "offsetM": d.offset_m, "widthM": d.width_m, "heightM": d.height_m, "role": d.role}


def geometry_dto(db: Session, exhibition: Exhibition):
    walls = db.scalars(select(Wall).where(Wall.exhibition_id == exhibition.id)).all()
    doors = db.scalars(select(Door).where(Door.exhibition_id == exhibition.id)).all()
    return {"exhibitionId": exhibition.id, "geometryVersion": exhibition.geometry_version,
            "widthM": exhibition.width_m, "depthM": exhibition.depth_m,
            "walls": [wall_dto(w) for w in walls], "doors": [door_dto(d) for d in doors]}


def layout_dto(layout: Layout):
    return {"id": layout.id, "exhibitionId": layout.exhibition_id, "name": layout.name, "version": layout.version}


# ADR-0006: same fields and defaults as the A preview (frontend/src/features/editor3d/Lighting.tsx).
DEFAULT_LIGHTING = {"ambientIntensity": 1.4,
                    "directional": {"color": "#ffffff", "intensity": 2, "xM": 4, "yM": 12, "zM": 3}}


def layout_lighting(db: Session, layout_id: str) -> tuple[int, dict]:
    from app.models import LayoutLighting
    row = db.get(LayoutLighting, layout_id)
    return (row.version, json.loads(row.settings_json)) if row else (0, json.loads(json.dumps(DEFAULT_LIGHTING)))


def placement_dto(p: Placement):
    common = {"id": p.id, "layoutId": p.layout_id, "artworkId": p.artwork_id, "mode": p.mode,
              "widthM": p.width_m, "heightM": p.height_m, "depthM": p.depth_m,
              "rotationDeg": p.rotation_deg, "version": p.version}
    if p.mode == "wall":
        common.update(wallId=p.wall_id, offsetM=p.offset_m, centerYM=p.center_y_m, side=p.side)
    else:
        common.update(xM=p.x_m, zM=p.z_m)
    return common


def door_tangent_span(door: Door, wall: Wall) -> tuple[float, float]:
    vertical = abs(wall.x2_m-wall.x1_m) < 0.01
    start = wall.z1_m if vertical else wall.x1_m
    end = wall.z2_m if vertical else wall.x2_m
    if end >= start:
        return start + door.offset_m, start + door.offset_m + door.width_m
    return start - door.offset_m - door.width_m, start - door.offset_m


def get_layout_for_user(db: Session, layout_id: str, user: User, edit=False):
    layout = db.get(Layout, layout_id)
    if not layout:
        fail(404, "NOT_FOUND", "시안을 찾을 수 없습니다.")
    exhibition = db.get(Exhibition, layout.exhibition_id)
    (edit_access if edit else view_access)(db, exhibition, user)
    return layout, exhibition


@router.get("/api/exhibitions/{id}/geometry")
def get_geometry(exhibition_id: Annotated[str, ApiPath(alias="id", min_length=1)], user: User = Depends(current_user), db: Session = Depends(get_db)):
    exhibition = db.get(Exhibition, exhibition_id)
    if not exhibition:
        fail(404, "NOT_FOUND", "전시를 찾을 수 없습니다.")
    view_access(db, exhibition, user)
    return geometry_dto(db, exhibition)


@router.put("/api/exhibitions/{id}/geometry")
async def put_geometry(exhibition_id: Annotated[str, ApiPath(alias="id", min_length=1)], body: GeometryWrite, _: UserSession = Depends(csrf_session), user: User = Depends(current_user), db: Session = Depends(get_db)):
    exhibition = db.get(Exhibition, exhibition_id)
    if not exhibition:
        fail(404, "NOT_FOUND", "전시를 찾을 수 없습니다.")
    edit_access(db, exhibition, user)
    if body.expectedVersion != exhibition.geometry_version:
        fail(409, "VERSION_CONFLICT", "도면이 다른 작업자에 의해 수정되었습니다.", {"latestVersion": exhibition.geometry_version})
    if not all(0 <= p.xM <= body.widthM and 0 <= p.zM <= body.depthM for w in body.walls for p in (w.p1, w.p2)):
        fail(422, "INVALID_GEOMETRY", "벽 좌표가 전시장 경계를 벗어났습니다.")
    boundary_walls = [w for w in body.walls if w.isBoundary]
    expected_edges = {
        "north": ((0, 0), (body.widthM, 0)),
        "east": ((body.widthM, 0), (body.widthM, body.depthM)),
        "south": ((body.widthM, body.depthM), (0, body.depthM)),
        "west": ((0, body.depthM), (0, 0)),
    }
    if len(boundary_walls) != 4 or not body.doors:
        fail(422, "INVALID_GEOMETRY", "전시장에는 외곽 벽 4개와 출입구가 필요합니다.")
    for side, (start, end) in expected_edges.items():
        candidates = [w for w in boundary_walls if w.id.endswith(f"-{side}")]
        if len(candidates) != 1:
            fail(422, "INVALID_GEOMETRY", "외곽 벽 ID와 개수가 기준에 맞지 않습니다.", {"side": side})
        w = candidates[0]
        if ((w.p1.xM, w.p1.zM), (w.p2.xM, w.p2.zM)) not in {(start, end), (end, start)}:
            fail(422, "INVALID_GEOMETRY", "외곽 벽은 전시장 크기에 맞는 위치에 있어야 합니다.", {"wallId": w.id})
    by_id = {w.id: w for w in db.scalars(select(Wall).where(Wall.exhibition_id == exhibition_id)).all()}
    changed = set()
    for incoming in body.walls:
        old = by_id.get(incoming.id)
        if old and (old.x1_m, old.z1_m, old.x2_m, old.z2_m, old.height_m, old.thickness_m,
                    old.is_boundary, old.front_sign) != (
            incoming.p1.xM, incoming.p1.zM, incoming.p2.xM, incoming.p2.zM, incoming.heightM,
            incoming.thicknessM, incoming.isBoundary, incoming.frontSign):
            changed.add(incoming.id)
    deleted = set(by_id) - {w.id for w in body.walls}
    changed |= deleted
    old_doors = {d.id: d for d in db.scalars(select(Door).where(Door.exhibition_id == exhibition_id)).all()}
    new_doors = {d.id: d for d in body.doors}
    for door_id in old_doors.keys() | new_doors.keys():
        old, new = old_doors.get(door_id), new_doors.get(door_id)
        if old and new and (old.wall_id, old.offset_m, old.width_m, old.height_m, old.role) == (
            new.wallId, new.offsetM, new.widthM, new.heightM, new.role):
            continue
        if old: changed.add(old.wall_id)
        if new: changed.add(new.wallId)
    if changed:
        linked = db.execute(select(Placement.wall_id, Layout.id).join(Layout, Layout.id == Placement.layout_id)
                            .where(Layout.exhibition_id == exhibition_id, Placement.wall_id.in_(changed))).all()
        if linked:
            fail(409, "WALL_HAS_PLACEMENTS", "배치가 연결된 벽은 이동하거나 삭제할 수 없습니다. 먼저 관련 시안의 배치를 제거해 주세요.",
                 {"wallId": linked[0][0], "affectedLayouts": sorted({row[1] for row in linked})})
    # Validate orthogonal geometry and door spans before replacing the complete wall/door set.
    incoming_walls = {w.id: w for w in body.walls}
    for w in body.walls:
        dx, dz = abs(w.p2.xM - w.p1.xM), abs(w.p2.zM - w.p1.zM)
        if (dx < 0.5 and dz < 0.5) or (dx >= 0.01 and dz >= 0.01):
            fail(422, "INVALID_GEOMETRY", "벽은 0.5m 이상이며 수평 또는 수직이어야 합니다.", {"wallId": w.id})
    for d in body.doors:
        w = incoming_walls[d.wallId]
        length = hypot(w.p2.xM-w.p1.xM, w.p2.zM-w.p1.zM)
        if d.offsetM + d.widthM > length or d.heightM > w.heightM:
            fail(422, "INVALID_GEOMETRY", "출입구가 벽의 범위를 벗어났습니다.", {"doorId": d.id})
    if len({d.id for d in body.doors}) != len(body.doors):
        fail(422, "INVALID_GEOMETRY", "출입구 ID가 중복되었습니다.")
    if sum(1 for w in body.walls if w.isBoundary) != 4 or not body.doors:
        fail(422, "INVALID_GEOMETRY", "전시장에는 외곽 벽 4개와 출입구 1개 이상이 필요합니다.")
    cas = db.execute(update(Exhibition).where(Exhibition.id == exhibition_id,
        Exhibition.geometry_version == body.expectedVersion).values(geometry_version=body.expectedVersion + 1,
        width_m=body.widthM, depth_m=body.depthM).execution_options(synchronize_session=False))
    if cas.rowcount != 1:
        db.rollback()
        latest = db.scalar(select(Exhibition.geometry_version).where(Exhibition.id == exhibition_id))
        fail(409, "VERSION_CONFLICT", "도면이 다른 작업자에 의해 수정되었습니다.", {"latestVersion": latest})
    db.query(Door).filter(Door.exhibition_id == exhibition_id).delete(synchronize_session="fetch")
    db.flush()
    for wall_id in deleted:
        db.delete(by_id[wall_id])
    db.flush()
    for w in body.walls:
        row = by_id.get(w.id)
        if not row:
            row = Wall(id=w.id, exhibition_id=exhibition_id)
            db.add(row)
        row.x1_m, row.z1_m = w.p1.xM, w.p1.zM
        row.x2_m, row.z2_m = w.p2.xM, w.p2.zM
        row.height_m, row.thickness_m = w.heightM, w.thicknessM
        row.is_boundary, row.front_sign = w.isBoundary, w.frontSign
    db.flush()
    db.add_all([Door(id=d.id, exhibition_id=exhibition_id, wall_id=d.wallId, offset_m=d.offsetM,
                     width_m=d.widthM, height_m=d.heightM, role=d.role) for d in body.doors])
    exhibition.width_m, exhibition.depth_m = body.widthM, body.depthM
    exhibition.geometry_version = body.expectedVersion + 1
    db.commit()
    await hub.geometry_committed(exhibition_id, exhibition.geometry_version)
    return geometry_dto(db, exhibition)


@router.get("/api/exhibitions/{id}/layouts")
def list_layouts(exhibition_id: Annotated[str, ApiPath(alias="id", min_length=1)], user: User = Depends(current_user), db: Session = Depends(get_db)):
    exhibition = db.get(Exhibition, exhibition_id)
    if not exhibition: fail(404, "NOT_FOUND", "전시를 찾을 수 없습니다.")
    view_access(db, exhibition, user)
    rows = db.scalars(select(Layout).where(Layout.exhibition_id == exhibition_id).order_by(Layout.created_at)).all()
    return {"items": [layout_dto(row) for row in rows]}


@router.post("/api/exhibitions/{id}/layouts", status_code=201)
async def create_layout(exhibition_id: Annotated[str, ApiPath(alias="id", min_length=1)], body: LayoutCreate, _: UserSession = Depends(csrf_session), user: User = Depends(current_user), db: Session = Depends(get_db)):
    exhibition = db.get(Exhibition, exhibition_id)
    if not exhibition: fail(404, "NOT_FOUND", "전시를 찾을 수 없습니다.")
    edit_access(db, exhibition, user)
    row = Layout(id=str(uuid4()), exhibition_id=exhibition_id, name=body.name.strip(), version=1)
    db.add(row); db.commit(); db.refresh(row)
    await hub.layout_committed(exhibition_id, row.id, row.version, "created")
    return layout_dto(row)


@router.post("/api/layouts/{id}/duplicate", status_code=201)
async def duplicate_layout(layout_id: Annotated[str, ApiPath(alias="id", min_length=1)], body: LayoutDuplicate, _: UserSession = Depends(csrf_session), user: User = Depends(current_user), db: Session = Depends(get_db)):
    source, exhibition = get_layout_for_user(db, layout_id, user, edit=True)
    row = Layout(id=str(uuid4()), exhibition_id=source.exhibition_id, name=body.name.strip(), version=1)
    db.add(row); db.flush()
    placements = db.scalars(select(Placement).where(Placement.layout_id == source.id)).all()
    for p in placements:
        values = {col.name: getattr(p, col.name) for col in Placement.__table__.columns if col.name not in ("id", "layout_id", "version")}
        db.add(Placement(id=str(uuid4()), layout_id=row.id, version=1, **values))
    from app.models import LayoutLighting
    source_light = db.get(LayoutLighting, source.id)
    if source_light:
        db.add(LayoutLighting(layout_id=row.id, settings_json=source_light.settings_json, version=1))
    db.commit(); db.refresh(row)
    await hub.layout_committed(exhibition.id, row.id, row.version, "duplicated")
    return layout_dto(row)


@router.patch("/api/layouts/{id}")
async def rename_layout(layout_id: Annotated[str, ApiPath(alias="id", min_length=1)], body: LayoutRename, _: UserSession = Depends(csrf_session), user: User = Depends(current_user), db: Session = Depends(get_db)):
    """ADR-0003: rename only. Layout.version and placements stay unchanged."""
    row, exhibition = get_layout_for_user(db, layout_id, user, edit=True)
    name = body.name.strip()
    if not name:
        fail(422, "INVALID_LAYOUT", "시안 이름을 입력해 주세요.")
    row.name = name
    db.commit(); db.refresh(row)
    await hub.layout_committed(exhibition.id, row.id, row.version, "renamed")
    return layout_dto(row)


@router.delete("/api/layouts/{id}", status_code=204)
async def delete_layout(layout_id: Annotated[str, ApiPath(alias="id", min_length=1)], response: Response, _: UserSession = Depends(csrf_session), user: User = Depends(current_user), db: Session = Depends(get_db)):
    row, exhibition = get_layout_for_user(db, layout_id, user, edit=True)
    count = db.scalar(select(Layout.id).where(Layout.exhibition_id == row.exhibition_id).limit(2))
    total = len(db.scalars(select(Layout.id).where(Layout.exhibition_id == row.exhibition_id)).all())
    if total <= 1 or exhibition.final_layout_id == row.id:
        fail(409, "LAYOUT_IN_USE", "마지막 시안 또는 최종 시안은 삭제할 수 없습니다.")
    layout_version = row.version
    # ADR-0010: approval requests for a deleted layout can no longer be approved.
    from app.services.final_requests import broadcast_changed, supersede_pending
    superseded = supersede_pending(db, exhibition.id, layout_id=row.id)
    db.delete(row); db.commit(); response.status_code = 204
    await hub.layout_committed(exhibition.id, row.id, layout_version, "deleted")
    await broadcast_changed(db, superseded)


@router.get("/api/layouts/{id}/lighting")
def get_lighting(layout_id: Annotated[str, ApiPath(alias="id", min_length=1)], user: User = Depends(current_user), db: Session = Depends(get_db)):
    layout, _ = get_layout_for_user(db, layout_id, user)
    version, lighting = layout_lighting(db, layout.id)
    return {"layoutId": layout.id, "version": version, "lighting": lighting}


@router.put("/api/layouts/{id}/lighting")
async def put_lighting(layout_id: Annotated[str, ApiPath(alias="id", min_length=1)], body: LightingWrite, _: UserSession = Depends(csrf_session), user: User = Depends(current_user), db: Session = Depends(get_db)):
    """ADR-0006: owner/edit, public lock via edit access, optimistic version check."""
    from app.models import LayoutLighting
    layout, exhibition = get_layout_for_user(db, layout_id, user, edit=True)
    row = db.get(LayoutLighting, layout.id)
    current = row.version if row else 0
    if body.expectedVersion != current:
        fail(409, "VERSION_CONFLICT", "조명이 다른 작업자에 의해 수정되었습니다.", {"latestVersion": current})
    settings = json.dumps(body.lighting.model_dump(exclude_none=True), separators=(",", ":"), sort_keys=True)
    if row:
        cas = db.execute(update(LayoutLighting).where(LayoutLighting.layout_id == layout.id, LayoutLighting.version == current)
                         .values(settings_json=settings, version=current + 1).execution_options(synchronize_session=False))
        if cas.rowcount != 1:
            db.rollback(); fail(409, "VERSION_CONFLICT", "조명이 다른 작업자에 의해 수정되었습니다.", {"latestVersion": current + 1})
    else:
        db.add(LayoutLighting(layout_id=layout.id, settings_json=settings, version=1))
    db.commit()
    # Answer with what was just written: the row object loaded above is not refreshed by the CAS update.
    version, lighting = current + 1, json.loads(settings)
    await hub.broadcast(exhibition.id, "lighting.committed", {"layoutId": layout.id, "version": version}, layout.id)
    return {"layoutId": layout.id, "version": version, "lighting": lighting}


@router.get("/api/layouts/{id}/placements")
def list_placements(layout_id: Annotated[str, ApiPath(alias="id", min_length=1)], user: User = Depends(current_user), db: Session = Depends(get_db)):
    layout, _ = get_layout_for_user(db, layout_id, user)
    rows = db.scalars(select(Placement).where(Placement.layout_id == layout_id)).all()
    return {"layoutVersion": layout.version, "items": [placement_dto(p) for p in rows]}


@router.get("/api/layouts/{id}/scene")
def get_scene(layout_id: Annotated[str, ApiPath(alias="id", min_length=1)], user: User = Depends(current_user), db: Session = Depends(get_db)):
    layout, exhibition = get_layout_for_user(db, layout_id, user)
    geometry = geometry_dto(db, exhibition)
    artworks = db.scalars(select(Artwork).where(Artwork.exhibition_id == exhibition.id)).all()
    placements = db.scalars(select(Placement).where(Placement.layout_id == layout.id)).all()
    scene = {"exhibition": __import__("app.api.exhibitions", fromlist=["exhibition_dto"]).exhibition_dto(exhibition),
             "geometry": geometry, "layout": layout_dto(layout), "artworks": [artwork_dto(db, a) for a in artworks],
             "placements": [placement_dto(p) for p in placements], "lighting": layout_lighting(db, layout.id)[1],
             "issuedAt": datetime.now(timezone.utc).isoformat()}
    from jsonschema import Draft202012Validator, FormatChecker
    errors = list(Draft202012Validator(scene_schema(), format_checker=FormatChecker()).iter_errors(scene))
    if errors:
        fail(500, "SCENE_CONTRACT_VIOLATION", "생성된 Scene이 공통 계약을 만족하지 않습니다.",
             {"validationErrors": [error.message for error in errors[:10]]})
    return scene


@lru_cache(maxsize=1)
def scene_schema():
    path = Path(__file__).resolve().parents[3] / "contracts" / "domain.schema.json"
    with path.open("r", encoding="utf-8") as stream:
        return json.load(stream)


def artwork_dto(db: Session, artwork: Artwork):
    from app.models import Asset
    asset = db.get(Asset, artwork.asset_id)
    result = {"id": artwork.id, "exhibitionId": artwork.exhibition_id, "title": artwork.title,
              "description": artwork.description or "", "kind": artwork.kind, "assetId": artwork.asset_id,
              "assetStatus": asset.status if asset else "failed",
              "reviewStatus": artwork.review_status or "approved", "reviewNote": artwork.review_note}
    from app.config import get_settings
    if asset and asset.status == "ready" and get_settings().s3_bucket:
        from app.api.assets_artworks import _s3
        result["assetUrl"] = _s3().generate_presigned_url("get_object", Params={
            "Bucket": get_settings().s3_bucket, "Key": asset.object_key}, ExpiresIn=600)
    return result


def validate_placement(db, exhibition, layout_id, art, draft, current=None):
    """Pure DB reads shared by transient previews and authoritative REST saves."""
    if (draft.mode == "floor") != (art.kind == "sculpture"):
        fail(422, "INVALID_PLACEMENT", "조각은 바닥에, 회화·사진·영상은 벽에 배치해야 합니다.")
    if current is None and (art.review_status or "approved") == "rejected":
        # ADR-0006: rejected artworks cannot be newly placed; existing placements stay editable/removable.
        fail(409, "ARTWORK_REJECTED", "반려된 작품은 새로 배치할 수 없습니다.", {"artworkId": art.id})
    vals = dict(mode=draft.mode, wall_id=None, offset_m=None, center_y_m=None, side=None, x_m=None, z_m=None)
    if draft.mode == "wall":
        wall = db.get(Wall, draft.wallId)
        if not wall or wall.exhibition_id != exhibition.id:
            fail(422, "INVALID_PLACEMENT", "배치 대상 벽을 찾을 수 없습니다.")
        length = hypot(wall.x2_m-wall.x1_m, wall.z2_m-wall.z1_m)
        angle = radians(draft.rotationDeg)
        span_m = abs(cos(angle)) * draft.widthM + abs(sin(angle)) * draft.heightM
        height_m = abs(sin(angle)) * draft.widthM + abs(cos(angle)) * draft.heightM
        left, right = draft.offsetM - span_m/2, draft.offsetM + span_m/2
        bottom, top = draft.centerYM - height_m/2, draft.centerYM + height_m/2
        if left < 0 or right > length or bottom < 0 or top > wall.height_m:
            fail(422, "INVALID_PLACEMENT", "회전 후 작품이 벽의 유효 영역을 벗어났습니다.")
        doors = db.scalars(select(Door).where(Door.wall_id == wall.id)).all()
        for door in doors:
            if left < door.offset_m + door.width_m and right > door.offset_m and bottom < door.height_m:
                fail(422, "INVALID_PLACEMENT", "작품이 출입구 영역과 겹칩니다.", {"doorId": door.id})
        other_wall_art = db.scalars(select(Placement).where(Placement.layout_id == layout_id,
            Placement.wall_id == wall.id, Placement.side == draft.side)).all()
        for other in other_wall_art:
            if current and other.id == current.id:
                continue
            other_angle = radians(other.rotation_deg)
            other_span = abs(cos(other_angle))*other.width_m + abs(sin(other_angle))*other.height_m
            other_height = abs(sin(other_angle))*other.width_m + abs(cos(other_angle))*other.height_m
            if (left < other.offset_m + other_span/2 and right > other.offset_m - other_span/2
                    and bottom < other.center_y_m + other_height/2 and top > other.center_y_m - other_height/2):
                fail(422, "INVALID_PLACEMENT", "벽 작품이 같은 벽의 다른 작품과 겹칩니다.", {"artworkId": other.artwork_id})
        vals.update(wall_id=draft.wallId, offset_m=draft.offsetM, center_y_m=draft.centerYM, side=draft.side)
    else:
        angle = radians(draft.rotationDeg)
        half_x = (abs(cos(angle))*draft.widthM + abs(sin(angle))*draft.depthM) / 2
        half_z = (abs(sin(angle))*draft.widthM + abs(cos(angle))*draft.depthM) / 2
        left, right = draft.xM-half_x, draft.xM+half_x
        near, far = draft.zM-half_z, draft.zM+half_z
        if right > exhibition.width_m or left < 0 or far > exhibition.depth_m or near < 0:
            fail(422, "INVALID_PLACEMENT", "바닥 작품이 전시장 경계를 벗어났습니다.")
        walls = db.scalars(select(Wall).where(Wall.exhibition_id == exhibition.id)).all()
        for obstacle in walls:
            doors = db.scalars(select(Door).where(Door.wall_id == obstacle.id)).all()
            vertical = abs(obstacle.x2_m-obstacle.x1_m) < 0.01
            if vertical:
                x = obstacle.x1_m
                overlaps = right > x-obstacle.thickness_m/2 and left < x+obstacle.thickness_m/2 and far > min(obstacle.z1_m, obstacle.z2_m) and near < max(obstacle.z1_m, obstacle.z2_m)
                tangent_start, tangent_end = near, far
                door_contains = any((door_start := door_tangent_span(d, obstacle))[0] <= tangent_start + 1e-6
                                    and door_start[1] >= tangent_end - 1e-6 and draft.heightM <= d.height_m for d in doors)
            else:
                z = obstacle.z1_m
                overlaps = far > z-obstacle.thickness_m/2 and near < z+obstacle.thickness_m/2 and right > min(obstacle.x1_m, obstacle.x2_m) and left < max(obstacle.x1_m, obstacle.x2_m)
                tangent_start, tangent_end = left, right
                door_contains = any((door_start := door_tangent_span(d, obstacle))[0] <= tangent_start + 1e-6
                                    and door_start[1] >= tangent_end - 1e-6 and draft.heightM <= d.height_m for d in doors)
            if overlaps and not door_contains:
                fail(422, "INVALID_PLACEMENT", "바닥 작품이 벽과 겹칩니다.", {"wallId": obstacle.id})
        other_floor = db.scalars(select(Placement).where(Placement.layout_id == layout_id, Placement.mode == "floor")).all()
        for other in other_floor:
            if current and other.id == current.id:
                continue
            other_angle = radians(other.rotation_deg)
            other_x = (abs(cos(other_angle))*other.width_m + abs(sin(other_angle))*other.depth_m) / 2
            other_z = (abs(sin(other_angle))*other.width_m + abs(cos(other_angle))*other.depth_m) / 2
            if left < other.x_m+other_x and right > other.x_m-other_x and near < other.z_m+other_z and far > other.z_m-other_z:
                fail(422, "INVALID_PLACEMENT", "바닥 작품이 같은 시안의 다른 작품과 겹칩니다.", {"artworkId": other.artwork_id})
        vals.update(x_m=draft.xM, z_m=draft.zM)
    return vals


@router.put("/api/layouts/{id}/placements/{artworkId}")
async def put_placement(layout_id: Annotated[str, ApiPath(alias="id", min_length=1)], artwork_id: Annotated[str, ApiPath(alias="artworkId", min_length=1)], body: PlacementWrite,
                  lock_token: Annotated[str | None, Header(alias="X-Edit-Lock")] = None,
                  _: UserSession = Depends(csrf_session), user: User = Depends(current_user), db: Session = Depends(get_db)):
    layout, exhibition = get_layout_for_user(db, layout_id, user, edit=True)
    art = db.get(Artwork, artwork_id)
    if not art or art.exhibition_id != exhibition.id:
        fail(404, "NOT_FOUND", "작품을 찾을 수 없습니다.")
    current = db.scalar(select(Placement).where(Placement.layout_id == layout_id, Placement.artwork_id == artwork_id))
    lock = db.scalar(select(EditLock).where(EditLock.layout_id == layout_id, EditLock.artwork_id == artwork_id,
                                             EditLock.user_id == user.id, EditLock.token_hash == hash_token(lock_token))) if lock_token else None
    if not lock or lock.expires_at.replace(tzinfo=timezone.utc) <= datetime.now(timezone.utc):
        fail(423, "LOCK_EXPIRED", "편집 잠금이 없거나 만료되었습니다.")
    if body.expectedVersion != (current.version if current else 0):
        fail(409, "VERSION_CONFLICT", "작품 배치가 다른 작업자에 의해 수정되었습니다.", {"latestVersion": current.version if current else 0})
    draft = body.placement
    vals = validate_placement(db, exhibition, layout_id, art, draft, current)
    placement_values = {"mode": draft.mode, "width_m": draft.widthM, "height_m": draft.heightM,
                        "depth_m": draft.depthM, "rotation_deg": draft.rotationDeg, **vals}
    if current is None:
        current = Placement(id=str(uuid4()), layout_id=layout_id, artwork_id=artwork_id, version=1,
                            width_m=draft.widthM, height_m=draft.heightM, depth_m=draft.depthM,
                            rotation_deg=draft.rotationDeg, **vals)
        db.add(current)
        try:
            db.flush()
        except IntegrityError:
            db.rollback()
            latest = db.scalar(select(Placement.version).where(Placement.layout_id == layout_id, Placement.artwork_id == artwork_id))
            fail(409, "VERSION_CONFLICT", "작품 배치가 다른 작업자에 의해 생성되었습니다.", {"latestVersion": latest or 0})
    else:
        cas = db.execute(update(Placement).where(Placement.id == current.id,
            Placement.version == body.expectedVersion).values(**placement_values,
            version=body.expectedVersion + 1).execution_options(synchronize_session=False))
        if cas.rowcount != 1:
            db.rollback()
            latest = db.scalar(select(Placement.version).where(Placement.layout_id == layout_id, Placement.artwork_id == artwork_id))
            fail(409, "VERSION_CONFLICT", "작품 배치가 다른 작업자에 의해 수정되었습니다.", {"latestVersion": latest or 0})
        db.expire(current)
    db.execute(update(Layout).where(Layout.id == layout_id).values(version=Layout.version + 1))
    db.commit(); db.refresh(current); db.refresh(layout)
    await hub.committed(exhibition.id, layout_id, artwork_id, placement_dto(current), layout.version)
    return {"placement": placement_dto(current), "layoutVersion": layout.version}


@router.delete("/api/layouts/{id}/placements/{artworkId}")
async def delete_placement(layout_id: Annotated[str, ApiPath(alias="id", min_length=1)], artwork_id: Annotated[str, ApiPath(alias="artworkId", min_length=1)], body: PlacementDelete, _: UserSession = Depends(csrf_session), user: User = Depends(current_user), db: Session = Depends(get_db)):
    layout, exhibition = get_layout_for_user(db, layout_id, user, edit=True)
    current = db.scalar(select(Placement).where(Placement.layout_id == layout_id, Placement.artwork_id == artwork_id))
    if not current: fail(404, "NOT_FOUND", "배치를 찾을 수 없습니다.")
    lock = db.scalar(select(EditLock).where(EditLock.layout_id == layout_id, EditLock.artwork_id == artwork_id,
                                             EditLock.user_id == user.id, EditLock.expires_at > datetime.now(timezone.utc)))
    if not lock:
        fail(423, "LOCK_EXPIRED", "편집 잠금이 없거나 만료되었습니다.")
    if body.expectedVersion != current.version:
        fail(409, "VERSION_CONFLICT", "배치가 다른 작업자에 의해 수정되었습니다.", {"latestVersion": current.version})
    result = db.execute(delete(Placement).where(Placement.id == current.id,
        Placement.version == body.expectedVersion).execution_options(synchronize_session=False))
    if result.rowcount != 1:
        db.rollback()
        fail(409, "VERSION_CONFLICT", "작품 배치가 다른 작업자에 의해 수정되었습니다.")
    db.execute(update(Layout).where(Layout.id == layout_id).values(version=Layout.version + 1))
    db.commit(); db.refresh(layout)
    await hub.committed(exhibition.id, layout_id, artwork_id, None, layout.version)
    return {"deleted": True, "layoutVersion": layout.version}
