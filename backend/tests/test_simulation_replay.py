"""ADR-0007 simulation replay: recording is passive, deterministic, in-room, 1 s frames, contract-shaped."""
import base64
import json
from types import SimpleNamespace

from jsonschema import Draft202012Validator

from app.simulation import engine, worker
from app.simulation.engine import build_grid, run_comparison
from contract_support import DOMAIN
from test_simulation_sculpture import room
from test_api import test_client, register, create_exhibition  # noqa: F401
import pytest

PARAMS = {"visitorCount": 30, "repetitions": 3, "minStaySec": 10, "maxStaySec": 30,
          "arrivalsPerHour": 600, "seed": 42, "cellSizeM": 0.5}
SNAPSHOT = room((10.0, 1.1), (3.0, 6.0))


def replay_validator():
    return Draft202012Validator({"$defs": DOMAIN["$defs"], "$ref": "#/$defs/SimulationReplay"})


def test_recording_does_not_change_results_and_is_deterministic():
    off = run_comparison(SNAPSHOT, PARAMS)
    on = run_comparison(SNAPSHOT, PARAMS, record_replay=True)
    again = run_comparison(SNAPSHOT, PARAMS, record_replay=True)
    for layout in off:
        assert {k: v for k, v in on[layout].items() if k != "replay"} == off[layout]
        assert on[layout]["replay"] == again[layout]["replay"]
        assert "replay" not in off[layout]


def test_frames_are_contiguous_in_room_and_contract_valid():
    result = run_comparison(SNAPSHOT, PARAMS, record_replay=True)
    validator = replay_validator()
    for layout in SNAPSHOT["layouts"]:
        replay = result[layout["layoutId"]]["replay"]
        validator.validate(replay)
        assert replay["layoutId"] == layout["layoutId"] and replay["repetition"] == 0 and replay["tickSec"] == 1.0
        assert replay["agentCount"] == PARAMS["visitorCount"]
        times = [f["t"] for f in replay["frames"]]
        assert times == [float(i) for i in range(len(times))] and replay["durationSec"] == times[-1]
        blocked, _, _ = build_grid(SNAPSHOT, layout, PARAMS["cellSizeM"])
        width, depth = SNAPSHOT["exhibition"]["widthM"], SNAPSHOT["exhibition"]["depthM"]
        seen_states, ids = set(), set()
        for frame in replay["frames"]:
            assert len({p[0] for p in frame["p"]}) == len(frame["p"])          # one dot per visitor
            for agent, x, z, state in frame["p"]:
                assert 0 <= x <= width and 0 <= z <= depth
                assert not blocked[int(z / PARAMS["cellSizeM"]), int(x / PARAMS["cellSizeM"])]   # never on wall/sculpture cells
                assert x == round(x, 2) and z == round(z, 2)
                seen_states.add(state); ids.add(agent)
        assert 1 in seen_states and seen_states <= {0, 1, 2}
        assert ids == set(range(PARAMS["visitorCount"]))                      # everyone appears while inside
        assert replay["frames"][0]["p"] == [] and replay["frames"][-1]["p"] == []   # empty before arrivals, after exits


def test_state_mapping_excludes_outside_and_marks_congestion_wait():
    agents = [{"id": 0, "state": "WAITING", "cell": None}, {"id": 1, "state": "FINISHED", "cell": (1, 1)},
              {"id": 2, "state": "VIEWING", "cell": (2, 3)}, {"id": 3, "state": "WALKING", "cell": (0, 0), "waited_tick": 7},
              {"id": 4, "state": "EXITING", "cell": (4, 5), "waited_tick": 6}, {"id": 5, "state": "CHOOSE_TARGET", "cell": (1, 2)}]
    assert engine._replay_positions(agents, 7, 0.5) == [[2, 1.75, 1.25, 1], [3, 0.25, 0.25, 2], [4, 2.75, 2.25, 0], [5, 1.25, 0.75, 0]]


def test_worker_stores_replay_in_s3_and_warns_when_large(monkeypatch, caplog, tmp_path):
    from test_simulation_worker import enqueue, PARAMS as WPARAMS  # noqa: F401
    from app import database
    from app.models import Base, SimulationResult, SimulationRun
    from sqlalchemy import create_engine
    from sqlalchemy.orm import sessionmaker
    eng = create_engine(f"sqlite:///{tmp_path / 'w.db'}"); Base.metadata.create_all(eng)
    factory = sessionmaker(bind=eng, expire_on_commit=False)
    monkeypatch.setattr(worker, "SessionLocal", factory)
    enqueue(factory, status="running")
    puts = []

    class S3:
        def put_object(self, **kwargs): puts.append(kwargs)
    monkeypatch.setattr(worker, "get_settings", lambda: SimpleNamespace(s3_bucket="private-test"))
    monkeypatch.setattr(worker, "_s3", lambda: S3())
    monkeypatch.setattr(worker, "REPLAY_WARN_BYTES", 10)
    worker.execute_run("run")
    with factory() as db:
        assert db.get(SimulationRun, "run").status == "completed"
        rows = db.query(SimulationResult).all()
        assert {r.replay_s3_key for r in rows} == {"simulations/run/A/replay.json", "simulations/run/B/replay.json"}
        assert all(r.replay_json is None and json.loads(r.replay_meta_json)["tickSec"] == 1.0 for r in rows)
    replay_puts = [p for p in puts if p["Key"].endswith("replay.json")]
    assert len(replay_puts) == 2 and all(p["ContentType"] == "application/json" and "ACL" not in p for p in replay_puts)
    warnings = [r for r in caplog.records if getattr(r, "errorCode", None) == "REPLAY_OVER_3MB"]
    assert len(warnings) == 2 and all(r.sizeBytes > 10 for r in warnings)


def test_results_api_exposes_replay_reference_or_null(test_client_with_worker):
    client, factory, run_id = test_client_with_worker
    from contract_support import validate_response
    r = client.get(f"/api/simulations/{run_id}/results")
    assert r.status_code == 200; validate_response(r, "/api/simulations/{runId}/results", "get")
    layouts = r.json()["layouts"]
    for item in layouts:
        ref = item["replay"]
        assert ref["tickSec"] == 1.0 and ref["repetition"] == 0 and ref["url"].startswith("data:application/json;base64,")
        body = json.loads(base64.b64decode(ref["url"].split(",", 1)[1]))
        replay_validator().validate(body)
        assert body["layoutId"] == item["layoutId"] and body["durationSec"] == ref["durationSec"] and body["agentCount"] == ref["agentCount"]
    # A result stored before replay support stays valid with replay null.
    from app.models import SimulationResult
    with factory() as db:
        row = db.query(SimulationResult).first(); row.replay_meta_json = row.replay_json = None; db.commit()
    r = client.get(f"/api/simulations/{run_id}/results")
    validate_response(r, "/api/simulations/{runId}/results", "get")
    assert sorted(item["replay"] is None for item in r.json()["layouts"]) == [False, True]


@pytest.fixture
def test_client_with_worker(test_client, monkeypatch):
    """Real API + real worker on the test DB; no S3 configured, so artifacts come back as data URLs."""
    from uuid import uuid4
    from app.models import Layout
    client, factory = test_client
    csrf = register(client, "replay-owner@example.com", "Owner")
    ex = create_exhibition(client, csrf)
    second = str(uuid4())
    with factory() as db:
        db.add(Layout(id=second, exhibition_id=ex["id"], name="B안", version=1)); db.commit()
    r = client.post("/api/simulations/compare", headers={"X-CSRF-Token": csrf}, json={
        "exhibitionId": ex["id"], "layoutIds": [ex["layoutId"], second], "visitorCount": 3, "repetitions": 2,
        "minStaySec": 5, "maxStaySec": 10, "arrivalsPerHour": 600, "seed": 1, "cellSizeM": 0.5})
    assert r.status_code == 202, r.text
    monkeypatch.setattr(worker, "SessionLocal", factory)
    worker.execute_run(r.json()["runId"])
    yield client, factory, r.json()["runId"]
