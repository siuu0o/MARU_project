"""Server-initiated close (logout/revoke/public) racing an in-flight client message.

EC2 journal (2026-11-25): app/ws/hub.py receive_json() raised
starlette.websockets.WebSocketDisconnected "WebSocket is not connected. Need to call "accept" first."
Starlette raises it when the application already closed the socket and the receive loop asks for
the next message. That is a normal end of the connection, not a server error.
"""
from uuid import uuid4

import pytest

from app.ws import hub as hub_module
from app.ws.hub import hub
from test_api import test_client, register, create_exhibition, ws_event  # noqa: F401

ORIGIN = {"origin": "http://testserver"}


def test_close_from_server_between_messages_ends_cleanly(test_client, monkeypatch):
    client, _ = test_client
    csrf = register(client, "ws-close@example.com", "Owner")
    ex = create_exhibition(client, csrf)
    original = hub_module.WebSocketHub.dispatch

    async def dispatch_then_revoked(self, ws_client, message):
        await original(self, ws_client, message)
        if message.get("type") == "ping":
            # What revoke_all_user / revoke_user / public lock do from another request.
            await ws_client.socket.close(code=4401, reason="Session revoked")

    monkeypatch.setattr(hub_module.WebSocketHub, "dispatch", dispatch_then_revoked)
    with client.websocket_connect(f"/ws/exhibitions/{ex['id']}", headers=ORIGIN) as ws:
        assert ws.receive_json()["type"] == "system.hello"
        assert ws.receive_json()["type"] == "presence.snapshot"
        ws.send_json(ws_event("ping", ex["id"], {}))
        # Drain until the server's close frame; any server exception would surface here or on exit.
        with pytest.raises(Exception) as closed:
            for _ in range(5):
                ws.receive_json()
        assert getattr(closed.value, "code", None) == 4401
    assert not [c for c in hub.clients.values() if c.exhibition_id == ex["id"]]


def test_unrelated_runtime_errors_are_not_swallowed(test_client, monkeypatch):
    client, _ = test_client
    csrf = register(client, "ws-bug@example.com", "Owner")
    ex = create_exhibition(client, csrf)

    async def broken(self, ws_client, message):
        raise RuntimeError("real bug")

    monkeypatch.setattr(hub_module.WebSocketHub, "dispatch", broken)
    with pytest.raises(RuntimeError, match="real bug"):
        with client.websocket_connect(f"/ws/exhibitions/{ex['id']}", headers=ORIGIN) as ws:
            ws.receive_json(); ws.receive_json()
            ws.send_json(ws_event("ping", ex["id"], {}))
            ws.receive_json()
    assert not [c for c in hub.clients.values() if c.exhibition_id == ex["id"]]
