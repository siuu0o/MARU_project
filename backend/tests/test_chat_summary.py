"""ADR-0015 chat summaries and their use by a final-layout approval request."""
import json
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from uuid import uuid4

from app.models import ChatSummary, FinalRequestReport
from app.services import chat_summary, final_report
from contract_support import validate_response
from test_api import test_client, register  # noqa: F401
from test_final_requests import BASE, EDITOR, OWNER, VIEWER, create, run_report, setup
from test_p2_server import login

POST = "/api/exhibitions/{id}/chat/summaries"
LATEST = "/api/exhibitions/{id}/chat/summaries/latest"


def say(client, ex, csrf, body):
    assert client.post(f"/api/exhibitions/{ex['id']}/chat/messages", headers={"X-CSRF-Token": csrf},
                       json={"body": body}).status_code == 201


def ask(client, ex, csrf):
    return client.post(POST.format(id=ex["id"]), headers={"X-CSRF-Token": csrf}, json={})


def latest(client, ex):
    r = client.get(LATEST.format(id=ex["id"])); assert r.status_code == 200, r.text
    validate_response(r, LATEST, "get")
    return r.json()["summary"]


def fake_provider(monkeypatch, provider):
    settings = SimpleNamespace(report_provider="gemini", report_model="test-model", report_api_key="test-key")
    monkeypatch.setattr(chat_summary, "get_settings", lambda: settings)
    monkeypatch.setattr(final_report, "get_settings", lambda: settings)
    monkeypatch.setitem(final_report.PROVIDERS, "gemini", provider)


def test_every_participant_can_ask_and_read_but_outsiders_cannot(test_client):
    client, factory = test_client
    ex, _, csrf = setup(client, factory)
    assert latest(client, ex) is None
    r = ask(client, ex, csrf); assert r.status_code == 409 and r.json()["error"]["code"] == "NO_MESSAGES"
    validate_response(r, POST, "post")
    say(client, ex, csrf, "B안이 좋아요")
    assert client.post(POST.format(id=ex["id"]), json={}).status_code == 403   # no CSRF token
    r = client.post(POST.format(id=ex["id"]), headers={"X-CSRF-Token": csrf}, json={"x": 1})
    assert r.status_code == 422; validate_response(r, POST, "post")
    r = ask(client, ex, csrf); assert r.status_code == 202, r.text; validate_response(r, POST, "post")
    made = r.json()["summary"]
    assert made["status"] == "queued" and made["source"] is None and made["summary"] == "" and made["upToSeq"] >= 1
    assert made["requestedBy"]["name"] == "edit" and made["generatedAt"] is None and made["messageCount"] == 0
    r = ask(client, ex, csrf); assert r.status_code == 409 and r.json()["error"]["code"] == "SUMMARY_IN_PROGRESS"
    assert latest(client, ex)["id"] == made["id"]
    with factory() as db:   # finish it so the next person can ask
        db.get(ChatSummary, made["id"]).status = "ready"; db.commit()
    newest = made["id"]
    for email in (VIEWER, OWNER):
        token = login(client, email)
        assert latest(client, ex)["id"] == newest   # everyone sees the same, newest summary
        r = ask(client, ex, token); assert r.status_code == 202, (email, r.text)
        newest = r.json()["summary"]["id"]
        with factory() as db:
            db.get(ChatSummary, newest).status = "ready"; db.commit()
        assert latest(client, ex)["id"] == newest
    token = register(client, "cs-outsider@example.com", "Outsider")
    assert client.get(LATEST.format(id=ex["id"])).status_code == 404
    assert ask(client, ex, token).status_code == 404
    client.cookies.clear()
    assert client.get(LATEST.format(id=ex["id"])).status_code == 401


def test_daily_limit_counts_the_last_24_hours(test_client):
    client, factory = test_client
    ex, _, csrf = setup(client, factory)
    say(client, ex, csrf, "의견")
    uid = client.get("/api/auth/me").json()["id"]
    now = datetime.now(timezone.utc)
    with factory() as db:
        for index in range(chat_summary.DAILY_LIMIT):
            db.add(ChatSummary(id=str(uuid4()), exhibition_id=ex["id"], requested_by=uid, status="failed", up_to_seq=1,
                               created_at=now - timedelta(hours=23 if index else 25)))
        db.commit()
    assert ask(client, ex, csrf).status_code == 202   # one of the twenty is older than a day
    with factory() as db:
        db.query(ChatSummary).filter(ChatSummary.status == "queued").update({"status": "ready"}); db.commit()
    r = ask(client, ex, csrf); assert r.status_code == 429 and r.json()["error"]["code"] == "SUMMARY_LIMIT"
    validate_response(r, POST, "post")


def test_without_provider_the_summary_counts_only_and_nothing_leaves(test_client, monkeypatch):
    client, factory = test_client
    ex, _, csrf = setup(client, factory)
    say(client, ex, csrf, "B안 동선이 짧아요"); say(client, ex, login(client, OWNER), "입구가 붐빌까 걱정")
    monkeypatch.setitem(final_report.PROVIDERS, "gemini",
                        lambda *_: (_ for _ in ()).throw(AssertionError("no external call without a provider")))
    made = ask(client, ex, client.get("/api/auth/csrf").json()["csrfToken"]).json()["summary"]
    with factory() as db:
        assert chat_summary.claim_summary(db) == made["id"] and chat_summary.claim_summary(db) is None
    chat_summary.execute_summary(made["id"], session_factory=factory)
    done = latest(client, ex)
    assert done["status"] == "ready" and done["source"] == "rule" and done["generatedAt"]
    assert (done["messageCount"], done["participantCount"]) == (2, 2)
    assert done["highlights"] == done["concerns"] == [] and "동선" not in done["summary"]


def test_ai_summary_is_pseudonymous_stops_at_up_to_seq_and_feeds_the_request_report(test_client, monkeypatch):
    client, factory = test_client
    ex, (b,), csrf = setup(client, factory)
    say(client, ex, csrf, "B안이 좋아요 연락은 kim@example.com https://x.example/a")
    prompts = []

    def provider(system, user, settings):
        prompts.append(user)
        if "팀 채팅을 요약" in user:
            return json.dumps({"summary": "팀은 B안의 짧은 동선을 좋게 봤습니다.", "highlights": ["B안 동선이 짧습니다."],
                               "concerns": ["입구 혼잡은 더 봐야 합니다."]}, ensure_ascii=False)
        return json.dumps({"summary": "배치와 팀 의견을 함께 보면 무난한 시안입니다.", "highlights": [], "concerns": []},
                          ensure_ascii=False)
    fake_provider(monkeypatch, provider)
    made = ask(client, ex, csrf).json()["summary"]
    say(client, ex, csrf, "요약 요청 뒤에 쓴 말")   # after upToSeq: not part of this summary
    r = create(client, ex, csrf, b, chatSummaryId=made["id"])
    assert r.status_code == 409 and r.json()["error"]["code"] == "SUMMARY_NOT_READY"; validate_response(r, BASE, "post")
    with factory() as db:
        assert chat_summary.claim_summary(db) == made["id"]
    chat_summary.execute_summary(made["id"], session_factory=factory)
    done = latest(client, ex)
    assert done["source"] == "ai" and done["summary"].startswith("팀은 B안") and done["messageCount"] == 1
    sent = json.loads(prompts[0].split("\n", 1)[1])
    assert sent["chat"] == ["멤버1: B안이 좋아요 연락은 [이메일] [링크]"] and "B안" in sent["layoutNames"]
    for secret in ("kim@example.com", "x.example", EDITOR, "요약 요청 뒤"):
        assert secret not in prompts[0]

    request = create(client, ex, csrf, b, chatSummaryId=made["id"], includeChat=True)
    assert request.status_code == 201, request.text; validate_response(request, BASE, "post")
    assert request.json()["report"]["includedChat"] is True
    run_report(factory, request.json()["id"])
    report = client.get(BASE.format(id=ex["id"])).json()["items"][0]["report"]
    assert report["status"] == "ready" and report["facts"]["chat"] == {"messageCount": 1, "participantCount": 1}
    material = json.loads(prompts[1].split("\n", 1)[1])["chat"]
    assert material == ["팀은 B안의 짧은 동선을 좋게 봤습니다.", "B안 동선이 짧습니다.", "입구 혼잡은 더 봐야 합니다."]
    assert "멤버1" not in prompts[1] and "요약 요청 뒤" not in prompts[1]   # the raw chat is not sent again

    # Another exhibition's summary is refused, and an explicit includeChat on regeneration drops the link.
    other_csrf = login(client, OWNER)
    other = client.post("/api/exhibitions", headers={"X-CSRF-Token": other_csrf},
                        json={"title": "다른 전시", "widthM": 10, "depthM": 8}).json()
    with factory() as db:
        foreign = ChatSummary(id=str(uuid4()), exhibition_id=other["id"], requested_by=other["ownerId"], status="ready")
        db.add(foreign); db.commit(); foreign_id = foreign.id
    editor_csrf = login(client, EDITOR)
    client.delete(f"{BASE.format(id=ex['id'])}/{request.json()['id']}", headers={"X-CSRF-Token": editor_csrf})
    assert create(client, ex, editor_csrf, b, chatSummaryId=foreign_id).json()["error"]["code"] == "SUMMARY_NOT_READY"
    again = create(client, ex, editor_csrf, b, chatSummaryId=made["id"]).json()
    run_report(factory, again["id"])
    r = client.post(f"{BASE.format(id=ex['id'])}/{again['id']}/report", headers={"X-CSRF-Token": editor_csrf},
                    json={"includeChat": False})
    assert r.status_code == 202, r.text
    with factory() as db:
        row = db.get(FinalRequestReport, again["id"])
        assert row.chat_summary_id is None and row.include_chat is False


def test_bad_ai_output_falls_back_and_worker_recovers(test_client, monkeypatch):
    client, factory = test_client
    ex, _, csrf = setup(client, factory)
    say(client, ex, csrf, "의견 하나")
    fake_provider(monkeypatch, lambda *_: json.dumps({"summary": "메시지 12개를 봤습니다.", "highlights": [], "concerns": []}))
    made = ask(client, ex, csrf).json()["summary"]
    with factory() as db:
        assert chat_summary.claim_summary(db) == made["id"]
        chat_summary.requeue_interrupted(db)   # a stopped worker's summary goes back to the queue
        assert chat_summary.claim_summary(db) == made["id"]
    chat_summary.execute_summary(made["id"], session_factory=factory)
    assert latest(client, ex)["source"] == "rule"   # digits in AI text are refused
    with factory() as db:
        db.get(ChatSummary, made["id"]).status = "running"; db.commit()
    monkeypatch.setattr(chat_summary, "collect_chat", lambda *_: (_ for _ in ()).throw(RuntimeError("db")))
    chat_summary.execute_summary(made["id"], session_factory=factory)
    assert latest(client, ex)["status"] == "failed"


def test_ai_spelling_of_layout_names_is_put_back():
    content = {"summary": "비안이 동선이 짧고 에이안은 넓습니다.", "highlights": ["비안의 동선"], "concerns": ["씨안은 논의하지 않았습니다."]}
    fixed = final_report.restore_names(content, ["시험 전시", "A안", "B안", "해바라기"])
    assert fixed == {"summary": "B안이 동선이 짧고 A안은 넓습니다.", "highlights": ["B안의 동선"],
                     "concerns": ["씨안은 논의하지 않았습니다."]}   # only names that were given
