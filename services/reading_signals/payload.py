"""Strict validation of client signal batches: per-source daily counters only (ADR 0002)."""

from __future__ import annotations

import re
from dataclasses import dataclass
from datetime import date, timedelta

from services.reading_signals.affinity import DailyCounts

SCHEMA_VERSION = 1
MAX_ROWS = 200
MAX_COUNT = 100_000
MAX_FEED_ID = 9_223_372_036_854_775_807
MAX_PAST_DAYS = 7  # clients keep unsent increments for at most 7 days
MAX_FUTURE_DAYS = 1  # client time zones may be ahead of UTC
COUNT_FIELDS = ("impressions", "opens", "read_to_end", "stars")
_ROW_FIELDS = frozenset(("feed_id", "day", *COUNT_FIELDS))
_DAY = re.compile(r"^\d{4}-\d{2}-\d{2}$")
_BATCH_ID = re.compile(r"^[A-Za-z0-9_-]{8,64}$")


class PayloadError(ValueError):
    """The batch is not a valid aggregate payload; never echoes client content.

    For a skipped row the message is a fixed reason code (`invalid_row`, `invalid_feed_id`, `invalid_count`,
    `invalid_day`, `day_out_of_range`) that the server reports back as a count.
    """


def _positive_int(value: object, maximum: int) -> int:
    if isinstance(value, bool) or not isinstance(value, int) or not 1 <= value <= maximum:
        raise PayloadError("invalid_feed_id")
    return value


def _count(value: object) -> int:
    if isinstance(value, bool) or not isinstance(value, int) or not 0 <= value <= MAX_COUNT:
        raise PayloadError("invalid_count")
    return value


def _day(value: object, today: date) -> date:
    if not isinstance(value, str) or not _DAY.fullmatch(value):
        raise PayloadError("invalid_day")
    try:
        parsed = date.fromisoformat(value)
    except ValueError:
        raise PayloadError("invalid_day") from None
    if not today - timedelta(days=MAX_PAST_DAYS) <= parsed <= today + timedelta(days=MAX_FUTURE_DAYS):
        raise PayloadError("day_out_of_range")
    return parsed


def _parse_row(row: object, today: date) -> DailyCounts:
    if not isinstance(row, dict) or set(row) != _ROW_FIELDS:
        raise PayloadError("invalid_row")
    return DailyCounts(
        feed_id=_positive_int(row["feed_id"], MAX_FEED_ID),
        day=_day(row["day"], today),
        **{field: _count(row[field]) for field in COUNT_FIELDS},
    )


@dataclass(frozen=True)
class ParsedBatch:
    batch_id: str | None
    rows: list[DailyCounts]
    rejected: int
    rejected_reasons: dict[str, int]


def _envelope(payload: object) -> tuple[str | None, list]:
    if not isinstance(payload, dict) or not {"schema", "rows"} <= set(payload) <= {"schema", "rows", "batch_id"}:
        raise PayloadError("invalid payload")
    if payload["schema"] != SCHEMA_VERSION or isinstance(payload["schema"], bool):
        raise PayloadError("unsupported schema")
    rows = payload["rows"]
    if not isinstance(rows, list) or len(rows) > MAX_ROWS:
        raise PayloadError("invalid rows")
    batch_id = payload.get("batch_id")
    if "batch_id" in payload and (not isinstance(batch_id, str) or not _BATCH_ID.fullmatch(batch_id)):
        raise PayloadError("invalid batch_id")
    return batch_id, rows


def parse_signals_batch(payload: object, *, today: date) -> ParsedBatch:
    """Tolerant parse: a malformed envelope raises; a bad row (e.g. day outside the window) is skipped and counted."""
    batch_id, raw_rows = _envelope(payload)
    parsed = []
    reasons: dict[str, int] = {}
    for row in raw_rows:
        try:
            parsed.append(_parse_row(row, today))
        except PayloadError as exc:
            reasons[str(exc)] = reasons.get(str(exc), 0) + 1
    return ParsedBatch(batch_id, parsed, len(raw_rows) - len(parsed), dict(sorted(reasons.items())))


def parse_signals_payload(payload: object, *, today: date) -> list[DailyCounts]:
    """Strict parse: any invalid row rejects the whole payload."""
    _, raw_rows = _envelope(payload)
    return [_parse_row(row, today) for row in raw_rows]
