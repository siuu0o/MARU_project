from collections import OrderedDict
from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone
import json
import secrets
import time
from urllib.parse import urlsplit
from uuid import UUID, uuid4

from fastapi import WebSocket, WebSocketDisconnect, HTTPException
from starlette.websockets import WebSocketDisconnected, WebSocketState
from pydantic import TypeAdapter, ValidationError
from sqlalchemy import delete, select
from sqlalchemy.dialects.sqlite import insert as sqlite_insert

from app.database import SessionLocal
from app.models import Artwork, EditLock, Exhibition, Layout, Member, User, UserSession, Placement
from app.security import hash_token
from app.config import get_settings
from app.schemas import PlacementDraft


placement_draft_adapter = TypeAdapter(PlacementDraft)


def now_utc():
    return datetime.now(timezone.utc)


def as_utc(value):
    return value.replace(tzinfo=timezone.utc) if value.tzinfo is None else value


@dataclass
class Client:
    socket: WebSocket
    exhibition_id: str
    user: User
    subscribed: set[str] = field(default_factory=set)
    preview_at: dict[str, float] = field(default_factory=dict)
    owned_locks: dict[tuple[str, str], str] = field(default_factory=dict)


class WebSocketHub:
    def __init__(self):
        self.clients: dict[WebSocket, Client] = {}
        self.seen: OrderedDict[str, float] = OrderedDict()

    async def send(self, client: Client, message: dict):
        await client.socket.send_json(message)

    async def emit(self, client: Client, kind: str, payload: dict, layout_id: str | None = None):
        msg = {"type": kind, "eventId": str(uuid4()), "exhibitionId": client.exhibition_id,
               "payload": payload, "sentAt": now_utc().isoformat().replace("+00:00", "Z")}
        if layout_id:
            msg["layoutId"] = layout_id
        await self.send(client, msg)

    async def broadcast(self, exhibition_id: str, kind: str, payload: dict, layout_id: str | None = None,
                        except_socket: WebSocket | None = None):
        for client in list(self.clients.values()):
            if client.exhibition_id != exhibition_id or client.socket is except_socket:
                continue
            if layout_id and layout_id not in client.subscribed:
                continue
            try:
                await self.emit(client, kind, payload, layout_id)
            except Exception:
                self.clients.pop(client.socket, None)

    def duplicate(self, event_id: str) -> bool:
        now = time.monotonic()
        while self.seen and next(iter(self.seen.values())) < now - 60:
            self.seen.popitem(last=False)
        if event_id in self.seen:
            return True
        self.seen[event_id] = now
        return False

    async def dispatch(self, client: Client, message: dict):
        kind = message.get("type")
        event_id = message.get("eventId")
        try:
            UUID(event_id)
            event_id_valid = True
        except (ValueError, TypeError, AttributeError):
            event_id_valid = False
        sent_at = message.get("sentAt")
        try:
            parsed_sent_at = datetime.fromisoformat(sent_at.replace("Z", "+00:00"))
            sent_at_valid = parsed_sent_at.tzinfo is not None
        except (ValueError, AttributeError):
            sent_at_valid = False
        if not event_id_valid or not sent_at_valid or not isinstance(message.get("payload"), dict):
            await self.emit(client, "server.error", {"code": "INVALID_ENVELOPE", "message": "WebSocket 메시지 형식이 올바르지 않습니다."})
            return
        if self.duplicate(event_id):
            return
        if message.get("exhibitionId") != client.exhibition_id:
            await self.emit(client, "server.error", {"code": "EXHIBITION_MISMATCH", "message": "전시 ID가 연결 경로와 다릅니다.", "refEventId": event_id})
            return
        payload = message["payload"]
        if message.get("layoutId") and payload.get("layoutId") and message["layoutId"] != payload["layoutId"]:
            await self.emit(client, "server.error", {"code": "LAYOUT_MISMATCH", "message": "시안 ID가 메시지 내부에서 일치하지 않습니다.", "refEventId": event_id})
            return
        layout_id = message.get("layoutId") or payload.get("layoutId")

        if kind == "layout.subscribe":
            layout_id = payload.get("layoutId")
            with SessionLocal() as db:
                layout = db.get(Layout, layout_id) if isinstance(layout_id, str) and layout_id else None
                if not layout or layout.exhibition_id != client.exhibition_id:
                    await self.emit(client, "server.error", {"code": "NOT_FOUND", "message": "시안을 찾을 수 없습니다.", "refEventId": event_id})
                    return
            client.subscribed.add(layout_id)
            return

        if kind in {"lock.acquire", "lock.renew", "lock.release", "placement.preview"}:
            layout_id = payload.get("layoutId") or layout_id
            artwork_id = payload.get("artworkId")
            if not isinstance(layout_id, str) or not isinstance(artwork_id, str) or not artwork_id or layout_id not in client.subscribed:
                await self.emit(client, "server.error", {"code": "LAYOUT_NOT_SUBSCRIBED", "message": "먼저 유효한 시안을 구독해야 합니다.", "refEventId": event_id}, layout_id)
                return
            if kind in {"lock.renew", "lock.release"} and not isinstance(payload.get("lockToken"), str):
                await self.emit(client, "server.error", {"code": "LOCK_INVALID", "message": "편집 잠금 토큰이 올바르지 않습니다.", "refEventId": event_id}, layout_id)
                return
            with SessionLocal() as db:
                layout = db.get(Layout, layout_id)
                artwork = db.get(Artwork, artwork_id)
                exhibition = db.get(Exhibition, layout.exhibition_id) if layout else None
                if not layout or layout.exhibition_id != client.exhibition_id or not artwork or artwork.exhibition_id != client.exhibition_id:
                    await self.emit(client, "server.error", {"code": "NOT_FOUND", "message": "시안 또는 작품을 찾을 수 없습니다.", "refEventId": event_id}, layout_id)
                    return
                member = db.scalar(select(Member).where(Member.exhibition_id == exhibition.id, Member.user_id == client.user.id))
                if exhibition.visibility == "public" or (client.user.id != exhibition.owner_id and (not member or member.role != "edit")):
                    await self.emit(client, "server.error", {"code": "FORBIDDEN", "message": "편집 권한이 없습니다.", "refEventId": event_id}, layout_id)
                    return
                key = (layout_id, artwork_id)
                if kind == "lock.acquire":
                    token = secrets.token_urlsafe(32)
                    expires = now_utc() + timedelta(seconds=20)
                    db.execute(delete(EditLock).where(EditLock.layout_id == layout_id, EditLock.artwork_id == artwork_id,
                                                      EditLock.expires_at <= now_utc()))
                    stmt = sqlite_insert(EditLock).values(id=str(uuid4()), layout_id=layout_id, artwork_id=artwork_id,
                        user_id=client.user.id, token_hash=hash_token(token), expires_at=expires)
                    stmt = stmt.on_conflict_do_nothing(index_elements=["layout_id", "artwork_id"])
                    result = db.execute(stmt)
                    db.commit()
                    if result.rowcount == 1:
                        client.owned_locks[(layout_id, artwork_id)] = hash_token(token)
                        await self.emit(client, "lock.granted", {"layoutId": layout_id, "artworkId": artwork_id,
                            "lockToken": token, "expiresAt": expires.isoformat()}, layout_id)
                        await self.broadcast(client.exhibition_id, "lock.changed", {"layoutId": layout_id,
                            "artworkId": artwork_id, "locked": True, "holderUserId": client.user.id,
                            "expiresAt": expires.isoformat()}, layout_id, except_socket=client.socket)
                    else:
                        lock = db.scalar(select(EditLock).where(EditLock.layout_id == layout_id, EditLock.artwork_id == artwork_id))
                        if lock:
                            await self.emit(client, "lock.denied", {"layoutId": layout_id, "artworkId": artwork_id,
                                "holderUserId": lock.user_id, "expiresAt": as_utc(lock.expires_at).isoformat(), "code": "LOCK_HELD"}, layout_id)
                    return
                lock = db.scalar(select(EditLock).where(EditLock.layout_id == layout_id,
                    EditLock.artwork_id == artwork_id, EditLock.user_id == client.user.id))
                if not lock or as_utc(lock.expires_at) <= now_utc():
                    await self.emit(client, "server.error", {"code": "LOCK_EXPIRED", "message": "편집 잠금이 만료되었습니다.", "refEventId": event_id}, layout_id)
                    return
                if kind == "lock.renew":
                    if not secrets.compare_digest(lock.token_hash, hash_token(payload.get("lockToken", ""))):
                        await self.emit(client, "server.error", {"code": "LOCK_INVALID", "message": "편집 잠금 토큰이 올바르지 않습니다.", "refEventId": event_id}, layout_id)
                        return
                    lock.expires_at = now_utc() + timedelta(seconds=20)
                    db.commit()
                    await self.emit(client, "lock.renewed", {"layoutId": layout_id, "artworkId": artwork_id,
                        "expiresAt": lock.expires_at.isoformat()}, layout_id)
                    return
                if kind == "lock.release":
                    if not secrets.compare_digest(lock.token_hash, hash_token(payload.get("lockToken", ""))):
                        await self.emit(client, "server.error", {"code": "LOCK_INVALID", "message": "편집 잠금 토큰이 올바르지 않습니다.", "refEventId": event_id}, layout_id)
                        return
                    db.delete(lock); db.commit()
                    client.owned_locks.pop((layout_id, artwork_id), None)
                    await self.broadcast(client.exhibition_id, "lock.changed", {"layoutId": layout_id,
                        "artworkId": artwork_id, "locked": False}, layout_id)
                    return
                # Previews are transient: validate current lock holder and throttle to 10 Hz.
                try:
                    if set(payload) != {"layoutId", "artworkId", "placementDraft"}:
                        raise ValueError("Invalid preview payload")
                    draft = placement_draft_adapter.validate_python(payload.get("placementDraft"), strict=True)
                    from app.api.geometry_layout import validate_placement
                    current = db.scalar(select(Placement).where(Placement.layout_id == layout_id, Placement.artwork_id == artwork_id))
                    validate_placement(db, exhibition, layout_id, artwork, draft, current)
                except (ValidationError, ValueError, HTTPException):
                    await self.emit(client, "server.error", {
                        "code": "INVALID_PLACEMENT",
                        "message": "배치 미리보기 형식이 올바르지 않습니다.",
                        "refEventId": event_id,
                    }, layout_id)
                    return
                payload = {**payload, "placementDraft": draft.model_dump()}
                stamp = time.monotonic()
                if stamp - client.preview_at.get(artwork_id, 0) < 0.1:
                    return
                client.preview_at[artwork_id] = stamp
                await self.broadcast(client.exhibition_id, "placement.preview", payload, layout_id, except_socket=client.socket)
                return
        if kind == "ping":
            await self.emit(client, "pong", {"nonce": payload.get("nonce")})
            return
        await self.emit(client, "server.error", {"code": "UNKNOWN_EVENT", "message": "지원하지 않는 이벤트입니다.", "refEventId": event_id}, layout_id)

    async def connect(self, socket: WebSocket, exhibition_id: str):
        origin = socket.headers.get("origin")
        host = socket.headers.get("host", "")
        if not origin or urlsplit(origin).netloc.lower() != host.lower():
            await socket.close(code=4403, reason="Origin rejected")
            return
        raw = socket.cookies.get(get_settings().cookie_name)
        if not raw:
            await socket.close(code=4401, reason="Authentication required")
            return
        with SessionLocal() as db:
            session = db.get(UserSession, hash_token(raw))
            user = db.get(User, session.user_id) if session else None
            exhibition = db.get(Exhibition, exhibition_id)
            if not session or as_utc(session.expires_at) <= now_utc() or not user:
                await socket.close(code=4401, reason="Authentication required"); return
            member = db.scalar(select(Member.id).where(Member.exhibition_id == exhibition_id, Member.user_id == user.id))
            if not exhibition or exhibition.visibility == "public" or (exhibition.owner_id != user.id and not member):
                await socket.close(code=4403, reason="No exhibition access"); return
            # Materialize before closing the short-lived DB session.
            user_id, name = user.id, user.name
        await socket.accept()
        client = Client(socket=socket, exhibition_id=exhibition_id, user=User(id=user_id, name=name, email="", password_hash=""))
        self.clients[socket] = client
        with SessionLocal() as db:
            current = db.get(Exhibition, exhibition_id)
            versions = {"protocolVersion": "v3.0", "serverTime": now_utc().isoformat(),
                        "geometryVersion": current.geometry_version, "userId": user_id}
        await self.emit(client, "system.hello", versions)
        members = [{"userId": c.user.id, "name": c.user.name} for c in self.clients.values() if c.exhibition_id == exhibition_id]
        await self.emit(client, "presence.snapshot", {"members": members})
        await self.broadcast(exhibition_id, "presence.join", {"userId": user_id, "name": name}, except_socket=socket)
        try:
            # Stop once the server closed this socket (logout/revoke/public lock from another request).
            while socket.application_state == WebSocketState.CONNECTED:
                message = await socket.receive_json()
                if isinstance(message, dict):
                    await self.dispatch(client, message)
        except (WebSocketDisconnect, ValueError):
            pass
        except WebSocketDisconnected:
            # Server-side close landed between our state check and receive: normal end, not an error.
            # Other RuntimeErrors still propagate.
            pass
        finally:
            self.clients.pop(socket, None)
            with SessionLocal() as db:
                # A closing tab must not release a lock acquired by another tab/session.
                released = []
                for (layout_id, artwork_id), token_hash in client.owned_locks.items():
                    result = db.execute(delete(EditLock).where(EditLock.layout_id == layout_id,
                        EditLock.artwork_id == artwork_id, EditLock.user_id == user_id,
                        EditLock.token_hash == token_hash))
                    if result.rowcount:
                        released.append((layout_id, artwork_id))
                db.commit()
            for layout_id, artwork_id in released:
                await self.broadcast(exhibition_id, "lock.changed", {"layoutId": layout_id,
                    "artworkId": artwork_id, "locked": False}, layout_id)
            await self.broadcast(exhibition_id, "presence.leave", {"userId": user_id})

    async def committed(self, exhibition_id: str, layout_id: str, artwork_id: str, placement: dict | None, layout_version: int):
        await self.broadcast(exhibition_id, "placement.committed", {"layoutId": layout_id, "artworkId": artwork_id,
            "placement": placement, "layoutVersion": layout_version}, layout_id)

    async def geometry_committed(self, exhibition_id: str, geometry_version: int):
        await self.broadcast(exhibition_id, "geometry.committed", {"geometryVersion": geometry_version})

    async def layout_committed(self, exhibition_id: str, layout_id: str, layout_version: int, action: str):
        for client in list(self.clients.values()):
            if client.exhibition_id == exhibition_id:
                await self.emit(client, "layout.committed", {"layoutId": layout_id,
                    "layoutVersion": layout_version, "action": action}, layout_id)

    async def revoke_user(self, exhibition_id: str, user_id: str):
        with SessionLocal() as db:
            layout_ids = select(Layout.id).where(Layout.exhibition_id == exhibition_id)
            db.execute(delete(EditLock).where(EditLock.user_id == user_id, EditLock.layout_id.in_(layout_ids)))
            db.commit()
        for client in list(self.clients.values()):
            if client.exhibition_id == exhibition_id and client.user.id == user_id:
                try:
                    await client.socket.close(code=4403, reason="Membership revoked")
                except Exception:
                    pass

    async def revoke_all_user(self, user_id: str):
        for client in list(self.clients.values()):
            if client.user.id == user_id:
                try:
                    await client.socket.close(code=4401, reason="Session revoked")
                except Exception:
                    pass

    async def revoke_editing_for_public_exhibition(self, exhibition_id: str):
        with SessionLocal() as db:
            layout_ids = select(Layout.id).where(Layout.exhibition_id == exhibition_id)
            db.execute(delete(EditLock).where(EditLock.layout_id.in_(layout_ids)))
            db.commit()
        for client in list(self.clients.values()):
            if client.exhibition_id == exhibition_id:
                try:
                    await client.socket.close(code=4403, reason="Exhibition is public")
                except Exception:
                    pass

    async def close_exhibition(self, exhibition_id: str):
        """ADR-0016: the exhibition is gone (its locks went with it); close its connections without an event."""
        for client in list(self.clients.values()):
            if client.exhibition_id == exhibition_id:
                try:
                    await client.socket.close(code=4404, reason="Exhibition deleted")
                except Exception:
                    pass


hub = WebSocketHub()
