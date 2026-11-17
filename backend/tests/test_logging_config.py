import json
import logging

from app.logging_config import SafeJsonFormatter


def test_cloudwatch_formatter_uses_allowlisted_fields_only():
    record = logging.LogRecord("test", logging.ERROR, __file__, 10,
                               "token=must-not-appear", (), None)
    record.service = "worker"
    record.event = "simulation_failed"
    record.runId = "run-123"
    record.errorCode = "SIMULATION_FAILED"
    record.visitToken = "secret-token"
    output = SafeJsonFormatter().format(record)
    payload = json.loads(output)
    assert payload["service"] == "worker"
    assert payload["runId"] == "run-123"
    assert payload["errorCode"] == "SIMULATION_FAILED"
    assert "token" not in output.lower()
    assert "must-not-appear" not in output
    assert "secret-token" not in output
