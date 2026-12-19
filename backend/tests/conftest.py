"""Check real responses from every HTTP scenario, independently of generated docs."""
import re
import json
import os
from pathlib import Path
import pytest
from fastapi.testclient import TestClient
from contract_support import CONTRACT, METHODS, validate_response


EVIDENCE = {}


@pytest.fixture(autouse=True)
def validate_documented_responses(monkeypatch):
    original = TestClient.request
    paths = [(re.compile('^' + re.sub(r'\{[^}]+\}', '[^/]+', p) + '$'), p) for p in CONTRACT['paths']]

    def request(self, method, url, *args, **kwargs):
        response = original(self, method, url, *args, **kwargs)
        m = method.lower()
        for pattern, path in paths:
            if pattern.fullmatch(response.request.url.path) and m in CONTRACT['paths'][path]:
                validate_response(response, path, m)
                EVIDENCE.setdefault((path,m),set()).add(response.status_code)
                break
        return response
    monkeypatch.setattr(TestClient, 'request', request)


def pytest_sessionfinish(session, exitstatus):
    report = os.environ.get("MARU_CONTRACT_REPORT")
    if report:
        rows = [{"method": m, "path": p, "observedStatuses": sorted(EVIDENCE.get((p,m), [])),
                 "successExercised": any(200 <= s < 300 for s in EVIDENCE.get((p,m), []))}
                for p, ops in CONTRACT["paths"].items() for m in ops if m in METHODS]
        Path(report).write_text(json.dumps({"pytestExitStatus":exitstatus,"operations":rows},indent=2))


@pytest.fixture(autouse=True)
def _reset_login_rate_limit():
    # The login limiter is process-wide (ADR-0004); isolate tests from each other's failures.
    from app.rate_limit import login_limiter
    login_limiter.reset()
    yield
    login_limiter.reset()
