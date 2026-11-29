"""ADR-0006 exhibition chat: participants only, REST persistence, WS push, seq cursor catch-up."""
from datetime import timezone
from typing import Annotated
from uuid import uuid4

from fastapi import APIRouter, Depends, Path as ApiPath, Query
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.geometry_layout import fail, view_access
from app.database import get_db
from app.models import ChatMessage, Exhibition, User, UserSession
from app.schemas import ChatPost
from app.security import csrf_session, current_user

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
