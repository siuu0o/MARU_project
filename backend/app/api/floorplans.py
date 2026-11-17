import logging
from typing import Annotated

from botocore.exceptions import BotoCoreError, ClientError
from fastapi import APIRouter, Depends, HTTPException, Path as ApiPath
from sqlalchemy.orm import Session

from app.api.assets_artworks import _s3
from app.api.geometry_layout import edit_access, fail
from app.config import get_settings
from app.database import get_db
from app.models import Asset, Exhibition, User, UserSession
from app.schemas import FloorplanAnalyze
from app.security import current_user, csrf_session
from app.services.floorplan import detect_wall_candidates

logger = logging.getLogger(__name__)
router = APIRouter(tags=["Geometry"])


@router.post("/api/exhibitions/{id}/floorplans/analyze")
def analyze_floorplan(
    exhibition_id: Annotated[str, ApiPath(alias="id", min_length=1)],
    body: FloorplanAnalyze,
    _: UserSession = Depends(csrf_session),
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
):
    exhibition = db.get(Exhibition, exhibition_id)
    if not exhibition:
        fail(404, "NOT_FOUND", "전시를 찾을 수 없습니다.")
    edit_access(db, exhibition, user)
    asset = db.get(Asset, body.assetId)
    if not asset or asset.exhibition_id != exhibition_id:
        fail(404, "NOT_FOUND", "도면 파일을 찾을 수 없습니다.")
    if asset.purpose != "floorplan" or asset.status != "ready":
        fail(409, "ASSET_NOT_READY", "검증 완료된 도면 파일이 필요합니다.")
    if asset.mime_type not in {"image/png", "image/jpeg", "image/webp"}:
        fail(422, "INVALID_FILE", "도면은 PNG, JPEG 또는 WebP 이미지여야 합니다.")
    if asset.size_bytes > 8 * 1024 * 1024:
        fail(422, "INVALID_FILE", "도면 파일은 8MB 이하여야 합니다.")
    bucket = get_settings().s3_bucket
    try:
        s3 = _s3()
        head = s3.head_object(Bucket=bucket, Key=asset.object_key)
        if head.get("ContentLength") != asset.size_bytes or head.get("ContentType") != asset.mime_type:
            fail(422, "ASSET_VERIFICATION_FAILED", "S3 도면의 크기 또는 MIME 형식이 저장된 정보와 다릅니다.")
        payload = s3.get_object(Bucket=bucket, Key=asset.object_key)["Body"].read(asset.size_bytes + 1)
    except HTTPException:
        raise
    except (ClientError, BotoCoreError, OSError):
        logger.exception("Floorplan download failed for asset %s", asset.id)
        fail(503, "FLOORPLAN_UNAVAILABLE", "S3에서 도면을 가져오지 못했습니다.")
    if len(payload) != asset.size_bytes:
        fail(422, "ASSET_VERIFICATION_FAILED", "S3 도면의 실제 크기가 일치하지 않습니다.")
    try:
        candidates, warnings = detect_wall_candidates(
            payload, body.widthM, body.depthM, body.imageBoundsPx.model_dump()
        )
    except ValueError as exc:
        fail(422, "INVALID_FLOORPLAN", str(exc))
    except Exception:
        logger.exception("OpenCV floorplan analysis failed for asset %s", asset.id)
        fail(422, "INVALID_FLOORPLAN", "도면을 분석할 수 없습니다.")
    # This endpoint intentionally does not persist a floorplan or change geometryVersion.
    return {"wallCandidates": candidates, "warnings": warnings}
