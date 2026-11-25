from importlib import import_module
from datetime import datetime, timezone
from io import BytesIO
from pathlib import Path
from uuid import uuid4

import pytest
import yaml
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.database import Base, get_db
from app.main import app
from app.models import Artwork, Asset, Member


@pytest.fixture
def test_client(monkeypatch):
    engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
    TestingSession = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)
    Base.metadata.create_all(engine)

    def override_db():
        db = TestingSession()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = override_db
    ws_module = import_module("app.ws.hub")
    monkeypatch.setattr(ws_module, "SessionLocal", TestingSession)
    with TestClient(app) as client:
        yield client, TestingSession
    app.dependency_overrides.clear()
    Base.metadata.drop_all(engine)
    engine.dispose()


def register(client, email, name):
    response = client.post("/api/auth/register", json={
        "email": email, "password": "a-long-test-password", "name": name,
    })
    assert response.status_code == 201
    csrf = client.get("/api/auth/csrf").json()["csrfToken"]
    return csrf


def create_exhibition(client, csrf):
    response = client.post("/api/exhibitions", headers={"X-CSRF-Token": csrf}, json={
        "title": "Test Gallery", "description": "", "widthM": 12, "depthM": 8,
    })
    assert response.status_code == 201
    return response.json()


def ws_event(kind, exhibition_id, payload, **extra):
    return {"type": kind, "eventId": str(uuid4()), "exhibitionId": exhibition_id,
            "payload": payload, "sentAt": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"), **extra}


def test_auth_csrf_and_session_revocation(test_client):
    client, _ = test_client
    csrf = register(client, "owner@example.com", "Owner")
    assert client.get("/api/auth/me").status_code == 200
    assert client.post("/api/exhibitions", json={"title": "No CSRF", "widthM": 12, "depthM": 8}).status_code == 403
    assert client.post("/api/auth/logout", headers={"X-CSRF-Token": csrf}).json() == {"success": True}
    assert client.get("/api/auth/me").status_code == 401


def test_implemented_routes_keep_contract_paths_and_parameters():
    contract_path = Path(__file__).resolve().parents[2] / "contracts" / "openapi.yaml"
    contract = yaml.safe_load(contract_path.read_text(encoding="utf-8"))["paths"]
    implemented = app.openapi()["paths"]
    for path, methods in implemented.items():
        if not path.startswith("/api/"):
            continue
        assert path in contract
        for method, operation in methods.items():
            assert method in contract[path]
            actual_params = {p["name"] for p in operation.get("parameters", []) if p["in"] == "path"}
            expected_params = {p["name"] for p in contract[path][method].get("parameters", []) if p["in"] == "path"}
            assert actual_params == expected_params, (method, path, actual_params, expected_params)


def test_floorplan_analysis_returns_candidates_without_persisting(test_client, monkeypatch):
    client, session_factory = test_client
    csrf = register(client, "owner@example.com", "Owner")
    exhibition = create_exhibition(client, csrf)
    fixture_path = Path(__file__).resolve().parents[2] / "fixtures" / "floorplan_orthogonal.png"
    image = fixture_path.read_bytes()
    asset_id = str(uuid4())
    with session_factory() as db:
        db.add(Asset(id=asset_id, exhibition_id=exhibition["id"], object_key=f"fixture/{asset_id}",
                     filename="floorplan.png", mime_type="image/png", size_bytes=len(image),
                     purpose="floorplan", status="ready"))
        db.commit()

    class FakeS3:
        def head_object(self, **kwargs):
            return {"ContentLength": len(image), "ContentType": "image/png"}

        def get_object(self, **kwargs):
            return {"Body": BytesIO(image)}

    floorplan_module = import_module("app.api.floorplans")
    monkeypatch.setattr(floorplan_module, "_s3", lambda: FakeS3())
    body = {"assetId": asset_id, "widthM": 12, "depthM": 8,
            "imageBoundsPx": {"x": 0, "y": 0, "width": 1200, "height": 800}}
    response = client.post(f"/api/exhibitions/{exhibition['id']}/floorplans/analyze",
                           headers={"X-CSRF-Token": csrf}, json=body)
    assert response.status_code == 200, response.json()
    result = response.json()
    assert len(result["wallCandidates"]) >= 5
    assert all(candidate["source"] == "detected" for candidate in result["wallCandidates"])
    assert all(0 <= candidate["confidence"] <= 1 for candidate in result["wallCandidates"])
    assert result["warnings"]
    geometry = client.get(f"/api/exhibitions/{exhibition['id']}/geometry").json()
    assert geometry["geometryVersion"] == 1
    assert len(geometry["walls"]) == 4

    # The user accepts one corrected internal suggestion and discards the rest.
    candidate = next(c for c in result["wallCandidates"]
                     if c["p1"]["zM"] == c["p2"]["zM"]
                     and .5 < c["p1"]["zM"] < 7.5
                     and abs(c["p2"]["xM"] - c["p1"]["xM"]) >= .5)
    approved_id = str(uuid4())
    approved_wall = {
        "id": approved_id,
        "p1": {**candidate["p1"], "zM": candidate["p1"]["zM"] + .1},
        "p2": {**candidate["p2"], "zM": candidate["p2"]["zM"] + .1},
        "heightM": 3, "thicknessM": .12, "isBoundary": False, "frontSign": 1,
    }
    approved = client.put(f"/api/exhibitions/{exhibition['id']}/geometry",
                          headers={"X-CSRF-Token": csrf}, json={
        "expectedVersion": 1, "widthM": 12, "depthM": 8,
        "walls": [*geometry["walls"], approved_wall], "doors": geometry["doors"],
    })
    assert approved.status_code == 200, approved.text
    stored = client.get(f"/api/exhibitions/{exhibition['id']}/geometry").json()
    assert stored["geometryVersion"] == 2
    assert len(stored["walls"]) == 5
    assert next(w for w in stored["walls"] if w["id"] == approved_id) == approved_wall
    assert client.post(f"/api/exhibitions/{exhibition['id']}/floorplans/analyze",
                       headers={"X-CSRF-Token": csrf}, json=body).status_code == 200
    assert client.get(f"/api/exhibitions/{exhibition['id']}/geometry").json() == stored


def test_private_exhibition_is_not_disclosed(test_client):
    client, _ = test_client
    csrf = register(client, "owner@example.com", "Owner")
    exhibition = create_exhibition(client, csrf)
    assert client.get(f"/api/exhibitions/{exhibition['id']}").status_code == 200
    guest = TestClient(app)
    response = guest.get(f"/api/exhibitions/{exhibition['id']}")
    assert response.status_code == 404
    assert response.json()["error"]["code"] == "NOT_FOUND"


def test_geometry_layout_scene_and_schema(test_client):
    client, _ = test_client
    csrf = register(client, "owner@example.com", "Owner")
    exhibition = create_exhibition(client, csrf)
    geometry = client.get(f"/api/exhibitions/{exhibition['id']}/geometry")
    assert geometry.status_code == 200
    assert len(geometry.json()["walls"]) == 4
    layouts = client.get(f"/api/exhibitions/{exhibition['id']}/layouts").json()["items"]
    assert len(layouts) == 1
    scene = client.get(f"/api/layouts/{layouts[0]['id']}/scene")
    assert scene.status_code == 200
    assert scene.json()["geometry"]["geometryVersion"] == 1


def test_websocket_lock_has_single_winner_and_private_token(test_client):
    owner_client, session_factory = test_client
    csrf = register(owner_client, "owner@example.com", "Owner")
    exhibition = create_exhibition(owner_client, csrf)
    layout_id = exhibition["layoutId"]

    member_client = TestClient(app)
    register(member_client, "editor@example.com", "Editor")
    artwork_id = str(uuid4())
    with session_factory() as db:
        asset_id = str(uuid4())
        db.add(Asset(id=asset_id, exhibition_id=exhibition["id"], object_key=f"test/{asset_id}",
                     filename="piece.png", mime_type="image/png", size_bytes=32,
                     purpose="artwork", status="ready"))
        db.add(Artwork(id=artwork_id, exhibition_id=exhibition["id"], asset_id=asset_id,
                       title="Piece", kind="painting"))
        db.add(Member(id=str(uuid4()), exhibition_id=exhibition["id"],
                      user_id=member_client.get("/api/auth/me").json()["id"], role="edit"))
        db.commit()

    with owner_client.websocket_connect(f"/ws/exhibitions/{exhibition['id']}", headers={"origin": "http://testserver"}) as first:
        assert first.receive_json()["type"] == "system.hello"
        assert first.receive_json()["type"] == "presence.snapshot"
        first.send_json(ws_event("layout.subscribe", exhibition["id"], {"layoutId": layout_id}))
        with member_client.websocket_connect(f"/ws/exhibitions/{exhibition['id']}", headers={"origin": "http://testserver"}) as second:
            assert second.receive_json()["type"] == "system.hello"
            assert second.receive_json()["type"] == "presence.snapshot"
            assert first.receive_json()["type"] == "presence.join"
            second.send_json(ws_event("layout.subscribe", exhibition["id"], {"layoutId": layout_id}))
            new_layout = owner_client.post(f"/api/exhibitions/{exhibition['id']}/layouts",
                headers={"X-CSRF-Token": csrf}, json={"name": "B안", "empty": True})
            assert new_layout.status_code == 201
            assert first.receive_json()["type"] == "layout.committed"
            assert second.receive_json()["type"] == "layout.committed"
            first.send_json(ws_event("lock.acquire", exhibition["id"], {"layoutId": layout_id, "artworkId": artwork_id}, layoutId=layout_id))
            granted = first.receive_json()
            assert granted["type"] == "lock.granted"
            lock_token = granted["payload"]["lockToken"]
            assert second.receive_json()["type"] == "lock.changed"
            second.send_json(ws_event("lock.acquire", exhibition["id"], {"layoutId": layout_id, "artworkId": artwork_id}, layoutId=layout_id))
            denied = second.receive_json()
            assert denied["type"] == "lock.denied"
            assert "lockToken" not in denied["payload"]
            assert lock_token not in str(denied)
            saved = owner_client.put(f"/api/layouts/{layout_id}/placements/{artwork_id}",
                headers={"X-CSRF-Token": csrf, "X-Edit-Lock": lock_token},
                json={"expectedVersion": 0, "placement": {"mode": "wall", "wallId": f"{exhibition['id']}-north",
                      "offsetM": 2, "centerYM": 1.5, "side": 1, "widthM": 1, "heightM": 0.8,
                      "depthM": 0.03, "rotationDeg": 0}})
            assert saved.status_code == 200, saved.json()
            assert saved.json()["placement"]["version"] == 1
            assert first.receive_json()["type"] == "placement.committed"
            assert second.receive_json()["type"] == "placement.committed"
            scene = owner_client.get(f"/api/layouts/{layout_id}/scene")
            assert scene.status_code == 200
            assert len(scene.json()["placements"]) == 1


def test_guest_consent_logging_and_revoke(test_client):
    client, session_factory = test_client
    csrf = register(client, "public-owner@example.com", "Owner")
    exhibition = create_exhibition(client, csrf)
    with session_factory() as db:
        asset_id, artwork_id = str(uuid4()), str(uuid4())
        db.add(Asset(id=asset_id, exhibition_id=exhibition["id"], object_key=f"test/{asset_id}",
                     filename="piece.png", mime_type="image/png", size_bytes=32,
                     purpose="artwork", status="ready"))
        db.add(Artwork(id=artwork_id, exhibition_id=exhibition["id"], asset_id=asset_id,
                       title="Piece", kind="painting"))
        from app.models import Placement
        db.add(Placement(id=str(uuid4()), layout_id=exhibition["layoutId"], artwork_id=artwork_id,
                         mode="wall", wall_id=f"{exhibition['id']}-north", offset_m=2, center_y_m=1.5,
                         side=1, width_m=1, height_m=0.8, depth_m=0.03, rotation_deg=0))
        db.commit()
    assert client.put(f"/api/exhibitions/{exhibition['id']}/final-layout",
        headers={"X-CSRF-Token": csrf}, json={"layoutId": exhibition["layoutId"], "expectedVersion": 1}).status_code == 200
    assert client.patch(f"/api/exhibitions/{exhibition['id']}/visibility",
        headers={"X-CSRF-Token": csrf}, json={"visibility": "public", "expectedVersion": 2}).status_code == 200
    assert client.get(f"/api/public/exhibitions/{exhibition['id']}").status_code == 200
    from fastapi.testclient import TestClient
    guest_client = TestClient(app)
    assert guest_client.get(f"/api/layouts/{exhibition['layoutId']}/scene").status_code == 401
    started = client.post("/api/visits/start", json={"exhibitionId": exhibition["id"],
        "consent": {"accepted": True, "version": "v1"}})
    assert started.status_code == 201, started.json()
    visit = started.json()
    headers = {"Authorization": f"Bearer {visit['visitToken']}"}
    scene = client.get(f"/api/visits/{visit['sessionId']}/scene", headers=headers)
    assert scene.status_code == 200, scene.json()
    events = client.post(f"/api/visits/{visit['sessionId']}/events", headers=headers,
        json={"events": [{"tSec": 1, "xM": 2, "zM": 2, "type": "position"},
                          {"tSec": 2, "xM": 2, "zM": 2, "type": "view_start", "artworkId": artwork_id}]})
    assert events.status_code == 202, events.json()
    assert client.post(f"/api/visits/{visit['sessionId']}/finish", headers=headers, json={}).json() == {"status": "finished"}
    assert client.post(f"/api/visits/{visit['sessionId']}/revoke", headers=headers, json={}).json() == {"deleted": True}
    assert client.get(f"/api/visits/{visit['sessionId']}/scene", headers=headers).status_code == 404


def test_layout_exports_are_versioned_and_downloadable(test_client):
    client, _ = test_client
    csrf = register(client, "export-owner@example.com", "Owner")
    exhibition = create_exhibition(client, csrf)
    layout_id = exhibition["layoutId"]
    csv_response = client.get(f"/api/layouts/{layout_id}/export.csv")
    assert csv_response.status_code == 200
    assert csv_response.content.startswith(b"\xef\xbb\xbf")
    assert "geometryVersion" in csv_response.text
    summary = client.get(f"/api/layouts/{layout_id}/summary.json")
    assert summary.status_code == 200
    assert summary.json()["layoutId"] == layout_id
    assert summary.json()["geometryVersion"] == 1
    assert summary.json()["layoutVersion"] == 1
    assert summary.json()["artworks"] == []
    assert summary.json()["exportedAt"]


def test_observation_comparison_keeps_simulated_and_observed_separate(test_client):
    from datetime import timedelta
    from app.models import SimulationResult, SimulationRun, VisitEvent, VisitSession, utcnow
    client, session_factory = test_client
    csrf = register(client, "analysis-owner@example.com", "Owner")
    exhibition = create_exhibition(client, csrf)
    run_id, session_id = str(uuid4()), str(uuid4())
    now = utcnow()
    with session_factory() as db:
        db.add(SimulationRun(id=run_id, exhibition_id=exhibition["id"],
            requested_by=client.get("/api/auth/me").json()["id"], input_snapshot_json="{}", params_json="{}",
            engine_version="test", status="completed", progress=1, created_at=now))
        db.add(SimulationResult(id=str(uuid4()), run_id=run_id, layout_id=exhibition["layoutId"],
            metrics_json='{"meanTravelDistanceM": 5}',
            heatmap_json='{"rows": 16, "cols": 24, "cellSizeM": 0.5, "counts": [0]}', path_json='{}'))
        db.add(VisitSession(id=session_id, exhibition_id=exhibition["id"], layout_id=exhibition["layoutId"],
            token_hash="0" * 64, consent_version="v1", consented_at=now,
            expires_at=now + timedelta(days=1)))
        db.add_all([
            VisitEvent(id=str(uuid4()), session_id=session_id, t_sec=0, x_m=1, z_m=1, event_type="position"),
            VisitEvent(id=str(uuid4()), session_id=session_id, t_sec=2, x_m=1, z_m=1,
                       event_type="view_start", artwork_id="art-1"),
            VisitEvent(id=str(uuid4()), session_id=session_id, t_sec=8, x_m=1, z_m=1,
                       event_type="view_end", artwork_id="art-1"),
        ])
        db.commit()
    response = client.get(f"/api/exhibitions/{exhibition['id']}/observations/compare",
                          params={"layoutId": exhibition["layoutId"], "runId": run_id})
    assert response.status_code == 200, response.json()
    result = response.json()
    assert result["sessionCount"] == 1
    assert result["observed"]["meanViewDurationSecByArtwork"]["art-1"] == 6
    assert result["simulated"]["metrics"]["meanTravelDistanceM"] == 5
    assert "서로 다른 모집단" in result["limitations"]

def test_compare_api_queue_worker_and_result_polling(test_client, monkeypatch):
    from importlib import import_module
    from uuid import uuid4
    client, session_factory = test_client
    csrf = client.post("/api/auth/register", json={"email": "sim-owner@example.com",
        "password": "a-long-test-password", "name": "Owner"}).json()
    csrf_token = client.get("/api/auth/csrf").json()["csrfToken"]
    exhibition = client.post("/api/exhibitions", headers={"X-CSRF-Token": csrf_token},
        json={"title": "Sim", "description": "", "widthM": 8, "depthM": 8}).json()
    from app.models import Layout
    second_layout = str(uuid4())
    with session_factory() as db:
        db.add(Layout(id=second_layout, exhibition_id=exhibition["id"], name="B안", version=1))
        db.commit()
    response = client.post("/api/simulations/compare", headers={"X-CSRF-Token": csrf_token}, json={
        "exhibitionId": exhibition["id"], "layoutIds": [exhibition["layoutId"], second_layout],
        "visitorCount": 2, "repetitions": 1, "minStaySec": 10, "maxStaySec": 20,
        "arrivalsPerHour": 60, "seed": 42, "cellSizeM": 1.0})
    assert response.status_code == 202, response.json()
    run_id = response.json()["runId"]
    assert client.get(f"/api/simulations/{run_id}").json()["status"] == "queued"
    worker = import_module("app.simulation.worker")
    monkeypatch.setattr(worker, "SessionLocal", session_factory)
    worker.execute_run(run_id)
    status = client.get(f"/api/simulations/{run_id}").json()
    assert status["status"] == "completed", status
    assert status["progress"] == 1
    results = client.get(f"/api/simulations/{run_id}/results")
    assert results.status_code == 200, results.json()
    assert len(results.json()["layouts"]) == 2
    assert all(row["heatmapUrl"].startswith("data:application/json;base64,") for row in results.json()["layouts"])
