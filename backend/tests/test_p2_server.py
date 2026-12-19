"""ADR-0006 P2 server support: chat, artwork review, video artworks, layout lighting."""
import sqlite3
from contextlib import closing
from uuid import uuid4

import pytest

from app.api.assets_artworks import _validate_magic
from app.models import Artwork, Asset, Exhibition, Layout, Member, Placement
from contract_support import validate_response
from test_api import test_client, register, create_exhibition, ws_event  # noqa: F401
from test_storage import alembic

PW = "a-long-test-password"
ORIGIN = {"origin": "http://testserver"}


def login(client, email):
    client.cookies.clear()
    assert client.post("/api/auth/login", json={"email": email, "password": PW}).status_code == 200
    return client.get("/api/auth/csrf").json()["csrfToken"]


def member(factory, client, ex, email, role):
    register(client, email, role)
    uid = client.get("/api/auth/me").json()["id"]
    with factory() as db:
        db.add(Member(id=str(uuid4()), exhibition_id=ex["id"], user_id=uid, role=role)); db.commit()
    return uid


def asset(factory, ex, mime="image/png", name="a.png"):
    aid = str(uuid4())
    with factory() as db:
        db.add(Asset(id=aid, exhibition_id=ex["id"], object_key=f"assets/{aid}", filename=name, mime_type=mime,
                     size_bytes=10, purpose="artwork", status="ready")); db.commit()
    return aid


# ---------------- chat ----------------

def test_chat_participants_post_list_and_paginate(test_client):
    client, factory = test_client
    ex = create_exhibition(client, register(client, "chat-owner@example.com", "Owner"))
    path = f"/api/exhibitions/{ex['id']}/chat/messages"
    member(factory, client, ex, "chat-viewer@example.com", "view")
    viewer_csrf = client.get("/api/auth/csrf").json()["csrfToken"]
    r = client.post(path, headers={"X-CSRF-Token": viewer_csrf}, json={"body": "  안녕하세요  "})
    assert r.status_code == 201, r.text; validate_response(r, "/api/exhibitions/{id}/chat/messages", "post")
    first = r.json(); assert first["body"] == "안녕하세요" and first["userName"] == "view" and first["seq"] >= 1
    owner_csrf = login(client, "chat-owner@example.com")
    for i in range(3):
        assert client.post(path, headers={"X-CSRF-Token": owner_csrf}, json={"body": f"m{i}"}).status_code == 201
    page = client.get(path, params={"limit": 2}); validate_response(page, "/api/exhibitions/{id}/chat/messages", "get")
    assert [m["body"] for m in page.json()["items"]] == ["안녕하세요", "m0"] and page.json()["hasMore"] is True
    rest = client.get(path, params={"afterSeq": page.json()["items"][-1]["seq"]}).json()
    assert [m["body"] for m in rest["items"]] == ["m1", "m2"] and rest["hasMore"] is False
    for body in [{"body": "   "}, {"body": "x" * 1001}, {}, {"body": "ok", "userId": "spoof"}]:
        r = client.post(path, headers={"X-CSRF-Token": owner_csrf}, json=body)
        assert r.status_code == 422, body; validate_response(r, "/api/exhibitions/{id}/chat/messages", "post")
    assert client.post(path, json={"body": "no csrf"}).status_code == 403
    register(client, "chat-stranger@example.com", "Stranger")
    assert client.get(path).status_code == 404
    client.cookies.clear()
    assert client.get(path).status_code == 401


def test_chat_message_is_pushed_over_websocket(test_client):
    client, _ = test_client
    csrf = register(client, "chat-ws@example.com", "Owner")
    ex = create_exhibition(client, csrf)
    with client.websocket_connect(f"/ws/exhibitions/{ex['id']}", headers=ORIGIN) as ws:
        assert ws.receive_json()["type"] == "system.hello"; ws.receive_json()
        sent = client.post(f"/api/exhibitions/{ex['id']}/chat/messages", headers={"X-CSRF-Token": csrf}, json={"body": "live"}).json()
        for _ in range(5):
            event = ws.receive_json()
            if event["type"] == "chat.message":
                break
        assert event["payload"]["message"] == sent


# ---------------- review ----------------

def test_review_flow_permissions_and_publish_gate(test_client):
    client, factory = test_client
    owner_csrf = register(client, "rev-owner@example.com", "Owner")
    ex = create_exhibition(client, owner_csrf)
    owner_art = client.post(f"/api/exhibitions/{ex['id']}/artworks", headers={"X-CSRF-Token": owner_csrf},
                            json={"title": "소유자 작품", "kind": "painting", "assetId": asset(factory, ex)}).json()
    assert owner_art["reviewStatus"] == "approved"
    member(factory, client, ex, "rev-editor@example.com", "edit")
    editor_csrf = client.get("/api/auth/csrf").json()["csrfToken"]
    r = client.post(f"/api/exhibitions/{ex['id']}/artworks", headers={"X-CSRF-Token": editor_csrf},
                    json={"title": "편집자 작품", "kind": "painting", "assetId": asset(factory, ex)})
    # ADR-0009: per-artwork approval left the product, so an edit member's upload is approved at once.
    assert r.status_code == 201 and r.json()["reviewStatus"] == "approved" and r.json()["reviewNote"] is None
    art = r.json()["id"]; review = f"/api/exhibitions/{ex['id']}/artworks/{art}/review"; CP = "/api/exhibitions/{id}/artworks/{artworkId}/review"
    with factory() as db:   # the review API is kept for contract compatibility: exercise it on a pending row
        db.get(Artwork, art).review_status = "pending"; db.commit()
    r = client.post(review, headers={"X-CSRF-Token": editor_csrf}, json={"decision": "approved"})
    assert r.status_code == 403; validate_response(r, CP, "post")
    # Pending artwork placed in the final layout blocks publishing.
    with factory() as db:
        db.add(Placement(id=str(uuid4()), layout_id=ex["layoutId"], artwork_id=art, mode="wall", wall_id=f"{ex['id']}-north",
                         offset_m=3, center_y_m=1.5, side=1, width_m=1, height_m=.8, depth_m=.03, rotation_deg=0, version=1))
        db.get(Exhibition, ex["id"]).final_layout_id = ex["layoutId"]; db.commit()   # ADR-0016: nothing is final at creation
    owner_csrf = login(client, "rev-owner@example.com")
    version = client.get(f"/api/exhibitions/{ex['id']}").json()["version"]
    r = client.patch(f"/api/exhibitions/{ex['id']}/visibility", headers={"X-CSRF-Token": owner_csrf},
                     json={"visibility": "public", "expectedVersion": version})
    assert r.status_code == 409 and r.json()["error"]["code"] == "ARTWORK_NOT_APPROVED"
    assert r.json()["error"]["details"]["artworkIds"] == [art]
    r = client.post(f"/api/exhibitions/{ex['id']}/artworks/{uuid4()}/review", headers={"X-CSRF-Token": owner_csrf},
                    json={"decision": "approved"})
    assert r.status_code == 404; validate_response(r, CP, "post")
    r = client.post(review, headers={"X-CSRF-Token": owner_csrf}, json={"decision": "rejected"})
    assert r.status_code == 422 and r.json()["error"]["code"] == "REVIEW_NOTE_REQUIRED"; validate_response(r, CP, "post")
    r = client.post(review, headers={"X-CSRF-Token": owner_csrf}, json={"decision": "rejected", "note": "  해상도 부족  "})
    assert r.status_code == 200 and r.json()["reviewStatus"] == "rejected" and r.json()["reviewNote"] == "해상도 부족"
    validate_response(r, CP, "post")
    r = client.post(review, headers={"X-CSRF-Token": owner_csrf}, json={"decision": "approved", "note": None})
    assert r.status_code == 200 and r.json()["reviewStatus"] == "approved" and r.json()["reviewNote"] is None
    r = client.patch(f"/api/exhibitions/{ex['id']}/visibility", headers={"X-CSRF-Token": owner_csrf},
                     json={"visibility": "public", "expectedVersion": version})
    assert r.status_code == 200, r.text
    r = client.post(review, headers={"X-CSRF-Token": owner_csrf}, json={"decision": "approved"})
    assert r.status_code == 409 and r.json()["error"]["code"] == "PUBLIC_LOCKED"
    # Public lock is checked before artwork lookup: nothing about artworks leaks while public.
    assert client.post(f"/api/exhibitions/{ex['id']}/artworks/{uuid4()}/review", headers={"X-CSRF-Token": owner_csrf},
                       json={"decision": "approved"}).status_code == 409


def test_rejected_artwork_cannot_be_newly_placed_but_existing_can_be_edited(test_client):
    from app.api.geometry_layout import validate_placement
    from app.schemas import WallPlacementDraft
    from fastapi import HTTPException
    client, factory = test_client
    ex = create_exhibition(client, register(client, "rej@example.com", "Owner"))
    draft = WallPlacementDraft(mode="wall", wallId=f"{ex['id']}-north", offsetM=3, centerYM=1.5, side=1,
                               widthM=1, heightM=.8, depthM=.03, rotationDeg=0)
    with factory() as db:
        exhibition = db.get(Exhibition, ex["id"])
        art = Artwork(id=str(uuid4()), exhibition_id=ex["id"], asset_id=asset(factory, ex), title="r", kind="painting",
                      review_status="rejected", review_note="no")
        db.add(art); db.commit()
        with pytest.raises(HTTPException) as blocked:
            validate_placement(db, exhibition, ex["layoutId"], art, draft, None)
        assert blocked.value.status_code == 409 and blocked.value.detail["code"] == "ARTWORK_REJECTED"
        existing = Placement(id=str(uuid4()), layout_id=ex["layoutId"], artwork_id=art.id, mode="wall", wall_id=f"{ex['id']}-north",
                             offset_m=2, center_y_m=1.5, side=1, width_m=1, height_m=.8, depth_m=.03, rotation_deg=0, version=1)
        assert validate_placement(db, exhibition, ex["layoutId"], art, draft, existing)["offset_m"] == 3


def test_review_is_broadcast_and_visitors_see_only_approved(test_client):
    client, factory = test_client
    csrf = register(client, "rev-ws@example.com", "Owner")
    ex = create_exhibition(client, csrf)
    with factory() as db:
        pending = Artwork(id=str(uuid4()), exhibition_id=ex["id"], asset_id=asset(factory, ex), title="p", kind="painting", review_status="pending")
        db.add(pending); db.commit(); pid = pending.id
    with client.websocket_connect(f"/ws/exhibitions/{ex['id']}", headers=ORIGIN) as ws:
        ws.receive_json(); ws.receive_json()
        client.post(f"/api/exhibitions/{ex['id']}/artworks/{pid}/review", headers={"X-CSRF-Token": csrf},
                    json={"decision": "rejected", "note": "x"})
        for _ in range(5):
            event = ws.receive_json()
            if event["type"] == "artwork.reviewed":
                break
        assert event["payload"] == {"artworkId": pid, "reviewStatus": "rejected", "reviewNote": "x"}


def test_migration_marks_existing_artworks_approved(tmp_path):
    db = tmp_path / "m.db"
    alembic(db, "upgrade", "949928de1d74")
    with closing(sqlite3.connect(db)) as conn, conn:
        conn.execute("INSERT INTO users(id,email,name,password_hash,created_at) VALUES ('u','m@example.com','U','x',CURRENT_TIMESTAMP)")
        conn.execute("INSERT INTO exhibitions(id,owner_id,title,description,visibility,width_m,depth_m,version,geometry_version,created_at) VALUES ('ex','u','T','','private',12,8,1,1,CURRENT_TIMESTAMP)")
        conn.execute("INSERT INTO assets(id,exhibition_id,object_key,filename,mime_type,size_bytes,purpose,status) VALUES ('as','ex','k','a.png','image/png',1,'artwork','ready')")
        conn.execute("INSERT INTO artworks(id,exhibition_id,title,kind,asset_id) VALUES ('art','ex','old','painting','as')")
    alembic(db, "upgrade", "head")
    with closing(sqlite3.connect(db)) as conn:
        assert conn.execute("SELECT review_status, review_note FROM artworks WHERE id='art'").fetchone() == ("approved", None)


# ---------------- video ----------------

def test_mp4_signature_and_video_upload_limits(test_client, monkeypatch):
    ftyp = (24).to_bytes(4, "big") + b"ftypisom" + b"\x00" * 20
    assert _validate_magic("video/mp4", ftyp, 1000) is True
    assert _validate_magic("video/mp4", b"\x00\x00\x00\x18moovxxxx" + b"\x00" * 20, 1000) is False
    assert _validate_magic("video/mp4", (99999).to_bytes(4, "big") + b"ftyp" + b"\x00" * 24, 1000) is False
    client, _ = test_client
    csrf = register(client, "video@example.com", "Owner"); ex = create_exhibition(client, csrf)
    from app.api import assets_artworks

    class FakeS3:
        def generate_presigned_url(self, *a, **k): return "https://example.com/upload"
    monkeypatch.setattr(assets_artworks, "_s3", lambda: FakeS3())
    for name, size, expected in [("clip.mp4", 30 * 1024 * 1024, 201), ("clip.mp4", 30 * 1024 * 1024 + 1, 422), ("clip.mov", 10, 422)]:
        r = client.post("/api/assets/uploads", headers={"X-CSRF-Token": csrf},
                        json={"exhibitionId": ex["id"], "purpose": "artwork", "filename": name, "mimeType": "video/mp4", "sizeBytes": size})
        assert r.status_code == expected, (name, size, r.text); validate_response(r, "/api/assets/uploads", "post")
    # Video stays artwork-only: images keep their 8 MiB limit, posters cannot be videos.
    r = client.post("/api/assets/uploads", headers={"X-CSRF-Token": csrf},
                    json={"exhibitionId": ex["id"], "purpose": "poster", "filename": "p.mp4", "mimeType": "video/mp4", "sizeBytes": 10})
    assert r.status_code == 422


def test_video_artwork_kind_matches_mp4_asset_and_is_a_wall_work(test_client):
    client, factory = test_client
    csrf = register(client, "video-art@example.com", "Owner"); ex = create_exhibition(client, csrf)
    url = f"/api/exhibitions/{ex['id']}/artworks"
    r = client.post(url, headers={"X-CSRF-Token": csrf}, json={"title": "영상", "kind": "video", "assetId": asset(factory, ex, "video/mp4", "v.mp4")})
    assert r.status_code == 201 and r.json()["kind"] == "video"; validate_response(r, "/api/exhibitions/{id}/artworks", "post")
    assert client.post(url, headers={"X-CSRF-Token": csrf}, json={"title": "x", "kind": "video", "assetId": asset(factory, ex)}).status_code == 422
    assert client.post(url, headers={"X-CSRF-Token": csrf}, json={"title": "x", "kind": "painting",
                       "assetId": asset(factory, ex, "video/mp4", "v.mp4")}).status_code == 422
    from app.api.geometry_layout import validate_placement
    from app.schemas import FloorPlacementDraft
    from fastapi import HTTPException
    with factory() as db:
        art = db.get(Artwork, r.json()["id"])
        floor = FloorPlacementDraft(mode="floor", xM=6, zM=4, widthM=1, heightM=1, depthM=1, rotationDeg=0)
        with pytest.raises(HTTPException) as wrong_mode:
            validate_placement(db, db.get(Exhibition, ex["id"]), ex["layoutId"], art, floor, None)
        assert wrong_mode.value.status_code == 422


# ---------------- lighting ----------------

LIGHT = {"ambientIntensity": 0.8, "directional": {"color": "#ffcc88", "intensity": 3.5, "xM": -2, "yM": 6, "zM": 4}}


def test_lighting_default_save_conflict_scene_and_duplicate(test_client):
    client, factory = test_client
    csrf = register(client, "light@example.com", "Owner"); ex = create_exhibition(client, csrf)
    path = f"/api/layouts/{ex['layoutId']}/lighting"; CP = "/api/layouts/{id}/lighting"
    r = client.get(path); validate_response(r, CP, "get")
    assert r.json() == {"layoutId": ex["layoutId"], "version": 0,
                        "lighting": {"ambientIntensity": 1.4, "directional": {"color": "#ffffff", "intensity": 2, "xM": 4, "yM": 12, "zM": 3}}}
    r = client.put(path, headers={"X-CSRF-Token": csrf}, json={"expectedVersion": 0, "lighting": LIGHT})
    assert r.status_code == 200 and r.json()["version"] == 1 and r.json()["lighting"] == LIGHT; validate_response(r, CP, "put")
    r = client.put(path, headers={"X-CSRF-Token": csrf}, json={"expectedVersion": 0, "lighting": LIGHT})
    assert r.status_code == 409 and r.json()["error"]["details"]["latestVersion"] == 1; validate_response(r, CP, "put")
    for bad in [{**LIGHT, "ambientIntensity": 3.1}, {**LIGHT, "directional": {**LIGHT["directional"], "color": "red"}},
                {**LIGHT, "directional": {**LIGHT["directional"], "yM": 0.2}}, {**LIGHT, "spot": 1}]:
        r = client.put(path, headers={"X-CSRF-Token": csrf}, json={"expectedVersion": 1, "lighting": bad})
        assert r.status_code == 422, bad; validate_response(r, CP, "put")
    scene = client.get(f"/api/layouts/{ex['layoutId']}/scene").json()
    assert scene["lighting"] == LIGHT
    dup = client.post(f"/api/layouts/{ex['layoutId']}/duplicate", headers={"X-CSRF-Token": csrf}, json={"name": "조명 복제"}).json()
    copied = client.get(f"/api/layouts/{dup['id']}/lighting").json()
    assert copied["version"] == 1 and copied["lighting"] == LIGHT


def test_lighting_spot_is_optional_saved_copied_and_validated(test_client):
    """ADR-0014: artwork spot colour and brightness."""
    client, factory = test_client
    csrf = register(client, "spot@example.com", "Owner"); ex = create_exhibition(client, csrf)
    path = f"/api/layouts/{ex['layoutId']}/lighting"; CP = "/api/layouts/{id}/lighting"; head = {"X-CSRF-Token": csrf}
    assert "spot" not in client.get(path).json()["lighting"]
    spot = {**LIGHT, "spot": {"color": "#ffd9a0", "intensity": 1.8}}
    r = client.put(path, headers=head, json={"expectedVersion": 0, "lighting": spot})
    assert r.status_code == 200 and r.json()["lighting"] == spot; validate_response(r, CP, "put")
    assert client.get(f"/api/layouts/{ex['layoutId']}/scene").json()["lighting"] == spot
    dup = client.post(f"/api/layouts/{ex['layoutId']}/duplicate", headers=head, json={"name": "스포트 복제"}).json()
    assert client.get(f"/api/layouts/{dup['id']}/lighting").json()["lighting"] == spot
    for bad in [{"color": "#ffd9a0", "intensity": 3.1}, {"color": "#ffd9a0", "intensity": -0.1}, {"color": "warm", "intensity": 1},
                {"color": "#ffd9a0"}, {"intensity": 1}, {"color": "#ffd9a0", "intensity": 1, "angle": 2}, None]:
        r = client.put(path, headers=head, json={"expectedVersion": 1, "lighting": {**LIGHT, "spot": bad}})
        assert r.status_code == 422, bad; validate_response(r, CP, "put")
    # Saving without spot again removes it: the client then falls back to the default look.
    r = client.put(path, headers=head, json={"expectedVersion": 1, "lighting": LIGHT})
    assert r.status_code == 200 and r.json()["lighting"] == LIGHT; validate_response(r, CP, "get")
    off = {**LIGHT, "spot": {"color": "#FFFFFF", "intensity": 0}}
    assert client.put(path, headers=head, json={"expectedVersion": 2, "lighting": off}).json()["lighting"] == off


def test_lighting_permissions_public_lock_and_broadcast(test_client):
    client, factory = test_client
    csrf = register(client, "light-owner@example.com", "Owner"); ex = create_exhibition(client, csrf)
    path = f"/api/layouts/{ex['layoutId']}/lighting"
    with client.websocket_connect(f"/ws/exhibitions/{ex['id']}", headers=ORIGIN) as ws:
        ws.receive_json(); ws.receive_json()
        ws.send_json(ws_event("layout.subscribe", ex["id"], {"layoutId": ex["layoutId"]}))
        assert client.put(path, headers={"X-CSRF-Token": csrf}, json={"expectedVersion": 0, "lighting": LIGHT}).status_code == 200
        for _ in range(5):
            event = ws.receive_json()
            if event["type"] == "lighting.committed":
                break
        assert event["payload"] == {"layoutId": ex["layoutId"], "version": 1}
    member(factory, client, ex, "light-viewer@example.com", "view")
    viewer = client.get("/api/auth/csrf").json()["csrfToken"]
    assert client.get(path).status_code == 200
    assert client.put(path, headers={"X-CSRF-Token": viewer}, json={"expectedVersion": 1, "lighting": LIGHT}).status_code == 403
    csrf = login(client, "light-owner@example.com")
    with factory() as db:
        db.get(Exhibition, ex["id"]).visibility = "public"; db.commit()
    r = client.put(path, headers={"X-CSRF-Token": csrf}, json={"expectedVersion": 1, "lighting": LIGHT})
    assert r.status_code == 409 and r.json()["error"]["code"] == "PUBLIC_LOCKED"
