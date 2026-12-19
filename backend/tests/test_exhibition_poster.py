"""Exhibition poster (A's ADR): PATCH posterAssetId sets or clears it; exhibition answers carry posterUrl."""
from types import SimpleNamespace
from uuid import uuid4

import pytest

from app.api import assets_artworks, exhibitions
from app.models import Asset, Member
from contract_support import validate_response
from test_api import test_client, register, create_exhibition

CP = "/api/exhibitions/{id}"


@pytest.fixture
def storage(monkeypatch):
    class FakeS3:
        def generate_presigned_url(self, operation, Params, ExpiresIn):
            assert operation == "get_object" and Params["Bucket"] == "private-test" and ExpiresIn <= 3600
            return f"https://example.com/{Params['Key']}"
    monkeypatch.setattr(exhibitions, "get_settings", lambda: SimpleNamespace(s3_bucket="private-test"))
    monkeypatch.setattr(assets_artworks, "_s3", lambda: FakeS3())


def seed_asset(factory, exhibition_id, purpose="poster", status="ready"):
    asset = str(uuid4())
    with factory() as db:
        db.add(Asset(id=asset, exhibition_id=exhibition_id, object_key=f"posters/{asset}", filename="p.png", mime_type="image/png",
                     size_bytes=32, purpose=purpose, status=status)); db.commit()
    return asset


def test_poster_set_keep_clear_and_urls(test_client, storage):
    client, factory = test_client
    csrf = register(client, "poster@example.com", "Owner"); ex = create_exhibition(client, csrf); head = {"X-CSRF-Token": csrf}
    path = f"/api/exhibitions/{ex['id']}"
    assert "posterUrl" not in client.get(path).json()
    poster = seed_asset(factory, ex["id"])
    r = client.patch(path, headers=head, json={"expectedVersion": 1, "posterAssetId": poster})
    assert r.status_code == 200 and r.json()["version"] == 2 and r.json()["posterUrl"] == f"https://example.com/posters/{poster}"
    validate_response(r, CP, "patch")
    r = client.get(path); assert r.json()["posterUrl"].endswith(poster); validate_response(r, CP, "get")
    listed = next(item for item in client.get("/api/exhibitions?scope=mine").json()["items"] if item["id"] == ex["id"])
    assert listed["posterUrl"].endswith(poster)
    # Omitted: the poster stays while the title changes.
    r = client.patch(path, headers=head, json={"expectedVersion": 2, "title": "새 제목"})
    assert r.status_code == 200 and r.json()["title"] == "새 제목" and r.json()["posterUrl"].endswith(poster)
    # Replace, then explicit null removes it.
    second = seed_asset(factory, ex["id"])
    assert client.patch(path, headers=head, json={"expectedVersion": 3, "posterAssetId": second}).json()["posterUrl"].endswith(second)
    r = client.patch(path, headers=head, json={"expectedVersion": 4, "posterAssetId": None})
    assert r.status_code == 200 and r.json()["version"] == 5 and "posterUrl" not in r.json(); validate_response(r, CP, "patch")
    assert "posterUrl" not in client.get(path).json()


def test_poster_rejects_foreign_missing_unready_and_wrong_purpose_without_changing_anything(test_client, storage):
    client, factory = test_client
    csrf = register(client, "poster2@example.com", "Owner"); ex = create_exhibition(client, csrf); head = {"X-CSRF-Token": csrf}
    other = create_exhibition(client, csrf); path = f"/api/exhibitions/{ex['id']}"
    cases = [(seed_asset(factory, other["id"]), 404, "NOT_FOUND"), (str(uuid4()), 404, "NOT_FOUND"),
             (seed_asset(factory, ex["id"], status="pending"), 409, "ASSET_NOT_READY"),
             (seed_asset(factory, ex["id"], purpose="artwork"), 409, "ASSET_NOT_READY")]
    for asset, status, code in cases:
        r = client.patch(path, headers=head, json={"expectedVersion": 1, "posterAssetId": asset, "title": "바뀌면 안 됨"})
        assert r.status_code == status and r.json()["error"]["code"] == code, (asset, r.text); validate_response(r, CP, "patch")
    for bad in ["", 7, True, {"id": "x"}]:
        r = client.patch(path, headers=head, json={"expectedVersion": 1, "posterAssetId": bad})
        assert r.status_code == 422, bad; validate_response(r, CP, "patch")
    current = client.get(path).json()
    assert current["version"] == 1 and current["title"] != "바뀌면 안 됨" and "posterUrl" not in current
    # A stale version wins over the poster check result only when the asset is fine: conflict is reported as usual.
    good = seed_asset(factory, ex["id"])
    r = client.patch(path, headers=head, json={"expectedVersion": 9, "posterAssetId": good})
    assert r.status_code == 409 and r.json()["error"]["code"] == "VERSION_CONFLICT"


def test_poster_permissions_public_lock_and_scene(test_client, storage):
    client, factory = test_client
    csrf = register(client, "poster3@example.com", "Owner"); ex = create_exhibition(client, csrf); head = {"X-CSRF-Token": csrf}
    path = f"/api/exhibitions/{ex['id']}"; poster = seed_asset(factory, ex["id"])
    assert client.patch(path, json={"expectedVersion": 1, "posterAssetId": poster}).status_code == 403   # no CSRF token
    viewer = register(client, "poster-view@example.com", "Viewer")
    with factory() as db:
        from app.models import User
        from sqlalchemy import select
        user = db.scalar(select(User).where(User.email == "poster-view@example.com"))
        db.add(Member(id=str(uuid4()), exhibition_id=ex["id"], user_id=user.id, role="view")); db.commit()
    r = client.patch(path, headers={"X-CSRF-Token": viewer}, json={"expectedVersion": 1, "posterAssetId": poster})
    assert r.status_code == 403; validate_response(r, CP, "patch")
    # The viewer still sees the poster once the owner sets it; the scene carries the same exhibition answer.
    client.post("/api/auth/logout", headers={"X-CSRF-Token": viewer})
    assert client.post("/api/auth/login", json={"email": "poster3@example.com", "password": "a-long-test-password"}).status_code == 200
    head = {"X-CSRF-Token": client.get("/api/auth/csrf").json()["csrfToken"]}
    assert client.patch(path, headers=head, json={"expectedVersion": 1, "posterAssetId": poster}).status_code == 200
    scene = client.get(f"/api/layouts/{ex['layoutId']}/scene"); assert scene.json()["exhibition"]["posterUrl"].endswith(poster)
    validate_response(scene, "/api/layouts/{id}/scene", "get")


def test_poster_url_is_omitted_without_bucket_or_when_asset_is_gone(test_client, monkeypatch):
    client, factory = test_client
    csrf = register(client, "poster4@example.com", "Owner"); ex = create_exhibition(client, csrf); head = {"X-CSRF-Token": csrf}
    path = f"/api/exhibitions/{ex['id']}"; poster = seed_asset(factory, ex["id"])
    monkeypatch.setattr(exhibitions, "get_settings", lambda: SimpleNamespace(s3_bucket=""))
    r = client.patch(path, headers=head, json={"expectedVersion": 1, "posterAssetId": poster})
    assert r.status_code == 200 and "posterUrl" not in r.json(); validate_response(r, CP, "patch")
    monkeypatch.setattr(exhibitions, "get_settings", lambda: SimpleNamespace(s3_bucket="private-test"))
    with factory() as db:
        db.delete(db.get(Asset, poster)); db.commit()
    assert "posterUrl" not in client.get(path).json()
