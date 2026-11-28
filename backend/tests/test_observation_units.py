"""Observed vs simulated heatmaps are exposed in aligned units (plan §11.3 / M13)."""
import json
from datetime import timedelta
from uuid import uuid4

from app.models import SimulationResult, SimulationRun, VisitEvent, VisitSession, utcnow
from contract_support import validate_response
from test_api import test_client, register, create_exhibition  # noqa: F401

ROWS, COLS = 4, 4


def seed(factory, client, ex, sim_counts, positions_by_session, visitor_count=2):
    run_id = str(uuid4()); now = utcnow()
    with factory() as db:
        db.add(SimulationRun(id=run_id, exhibition_id=ex["id"], requested_by=client.get("/api/auth/me").json()["id"],
                             input_snapshot_json="{}", params_json=json.dumps({"visitorCount": visitor_count}),
                             engine_version="test", status="completed", progress=1, created_at=now))
        db.add(SimulationResult(id=str(uuid4()), run_id=run_id, layout_id=ex["layoutId"], metrics_json="{}",
                                heatmap_json=json.dumps({"rows": ROWS, "cols": COLS, "cellSizeM": 0.5, "counts": sim_counts}),
                                path_json="{}"))
        for positions in positions_by_session:
            sid = str(uuid4())
            db.add(VisitSession(id=sid, exhibition_id=ex["id"], layout_id=ex["layoutId"], token_hash=uuid4().hex * 2,
                                consent_version="v1", consented_at=now, expires_at=now + timedelta(days=1)))
            db.add_all([VisitEvent(id=str(uuid4()), session_id=sid, t_sec=t, x_m=x, z_m=z, event_type="position")
                        for t, x, z in positions])
        db.commit()
    return run_id


def compare(client, ex, run_id):
    r = client.get(f"/api/exhibitions/{ex['id']}/observations/compare", params={"layoutId": ex["layoutId"], "runId": run_id})
    assert r.status_code == 200, r.text
    validate_response(r, "/api/exhibitions/{id}/observations/compare", "get")
    return r.json()


def test_share_and_per_visitor_dwell_are_in_matching_units(test_client):
    client, factory = test_client
    ex = create_exhibition(client, register(client, "units@example.com", "Owner"))
    sim = [0] * (ROWS * COLS); sim[5] = 4; sim[6] = 4          # 8 ticks of 0.5 s for 2 agents
    # Two sessions sampled every 1 s: 3 samples in cell (1,1), then 1 sample in cell (1,2).
    sessions = [[(0, .75, .75), (1, .75, .75), (2, .75, .75)], [(10, 1.25, .75), (11, .75, .75)]]
    body = compare(client, ex, seed(factory, client, ex, sim, sessions))
    obs, s = body["observed"], body["simulated"]
    assert obs["heatmap"]["counts"][5] == 4 and obs["heatmap"]["counts"][6] == 1   # raw values kept
    assert obs["positionSampleIntervalSec"] == 1.0
    assert obs["heatmapShare"][5] == 0.8 and obs["heatmapShare"][6] == 0.2 and abs(sum(obs["heatmapShare"]) - 1) < 1e-9
    assert obs["heatmapDwellSecPerVisitor"][5] == 2.0 and obs["heatmapDwellSecPerVisitor"][6] == 0.5
    assert s["tickSec"] == 0.5 and s["visitorCount"] == 2
    assert s["heatmapShare"][5] == 0.5 and s["heatmapShare"][6] == 0.5
    assert s["heatmapDwellSecPerVisitor"][5] == 1.0          # 4 ticks × 0.5 s ÷ 2 agents
    assert "직접 비교 금지" in obs["heatmapUnits"]["counts"] and "직접 비교 금지" in s["heatmapUnits"]["counts"]


def test_no_observations_gives_zero_share_and_unknown_dwell(test_client):
    client, factory = test_client
    ex = create_exhibition(client, register(client, "units-empty@example.com", "Owner"))
    body = compare(client, ex, seed(factory, client, ex, [0] * (ROWS * COLS), []))
    assert body["sessionCount"] == 0
    assert body["observed"]["positionSampleIntervalSec"] is None
    assert body["observed"]["heatmapDwellSecPerVisitor"] is None
    assert set(body["observed"]["heatmapShare"]) == {0.0} and set(body["simulated"]["heatmapShare"]) == {0.0}
