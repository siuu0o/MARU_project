from datetime import datetime, timedelta, timezone
import secrets
from typing import Annotated
from uuid import uuid4

from fastapi import APIRouter, Depends, Path as ApiPath
from sqlalchemy import select, update
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import Exhibition, Invitation, Member, User, UserSession
from app.schemas import InvitationAccept, InvitationCreate
from app.security import current_user, csrf_session, hash_token
from app.api.geometry_layout import edit_access, fail

router = APIRouter(tags=["Invitations"])


@router.post("/api/exhibitions/{id}/invitations", status_code=201)
def create_invitation(exhibition_id: Annotated[str, ApiPath(alias="id", min_length=1)], body: InvitationCreate, _: UserSession = Depends(csrf_session),
                      user: User = Depends(current_user), db: Session = Depends(get_db)):
    exhibition = db.get(Exhibition, exhibition_id)
    if not exhibition: fail(404, "NOT_FOUND", "전시를 찾을 수 없습니다.")
    if exhibition.owner_id != user.id:
        fail(403, "FORBIDDEN", "전시 소유자만 초대 링크를 발급할 수 있습니다.")
    token = secrets.token_urlsafe(32)
    expires = datetime.now(timezone.utc) + timedelta(days=body.expiresInDays)
    invite = Invitation(id=str(uuid4()), exhibition_id=exhibition.id, token_hash=hash_token(token),
                        role=body.role, expires_at=expires)
    db.add(invite); db.commit()
    return {"invitationId": invite.id, "inviteToken": token,
            "invitePath": f"/invitations/accept?token={token}", "expiresAt": expires.isoformat()}


@router.post("/api/invitations/accept")
def accept_invitation(body: InvitationAccept, _: UserSession = Depends(csrf_session),
                      user: User = Depends(current_user), db: Session = Depends(get_db)):
    now = datetime.now(timezone.utc)
    invite = db.scalar(select(Invitation).where(Invitation.token_hash == hash_token(body.inviteToken)))
    if not invite: fail(404, "NOT_FOUND", "초대 링크를 찾을 수 없습니다.")
    if invite.used_at or (invite.expires_at.replace(tzinfo=timezone.utc) <= now):
        fail(409, "INVITATION_EXPIRED", "초대 링크가 이미 사용되었거나 만료되었습니다.")
    already_member = db.scalar(select(Member.id).where(Member.exhibition_id == invite.exhibition_id, Member.user_id == user.id))
    exhibition = db.get(Exhibition, invite.exhibition_id)
    if user.id == exhibition.owner_id or already_member:
        fail(409, "ALREADY_MEMBER", "이미 전시 멤버입니다.")
    # Conditional consume makes one-time acceptance race safe.
    result = db.execute(update(Invitation).where(Invitation.id == invite.id, Invitation.used_at.is_(None),
                      Invitation.expires_at > now).values(used_at=now).execution_options(synchronize_session=False))
    if result.rowcount != 1:
        db.rollback(); fail(409, "INVITATION_EXPIRED", "초대 링크가 이미 사용되었거나 만료되었습니다.")
    db.add(Member(id=str(uuid4()), exhibition_id=invite.exhibition_id, user_id=user.id, role=invite.role))
    db.commit()
    return {"exhibitionId": invite.exhibition_id, "role": invite.role}
