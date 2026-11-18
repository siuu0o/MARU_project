import hashlib
import secrets
from urllib.parse import urlsplit
from datetime import datetime, timedelta, timezone

from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerifyMismatchError
from fastapi import Depends, Header, HTTPException, Response, Request
from fastapi.security import APIKeyCookie
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import get_settings
from app.database import get_db
from app.models import User, UserSession

password_hasher = PasswordHasher()
session_cookie_scheme = APIKeyCookie(
    name=get_settings().cookie_name,
    scheme_name="maruSession",
    auto_error=False,
)


def hash_token(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def verify_password(password: str, stored: str) -> bool:
    try:
        return password_hasher.verify(stored, password)
    except (VerifyMismatchError, InvalidHashError):
        return False


def issue_session(db: Session, user: User, response: Response) -> UserSession:
    settings = get_settings()
    raw_token = secrets.token_urlsafe(32)
    csrf_token = secrets.token_urlsafe(32)
    session = UserSession(
        token_hash=hash_token(raw_token),
        user_id=user.id,
        csrf_hash=hash_token(csrf_token),
        expires_at=datetime.now(timezone.utc) + timedelta(seconds=settings.session_ttl_seconds),
    )
    db.add(session)
    db.commit()
    response.set_cookie(
        settings.cookie_name,
        raw_token,
        httponly=True,
        secure=settings.cookie_secure,
        samesite="lax",
        max_age=settings.session_ttl_seconds,
        path="/",
    )
    return session


def optional_session(
    db: Session = Depends(get_db),
    token: str | None = Depends(session_cookie_scheme),
) -> tuple[User | None, UserSession | None]:
    if not token:
        return None, None
    session = db.get(UserSession, hash_token(token))
    if not session:
        return None, None
    expires = session.expires_at
    if expires.tzinfo is None:
        expires = expires.replace(tzinfo=timezone.utc)
    if expires <= datetime.now(timezone.utc):
        db.delete(session)
        db.commit()
        return None, None
    user = db.get(User, session.user_id)
    return user, session


def current_user(pair=Depends(optional_session)) -> User:
    user, _ = pair
    if not user:
        raise HTTPException(status_code=401, detail={"code": "UNAUTHENTICATED", "message": "로그인이 필요합니다."})
    return user


def csrf_session(
    request: Request,
    db: Session = Depends(get_db),
    token: str | None = Depends(session_cookie_scheme),
    provided: str | None = Header(default=None, alias="X-CSRF-Token"),
) -> UserSession:
    origin = request.headers.get("origin")
    if origin and (urlsplit(origin).netloc.lower() != request.url.netloc.lower()
                   or urlsplit(origin).scheme != request.url.scheme):
        raise HTTPException(status_code=403, detail={"code": "CSRF_INVALID", "message": "허용되지 않은 요청 출처입니다."})
    if not token:
        raise HTTPException(status_code=401, detail={"code": "UNAUTHENTICATED", "message": "로그인이 필요합니다."})
    session = db.get(UserSession, hash_token(token))
    expires = session.expires_at if session else None
    if expires and expires.tzinfo is None:
        expires = expires.replace(tzinfo=timezone.utc)
    if not session or not expires or expires <= datetime.now(timezone.utc):
        raise HTTPException(status_code=401, detail={"code": "UNAUTHENTICATED", "message": "로그인이 필요합니다."})
    if not secrets.compare_digest(hash_token(provided or ""), session.csrf_hash):
        raise HTTPException(status_code=403, detail={"code": "CSRF_INVALID", "message": "CSRF 토큰이 올바르지 않습니다."})
    return session
