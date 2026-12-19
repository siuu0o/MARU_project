"""ADR-0010 final-layout approval requests (request -> approve/reject) with ADR-0011 reports."""
from datetime import datetime, timezone
from typing import Annotated, Literal
from uuid import uuid4

from fastapi import APIRouter, Depends, Path as ApiPath, Query
from sqlalchemy import select, update
from sqlalchemy.orm import Session

from app.api.exhibitions import exhibition_dto
from app.api.geometry_layout import fail
from app.database import get_db
from app.models import ChatSummary, Exhibition, FinalLayoutRequest, FinalRequestReport, Layout, Member, User, UserSession
from app.schemas import FinalReportRegenerate, FinalRequestCreate, FinalRequestDecision
from app.security import csrf_session, current_user
from app.services.final_requests import broadcast_changed, request_dto, supersede_pending

router = APIRouter(prefix="/api/exhibitions/{id}/final-layout/requests", tags=["Exhibitions"])

ExhibitionId = Annotated[str, ApiPath(alias="id", min_length=1)]
RequestId = Annotated[str, ApiPath(alias="requestId", min_length=1)]
Status = Literal["pending", "approved", "rejected", "withdrawn", "superseded"]
MAX_REGENERATIONS = 3


def _member(db: Session, exhibition_id: str, user: User) -> tuple[Exhibition, str]:
    """Return (exhibition, role). Non-members get 404 so private exhibitions stay hidden."""
    exhibition = db.get(Exhibition, exhibition_id)
    if exhibition and exhibition.owner_id == user.id:
        return exhibition, "owner"
    role = db.scalar(select(Member.role).where(Member.exhibition_id == exhibition_id,
                                               Member.user_id == user.id)) if exhibition else None
    if not role:
        fail(404, "NOT_FOUND", "전시를 찾을 수 없습니다.")
    return exhibition, role


def _request(db: Session, exhibition_id: str, request_id: str) -> FinalLayoutRequest:
    row = db.get(FinalLayoutRequest, request_id)
    if not row or row.exhibition_id != exhibition_id:
        fail(404, "NOT_FOUND", "승인 요청을 찾을 수 없습니다.")
    return row


def _public_lock(exhibition: Exhibition):
    if exhibition.visibility == "public":
        fail(409, "PUBLIC_LOCKED", "공개 중인 전시는 최종 시안을 바꿀 수 없습니다.")


def _closed():
    fail(409, "REQUEST_CLOSED", "이미 처리되었거나 철회된 요청입니다.")


def _close(db: Session, row: FinalLayoutRequest, **values) -> bool:
    """Compare-and-set pending -> a closed status; False when another request closed it first."""
    changed = db.execute(update(FinalLayoutRequest).where(FinalLayoutRequest.id == row.id,
                         FinalLayoutRequest.status == "pending").values(decided_at=datetime.now(timezone.utc), **values)
                         .execution_options(synchronize_session=False))
    return changed.rowcount == 1


@router.get("")
def list_requests(exhibition_id: ExhibitionId, status: Annotated[Status | None, Query()] = None,
                  user: User = Depends(current_user), db: Session = Depends(get_db)):
    _member(db, exhibition_id, user)
    query = select(FinalLayoutRequest).where(FinalLayoutRequest.exhibition_id == exhibition_id)
    if status:
        query = query.where(FinalLayoutRequest.status == status)
    rows = db.scalars(query.order_by(FinalLayoutRequest.created_at.desc(), FinalLayoutRequest.id).limit(50)).all()
    return {"items": [request_dto(db, row) for row in rows]}


@router.post("", status_code=201)
async def create_request(exhibition_id: ExhibitionId, body: FinalRequestCreate, _: UserSession = Depends(csrf_session),
                         user: User = Depends(current_user), db: Session = Depends(get_db)):
    exhibition, role = _member(db, exhibition_id, user)
    _public_lock(exhibition)
    if role != "edit":
        fail(403, "FORBIDDEN", "편집 멤버만 최종 시안을 요청할 수 있습니다. 소유자는 바로 확정할 수 있습니다.")
    layout = db.get(Layout, body.layoutId)
    if not layout or layout.exhibition_id != exhibition.id:
        fail(404, "NOT_FOUND", "전시의 시안을 찾을 수 없습니다.")
    if exhibition.final_layout_id == layout.id:
        fail(409, "LAYOUT_ALREADY_FINAL", "이미 최종 시안입니다.")
    pending = db.scalar(select(FinalLayoutRequest.id).where(FinalLayoutRequest.exhibition_id == exhibition.id,
                        FinalLayoutRequest.layout_id == layout.id, FinalLayoutRequest.status == "pending"))
    if pending:
        fail(409, "REQUEST_PENDING", "이 시안에는 이미 대기 중인 승인 요청이 있습니다.", {"requestId": pending})
    if body.chatSummaryId is not None:
        linked = db.get(ChatSummary, body.chatSummaryId)
        if not linked or linked.exhibition_id != exhibition.id or linked.status != "ready":
            fail(409, "SUMMARY_NOT_READY", "채팅 요약이 준비되지 않았습니다. 요약을 다시 만든 뒤 요청해 주세요.")
    row = FinalLayoutRequest(id=str(uuid4()), exhibition_id=exhibition.id, layout_id=layout.id,
                             layout_name=layout.name, layout_version=layout.version, requested_by=user.id,
                             message=body.message.strip(), status="pending")
    db.add(row)
    db.flush()
    # ADR-0011: the request is received together with its report; the worker fills it in.
    db.add(FinalRequestReport(request_id=row.id, status="queued", chat_summary_id=body.chatSummaryId,
                              include_chat=body.includeChat and body.chatSummaryId is None))
    db.commit(); db.refresh(row)
    await broadcast_changed(db, [row])
    return request_dto(db, row)


@router.post("/{requestId}/decision")
async def decide_request(exhibition_id: ExhibitionId, request_id: RequestId, body: FinalRequestDecision,
                         _: UserSession = Depends(csrf_session), user: User = Depends(current_user),
                         db: Session = Depends(get_db)):
    exhibition, role = _member(db, exhibition_id, user)
    if role != "owner":
        fail(403, "FORBIDDEN", "전시 소유자만 승인하거나 반려할 수 있습니다.")
    row = _request(db, exhibition_id, request_id)
    _public_lock(exhibition)
    if row.status != "pending":
        _closed()
    changed = [row]
    if body.decision == "rejected":
        note = (body.note or "").strip()
        if not note:
            fail(422, "DECISION_NOTE_REQUIRED", "반려 사유를 입력해 주세요.")
        if not _close(db, row, status="rejected", decision_note=note, decided_by=user.id):
            db.rollback(); _closed()
    else:
        if body.expectedVersion != exhibition.version:
            fail(409, "VERSION_CONFLICT", "전시 정보가 수정되었습니다.", {"latestVersion": exhibition.version})
        layout = db.get(Layout, row.layout_id)
        if not layout or layout.exhibition_id != exhibition.id:
            _closed()
        if layout.version != row.layout_version:
            # The owner must not approve an arrangement that changed after the request (and its report).
            fail(409, "LAYOUT_CHANGED", "요청 뒤에 시안 배치가 바뀌었습니다. 새 요청을 받아 주세요.",
                 {"requestedVersion": row.layout_version, "latestVersion": layout.version})
        cas = db.execute(update(Exhibition).where(Exhibition.id == exhibition.id,
                         Exhibition.version == body.expectedVersion)
                         .values(version=body.expectedVersion + 1, final_layout_id=layout.id)
                         .execution_options(synchronize_session=False))
        if cas.rowcount != 1:
            db.rollback()
            latest = db.scalar(select(Exhibition.version).where(Exhibition.id == exhibition.id))
            fail(409, "VERSION_CONFLICT", "전시 정보가 수정되었습니다.", {"latestVersion": latest})
        if not _close(db, row, status="approved", decided_by=user.id):
            db.rollback(); _closed()
        changed += supersede_pending(db, exhibition.id, except_id=row.id)
    db.commit()
    db.refresh(row); db.refresh(exhibition)
    await broadcast_changed(db, changed)
    return {"request": request_dto(db, row), "exhibition": exhibition_dto(exhibition)}


@router.delete("/{requestId}")
async def withdraw_request(exhibition_id: ExhibitionId, request_id: RequestId, _: UserSession = Depends(csrf_session),
                           user: User = Depends(current_user), db: Session = Depends(get_db)):
    exhibition, _role = _member(db, exhibition_id, user)
    row = _request(db, exhibition_id, request_id)
    if row.requested_by != user.id:
        fail(403, "FORBIDDEN", "요청한 본인만 철회할 수 있습니다.")
    _public_lock(exhibition)
    if row.status != "pending" or not _close(db, row, status="withdrawn"):
        db.rollback(); _closed()
    db.commit(); db.refresh(row)
    await broadcast_changed(db, [row])
    return {"request": request_dto(db, row)}


@router.post("/{requestId}/report", status_code=202)
def regenerate_report(exhibition_id: ExhibitionId, request_id: RequestId, body: FinalReportRegenerate,
                      _: UserSession = Depends(csrf_session), user: User = Depends(current_user),
                      db: Session = Depends(get_db)):
    _exhibition, role = _member(db, exhibition_id, user)
    row = _request(db, exhibition_id, request_id)
    if role != "owner" and row.requested_by != user.id:
        fail(403, "FORBIDDEN", "요청자 또는 소유자만 보고서를 다시 만들 수 있습니다.")
    if row.status != "pending":
        _closed()
    report = db.get(FinalRequestReport, row.id)
    if report and report.status in {"queued", "running"}:
        fail(409, "REPORT_IN_PROGRESS", "보고서를 만드는 중입니다.")
    if report and report.regenerations >= MAX_REGENERATIONS:
        fail(429, "REPORT_LIMIT", "보고서는 요청마다 3번까지 다시 만들 수 있습니다.")
    if not report:
        report = FinalRequestReport(request_id=row.id, include_chat=False, regenerations=0)
        db.add(report)
    else:
        report.regenerations += 1
    if body.includeChat is not None:   # an explicit choice replaces a linked chat summary (ADR-0015)
        report.include_chat, report.chat_summary_id = body.includeChat, None
    report.status, report.source, report.summary = "queued", None, ""
    report.highlights_json = report.concerns_json = "[]"
    report.facts_json, report.generated_at, report.queued_at = None, None, datetime.now(timezone.utc)
    db.commit()
    return {"request": request_dto(db, row)}
