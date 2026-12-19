import logging
from uuid import uuid4

from typing import Annotated, Literal
from fastapi import APIRouter, Depends, HTTPException, Response, Path as ApiPath
from sqlalchemy import delete, select, update
from sqlalchemy.orm import Session, object_session

from app.config import get_settings
from app.database import get_db
from app.models import (Artwork, Asset, ChatMessage, ChatSummary, Door, EditLock, Exhibition, FinalLayoutRequest,
                        FinalRequestReport, Invitation, Layout, LayoutLighting, Member, Placement, SimulationResult,
                        SimulationRun, User, UserSession, VisitEvent, VisitSession, Wall)
from app.schemas import ExhibitionCreate, ExhibitionPatch, FinalLayoutWrite, MemberRolePatch, VisibilityPatch
from app.security import current_user, optional_session, csrf_session
from app.api.geometry_layout import edit_access, fail
from app.services.final_requests import broadcast_changed, supersede_pending

router = APIRouter(prefix="/api/exhibitions", tags=["Exhibitions"])
log = logging.getLogger("maru.api")


def poster_url(db: Session | None, row: Exhibition) -> str | None:
    """Temporary GET URL of the exhibition poster; None without a ready poster or without a bucket (the bucket stays private)."""
    if not db or not row.poster_asset_id or not get_settings().s3_bucket:
        return None
    asset = db.get(Asset, row.poster_asset_id)
    if not asset or asset.status != "ready":
        return None
    from app.api.assets_artworks import _s3
    return _s3().generate_presigned_url("get_object", Params={"Bucket": get_settings().s3_bucket, "Key": asset.object_key}, ExpiresIn=600)


def exhibition_dto(row: Exhibition):
    result = {
        "id": row.id, "ownerId": row.owner_id, "title": row.title,
        "description": row.description, "visibility": row.visibility,
        "widthM": row.width_m, "depthM": row.depth_m,
        "geometryVersion": row.geometry_version, "finalLayoutId": row.final_layout_id,
        "version": row.version,
    }
    url = poster_url(object_session(row), row)
    if url:
        result["posterUrl"] = url   # omitted, never null, when there is no poster
    return result


def can_view(db: Session, exhibition: Exhibition, user: User | None) -> bool:
    if exhibition.visibility == "public":
        return True
    if not user:
        return False
    if exhibition.owner_id == user.id:
        return True
    return db.scalar(select(Member.id).where(Member.exhibition_id == exhibition.id, Member.user_id == user.id)) is not None


@router.get("")
def list_exhibitions(scope: Literal["public", "mine"], pair=Depends(optional_session), db: Session = Depends(get_db)):
    user, _ = pair
    if scope == "mine" and not user:
        raise HTTPException(status_code=401, detail={"code": "UNAUTHENTICATED", "message": "로그인이 필요합니다."})
    if scope == "public":
        rows = db.scalars(select(Exhibition).where(Exhibition.visibility == "public")).all()
    else:
        rows = db.scalars(select(Exhibition).outerjoin(Member, Member.exhibition_id == Exhibition.id)
                          .where((Exhibition.owner_id == user.id) | (Member.user_id == user.id)).distinct()).all()
    return {"items": [exhibition_dto(row) for row in rows]}


@router.post("", status_code=201)
def create_exhibition(body: ExhibitionCreate, _: UserSession = Depends(csrf_session), user: User = Depends(current_user), db: Session = Depends(get_db)):
    exhibition_id, layout_id = str(uuid4()), str(uuid4())
    row = Exhibition(id=exhibition_id, owner_id=user.id, title=body.title.strip(), description=body.description,
                     width_m=body.widthM, depth_m=body.depthM, visibility="private", version=1, geometry_version=1,
                     final_layout_id=None)   # ADR-0016: nothing is final until the owner or an approval decides
    db.add(row)
    db.add(Layout(id=layout_id, exhibition_id=exhibition_id, name="A안", version=1))
    # The four boundary walls and default two-way opening are created atomically with the exhibition.
    # Walls run clockwise, so the base normal n=(-tz, tx) of every wall already points into the room;
    # frontSign * n must face the room (as in fixtures/scene.json), hence +1 for all four.
    walls = [
        Wall(id=f"{exhibition_id}-north", exhibition_id=exhibition_id, x1_m=0, z1_m=0, x2_m=body.widthM, z2_m=0, is_boundary=True, front_sign=1),
        Wall(id=f"{exhibition_id}-east", exhibition_id=exhibition_id, x1_m=body.widthM, z1_m=0, x2_m=body.widthM, z2_m=body.depthM, is_boundary=True, front_sign=1),
        Wall(id=f"{exhibition_id}-south", exhibition_id=exhibition_id, x1_m=body.widthM, z1_m=body.depthM, x2_m=0, z2_m=body.depthM, is_boundary=True, front_sign=1),
        Wall(id=f"{exhibition_id}-west", exhibition_id=exhibition_id, x1_m=0, z1_m=body.depthM, x2_m=0, z2_m=0, is_boundary=True, front_sign=1),
    ]
    db.add_all(walls)
    db.flush()
    db.add(Door(id=f"{exhibition_id}-entry", exhibition_id=exhibition_id, wall_id=walls[2].id,
                offset_m=1.0, width_m=0.9, height_m=2.1, role="both"))
    db.commit()
    return {"id": exhibition_id, "ownerId": user.id, "visibility": "private", "layoutId": layout_id}


@router.get("/{id}")
def get_exhibition(exhibition_id: Annotated[str, ApiPath(alias="id", min_length=1)], pair=Depends(optional_session), db: Session = Depends(get_db)):
    row = db.get(Exhibition, exhibition_id)
    user, _ = pair
    if not row:
        raise HTTPException(404, detail={"code": "NOT_FOUND", "message": "전시를 찾을 수 없습니다."})
    if not can_view(db, row, user):
        # Private resources do not reveal their existence to non-members.
        raise HTTPException(404, detail={"code": "NOT_FOUND", "message": "전시를 찾을 수 없습니다."})
    return exhibition_dto(row)


@router.patch("/{id}")
def patch_exhibition(exhibition_id: Annotated[str, ApiPath(alias="id", min_length=1)], body: ExhibitionPatch, _: UserSession = Depends(csrf_session),
                     user: User = Depends(current_user), db: Session = Depends(get_db)):
    row = db.get(Exhibition, exhibition_id)
    if not row: fail(404, "NOT_FOUND", "전시를 찾을 수 없습니다.")
    edit_access(db, row, user)
    if body.expectedVersion != row.version:
        fail(409, "VERSION_CONFLICT", "전시 정보가 수정되었습니다.", {"latestVersion": row.version})
    updates = body.model_dump(exclude_unset=True)
    if updates.get("posterAssetId") is not None:
        asset = db.get(Asset, updates["posterAssetId"])
        if not asset or asset.exhibition_id != row.id:
            fail(404, "NOT_FOUND", "이 전시에 올린 포스터 파일을 찾을 수 없습니다.")
        if asset.purpose != "poster" or asset.status != "ready":
            fail(409, "ASSET_NOT_READY", "업로드가 끝난 포스터 파일만 지정할 수 있습니다.")
    cas = db.execute(update(Exhibition).where(Exhibition.id == exhibition_id,
        Exhibition.version == body.expectedVersion).values(version=body.expectedVersion + 1).execution_options(synchronize_session=False))
    if cas.rowcount != 1:
        db.rollback()
        latest = db.scalar(select(Exhibition.version).where(Exhibition.id == exhibition_id))
        fail(409, "VERSION_CONFLICT", "전시 정보가 수정되었습니다.", {"latestVersion": latest})
    if "title" in updates: row.title = updates["title"].strip()
    if "description" in updates: row.description = updates["description"]
    if "posterAssetId" in updates: row.poster_asset_id = updates["posterAssetId"]   # explicit null removes the poster
    row.version = body.expectedVersion + 1
    db.commit(); db.refresh(row)
    return exhibition_dto(row)


@router.patch("/{id}/visibility")
async def set_visibility(exhibition_id: Annotated[str, ApiPath(alias="id", min_length=1)], body: VisibilityPatch, _: UserSession = Depends(csrf_session),
                         user: User = Depends(current_user), db: Session = Depends(get_db)):
    row = db.get(Exhibition, exhibition_id)
    if not row: fail(404, "NOT_FOUND", "전시를 찾을 수 없습니다.")
    if row.owner_id != user.id: fail(403, "FORBIDDEN", "전시 소유자만 공개 상태를 변경할 수 있습니다.")
    if body.expectedVersion != row.version:
        fail(409, "VERSION_CONFLICT", "전시 정보가 수정되었습니다.", {"latestVersion": row.version})
    if body.visibility == "public":
        layout = db.get(Layout, row.final_layout_id) if row.final_layout_id else None
        if not layout or layout.exhibition_id != row.id:
            fail(409, "FINAL_LAYOUT_REQUIRED", "공개 전에 같은 전시의 최종 시안을 지정해야 합니다.")
        if not db.scalar(select(Placement.id).where(Placement.layout_id == layout.id).limit(1)):
            fail(409, "FINAL_LAYOUT_EMPTY", "공개할 최종 시안에 작품 배치가 없습니다.")
        # ADR-0006: every artwork shown to the public must be approved by the owner.
        unapproved = db.scalars(select(Artwork.id).join(Placement, Placement.artwork_id == Artwork.id)
                                .where(Placement.layout_id == layout.id, Artwork.review_status != "approved")).all()
        if unapproved:
            fail(409, "ARTWORK_NOT_APPROVED", "최종 시안에 승인되지 않은 작품이 있습니다.", {"artworkIds": sorted(unapproved)})
    cas = db.execute(update(Exhibition).where(Exhibition.id == exhibition_id,
        Exhibition.version == body.expectedVersion).values(version=body.expectedVersion + 1).execution_options(synchronize_session=False))
    if cas.rowcount != 1:
        db.rollback()
        latest = db.scalar(select(Exhibition.version).where(Exhibition.id == exhibition_id))
        fail(409, "VERSION_CONFLICT", "전시 정보가 수정되었습니다.", {"latestVersion": latest})
    row.visibility = body.visibility; row.version = body.expectedVersion + 1
    db.commit()
    if row.visibility == "public":
        from app.ws.hub import hub
        await hub.revoke_editing_for_public_exhibition(row.id)
    return exhibition_dto(row)


def _remove_objects(exhibition_id: str, keys: list[str]) -> None:
    """ADR-0016: best effort after the rows are gone. Never raises; what could not be removed is only counted in the log."""
    bucket = get_settings().s3_bucket
    if not bucket or not keys:
        return
    left = len(keys)
    try:
        from app.api.assets_artworks import _s3
        s3 = _s3()
        for key in keys:
            try:
                s3.delete_object(Bucket=bucket, Key=key); left -= 1
            except Exception:
                pass
    except Exception:
        pass
    if left:
        log.error("exhibition_objects_orphaned", extra={"service": "api", "event": "exhibition_objects_orphaned",
                  "exhibitionId": exhibition_id, "errorCode": "S3_DELETE_FAILED", "count": left})


@router.delete("/{id}", status_code=204)
async def delete_exhibition(exhibition_id: Annotated[str, ApiPath(alias="id", min_length=1)], _: UserSession = Depends(csrf_session),
                            user: User = Depends(current_user), db: Session = Depends(get_db)):
    """ADR-0016: the owner removes a private exhibition for good, with everything under it."""
    row = db.get(Exhibition, exhibition_id)
    role = "owner" if row and row.owner_id == user.id else db.scalar(
        select(Member.role).where(Member.exhibition_id == exhibition_id, Member.user_id == user.id)) if row else None
    if not role: fail(404, "NOT_FOUND", "전시를 찾을 수 없습니다.")
    if role != "owner": fail(403, "FORBIDDEN", "전시 소유자만 전시를 삭제할 수 있습니다.")
    if row.visibility == "public": fail(409, "PUBLIC_LOCKED", "공개 중인 전시는 먼저 비공개로 바꿔야 삭제할 수 있습니다.")
    layouts = select(Layout.id).where(Layout.exhibition_id == exhibition_id)
    runs = select(SimulationRun.id).where(SimulationRun.exhibition_id == exhibition_id)
    keys = list(db.scalars(select(Asset.object_key).where(Asset.exhibition_id == exhibition_id)))
    for result in db.execute(select(SimulationResult.heatmap_s3_key, SimulationResult.path_s3_key,
                                    SimulationResult.replay_s3_key).where(SimulationResult.run_id.in_(runs))):
        keys += [key for key in result if key]
    visits = select(VisitSession.id).where(VisitSession.exhibition_id == exhibition_id)
    requests = select(FinalLayoutRequest.id).where(FinalLayoutRequest.exhibition_id == exhibition_id)
    # Children first, in an order every foreign key accepts (placements.wall_id and artworks.asset_id do not cascade),
    # and without relying on the database to cascade.
    for statement in (delete(EditLock).where(EditLock.layout_id.in_(layouts)), delete(Placement).where(Placement.layout_id.in_(layouts)),
                      delete(LayoutLighting).where(LayoutLighting.layout_id.in_(layouts)),
                      delete(SimulationResult).where(SimulationResult.run_id.in_(runs)), delete(VisitEvent).where(VisitEvent.session_id.in_(visits)),
                      delete(FinalRequestReport).where(FinalRequestReport.request_id.in_(requests)),
                      *(delete(model).where(model.exhibition_id == exhibition_id) for model in (
                          VisitSession, SimulationRun, FinalLayoutRequest, ChatSummary, ChatMessage, Invitation, Artwork, Door, Wall,
                          Asset, Layout, Member))):
        db.execute(statement.execution_options(synchronize_session=False))
    # The visibility is checked again in the delete itself, so going public at the same moment wins.
    gone = db.execute(delete(Exhibition).where(Exhibition.id == exhibition_id, Exhibition.visibility == "private")
                      .execution_options(synchronize_session=False))
    if gone.rowcount != 1:
        db.rollback(); fail(409, "PUBLIC_LOCKED", "공개 중인 전시는 먼저 비공개로 바꿔야 삭제할 수 있습니다.")
    db.commit()
    log.info("exhibition_deleted", extra={"service": "api", "event": "exhibition_deleted", "exhibitionId": exhibition_id})
    _remove_objects(exhibition_id, keys)
    from app.ws.hub import hub
    await hub.close_exhibition(exhibition_id)
    return Response(status_code=204)


@router.put("/{id}/final-layout")
async def set_final_layout(exhibition_id: Annotated[str, ApiPath(alias="id", min_length=1)], body: FinalLayoutWrite, _: UserSession = Depends(csrf_session),
                     user: User = Depends(current_user), db: Session = Depends(get_db)):
    row = db.get(Exhibition, exhibition_id)
    if not row: fail(404, "NOT_FOUND", "전시를 찾을 수 없습니다.")
    if row.owner_id != user.id: fail(403, "FORBIDDEN", "전시 소유자만 최종 시안을 지정할 수 있습니다.")
    if body.expectedVersion != row.version:
        fail(409, "VERSION_CONFLICT", "전시 정보가 수정되었습니다.", {"latestVersion": row.version})
    if body.layoutId is None:
        # ADR-0017: back to "nothing decided". A public exhibition always has a final layout.
        if row.visibility == "public": fail(409, "PUBLIC_LOCKED", "공개 중인 전시는 최종 시안을 비울 수 없습니다.")
        layout = None
    else:
        layout = db.get(Layout, body.layoutId)
        if not layout or layout.exhibition_id != row.id: fail(404, "NOT_FOUND", "전시의 시안을 찾을 수 없습니다.")
    cas = db.execute(update(Exhibition).where(Exhibition.id == exhibition_id,
        Exhibition.version == body.expectedVersion).values(version=body.expectedVersion + 1).execution_options(synchronize_session=False))
    if cas.rowcount != 1:
        db.rollback()
        latest = db.scalar(select(Exhibition.version).where(Exhibition.id == exhibition_id))
        fail(409, "VERSION_CONFLICT", "전시 정보가 수정되었습니다.", {"latestVersion": latest})
    row.final_layout_id = layout.id if layout else None; row.version = body.expectedVersion + 1
    # ADR-0010: the owner decided directly, so every pending approval request is closed. Clearing decides nothing, so they stay.
    superseded = supersede_pending(db, row.id) if layout else []
    db.commit(); db.refresh(row)
    await broadcast_changed(db, superseded)
    return exhibition_dto(row)


@router.get("/{id}/members")
def list_members(exhibition_id: Annotated[str, ApiPath(alias="id", min_length=1)], user: User = Depends(current_user), db: Session = Depends(get_db)):
    row = db.get(Exhibition, exhibition_id)
    if not row: fail(404, "NOT_FOUND", "전시를 찾을 수 없습니다.")
    if not can_view(db, row, user): fail(404, "NOT_FOUND", "전시를 찾을 수 없습니다.")
    owner = db.get(User, row.owner_id)
    members = db.execute(select(Member, User).join(User, User.id == Member.user_id).where(Member.exhibition_id == exhibition_id)).all()
    items = [{"userId": owner.id, "name": owner.name, "role": "owner"}]
    items.extend({"userId": member.user_id, "name": member_user.name, "role": member.role} for member, member_user in members)
    return {"items": items}


@router.patch("/{id}/members/{memberId}")
async def patch_member(exhibition_id: Annotated[str, ApiPath(alias="id", min_length=1)], member_id: Annotated[str, ApiPath(alias="memberId", min_length=1)], body: MemberRolePatch, _: UserSession = Depends(csrf_session),
                       user: User = Depends(current_user), db: Session = Depends(get_db)):
    row = db.get(Exhibition, exhibition_id)
    if not row: fail(404, "NOT_FOUND", "전시를 찾을 수 없습니다.")
    if row.owner_id != user.id: fail(403, "FORBIDDEN", "전시 소유자만 참여자 권한을 변경할 수 있습니다.")
    member = db.scalar(select(Member).where(Member.exhibition_id == exhibition_id,
                         (Member.id == member_id) | (Member.user_id == member_id)))
    if not member: fail(404, "NOT_FOUND", "참여자를 찾을 수 없습니다.")
    member.role = body.role; db.commit()
    if body.role == "view":
        from app.ws.hub import hub
        await hub.revoke_user(exhibition_id, member.user_id)
    return {"memberId": member.id, "role": member.role}


@router.delete("/{id}/members/{memberId}", status_code=204)
async def delete_member(exhibition_id: Annotated[str, ApiPath(alias="id", min_length=1)], member_id: Annotated[str, ApiPath(alias="memberId", min_length=1)], response: Response, _: UserSession = Depends(csrf_session),
                        user: User = Depends(current_user), db: Session = Depends(get_db)):
    row = db.get(Exhibition, exhibition_id)
    if not row: fail(404, "NOT_FOUND", "전시를 찾을 수 없습니다.")
    if row.owner_id != user.id: fail(403, "FORBIDDEN", "전시 소유자만 참여자를 제거할 수 있습니다.")
    member = db.scalar(select(Member).where(Member.exhibition_id == exhibition_id,
                         (Member.id == member_id) | (Member.user_id == member_id)))
    if not member: fail(404, "NOT_FOUND", "참여자를 찾을 수 없습니다.")
    target_user_id = member.user_id
    db.delete(member); db.commit()
    from app.ws.hub import hub
    await hub.revoke_user(exhibition_id, target_user_id)
    response.status_code = 204
