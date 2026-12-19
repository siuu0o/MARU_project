"""ADR-0006 exhibition chat: participants only, REST persistence, WS push, seq cursor catch-up.

ADR-0015 adds summaries of the chat, made by the worker.
"""
from datetime import datetime, timedelta, timezone
from typing import Annotated
from uuid import uuid4

from fastapi import APIRouter, Depends, Path as ApiPath, Query
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.api.geometry_layout import fail, view_access
from app.database import get_db
from app.models import ChatMessage, ChatSummary, Exhibition, User, UserSession
from app.schemas import ChatPost, ChatSummaryCreate
from app.security import csrf_session, current_user
from app.services.chat_summary import DAILY_LIMIT, summary_dto

router = APIRouter(tags=["Chat"])


def message_dto(row: ChatMessage, user_name: str) -> dict:
    created = row.created_at if row.created_at.tzinfo else row.created_at.replace(tzinfo=timezone.utc)
    return {"id": row.id, "seq": row.seq, "exhibitionId": row.exhibition_id, "userId": row.user_id,
            "userName": user_name, "body": row.body, "createdAt": created.isoformat().replace("+00:00", "Z")}


def _exhibition(db: Session, exhibition_id: str, user: User) -> Exhibition:
    exhibition = db.get(Exhibition, exhibition_id)
    if not exhibition:
        fail(404, "NOT_FOUND", "전시를 찾을 수 없습니다.")
    view_access(db, exhibition, user)   # owner/edit/view only; others get 404
    return exhibition


@router.get("/api/exhibitions/{id}/chat/messages")
def list_messages(exhibition_id: Annotated[str, ApiPath(alias="id", min_length=1)],
                  after_seq: Annotated[int, Query(alias="afterSeq", ge=0)] = 0,
                  limit: Annotated[int, Query(ge=1, le=100)] = 50,
                  user: User = Depends(current_user), db: Session = Depends(get_db)):
    _exhibition(db, exhibition_id, user)
    rows = db.execute(select(ChatMessage, User.name).join(User, User.id == ChatMessage.user_id)
                      .where(ChatMessage.exhibition_id == exhibition_id, ChatMessage.seq > after_seq)
                      .order_by(ChatMessage.seq).limit(limit + 1)).all()
    return {"items": [message_dto(m, name) for m, name in rows[:limit]], "hasMore": len(rows) > limit}


@router.post("/api/exhibitions/{id}/chat/messages", status_code=201)
async def post_message(exhibition_id: Annotated[str, ApiPath(alias="id", min_length=1)], body: ChatPost,
                       _: UserSession = Depends(csrf_session), user: User = Depends(current_user),
                       db: Session = Depends(get_db)):
    _exhibition(db, exhibition_id, user)
    text = body.body.strip()
    if not text:
        fail(422, "INVALID_CHAT_MESSAGE", "메시지를 입력해 주세요.")
    row = ChatMessage(id=str(uuid4()), exhibition_id=exhibition_id, user_id=user.id, body=text)
    db.add(row); db.commit(); db.refresh(row)
    dto = message_dto(row, user.name)
    from app.ws.hub import hub
    await hub.broadcast(exhibition_id, "chat.message", {"message": dto})
    return dto


@router.post("/api/exhibitions/{id}/chat/summaries", status_code=202)
def create_summary(exhibition_id: Annotated[str, ApiPath(alias="id", min_length=1)], body: ChatSummaryCreate,
                   _: UserSession = Depends(csrf_session), user: User = Depends(current_user),
                   db: Session = Depends(get_db)):
    _exhibition(db, exhibition_id, user)
    up_to = db.scalar(select(func.max(ChatMessage.seq)).where(ChatMessage.exhibition_id == exhibition_id))
    if not up_to:
        fail(409, "NO_MESSAGES", "요약할 채팅 메시지가 없습니다.")
    if db.scalar(select(ChatSummary.id).where(ChatSummary.exhibition_id == exhibition_id,
                                              ChatSummary.status.in_(("queued", "running")))):
        fail(409, "SUMMARY_IN_PROGRESS", "채팅 요약을 만드는 중입니다.")
    since = datetime.now(timezone.utc) - timedelta(hours=24)
    made = db.scalar(select(func.count()).select_from(ChatSummary)
                     .where(ChatSummary.exhibition_id == exhibition_id, ChatSummary.created_at >= since))
    if made >= DAILY_LIMIT:
        fail(429, "SUMMARY_LIMIT", f"채팅 요약은 전시마다 하루 {DAILY_LIMIT}번까지 만들 수 있습니다.")
    row = ChatSummary(id=str(uuid4()), exhibition_id=exhibition_id, requested_by=user.id, status="queued",
                      up_to_seq=up_to)
    db.add(row); db.commit(); db.refresh(row)
    return {"summary": summary_dto(db, row)}


@router.get("/api/exhibitions/{id}/chat/summaries/latest")
def latest_summary(exhibition_id: Annotated[str, ApiPath(alias="id", min_length=1)],
                   user: User = Depends(current_user), db: Session = Depends(get_db)):
    _exhibition(db, exhibition_id, user)
    row = db.scalar(select(ChatSummary).where(ChatSummary.exhibition_id == exhibition_id)
                    .order_by(ChatSummary.created_at.desc(), ChatSummary.id.desc()).limit(1))
    return {"summary": summary_dto(db, row) if row else None}
