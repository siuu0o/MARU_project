import json
import logging
import os
from logging.handlers import RotatingFileHandler
from pathlib import Path


class SafeJsonFormatter(logging.Formatter):
    """Emit allow-listed operational fields only; never serialize messages or exceptions."""

    def format(self, record: logging.LogRecord) -> str:
        payload = {"timestamp": self.formatTime(record, "%Y-%m-%dT%H:%M:%S%z"),
                   "level": record.levelname, "service": getattr(record, "service", "api"),
                   "event": getattr(record, "event", "application_event")}
        for field in ("requestId", "runId", "exhibitionId", "errorCode", "statusCode", "sizeBytes", "count"):
            value = getattr(record, field, None)
            if value is not None:
                payload[field] = value
        return json.dumps(payload, separators=(",", ":"), ensure_ascii=False)


def configure_logging(service: str) -> None:
    root = logging.getLogger()
    root.handlers.clear()
    root.setLevel(logging.INFO)
    formatter = SafeJsonFormatter()
    stream = logging.StreamHandler()
    stream.setFormatter(formatter)
    root.addHandler(stream)
    log_dir = os.getenv("MARU_LOG_DIR")
    if log_dir:
        directory = Path(log_dir)
        directory.mkdir(parents=True, exist_ok=True)
        file_handler = RotatingFileHandler(directory / f"{service}.log", maxBytes=10 * 1024 * 1024,
                                           backupCount=5, encoding="utf-8")
        file_handler.setFormatter(formatter)
        root.addHandler(file_handler)
    logging.LoggerAdapter(logging.getLogger(service), {"service": service})
