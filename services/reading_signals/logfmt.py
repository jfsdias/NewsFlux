"""One-line JSON log formatter that keeps `extra` fields (the stdlib "%(message)s" format drops them).

Never logs secrets or personal data: fields whose name suggests a credential or an identity are dropped, and
every value is bounded. Callers still decide what to pass; this is the second line of defence.
"""

from __future__ import annotations

import json
import logging
import re

_STANDARD = frozenset(logging.LogRecord("", 0, "", 0, "", (), None).__dict__) | {"message", "asctime", "taskName"}
_SENSITIVE = re.compile(r"token|key|secret|passw|authoriz|cookie|credential|email|digest|account|user", re.IGNORECASE)
_MAX_VALUE_CHARS = 200
_MAX_TRACEBACK_CHARS = 4000


def _bounded(value: object) -> object:
    if value is None or isinstance(value, (bool, int, float)):
        return value
    text = value if isinstance(value, str) else str(value)
    return text if len(text) <= _MAX_VALUE_CHARS else text[:_MAX_VALUE_CHARS] + "..."


class JsonFormatter(logging.Formatter):
    def format(self, record: logging.LogRecord) -> str:
        entry: dict[str, object] = {
            "ts": self.formatTime(record, "%Y-%m-%dT%H:%M:%S%z"),
            "level": record.levelname,
            "logger": record.name,
            "message": record.getMessage(),
        }
        for name, value in record.__dict__.items():
            if name not in _STANDARD and not name.startswith("_") and not _SENSITIVE.search(name):
                entry[name] = _bounded(value)
        if record.exc_info:
            entry["exception"] = self.formatException(record.exc_info)[:_MAX_TRACEBACK_CHARS]
        return json.dumps(entry, separators=(",", ":"), ensure_ascii=True)
