from datetime import datetime, timedelta, timezone
import secrets
from typing import Annotated
from uuid import uuid4

from fastapi import APIRouter, Depends, Path as ApiPath
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.api.geometry_layout import fail, geometry_dto, layout_dto, layout_lighting, placement_dto, artwork_dto
from app.database import get_db
from app.models import Artwork, Exhibition, Layout, Placement, VisitEvent, VisitSession
from app.schemas import EmptyBody, VisitEvents, VisitStart
from app.security import hash_token

router = APIRouter(tags=["Visitors"])
visitor_bearer = HTTPBearer(scheme_name="visitorBearer", bearerFormat="opaque", auto_error=False)
CONSENT_VERSION = "v1"
VISIT_TTL_DAYS = 7


def _public_exhibition(db: Session, exhibition_id: str):
    exhibition = db.get(Exhibition, exhibition_id)
    if not exhibition or exhibition.visibility != "public" or not exhibition.final_layout_id:
        fail(404, "NOT_FOUND", "공개 전시를 찾을 수 없습니다.")
    layout = db.get(Layout, exhibition.final_layout_id)
    if not layout or layout.exhibition_id != exhibition.id:
        fail(404, "NOT_FOUND", "공개 전시를 찾을 수 없습니다.")
    return exhibition, layout


def _session(db: Session, session_id: str, credentials: HTTPAuthorizationCredentials | None,
             allow_inactive: bool = False) -> VisitSession:
    if not credentials or credentials.scheme.lower() != "bearer":
        fail(401, "UNAUTHENTICATED", "유효한 방문 토큰이 필요합니다.")
    token_hash = hash_token(credentials.credentials)
    row = db.scalar(select(VisitSession).where(VisitSession.id == session_id, VisitSession.token_hash == token_hash))
    now = datetime.now(timezone.utc)
    if not row:
        fail(404, "NOT_FOUND", "방문 세션을 찾을 수 없습니다.")
    expires = row.expires_at if row.expires_at.tzinfo else row.expires_at.replace(tzinfo=timezone.utc)
    if not allow_inactive and (expires <= now or row.ended_at is not None):
        fail(401, "VISIT_EXPIRED", "방문 세션이 만료되었거나 종료되었습니다.")
    if not allow_inactive:
        exhibition = db.get(Exhibition, row.exhibition_id)
        if not exhibition or exhibition.visibility != "public" or exhibition.final_layout_id != row.layout_id:
            fail(404, "NOT_FOUND", "공개 전시를 찾을 수 없습니다.")
    return row


@router.get("/api/public/exhibitions/{id}")
def public_intro(exhibition_id: Annotated[str, ApiPath(alias="id", min_length=1)], db: Session = Depends(get_db)):
    exhibition, layout = _public_exhibition(db, exhibition_id)
    result = {"exhibitionId": exhibition.id, "title": exhibition.title, "description": exhibition.description,
              "finalLayoutId": layout.id}
    if exhibition.poster_asset_id:
        from app.models import Asset
        from app.config import get_settings
        asset = db.get(Asset, exhibition.poster_asset_id)
        if asset and asset.status == "ready" and get_settings().s3_bucket:
            from app.api.assets_artworks import _s3
            result["posterUrl"] = _s3().generate_presigned_url("get_object", Params={"Bucket": get_settings().s3_bucket,
                                                "Key": asset.object_key}, ExpiresIn=600)
    return result


@router.post("/api/visits/start", status_code=201)
def start_visit(body: VisitStart, db: Session = Depends(get_db)):
    if not body.consent.accepted:
        fail(403, "CONSENT_REQUIRED", "동의 후 입장할 수 있습니다.")
    if body.consent.version != CONSENT_VERSION:
        fail(409, "CONSENT_VERSION_MISMATCH", "최신 동의 안내를 확인해 주세요.")
    exhibition, layout = _public_exhibition(db, body.exhibitionId)
    now = datetime.now(timezone.utc)
    db.execute(delete(VisitSession).where(VisitSession.expires_at < now))
    token = secrets.token_urlsafe(32)
    expires = now + timedelta(days=VISIT_TTL_DAYS)
    row = VisitSession(id=str(uuid4()), exhibition_id=exhibition.id, layout_id=layout.id,
                       token_hash=hash_token(token), consent_version=body.consent.version,
                       consented_at=now, expires_at=expires)
    db.add(row)
    db.commit()
    return {"sessionId": row.id, "visitToken": token, "layoutId": layout.id, "expiresAt": expires.isoformat()}


@router.get("/api/visits/{sessionId}/scene")
def visit_scene(session_id: Annotated[str, ApiPath(alias="sessionId", min_length=1)],
                credentials: HTTPAuthorizationCredentials | None = Depends(visitor_bearer),
                db: Session = Depends(get_db)):
    visit = _session(db, session_id, credentials)
    exhibition = db.get(Exhibition, visit.exhibition_id)
    layout = db.get(Layout, visit.layout_id)
    if not exhibition or not layout:
        fail(404, "NOT_FOUND", "공개 전시를 찾을 수 없습니다.")
    # ADR-0006: visitors only ever see approved artworks, and never internal review notes.
    artworks = db.scalars(select(Artwork).where(Artwork.exhibition_id == exhibition.id, Artwork.review_status == "approved")
                          .order_by(Artwork.id)).all()
    placements = db.scalars(select(Placement).where(Placement.layout_id == layout.id).order_by(Placement.artwork_id)).all()
    from app.api.exhibitions import exhibition_dto
    scene = {"exhibition": exhibition_dto(exhibition), "geometry": geometry_dto(db, exhibition),
             "layout": layout_dto(layout), "artworks": [{**artwork_dto(db, art), "reviewNote": None} for art in artworks],
             "placements": [placement_dto(p) for p in placements], "lighting": layout_lighting(db, layout.id)[1],
             "issuedAt": datetime.now(timezone.utc).isoformat()}
    from jsonschema import Draft202012Validator, FormatChecker
    from app.api.geometry_layout import scene_schema
    errors = list(Draft202012Validator(scene_schema(), format_checker=FormatChecker()).iter_errors(scene))
    if errors:
        fail(500, "SCENE_CONTRACT_VIOLATION", "생성된 Scene이 공통 계약을 만족하지 않습니다.",
             {"validationErrors": [error.message for error in errors[:10]]})
    return scene


@router.post("/api/visits/{sessionId}/events", status_code=202)
def record_events(session_id: Annotated[str, ApiPath(alias="sessionId", min_length=1)], body: VisitEvents,
                  credentials: HTTPAuthorizationCredentials | None = Depends(visitor_bearer),
                  db: Session = Depends(get_db)):
    visit = _session(db, session_id, credentials)
    recent = db.scalar(select(VisitEvent.id).where(VisitEvent.session_id == visit.id,
                       VisitEvent.created_at >= datetime.now(timezone.utc) - timedelta(minutes=1)).limit(600))
    if recent:
        count = len(db.scalars(select(VisitEvent.id).where(VisitEvent.session_id == visit.id,
                          VisitEvent.created_at >= datetime.now(timezone.utc) - timedelta(minutes=1))).all())
        if count + len(body.events) > 600:
            fail(429, "RATE_LIMITED", "방문 기록 전송 횟수를 줄여 주세요.")
    exhibition = db.get(Exhibition, visit.exhibition_id)
    for event in body.events:
        if event.xM > exhibition.width_m or event.zM > exhibition.depth_m:
            fail(422, "INVALID_EVENT", "관람 좌표가 전시장 범위를 벗어났습니다.")
        if event.type != "position":
            if not event.artworkId:
                fail(422, "INVALID_EVENT", "작품 열람 이벤트에는 artworkId가 필요합니다.")
            artwork = db.get(Artwork, event.artworkId)
            if not artwork or artwork.exhibition_id != visit.exhibition_id:
                fail(422, "INVALID_EVENT", "작품 열람 이벤트의 작품이 전시에 속하지 않습니다.")
        db.add(VisitEvent(id=str(uuid4()), session_id=visit.id, t_sec=event.tSec, x_m=event.xM,
                          z_m=event.zM, event_type=event.type, artwork_id=event.artworkId))
    db.commit()
    return {"accepted": len(body.events)}


@router.post("/api/visits/{sessionId}/finish")
def finish_visit(session_id: Annotated[str, ApiPath(alias="sessionId", min_length=1)],
                 body: EmptyBody,
                 credentials: HTTPAuthorizationCredentials | None = Depends(visitor_bearer),
                 db: Session = Depends(get_db)):
    visit = _session(db, session_id, credentials)
    visit.ended_at = datetime.now(timezone.utc)
    db.commit()
    return {"status": "finished"}


@router.post("/api/visits/{sessionId}/revoke")
def revoke_visit(session_id: Annotated[str, ApiPath(alias="sessionId", min_length=1)],
                 body: EmptyBody,
                 credentials: HTTPAuthorizationCredentials | None = Depends(visitor_bearer),
                 db: Session = Depends(get_db)):
    visit = _session(db, session_id, credentials, allow_inactive=True)
    db.execute(delete(VisitEvent).where(VisitEvent.session_id == visit.id))
    db.execute(delete(VisitSession).where(VisitSession.id == visit.id))
    db.commit()
    return {"deleted": True}
