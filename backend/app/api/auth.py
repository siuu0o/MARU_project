from math import ceil
from uuid import uuid4
import secrets

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import User, UserSession
from app.rate_limit import login_limiter
from app.schemas import LoginBody, RegisterBody
from app.security import current_user, csrf_session, hash_token, issue_session, optional_session, password_hasher, verify_password

router = APIRouter(prefix="/api/auth", tags=["Auth"])


def user_dto(user: User):
    return {"id": user.id, "name": user.name, "email": user.email}


@router.get("/csrf")
def csrf_token(pair=Depends(optional_session), db: Session = Depends(get_db)):
    _, session = pair
    if not session:
        raise HTTPException(status_code=401, detail={"code": "UNAUTHENTICATED", "message": "먼저 로그인해 주세요."})
    token = secrets.token_urlsafe(32)
    session.csrf_hash = hash_token(token)
    db.merge(session)
    db.commit()
    return {"csrfToken": token}


@router.post("/register", status_code=201)
def register(body: RegisterBody, response: Response, db: Session = Depends(get_db)):
    email = body.email.lower()
    if db.scalar(select(User).where(User.email == email)):
        raise HTTPException(status_code=409, detail={"code": "EMAIL_EXISTS", "message": "이미 등록된 이메일입니다."})
    user = User(id=str(uuid4()), email=email, name=body.name.strip(), password_hash=password_hasher.hash(body.password))
    db.add(user)
    db.commit()
    db.refresh(user)
    issue_session(db, user, response)
    return {"user": user_dto(user)}


@router.post("/login")
def login(body: LoginBody, request: Request, response: Response, db: Session = Depends(get_db)):
    account = body.email.strip().lower()
    client_ip = request.client.host if request.client else "unknown"
    # Checked before password verification: blocked attempts cost no Argon2 work (ADR-0004).
    wait = login_limiter.retry_after(account, client_ip)
    if wait:
        raise HTTPException(status_code=429, headers={"Retry-After": str(wait)}, detail={
            "code": "RATE_LIMITED", "message": f"로그인 시도가 너무 많습니다. {ceil(wait / 60)}분 후 다시 시도해 주세요.",
            "details": {"retryAfterSec": wait}})
    user = db.scalar(select(User).where(User.email == account))
    if not user or not verify_password(body.password, user.password_hash):
        # Unknown emails count too, so the response never reveals whether an account exists.
        login_limiter.record_failure(account, client_ip)
        raise HTTPException(status_code=401, detail={"code": "INVALID_CREDENTIALS", "message": "이메일 또는 비밀번호가 올바르지 않습니다."})
    login_limiter.record_success(account)
    issue_session(db, user, response)
    return {"user": user_dto(user)}


@router.get("/me")
def me(user: User = Depends(current_user)):
    return user_dto(user)


@router.post("/logout")
async def logout(request: Request, response: Response, session: UserSession = Depends(csrf_session), db: Session = Depends(get_db)):
    user_id = session.user_id
    db.delete(session)
    db.commit()
    from app.ws.hub import hub
    await hub.revoke_all_user(user_id)
    from app.config import get_settings
    response.delete_cookie(get_settings().cookie_name, path="/", httponly=True, secure=get_settings().cookie_secure, samesite="lax")
    return {"success": True}
