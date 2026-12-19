"""ADR-0009: artwork description (PATCH and every artwork response) and approval of existing pending artworks."""
import sqlite3
from contextlib import closing

from contract_support import validate_response
from test_api import test_client, register, create_exhibition  # noqa: F401
from test_p2_server import asset, login, member
from test_storage import alembic

PATCH = "/api/exhibitions/{id}/artworks/{artworkId}"


def make_artwork(client, factory, ex, csrf, title="작품"):
    r = client.post(f"/api/exhibitions/{ex['id']}/artworks", headers={"X-CSRF-Token": csrf},
                    json={"title": title, "kind": "painting", "assetId": asset(factory, ex)})
    assert r.status_code == 201, r.text
    assert r.json()["description"] == ""
    return r.json()["id"]


def test_patch_sets_keeps_and_clears_description(test_client):
    client, factory = test_client
    csrf = register(client, "desc-owner@example.com", "Owner")
    ex = create_exhibition(client, csrf)
    art = make_artwork(client, factory, ex, csrf)
    path = f"/api/exhibitions/{ex['id']}/artworks/{art}"
    r = client.patch(path, headers={"X-CSRF-Token": csrf}, json={"title": "새 이름", "description": "  캔버스에 유채, 2024  "})
    assert r.status_code == 200, r.text; validate_response(r, PATCH, "patch")
    assert r.json()["title"] == "새 이름" and r.json()["description"] == "캔버스에 유채, 2024"
    # Omitted description keeps the stored one; the list and the layout scene carry it too.
    r = client.patch(path, headers={"X-CSRF-Token": csrf}, json={"title": "이름만"})
    assert r.status_code == 200 and r.json()["description"] == "캔버스에 유채, 2024"
    listed = client.get(f"/api/exhibitions/{ex['id']}/artworks").json()["items"]
    assert [item["description"] for item in listed if item["id"] == art] == ["캔버스에 유채, 2024"]
    scene = client.get(f"/api/layouts/{ex['layoutId']}/scene").json()
    assert [item["description"] for item in scene["artworks"] if item["id"] == art] == ["캔버스에 유채, 2024"]
    r = client.patch(path, headers={"X-CSRF-Token": csrf}, json={"title": "이름만", "description": ""})
    assert r.status_code == 200 and r.json()["description"] == ""
    # Exactly 400 is allowed; 401 characters, a non-string and unknown fields are rejected without saving.
    assert client.patch(path, headers={"X-CSRF-Token": csrf}, json={"title": "t", "description": "가" * 400}).status_code == 200
    for body in [{"title": "t", "description": "가" * 401}, {"title": "t", "description": 5}, {"title": "t", "description": None}, {"title": "t", "reviewStatus": "approved"}]:
        r = client.patch(path, headers={"X-CSRF-Token": csrf}, json=body)
        assert r.status_code == 422, body; validate_response(r, PATCH, "patch")
    assert client.get(f"/api/exhibitions/{ex['id']}/artworks").json()["items"][0]["description"] == "가" * 400


def test_description_follows_edit_permission(test_client):
    client, factory = test_client
    owner_csrf = register(client, "desc-perm@example.com", "Owner")
    ex = create_exhibition(client, owner_csrf)
    art = make_artwork(client, factory, ex, owner_csrf)
    path = f"/api/exhibitions/{ex['id']}/artworks/{art}"
    member(factory, client, ex, "desc-editor@example.com", "edit")
    editor_csrf = client.get("/api/auth/csrf").json()["csrfToken"]
    assert client.patch(path, headers={"X-CSRF-Token": editor_csrf}, json={"title": "t", "description": "편집자 설명"}).status_code == 200
    member(factory, client, ex, "desc-viewer@example.com", "view")
    viewer_csrf = client.get("/api/auth/csrf").json()["csrfToken"]
    r = client.patch(path, headers={"X-CSRF-Token": viewer_csrf}, json={"title": "t", "description": "보기 전용"})
    assert r.status_code == 403; validate_response(r, PATCH, "patch")
    owner_csrf = login(client, "desc-perm@example.com")
    assert client.patch(path, json={"title": "t", "description": "csrf 없음"}).status_code == 403
    assert client.get(f"/api/exhibitions/{ex['id']}/artworks").json()["items"][0]["description"] == "편집자 설명"


def test_migration_adds_description_and_approves_waiting_artworks(tmp_path):
    db = tmp_path / "m.db"
    alembic(db, "upgrade", "e8b2f6a1c3d4")
    with closing(sqlite3.connect(db)) as conn, conn:
        conn.execute("INSERT INTO users(id,email,name,password_hash,created_at) VALUES ('u','m@example.com','U','x',CURRENT_TIMESTAMP)")
        conn.execute("INSERT INTO exhibitions(id,owner_id,title,description,visibility,width_m,depth_m,version,geometry_version,created_at) VALUES ('ex','u','T','','private',12,8,1,1,CURRENT_TIMESTAMP)")
        conn.execute("INSERT INTO assets(id,exhibition_id,object_key,filename,mime_type,size_bytes,purpose,status) VALUES ('as','ex','k','a.png','image/png',1,'artwork','ready')")
        for art, status, note in [("p", "pending", None), ("r", "rejected", "no"), ("a", "approved", None)]:
            conn.execute("INSERT INTO artworks(id,exhibition_id,title,kind,asset_id,review_status,review_note) VALUES (?,?,?,?,?,?,?)",
                         (art, "ex", art, "painting", "as", status, note))
    alembic(db, "upgrade", "head")
    with closing(sqlite3.connect(db)) as conn:
        rows = conn.execute("SELECT id, review_status, review_note, description FROM artworks ORDER BY id").fetchall()
    assert rows == [("a", "approved", None, ""), ("p", "approved", None, ""), ("r", "approved", None, "")]
    alembic(db, "downgrade", "e8b2f6a1c3d4")
    with closing(sqlite3.connect(db)) as conn:
        assert "description" not in [row[1] for row in conn.execute("PRAGMA table_info(artworks)")]


def test_catalogue_changes_reach_the_other_participants(test_client):
    """A rename or description written by one account must refresh the others' scene (they hear artwork.reviewed)."""
    from test_p2_server import ORIGIN
    client, factory = test_client
    csrf = register(client, "desc-ws@example.com", "Owner")
    ex = create_exhibition(client, csrf)
    with client.websocket_connect(f"/ws/exhibitions/{ex['id']}", headers=ORIGIN) as ws:
        ws.receive_json(); ws.receive_json()

        def heard():
            for _ in range(5):
                event = ws.receive_json()
                if event["type"] == "artwork.reviewed":
                    return event["payload"]
        art = make_artwork(client, factory, ex, csrf)
        assert heard() == {"artworkId": art, "reviewStatus": "approved", "reviewNote": None}
        path = f"/api/exhibitions/{ex['id']}/artworks/{art}"
        assert client.patch(path, headers={"X-CSRF-Token": csrf}, json={"title": "작품", "description": "새 설명"}).status_code == 200
        assert heard() == {"artworkId": art, "reviewStatus": "approved", "reviewNote": None}
        assert client.delete(path, headers={"X-CSRF-Token": csrf}).status_code == 204
        assert heard()["artworkId"] == art
