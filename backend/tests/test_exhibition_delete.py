"""ADR-0016: a new exhibition has no final layout, and the owner can delete a private exhibition for good."""
from types import SimpleNamespace

from sqlalchemy import func, select

from app.api import assets_artworks, exhibitions
from app.models import (Artwork, Asset, ChatMessage, ChatSummary, Door, EditLock, Exhibition, FinalLayoutRequest,
                        FinalRequestReport, Invitation, Layout, Member, Placement, SimulationResult, SimulationRun,
                        VisitEvent, VisitSession, Wall)
from app.simulation import worker
from contract_support import validate_response
from test_api import test_client, register, create_exhibition  # noqa: F401
from test_final_requests import EDITOR, OWNER, VIEWER, create, seed_analysis, setup
from test_p2_server import login
from test_simulation_worker import queue  # noqa: F401

PATH = "/api/exhibitions/{id}"
OWNED = (Member, Layout, Wall, Door, Asset, Artwork, Invitation, SimulationRun, VisitSession, ChatMessage, ChatSummary, FinalLayoutRequest)
REST = (Exhibition, Placement, EditLock, SimulationResult, VisitEvent, FinalRequestReport)


class FakeS3:
    def __init__(self, deny=()):
        self.deleted, self.deny = [], set(deny)

    def delete_object(self, Bucket, Key):
        if Key in self.deny:
            raise OSError("AccessDenied")
        self.deleted.append(Key)


def storage(monkeypatch, s3):
    monkeypatch.setattr(exhibitions, "get_settings", lambda: SimpleNamespace(s3_bucket="private-test"))
    monkeypatch.setattr(assets_artworks, "_s3", lambda: s3)


def test_new_exhibition_has_no_final_layout_until_the_owner_decides(test_client):
    client, _ = test_client
    csrf = register(client, "start@example.com", "Owner"); ex = create_exhibition(client, csrf)
    head = {"X-CSRF-Token": csrf}
    assert ex["layoutId"]
    assert client.get(PATH.format(id=ex["id"])).json()["finalLayoutId"] is None
    r = client.patch(f"/api/exhibitions/{ex['id']}/visibility", headers=head, json={"expectedVersion": 1, "visibility": "public"})
    assert r.status_code == 409 and r.json()["error"]["code"] == "FINAL_LAYOUT_REQUIRED"
    r = client.put(f"/api/exhibitions/{ex['id']}/final-layout", headers=head, json={"expectedVersion": 1, "layoutId": ex["layoutId"]})
    assert r.status_code == 200 and r.json()["finalLayoutId"] == ex["layoutId"]
    # Publishing now gets past the final-layout check (the layout is still empty).
    r = client.patch(f"/api/exhibitions/{ex['id']}/visibility", headers=head, json={"expectedVersion": 2, "visibility": "public"})
    assert r.status_code == 409 and r.json()["error"]["code"] == "FINAL_LAYOUT_EMPTY"


def test_only_the_owner_deletes_and_never_while_public(test_client):
    client, factory = test_client
    ex, _, editor_csrf = setup(client, factory)
    path = PATH.format(id=ex["id"])
    r = client.delete(path, headers={"X-CSRF-Token": editor_csrf}); assert r.status_code == 403; validate_response(r, PATH, "delete")
    assert client.delete(path, headers={"X-CSRF-Token": login(client, VIEWER)}).status_code == 403
    outsider = register(client, "outsider@example.com", "Out")
    r = client.delete(path, headers={"X-CSRF-Token": outsider}); assert r.status_code == 404; validate_response(r, PATH, "delete")
    owner = login(client, OWNER)
    assert client.delete(path).status_code == 403   # no CSRF token
    with factory() as db:
        db.get(Exhibition, ex["id"]).visibility = "public"; db.commit()
    r = client.delete(path, headers={"X-CSRF-Token": owner})
    assert r.status_code == 409 and r.json()["error"]["code"] == "PUBLIC_LOCKED"; validate_response(r, PATH, "delete")
    with factory() as db:
        assert db.get(Exhibition, ex["id"]) is not None
    client.cookies.clear()
    assert client.delete(path, headers={"X-CSRF-Token": owner}).status_code in (401, 403)


def test_delete_removes_every_row_and_object_and_leaves_other_exhibitions(test_client, monkeypatch):
    client, factory = test_client
    ex, (b,), editor_csrf = setup(client, factory)
    head = {"X-CSRF-Token": editor_csrf}
    seed_analysis(factory, ex, b)
    assert client.post(f"/api/exhibitions/{ex['id']}/chat/messages", headers=head, json={"body": "입구를 넓혀요"}).status_code == 201
    assert client.post(f"/api/exhibitions/{ex['id']}/chat/summaries", headers=head, json={}).status_code == 202
    assert create(client, ex, editor_csrf, b).status_code == 201
    with factory() as db:
        result = db.scalars(select(SimulationResult)).first()
        result.heatmap_s3_key, result.path_s3_key, result.replay_s3_key = "simulations/r/heat.json", "simulations/r/paths.json", "simulations/r/replay.json"
        keys = set(db.scalars(select(Asset.object_key))); db.commit()
    owner = login(client, OWNER)
    other = create_exhibition(client, owner)
    denied = sorted(keys)[0]
    s3 = FakeS3(deny=[denied]); storage(monkeypatch, s3)

    r = client.delete(PATH.format(id=ex["id"]), headers={"X-CSRF-Token": owner})
    assert r.status_code == 204 and r.content == b""; validate_response(r, PATH, "delete")
    # One object could not be removed: the delete still succeeds and every other key is gone.
    assert set(s3.deleted) == (keys | {"simulations/r/heat.json", "simulations/r/paths.json", "simulations/r/replay.json"}) - {denied}
    with factory() as db:
        for model in OWNED:
            assert db.scalar(select(func.count()).select_from(model).where(model.exhibition_id == ex["id"])) == 0, model.__name__
        for model in REST:
            expected = 1 if model is Exhibition else 0
            assert db.scalar(select(func.count()).select_from(model)) == expected, model.__name__
        assert db.get(Exhibition, other["id"]) is not None
        assert db.scalar(select(func.count()).select_from(Layout).where(Layout.exhibition_id == other["id"])) == 1
    for path in (PATH.format(id=ex["id"]), f"/api/layouts/{b}/scene", f"/api/exhibitions/{ex['id']}/chat/messages",
                 f"/api/exhibitions/{ex['id']}/final-layout/requests", f"/api/exhibitions/{ex['id']}/chat/summaries/latest"):
        assert client.get(path).status_code == 404, path
    assert [item["id"] for item in client.get("/api/exhibitions?scope=mine").json()["items"]] == [other["id"]]
    assert client.delete(PATH.format(id=ex["id"]), headers={"X-CSRF-Token": owner}).status_code == 404
    login(client, EDITOR)
    assert client.get("/api/exhibitions?scope=mine").json()["items"] == []


def test_worker_skips_a_run_whose_exhibition_was_deleted(queue, monkeypatch):
    class Refuse:
        def put_object(self, **_):
            raise AssertionError("nothing may be uploaded for a deleted run")
    monkeypatch.setattr(worker, "_s3", lambda: Refuse())
    monkeypatch.setattr(worker, "get_settings", lambda: SimpleNamespace(s3_bucket="private-test"))
    worker._save_artifacts("deleted-run", {"layout": {"heatmap": {}, "paths": {}, "metrics": {}}})
    worker.execute_run("deleted-run")


def test_owner_clears_the_final_layout_but_not_while_public(test_client):
    """ADR-0017: layoutId null goes back to "nothing decided"; pending requests stay."""
    client, factory = test_client
    ex, (b,), editor_csrf = setup(client, factory)   # A안 is final here
    path = f"/api/exhibitions/{ex['id']}/final-layout"
    pending = create(client, ex, editor_csrf, b).json()
    assert client.put(path, headers={"X-CSRF-Token": editor_csrf}, json={"expectedVersion": 1, "layoutId": None}).status_code == 403
    owner = {"X-CSRF-Token": login(client, OWNER)}
    assert client.put(path, headers=owner, json={"expectedVersion": 1}).status_code == 422   # layoutId must be sent
    assert client.put(path, headers=owner, json={"expectedVersion": 9, "layoutId": None}).status_code == 409
    with factory() as db:
        db.get(Exhibition, ex["id"]).visibility = "public"; db.commit()
    r = client.put(path, headers=owner, json={"expectedVersion": 1, "layoutId": None})
    assert r.status_code == 409 and r.json()["error"]["code"] == "PUBLIC_LOCKED"
    with factory() as db:
        db.get(Exhibition, ex["id"]).visibility = "private"; db.commit()
    r = client.put(path, headers=owner, json={"expectedVersion": 1, "layoutId": None})
    assert r.status_code == 200, r.text; validate_response(r, "/api/exhibitions/{id}/final-layout", "put")
    assert r.json()["finalLayoutId"] is None and r.json()["version"] == 2
    listed = client.get(f"/api/exhibitions/{ex['id']}/final-layout/requests").json()["items"]
    assert [(item["id"], item["status"]) for item in listed] == [(pending["id"], "pending")]
    # A안 can be proposed again now, and the owner can decide again.
    assert create(client, ex, login(client, EDITOR), ex["layoutId"]).status_code == 201
    r = client.put(path, headers={"X-CSRF-Token": login(client, OWNER)}, json={"expectedVersion": 2, "layoutId": b})
    assert r.status_code == 200 and r.json()["finalLayoutId"] == b
