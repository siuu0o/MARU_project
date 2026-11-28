"""CloudWatch verifier reports success only for recent events and surfaces permission errors."""
import sys
from pathlib import Path

import boto3
from botocore.stub import Stubber

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "tools"))
import verify_cloudwatch  # noqa: E402

NOW = 1_800_000_000_000


def client_with(responses):
    client = boto3.client("logs", region_name="us-east-1", aws_access_key_id="test", aws_secret_access_key="test")
    stub = Stubber(client)
    for kind, value in responses:
        if kind == "ok":
            stub.add_response("describe_log_streams", {"logStreams": value})
        else:
            stub.add_client_error("describe_log_streams", service_error_code=value, http_status_code=400)
    stub.activate()
    return client


def test_groups_come_from_the_repository_agent_config():
    assert verify_cloudwatch.log_groups() == ["/maru/api", "/maru/worker"]


def test_recent_streams_verify_and_stale_or_missing_do_not():
    fresh = [{"logStreamName": "i-1", "lastEventTimestamp": NOW - 60_000}]
    stale = [{"logStreamName": "i-1", "lastEventTimestamp": NOW - 3_600_000}]
    ok = verify_cloudwatch.check(client_with([("ok", fresh), ("ok", fresh)]), ["/a", "/b"], "i-1", 15, NOW)
    assert ok["verified"] and ok["groups"]["/a"]["lastEventAgeMin"] == 1.0
    bad = verify_cloudwatch.check(client_with([("ok", stale), ("ok", [])]), ["/a", "/b"], "i-1", 15, NOW)
    assert not bad["verified"] and bad["groups"]["/b"]["streamExists"] is False


def test_access_denied_is_reported_not_treated_as_success():
    report = verify_cloudwatch.check(client_with([("err", "AccessDeniedException")]), ["/a"], "i-1", 15, NOW)
    assert report == {"stream": "i-1", "verified": False,
                      "groups": {"/a": {"error": "AccessDeniedException", "recent": False}}}
