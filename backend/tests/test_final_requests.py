"""ADR-0010 final-layout approval requests and ADR-0011 summary reports."""
import json
from types import SimpleNamespace
from uuid import uuid4

import pytest

from app.models import (Artwork, Asset, ChatMessage, Exhibition, FinalRequestReport, Layout, Placement,
                        SimulationResult, SimulationRun, VisitEvent, VisitSession)
from app.services import final_report
from contract_support import validate_response
from test_api import test_client, register, create_exhibition  # noqa: F401
from test_p2_server import ORIGIN, login, member

BASE = "/api/exhibitions/{id}/final-layout/requests"
OWNER, EDITOR, VIEWER = "fr-owner@example.com", "fr-editor@example.com", "fr-viewer@example.com"


def setup(client, factory, layouts=("B안",)):
    """Owner + edit member + viewer; returns (exhibition, layout ids, editor csrf). Logged in as editor."""
    csrf = register(client, OWNER, "Owner"); ex = create_exhibition(client, csrf)
    ids = [client.post(f"/api/exhibitions/{ex['id']}/layouts", headers={"X-CSRF-Token": csrf},
                       json={"name": name, "empty": True}).json()["id"] for name in layouts]
    with factory() as db:   # ADR-0016: a new exhibition has no final layout; these tests start with A안 already final
        db.get(Exhibition, ex["id"]).final_layout_id = ex["layoutId"]; db.commit()
    member(factory, client, ex, VIEWER, "view")
    member(factory, client, ex, EDITOR, "edit")
    return ex, ids, client.get("/api/auth/csrf").json()["csrfToken"]


def create(client, ex, csrf, layout_id, **extra):
    return client.post(BASE.format(id=ex["id"]), headers={"X-CSRF-Token": csrf}, json={"layoutId": layout_id, **extra})


def decide(client, ex, csrf, request_id, decision, version=1, **extra):
    return client.post(f"{BASE.format(id=ex['id'])}/{request_id}/decision", headers={"X-CSRF-Token": csrf},
                       json={"decision": decision, "expectedVersion": version, **extra})


def test_create_permissions_duplicates_and_list(test_client):
    client, factory = test_client
    ex, (b, c), csrf = setup(client, factory, ("B안", "C안"))
    path = BASE.format(id=ex["id"])
    r = create(client, ex, csrf, b, message="  B안으로 가요  ")
    assert r.status_code == 201, r.text; validate_response(r, BASE, "post")
    first = r.json()
    assert first["status"] == "pending" and first["message"] == "B안으로 가요" and first["layoutName"] == "B안"
    assert first["requestedBy"]["name"] == "edit" and first["decidedBy"] is None and first["layoutVersion"] == 1
    assert first["report"] == {"status": "queued", "source": None, "summary": "", "highlights": [], "concerns": [],
                               "facts": None, "includedChat": False, "generatedAt": None}
    r = create(client, ex, csrf, b); assert r.status_code == 409 and r.json()["error"]["code"] == "REQUEST_PENDING"
    validate_response(r, BASE, "post")
    assert r.json()["error"]["details"] == {"requestId": first["id"]}
    assert create(client, ex, csrf, c).status_code == 201   # several layouts can wait at once
    r = create(client, ex, csrf, ex["layoutId"]); assert r.json()["error"]["code"] == "LAYOUT_ALREADY_FINAL"
    assert create(client, ex, csrf, "missing").status_code == 404
    for body in [{}, {"layoutId": b, "message": "x" * 301}, {"layoutId": b, "includeChat": "yes"}, {"layoutId": b, "x": 1}]:
        r = client.post(path, headers={"X-CSRF-Token": csrf}, json=body)
        assert r.status_code == 422, body; validate_response(r, BASE, "post")
    assert client.post(path, json={"layoutId": b}).status_code == 403   # no CSRF token
    viewer_csrf = login(client, VIEWER)
    assert create(client, ex, viewer_csrf, b).status_code == 403
    listed = client.get(path); assert listed.status_code == 200; validate_response(listed, BASE, "get")
    assert {item["layoutId"] for item in listed.json()["items"]} == {b, c}
    assert client.get(path, params={"status": "approved"}).json()["items"] == []
    assert client.get(path, params={"status": "nope"}).status_code == 422
    owner_csrf = login(client, OWNER)
    r = create(client, ex, owner_csrf, b); assert r.status_code == 403 and r.json()["error"]["code"] == "FORBIDDEN"
    stranger_csrf = register(client, "fr-stranger@example.com", "Stranger")
    assert client.get(path).status_code == 404
    assert create(client, ex, stranger_csrf, b).status_code == 404
    client.cookies.clear()
    assert client.get(path).status_code == 401


def test_approve_sets_final_layout_and_supersedes_other_requests(test_client):
    client, factory = test_client
    ex, (b, c), csrf = setup(client, factory, ("B안", "C안"))
    rb, rc = create(client, ex, csrf, b).json(), create(client, ex, csrf, c).json()
    cp = BASE + "/{requestId}/decision"
    r = decide(client, ex, csrf, rb["id"], "approved"); assert r.status_code == 403   # edit member
    owner_csrf = login(client, OWNER)
    r = decide(client, ex, owner_csrf, rb["id"], "approved", version=9)
    assert r.status_code == 409 and r.json()["error"]["code"] == "VERSION_CONFLICT"; validate_response(r, cp, "post")
    assert decide(client, ex, owner_csrf, "missing", "approved").status_code == 404
    r = decide(client, ex, owner_csrf, rb["id"], "approved")   # the report is still queued: approval is not blocked
    assert r.status_code == 200, r.text; validate_response(r, cp, "post")
    body = r.json()
    assert body["request"]["status"] == "approved" and body["request"]["decidedBy"]["name"] == "Owner"
    assert body["request"]["decisionNote"] is None and body["request"]["decidedAt"]
    assert body["exhibition"]["finalLayoutId"] == b and body["exhibition"]["version"] == 2
    assert client.get(f"/api/exhibitions/{ex['id']}").json()["finalLayoutId"] == b
    by_id = {item["id"]: item for item in client.get(BASE.format(id=ex["id"])).json()["items"]}
    assert by_id[rc["id"]]["status"] == "superseded" and by_id[rc["id"]]["decidedBy"] is None
    for request_id in (rb["id"], rc["id"]):
        r = decide(client, ex, owner_csrf, request_id, "rejected", version=2, note="늦음")
        assert r.status_code == 409 and r.json()["error"]["code"] == "REQUEST_CLOSED"


def test_reject_needs_note_and_withdraw_is_for_the_requester(test_client):
    client, factory = test_client
    ex, (b, c), csrf = setup(client, factory, ("B안", "C안"))
    rb, rc = create(client, ex, csrf, b).json(), create(client, ex, csrf, c).json()
    cp, wp = BASE + "/{requestId}/decision", BASE + "/{requestId}"
    owner_csrf = login(client, OWNER)
    for extra in ({}, {"note": "   "}):
        r = decide(client, ex, owner_csrf, rb["id"], "rejected", **extra)
        assert r.status_code == 422 and r.json()["error"]["code"] == "DECISION_NOTE_REQUIRED"; validate_response(r, cp, "post")
    r = decide(client, ex, owner_csrf, rb["id"], "rejected", version=77, note=" 동선이 막혀요 ")   # version is not checked
    assert r.status_code == 200, r.text; validate_response(r, cp, "post")
    assert r.json()["request"]["status"] == "rejected" and r.json()["request"]["decisionNote"] == "동선이 막혀요"
    assert r.json()["exhibition"]["finalLayoutId"] == ex["layoutId"] and r.json()["exhibition"]["version"] == 1
    withdraw = f"{BASE.format(id=ex['id'])}/{rc['id']}"
    r = client.delete(withdraw, headers={"X-CSRF-Token": owner_csrf}); assert r.status_code == 403   # not the requester
    editor_csrf = login(client, EDITOR)
    assert client.delete(withdraw).status_code == 403   # no CSRF token
    r = client.delete(withdraw, headers={"X-CSRF-Token": editor_csrf})
    assert r.status_code == 200, r.text; validate_response(r, wp, "delete"); assert r.json()["request"]["status"] == "withdrawn"
    r = client.delete(withdraw, headers={"X-CSRF-Token": editor_csrf})
    assert r.status_code == 409 and r.json()["error"]["code"] == "REQUEST_CLOSED"; validate_response(r, wp, "delete")
    assert create(client, ex, editor_csrf, b).status_code == 201   # a rejected layout can be requested again


def test_layout_change_after_request_blocks_approval_but_not_rejection(test_client):
    client, factory = test_client
    ex, (b,), csrf = setup(client, factory)
    request = create(client, ex, csrf, b).json()
    with factory() as db:
        db.get(Layout, b).version = 4; db.commit()   # a placement was saved after the request
    owner_csrf = login(client, OWNER)
    r = decide(client, ex, owner_csrf, request["id"], "approved")
    assert r.status_code == 409 and r.json()["error"]["code"] == "LAYOUT_CHANGED"
    assert r.json()["error"]["details"] == {"requestedVersion": 1, "latestVersion": 4}
    validate_response(r, BASE + "/{requestId}/decision", "post")
    assert client.get(f"/api/exhibitions/{ex['id']}").json()["finalLayoutId"] == ex["layoutId"]
    assert decide(client, ex, owner_csrf, request["id"], "rejected", note="다시 요청해 주세요").status_code == 200


def test_public_exhibition_locks_requests(test_client):
    client, factory = test_client
    ex, (b, c), csrf = setup(client, factory, ("B안", "C안"))
    request = create(client, ex, csrf, b).json()
    with factory() as db:
        db.get(Exhibition, ex["id"]).visibility = "public"; db.commit()
    assert create(client, ex, csrf, c).json()["error"]["code"] == "PUBLIC_LOCKED"
    r = client.delete(f"{BASE.format(id=ex['id'])}/{request['id']}", headers={"X-CSRF-Token": csrf})
    assert r.status_code == 409 and r.json()["error"]["code"] == "PUBLIC_LOCKED"
    owner_csrf = login(client, OWNER)
    for decision, extra in (("approved", {}), ("rejected", {"note": "x"})):
        assert decide(client, ex, owner_csrf, request["id"], decision, **extra).json()["error"]["code"] == "PUBLIC_LOCKED"


def test_direct_final_layout_and_layout_delete_supersede_pending(test_client):
    client, factory = test_client
    ex, (b, c, d), csrf = setup(client, factory, ("B안", "C안", "D안"))
    rb, rc, rd = (create(client, ex, csrf, layout).json() for layout in (b, c, d))
    assert client.delete(f"/api/layouts/{d}", headers={"X-CSRF-Token": csrf}).status_code == 204
    status = lambda: {item["id"]: item["status"] for item in client.get(BASE.format(id=ex["id"])).json()["items"]}
    assert status() == {rb["id"]: "pending", rc["id"]: "pending", rd["id"]: "superseded"}
    owner_csrf = login(client, OWNER)
    r = client.put(f"/api/exhibitions/{ex['id']}/final-layout", headers={"X-CSRF-Token": owner_csrf},
                   json={"layoutId": b, "expectedVersion": 1})
    assert r.status_code == 200, r.text
    assert status() == {rb["id"]: "superseded", rc["id"]: "superseded", rd["id"]: "superseded"}


def test_request_changes_are_pushed_over_websocket(test_client):
    client, factory = test_client
    ex, (b,), csrf = setup(client, factory)
    with client.websocket_connect(f"/ws/exhibitions/{ex['id']}", headers=ORIGIN) as ws:
        assert ws.receive_json()["type"] == "system.hello"; ws.receive_json()
        created = create(client, ex, csrf, b).json()
        for _ in range(5):
            event = ws.receive_json()
            if event["type"] == "finalRequest.changed":
                break
        assert event["payload"]["request"] == created
        client.delete(f"{BASE.format(id=ex['id'])}/{created['id']}", headers={"X-CSRF-Token": csrf})
        for _ in range(5):
            event = ws.receive_json()
            if event["type"] == "finalRequest.changed":
                break
        assert event["payload"]["request"]["status"] == "withdrawn"


# ---------------- ADR-0011 report ----------------

def seed_analysis(factory, ex, layout_id, layout_version=1):
    """Two placed artworks, one completed run for this layout version, one consented visit."""
    arts = []
    with factory() as db:
        for title in ("해바라기 3", "별"):
            asset, art = str(uuid4()), str(uuid4())
            db.add(Asset(id=asset, exhibition_id=ex["id"], object_key=f"t/{asset}", filename="a.png",
                         mime_type="image/png", size_bytes=1, purpose="artwork", status="ready"))
            db.add(Artwork(id=art, exhibition_id=ex["id"], asset_id=asset, title=title, kind="painting"))
            db.flush()
            db.add(Placement(id=str(uuid4()), layout_id=layout_id, artwork_id=art, mode="wall",
                             wall_id=f"{ex['id']}-north", offset_m=2 + len(arts) * 3, center_y_m=1.5, side=1,
                             width_m=1, height_m=0.8, depth_m=0.03, rotation_deg=0))
            arts.append(art)
        owner = db.get(Exhibition, ex["id"]).owner_id
        snapshot = {"layouts": [{"layoutId": layout_id, "version": layout_version}, {"layoutId": ex["layoutId"], "version": 1}]}
        old = {"layouts": [{"layoutId": layout_id, "version": layout_version + 5}]}
        for run_id, snap, rate in (("run-match", snapshot, 0.9), ("run-other-version", old, 0.1)):
            db.add(SimulationRun(id=run_id, exhibition_id=ex["id"], requested_by=owner, status="completed",
                                 input_snapshot_json=json.dumps(snap), engine_version="maru-a-star-1.3.0",
                                 params_json=json.dumps({"visitorCount": 20, "repetitions": 3})))
            db.add(SimulationResult(id=str(uuid4()), run_id=run_id, layout_id=layout_id, heatmap_json="{}", path_json="{}",
                   metrics_json=json.dumps({"meanTravelDistanceM": 31.26, "meanTravelTimeSec": 120.5,
                                            "meanCongestionWaitSec": 0.4, f"visitRate_{arts[0]}": rate,
                                            f"meanStaySec_{arts[0]}": 12.0, f"visitRate_{arts[1]}": 0.2,
                                            f"meanStaySec_{arts[1]}": 4.0, "std_meanTravelDistanceM": 1.0})))
        from datetime import datetime, timezone
        now = datetime.now(timezone.utc)
        db.add(VisitSession(id="visit-1", exhibition_id=ex["id"], layout_id=layout_id, token_hash="h" * 64,
                            consent_version="v1", consented_at=now, expires_at=now))
        db.add(VisitEvent(id="e1", session_id="visit-1", t_sec=1, x_m=1, z_m=1, event_type="view_start", artwork_id=arts[0]))
        db.add(VisitEvent(id="e2", session_id="visit-1", t_sec=9, x_m=1, z_m=1, event_type="view_end", artwork_id=arts[0]))
        db.add(VisitEvent(id="e3", session_id="visit-1", t_sec=2, x_m=5, z_m=5, event_type="position"))
        db.commit()
    return arts


def run_report(factory, request_id):
    with factory() as db:
        assert final_report.claim_report(db) == request_id
    final_report.execute_report(request_id, session_factory=factory)


def fake_settings(monkeypatch, provider):
    monkeypatch.setattr(final_report, "get_settings",
                        lambda: SimpleNamespace(report_provider="gemini", report_model="test-model", report_api_key="test-key"))
    monkeypatch.setitem(final_report.PROVIDERS, "gemini", provider)


def test_report_without_provider_uses_server_rules_and_no_external_call(test_client, monkeypatch):
    client, factory = test_client
    ex, (b,), csrf = setup(client, factory)
    arts = seed_analysis(factory, ex, b)
    with factory() as db:
        db.get(Layout, b).version = 1; db.commit()

    def forbidden(*_args):
        raise AssertionError("provider must not be called when MARU_REPORT_PROVIDER is none")
    monkeypatch.setitem(final_report.PROVIDERS, "gemini", forbidden)
    request = create(client, ex, csrf, b, includeChat=True).json()
    run_report(factory, request["id"])
    listed = client.get(BASE.format(id=ex["id"])); validate_response(listed, BASE, "get")
    report = listed.json()["items"][0]["report"]
    assert report["status"] == "ready" and report["source"] == "rule" and report["generatedAt"]
    assert report["includedChat"] is False and report["facts"]["chat"] is None   # nothing left the server
    simulation = report["facts"]["simulation"]
    assert simulation["runId"] == "run-match" and simulation["visitorCount"] == 20 and simulation["repetitions"] == 3
    assert simulation["meanTravelDistanceM"] == 31.26 and simulation["engineVersion"] == "maru-a-star-1.3.0"
    assert [(a["artworkId"], a["visitRate"]) for a in simulation["artworks"]] == [(arts[0], 0.9), (arts[1], 0.2)]
    assert report["facts"]["placementCount"] == 2
    assert report["facts"]["observation"] == {"sessionCount": 1, "artworkViewCount": 1, "meanViewDurationSec": 8.0}
    assert "'해바라기 3'" in report["summary"] and "'별' 작품은 방문율이 낮습니다." in report["concerns"]
    with factory() as db:
        assert final_report.claim_report(db) is None


def test_report_without_simulation_says_so(test_client):
    client, factory = test_client
    ex, (b,), csrf = setup(client, factory)
    request = create(client, ex, csrf, b).json()
    run_report(factory, request["id"])
    report = client.get(BASE.format(id=ex["id"])).json()["items"][0]["report"]
    assert report["source"] == "rule" and report["facts"] == {"placementCount": 0, "simulation": None,
                                                              "observation": None, "chat": None}
    assert any("시뮬레이션 결과 없이" in line for line in report["concerns"])


def test_ai_report_sends_pseudonymous_chat_only_when_opted_in(test_client, monkeypatch):
    client, factory = test_client
    ex, (b, c), csrf = setup(client, factory, ("B안", "C안"))
    seed_analysis(factory, ex, b)
    chat = f"/api/exhibitions/{ex['id']}/chat/messages"
    client.post(chat, headers={"X-CSRF-Token": csrf}, json={"body": "B안이 좋아요 연락은 kim@example.com https://x.example/a"})
    prompts = []

    def provider(system, user, settings):
        prompts.append(user)
        assert settings.report_api_key == "test-key" and "숫자" in system
        return json.dumps({"summary": "해바라기 3 작품에 관람이 몰리고 동선은 짧은 편입니다.",
                           "highlights": ["혼잡이 거의 없습니다.", "  "], "concerns": ["별 작품은 덜 봅니다."]}, ensure_ascii=False)
    fake_settings(monkeypatch, provider)
    with_chat = create(client, ex, csrf, b, includeChat=True).json()
    run_report(factory, with_chat["id"])
    without_chat = create(client, ex, csrf, c).json()
    run_report(factory, without_chat["id"])
    listed = client.get(BASE.format(id=ex["id"])); validate_response(listed, BASE, "get")
    reports = {item["id"]: item["report"] for item in listed.json()["items"]}
    report = reports[with_chat["id"]]
    assert report["source"] == "ai" and report["summary"].startswith("해바라기 3") and report["highlights"] == ["혼잡이 거의 없습니다."]
    assert report["includedChat"] is True and report["facts"]["chat"] == {"messageCount": 1, "participantCount": 1}
    assert report["facts"]["simulation"]["meanTravelDistanceM"] == 31.26   # numbers stay server-computed
    sent = json.loads(prompts[0].split("\n", 1)[1])
    assert sent["chat"] == ["멤버1: B안이 좋아요 연락은 [이메일] [링크]"]
    for secret in ("kim@example.com", "x.example", EDITOR, "visit-1", "edit"):
        assert secret not in prompts[0]
    assert reports[without_chat["id"]]["includedChat"] is False and reports[without_chat["id"]]["facts"]["chat"] is None
    assert json.loads(prompts[1].split("\n", 1)[1])["chat"] == []


@pytest.mark.parametrize("answer", [
    final_report.ProviderError("HTTP_429"), RuntimeError("boom"), "not json", json.dumps({"summary": ""}),
    json.dumps({"summary": "방문율이 90%입니다.", "highlights": [], "concerns": []}),
    json.dumps({"summary": "좋습니다.", "highlights": ["a"] * 6, "concerns": []}),
    json.dumps({"summary": "좋습니다.", "highlights": ["https://evil.example 를 보세요"], "concerns": []}),
    json.dumps({"summary": "좋습니다.", "highlights": "문장", "concerns": []}),
])
def test_ai_failures_fall_back_to_rule_report(test_client, monkeypatch, answer):
    client, factory = test_client
    ex, (b,), csrf = setup(client, factory)
    seed_analysis(factory, ex, b)

    def provider(*_args):
        if isinstance(answer, Exception):
            raise answer
        return answer
    fake_settings(monkeypatch, provider)
    request = create(client, ex, csrf, b).json()
    run_report(factory, request["id"])
    listed = client.get(BASE.format(id=ex["id"])); validate_response(listed, BASE, "get")
    report = listed.json()["items"][0]["report"]
    assert report["status"] == "ready" and report["source"] == "rule" and "'해바라기 3'" in report["summary"]


def test_ai_output_validation_allows_digits_only_inside_known_names():
    ok = json.dumps({"summary": "해바라기 3 작품이 중심입니다.", "highlights": [], "concerns": []}, ensure_ascii=False)
    assert final_report.validate_ai_output(ok, ["해바라기 3"])["summary"] == "해바라기 3 작품이 중심입니다."
    with pytest.raises(final_report.ProviderError):
        final_report.validate_ai_output(ok, ["별"])


def test_regenerate_report_permissions_limit_and_states(test_client):
    client, factory = test_client
    ex, (b,), csrf = setup(client, factory)
    request = create(client, ex, csrf, b).json()
    path, cp = f"{BASE.format(id=ex['id'])}/{request['id']}/report", BASE + "/{requestId}/report"
    r = client.post(path, headers={"X-CSRF-Token": csrf}, json={})
    assert r.status_code == 409 and r.json()["error"]["code"] == "REPORT_IN_PROGRESS"; validate_response(r, cp, "post")
    viewer_csrf = login(client, VIEWER)
    assert client.post(path, headers={"X-CSRF-Token": viewer_csrf}, json={}).status_code == 403
    owner_csrf = login(client, OWNER)
    assert client.post(path, headers={"X-CSRF-Token": owner_csrf}, json={"includeChat": 1}).status_code == 422
    for attempt in range(3):
        run_report(factory, request["id"])
        r = client.post(path, headers={"X-CSRF-Token": owner_csrf}, json={"includeChat": True} if attempt == 0 else {})
        assert r.status_code == 202, r.text; validate_response(r, cp, "post")
        assert r.json()["request"]["report"]["status"] == "queued" and r.json()["request"]["report"]["includedChat"] is True
        assert r.json()["request"]["report"]["facts"] is None
    run_report(factory, request["id"])
    r = client.post(path, headers={"X-CSRF-Token": owner_csrf}, json={})
    assert r.status_code == 429 and r.json()["error"]["code"] == "REPORT_LIMIT"; validate_response(r, cp, "post")
    assert decide(client, ex, owner_csrf, request["id"], "rejected", note="x").status_code == 200
    r = client.post(path, headers={"X-CSRF-Token": owner_csrf}, json={})
    assert r.status_code == 409 and r.json()["error"]["code"] == "REQUEST_CLOSED"


def test_worker_requeues_interrupted_reports_and_marks_internal_failures(test_client, monkeypatch):
    client, factory = test_client
    ex, (b,), csrf = setup(client, factory)
    request = create(client, ex, csrf, b).json()
    with factory() as db:
        assert final_report.claim_report(db) == request["id"]
        assert final_report.claim_report(db) is None   # running, not claimable twice
        final_report.requeue_interrupted(db)
        assert final_report.claim_report(db) == request["id"]
    monkeypatch.setattr(final_report, "collect_facts", lambda *_: (_ for _ in ()).throw(RuntimeError("db")))
    final_report.execute_report(request["id"], session_factory=factory)
    with factory() as db:
        assert db.get(FinalRequestReport, request["id"]).status == "failed"
    listed = client.get(BASE.format(id=ex["id"])); validate_response(listed, BASE, "get")
    owner_csrf = login(client, OWNER)
    assert decide(client, ex, owner_csrf, request["id"], "approved").status_code == 200   # a failed report blocks nothing
