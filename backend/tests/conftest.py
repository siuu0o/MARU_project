"""Check real responses from every HTTP scenario, independently of generated docs."""
import re
import pytest
from fastapi.testclient import TestClient
from contract_support import CONTRACT, METHODS, validate_response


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
                break
        return response
    monkeypatch.setattr(TestClient, 'request', request)
