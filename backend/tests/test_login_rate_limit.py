"""ADR-0004 login rate limit: per account 5 failures / 15 min, per client IP 20 / 15 min."""
import pytest

from app.rate_limit import LoginRateLimiter, login_limiter
from contract_support import validate_response
from test_api import test_client  # noqa: F401

PASSWORD = "a-long-test-password"


def register(client, email):
    assert client.post("/api/auth/register", json={"email": email, "password": PASSWORD, "name": "U"}).status_code == 201
    client.cookies.clear()


def login(client, email, password):
    return client.post("/api/auth/login", json={"email": email, "password": password})


def test_five_failures_block_account_even_with_correct_password(test_client):
    client, _ = test_client
    register(client, "victim@example.com")
    for _ in range(5):
        r = login(client, "victim@example.com", "wrong-password-xx")
        assert r.status_code == 401
    r = login(client, "Victim@Example.com ", PASSWORD)   # normalized to the same account
    assert r.status_code == 429, r.text
    validate_response(r, "/api/auth/login", "post")
    body = r.json()["error"]
    assert body["code"] == "RATE_LIMITED" and 0 < body["details"]["retryAfterSec"] <= 900
    assert int(r.headers["Retry-After"]) == body["details"]["retryAfterSec"]
    # Another account from the same client is unaffected by the account limit.
    register(client, "other@example.com")
    assert login(client, "other@example.com", PASSWORD).status_code == 200


def test_success_resets_account_failures(test_client):
    client, _ = test_client
    register(client, "user@example.com")
    for _ in range(4):
        assert login(client, "user@example.com", "nope-nope-nope").status_code == 401
    assert login(client, "user@example.com", PASSWORD).status_code == 200
    client.cookies.clear()
    for _ in range(4):
        assert login(client, "user@example.com", "nope-nope-nope").status_code == 401
    assert login(client, "user@example.com", PASSWORD).status_code == 200


def test_unknown_emails_count_and_ip_limit_stops_spraying(test_client):
    client, _ = test_client
    register(client, "real@example.com")
    for i in range(20):
        # Unknown and existing accounts give the same 401, so existence is not revealed.
        assert login(client, f"spray{i}@example.com", "guess-guess-1").status_code == 401
    r = login(client, "real@example.com", PASSWORD)
    assert r.status_code == 429 and r.json()["error"]["code"] == "RATE_LIMITED"


def test_window_slides_and_memory_is_bounded():
    now = [1000.0]
    limiter = LoginRateLimiter(clock=lambda: now[0], window_sec=900, per_account=5, per_ip=20, max_keys=4)
    for _ in range(5):
        limiter.record_failure("a", "ip1"); now[0] += 10
    assert limiter.retry_after("a", "ip1") == 900 - 50          # until the first failure leaves the window
    now[0] = 1000 + 900 + 0.5
    assert limiter.retry_after("a", "ip1") == 0                  # oldest failure expired
    for i in range(10):
        limiter.record_failure(f"acct{i}", f"ip{i}")
    assert len(limiter.failures) <= 4


def test_blocked_attempt_skips_password_verification(test_client, monkeypatch):
    client, _ = test_client
    register(client, "cpu@example.com")
    for _ in range(5):
        login(client, "cpu@example.com", "wrong-password-xx")
    from app.api import auth
    calls = []
    monkeypatch.setattr(auth, "verify_password", lambda *a: calls.append(1) or True)
    assert login(client, "cpu@example.com", PASSWORD).status_code == 429
    assert calls == []
