from datetime import datetime, timezone
from uuid import uuid4
import logging
import secrets
import json
from typing import Annotated

from botocore.exceptions import BotoCoreError, ClientError
from fastapi import APIRouter, Depends, HTTPException, Path as ApiPath, Response
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import get_settings
from app.database import get_db
from app.models import Asset, Artwork, Exhibition, Layout, Placement, User, UserSession
from app.schemas import ArtworkCreate, ArtworkPatch, ArtworkReview, UploadComplete, UploadInit
from app.security import current_user, csrf_session
from app.api.geometry_layout import edit_access, view_access, fail, artwork_dto

logger = logging.getLogger(__name__)
router = APIRouter(tags=["Assets", "Artworks"])

LIMITS = {
    "floorplan": {"image/png": 8 * 1024 * 1024, "image/jpeg": 8 * 1024 * 1024, "image/webp": 8 * 1024 * 1024},
    "artwork": {"image/png": 8 * 1024 * 1024, "image/jpeg": 8 * 1024 * 1024,
                "model/gltf-binary": 15 * 1024 * 1024, "video/mp4": 30 * 1024 * 1024},  # video: ADR-0006
    "poster": {"image/png": 8 * 1024 * 1024, "image/jpeg": 8 * 1024 * 1024},
}


def _s3():
    settings = get_settings()
    if not settings.s3_bucket:
        fail(503, "S3_NOT_CONFIGURED", "MARU_S3_BUCKET이 설정되지 않아 파일 저장소를 사용할 수 없습니다.")
    import boto3
    return boto3.client("s3", region_name=settings.aws_region)


def _validate_magic(mime: str, prefix: bytes, total_bytes: int) -> bool:
    if mime == "image/png": return prefix.startswith(b"\x89PNG\r\n\x1a\n")
    if mime == "image/jpeg": return prefix.startswith(b"\xff\xd8\xff")
    if mime == "image/webp": return len(prefix) >= 12 and prefix[:4] == b"RIFF" and prefix[8:12] == b"WEBP"
    if mime == "video/mp4":
        # ISO BMFF: first box is 'ftyp' with a sane size (ADR-0006).
        size = int.from_bytes(prefix[:4], "big") if len(prefix) >= 8 else 0
        return prefix[4:8] == b"ftyp" and 16 <= size <= min(total_bytes, 4096)
    return False


def _validate_glb(data: bytes, total_bytes: int) -> bool:
    if len(data) != total_bytes or len(data) < 20 or data[:4] != b"glTF":
        return False
    if int.from_bytes(data[4:8], "little") != 2 or int.from_bytes(data[8:12], "little") != total_bytes:
        return False
    offset = 12
    document = None
    while offset + 8 <= len(data):
        chunk_length = int.from_bytes(data[offset:offset+4], "little")
        chunk_type = int.from_bytes(data[offset+4:offset+8], "little")
        offset += 8
        if offset + chunk_length > len(data):
            return False
        if chunk_type == 0x4E4F534A and document is None:
            try:
                document = json.loads(data[offset:offset+chunk_length].rstrip(b" \t\r\n\x00"))
            except (UnicodeDecodeError, json.JSONDecodeError):
                return False
        offset += chunk_length
    if offset != len(data) or not isinstance(document, dict):
        return False
    def contains_external_uri(value):
        if isinstance(value, dict):
            for key, child in value.items():
                if key == "uri" and isinstance(child, str) and not child.startswith("data:"):
                    return True
                if contains_external_uri(child):
                    return True
        elif isinstance(value, list):
            return any(contains_external_uri(child) for child in value)
        return False
    return not contains_external_uri(document)


@router.post("/api/assets/uploads", status_code=201)
def start_upload(body: UploadInit, _: UserSession = Depends(csrf_session), user: User = Depends(current_user), db: Session = Depends(get_db)):
    exhibition = db.get(Exhibition, body.exhibitionId)
    if not exhibition: fail(404, "NOT_FOUND", "전시를 찾을 수 없습니다.")
    edit_access(db, exhibition, user)
    max_bytes = LIMITS[body.purpose].get(body.mimeType)
    if not max_bytes or body.sizeBytes > max_bytes:
        fail(422, "INVALID_FILE", "해당 용도의 파일 형식 또는 크기 제한을 확인해 주세요.", {"purpose": body.purpose})
    if body.mimeType == "model/gltf-binary" and not body.filename.lower().endswith(".glb"):
        fail(422, "INVALID_FILE", "3D 작품 파일은 GLB 확장자여야 합니다.")
    if body.purpose == "artwork" and body.mimeType.startswith("image/") and not body.filename.lower().endswith((".png", ".jpg", ".jpeg")):
        fail(422, "INVALID_FILE", "작품 이미지는 PNG 또는 JPEG만 지원합니다.")
    if body.mimeType == "video/mp4" and not body.filename.lower().endswith(".mp4"):
        fail(422, "INVALID_FILE", "영상 작품 파일은 MP4 확장자여야 합니다.")
    if body.purpose == "floorplan" and body.mimeType == "image/webp" and not body.filename.lower().endswith(".webp"):
        fail(422, "INVALID_FILE", "도면 파일 확장자와 MIME 형식이 일치하지 않습니다.")
    asset_id = str(uuid4())
    # Original filenames remain display metadata; S3 keys are random and private.
    key = f"exhibitions/{exhibition.id}/assets/{secrets.token_urlsafe(32)}"
    asset = Asset(id=asset_id, exhibition_id=exhibition.id, object_key=key,
                  filename=body.filename, mime_type=body.mimeType, size_bytes=body.sizeBytes,
                  purpose=body.purpose, status="pending")
    db.add(asset); db.commit()
    try:
        url = _s3().generate_presigned_url("put_object", Params={"Bucket": get_settings().s3_bucket,
            "Key": key, "ContentType": body.mimeType}, ExpiresIn=300, HttpMethod="PUT")
    except (ClientError, BotoCoreError) as exc:
        logger.exception("S3 presign failed for asset %s", asset_id)
        db.delete(asset); db.commit()
        fail(503, "UPLOAD_UNAVAILABLE", "파일 업로드 URL을 발급하지 못했습니다.")
    return {"assetId": asset_id, "uploadUrl": url, "objectKey": key, "expiresInSec": 300,
            "requiredHeaders": {"Content-Type": body.mimeType}}


@router.post("/api/assets/{assetId}/complete")
def complete_upload(asset_id: Annotated[str, ApiPath(alias="assetId", min_length=1)], body: UploadComplete, _: UserSession = Depends(csrf_session), user: User = Depends(current_user), db: Session = Depends(get_db)):
    asset = db.get(Asset, asset_id)
    if not asset: fail(404, "NOT_FOUND", "파일을 찾을 수 없습니다.")
    exhibition = db.get(Exhibition, asset.exhibition_id); edit_access(db, exhibition, user)
    if body.sizeBytes != asset.size_bytes:
        fail(422, "INVALID_FILE", "업로드한 크기가 선언한 크기와 다릅니다.")
    try:
        s3 = _s3(); bucket = get_settings().s3_bucket
        head = s3.head_object(Bucket=bucket, Key=asset.object_key)
        valid = head.get("ContentLength") == asset.size_bytes and head.get("ContentType") == asset.mime_type
        if valid and asset.mime_type == "model/gltf-binary":
            glb = s3.get_object(Bucket=bucket, Key=asset.object_key)["Body"].read(asset.size_bytes + 1)
            valid = asset.filename.lower().endswith(".glb") and _validate_glb(glb, asset.size_bytes)
        elif valid:
            obj = s3.get_object(Bucket=bucket, Key=asset.object_key, Range="bytes=0-31")
            valid = _validate_magic(asset.mime_type, obj["Body"].read(32), asset.size_bytes)
    except (ClientError, BotoCoreError, OSError):
        logger.exception("S3 verification failed for asset %s", asset_id)
        asset.status = "failed"; db.commit()
        fail(422, "ASSET_VERIFICATION_FAILED", "파일의 S3 객체, 크기, MIME 또는 signature 검증에 실패했습니다.")
    if not valid:
        asset.status = "failed"; db.commit()
        fail(422, "ASSET_VERIFICATION_FAILED", "파일의 크기, MIME 또는 signature 검증에 실패했습니다.")
    asset.status = "ready"; db.commit()
    return {"assetId": asset.id, "status": "ready"}


@router.get("/api/assets/{assetId}/read-url")
def asset_read_url(asset_id: Annotated[str, ApiPath(alias="assetId", min_length=1)], user: User = Depends(current_user), db: Session = Depends(get_db)):
    asset = db.get(Asset, asset_id)
    if not asset: fail(404, "NOT_FOUND", "파일을 찾을 수 없습니다.")
    if asset.status != "ready": fail(409, "ASSET_NOT_READY", "검증 완료된 파일만 열 수 있습니다.")
    exhibition = db.get(Exhibition, asset.exhibition_id)
    if exhibition.visibility != "public": view_access(db, exhibition, user)
    try:
        url = _s3().generate_presigned_url("get_object", Params={"Bucket": get_settings().s3_bucket,
            "Key": asset.object_key}, ExpiresIn=600)
    except (ClientError, BotoCoreError):
        logger.exception("S3 read URL failed for asset %s", asset_id)
        fail(503, "ASSET_READ_UNAVAILABLE", "파일 URL을 발급하지 못했습니다.")
    return {"url": url, "expiresInSec": 600}


@router.get("/api/exhibitions/{id}/artworks")
def list_artworks(exhibition_id: Annotated[str, ApiPath(alias="id", min_length=1)], user: User = Depends(current_user), db: Session = Depends(get_db)):
    exhibition = db.get(Exhibition, exhibition_id)
    if not exhibition: fail(404, "NOT_FOUND", "전시를 찾을 수 없습니다.")
    view_access(db, exhibition, user)
    rows = db.scalars(select(Artwork).where(Artwork.exhibition_id == exhibition_id)).all()
    return {"items": [artwork_dto(db, art) for art in rows]}


async def _announce(exhibition_id: str, artwork_id: str, review_status: str, review_note: str | None) -> None:
    """Tell everyone in the exhibition that the catalogue changed (new, renamed/described or deleted artwork).

    There is no separate catalogue event in the WS protocol; `artwork.reviewed` already means "this artwork's
    record changed, read the scene again", and clients do exactly that. The payload keeps its contract shape.
    """
    from app.ws.hub import hub
    await hub.broadcast(exhibition_id, "artwork.reviewed",
                        {"artworkId": artwork_id, "reviewStatus": review_status, "reviewNote": review_note})


@router.post("/api/exhibitions/{id}/artworks", status_code=201)
async def create_artwork(exhibition_id: Annotated[str, ApiPath(alias="id", min_length=1)], body: ArtworkCreate, _: UserSession = Depends(csrf_session), user: User = Depends(current_user), db: Session = Depends(get_db)):
    exhibition = db.get(Exhibition, exhibition_id)
    if not exhibition: fail(404, "NOT_FOUND", "전시를 찾을 수 없습니다.")
    edit_access(db, exhibition, user)
    asset = db.get(Asset, body.assetId)
    if not asset or asset.exhibition_id != exhibition_id: fail(404, "NOT_FOUND", "파일을 찾을 수 없습니다.")
    if asset.status != "ready" or asset.purpose != "artwork": fail(409, "ASSET_NOT_READY", "업로드·검증 완료된 작품 파일이 필요합니다.")
    if body.kind == "sculpture" and asset.mime_type not in {"model/gltf-binary", "application/octet-stream"}:
        fail(422, "INVALID_ARTWORK", "조각 작품은 GLB 파일을 사용해야 합니다.")
    if body.kind == "video" and asset.mime_type != "video/mp4":
        fail(422, "INVALID_ARTWORK", "영상 작품은 MP4 파일을 사용해야 합니다.")
    if body.kind in {"painting", "photo"} and not asset.mime_type.startswith("image/"):
        fail(422, "INVALID_ARTWORK", "회화와 사진 작품은 이미지 파일을 사용해야 합니다.")
    # ADR-0009: per-artwork approval was dropped from the product; every upload (owner or edit member) is approved.
    art = Artwork(id=str(uuid4()), exhibition_id=exhibition_id, title=body.title.strip(), kind=body.kind, asset_id=asset.id,
                  review_status="approved")
    db.add(art); db.commit(); db.refresh(art)
    await _announce(exhibition_id, art.id, art.review_status, art.review_note)
    return artwork_dto(db, art)


@router.patch("/api/exhibitions/{id}/artworks/{artworkId}")
async def patch_artwork(
    exhibition_id: Annotated[str, ApiPath(alias="id", min_length=1)],
    artwork_id: Annotated[str, ApiPath(alias="artworkId", min_length=1)],
    body: ArtworkPatch,
    _: UserSession = Depends(csrf_session),
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
):
    exhibition = db.get(Exhibition, exhibition_id)
    if not exhibition:
        fail(404, "NOT_FOUND", "전시를 찾을 수 없습니다.")
    edit_access(db, exhibition, user)
    artwork = db.get(Artwork, artwork_id)
    if not artwork or artwork.exhibition_id != exhibition.id:
        fail(404, "NOT_FOUND", "작품을 찾을 수 없습니다.")
    title = body.title.strip()
    if not title:
        fail(422, "INVALID_ARTWORK", "작품 이름을 입력해 주세요.")
    artwork.title = title
    if body.description is not None:   # ADR-0009: omitted keeps the current description, "" clears it
        artwork.description = body.description.strip()
    db.commit()
    db.refresh(artwork)
    await _announce(exhibition.id, artwork.id, artwork.review_status or "approved", artwork.review_note)
    return artwork_dto(db, artwork)


@router.delete("/api/exhibitions/{id}/artworks/{artworkId}", status_code=204)
async def delete_artwork(
    exhibition_id: Annotated[str, ApiPath(alias="id", min_length=1)],
    artwork_id: Annotated[str, ApiPath(alias="artworkId", min_length=1)],
    response: Response,
    _: UserSession = Depends(csrf_session),
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
):
    exhibition = db.get(Exhibition, exhibition_id)
    if not exhibition:
        fail(404, "NOT_FOUND", "전시를 찾을 수 없습니다.")
    edit_access(db, exhibition, user)
    artwork = db.get(Artwork, artwork_id)
    if not artwork or artwork.exhibition_id != exhibition.id:
        fail(404, "NOT_FOUND", "작품을 찾을 수 없습니다.")
    placed = db.scalar(
        select(Placement.id)
        .join(Layout, Layout.id == Placement.layout_id)
        .where(Layout.exhibition_id == exhibition.id, Placement.artwork_id == artwork.id)
        .limit(1)
    )
    if placed:
        fail(409, "ARTWORK_PLACED", "모든 시안에서 작품 배치를 제거한 뒤 작품을 삭제해 주세요.")
    gone = (artwork.id, artwork.review_status or "approved", artwork.review_note)
    db.delete(artwork)
    db.commit()
    await _announce(exhibition.id, *gone)
    response.status_code = 204


@router.post("/api/exhibitions/{id}/artworks/{artworkId}/review")
async def review_artwork(exhibition_id: Annotated[str, ApiPath(alias="id", min_length=1)],
                         artwork_id: Annotated[str, ApiPath(alias="artworkId", min_length=1)], body: ArtworkReview,
                         _: UserSession = Depends(csrf_session), user: User = Depends(current_user), db: Session = Depends(get_db)):
    """ADR-0006: only the exhibition owner approves or rejects; rejection needs a reason."""
    exhibition = db.get(Exhibition, exhibition_id)
    if not exhibition: fail(404, "NOT_FOUND", "전시를 찾을 수 없습니다.")
    view_access(db, exhibition, user)
    if exhibition.owner_id != user.id: fail(403, "FORBIDDEN", "전시 소유자만 작품을 승인·반려할 수 있습니다.")
    if exhibition.visibility == "public": fail(409, "PUBLIC_LOCKED", "공개 중인 전시는 편집할 수 없습니다.")
    art = db.get(Artwork, artwork_id)
    if not art or art.exhibition_id != exhibition.id: fail(404, "NOT_FOUND", "작품을 찾을 수 없습니다.")
    note = body.note.strip() if body.note else None
    if body.decision == "rejected" and not note:
        fail(422, "REVIEW_NOTE_REQUIRED", "반려 사유를 입력해 주세요.")
    art.review_status, art.review_note = body.decision, note
    art.reviewed_by, art.reviewed_at = user.id, datetime.now(timezone.utc)
    db.commit(); db.refresh(art)
    from app.ws.hub import hub
    await hub.broadcast(exhibition.id, "artwork.reviewed",
                        {"artworkId": art.id, "reviewStatus": art.review_status, "reviewNote": art.review_note})
    return artwork_dto(db, art)
