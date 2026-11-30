"""SQLite store of per-source daily counters, keyed by account digest (ADR 0002)."""

from __future__ import annotations

import sqlite3
import threading
import time
from collections.abc import Callable, Iterator
from contextlib import closing, contextmanager
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

from services.reading_signals.affinity import DailyCounts
from services.reading_signals.payload import COUNT_FIELDS, MAX_COUNT, SCHEMA_VERSION

RETENTION_DAYS = 180
BATCH_RETENTION_DAYS = 8  # clients keep unsent rows for 7 days; ids outlive that by one day
PRUNE_INTERVAL_SECONDS = 24 * 60 * 60
CACHE_TTL_SECONDS = 5.0
_SCHEMA = """
CREATE TABLE IF NOT EXISTS signals (
    account_digest TEXT NOT NULL CHECK (length(account_digest) = 64),
    feed_id INTEGER NOT NULL CHECK (feed_id > 0),
    day TEXT NOT NULL,
    impressions INTEGER NOT NULL DEFAULT 0,
    opens INTEGER NOT NULL DEFAULT 0,
    read_to_end INTEGER NOT NULL DEFAULT 0,
    stars INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (account_digest, feed_id, day)
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS processed_batches (
    account_digest TEXT NOT NULL CHECK (length(account_digest) = 64),
    batch_id TEXT NOT NULL,
    created_at TEXT NOT NULL,
    PRIMARY KEY (account_digest, batch_id)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS processed_batches_created_at ON processed_batches (created_at);
CREATE TABLE IF NOT EXISTS affinity_states (
    account_digest TEXT NOT NULL CHECK (length(account_digest) = 64),
    feed_id INTEGER NOT NULL CHECK (feed_id > 0),
    state TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    PRIMARY KEY (account_digest, feed_id)
) WITHOUT ROWID
"""
_CAP = f"MIN({MAX_COUNT} * 10, {{0}} + excluded.{{0}})"  # bounded counters per feed and day


class SignalStore:
    def __init__(
        self,
        path: str | Path,
        *,
        clock: Callable[[], datetime] = lambda: datetime.now(timezone.utc),
        monotonic: Callable[[], float] = time.monotonic,
    ) -> None:
        self._path = str(path)
        self._clock = clock
        self._monotonic = monotonic
        self._lock = threading.Lock()  # serialises writers only; WAL lets readers run concurrently
        self._cache_lock = threading.Lock()
        self._cache: dict[str, tuple[float, list[DailyCounts]]] = {}
        self._versions: dict[str, int] = {}  # bumped by every write, so a read that raced a write is not cached
        self._last_prune: float | None = None
        with self._connect() as conn:
            conn.execute("PRAGMA journal_mode=WAL")
            conn.executescript(_SCHEMA)

    def ping(self) -> None:
        """Raises when the database cannot answer a trivial query."""
        with closing(sqlite3.connect(self._path, timeout=2)) as conn:
            conn.execute("SELECT 1").fetchone()

    def _invalidate(self, account: str) -> None:
        with self._cache_lock:
            self._cache.pop(account, None)
            self._versions[account] = self._versions.get(account, 0) + 1

    @contextmanager
    def _connect(self) -> Iterator[sqlite3.Connection]:
        """One short transaction per call; the connection is always closed."""
        conn = sqlite3.connect(self._path, timeout=10)
        try:
            with conn:
                yield conn
        finally:
            conn.close()

    def add(self, account: str, rows: list[DailyCounts], batch_id: str | None = None) -> bool:
        """Adds the rows once. Returns False when `batch_id` was already processed (nothing is counted again)."""
        if batch_id is None and not rows:
            return True
        updates = ", ".join(f"{field} = {_CAP.format(field)}" for field in COUNT_FIELDS)
        sql = (
            f"INSERT INTO signals (account_digest, feed_id, day, {', '.join(COUNT_FIELDS)}) "
            f"VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT (account_digest, feed_id, day) DO UPDATE SET {updates}"
        )
        values = [
            (account, row.feed_id, row.day.isoformat(), row.impressions, row.opens, row.read_to_end, row.stars)
            for row in rows
        ]
        with self._lock, self._connect() as conn:
            if batch_id is not None:
                # Same transaction as the counters: either both are stored or neither.
                inserted = conn.execute(
                    "INSERT OR IGNORE INTO processed_batches (account_digest, batch_id, created_at) VALUES (?, ?, ?)",
                    (account, batch_id, self._clock().astimezone(timezone.utc).isoformat()),
                ).rowcount
                if not inserted:
                    return False
            conn.executemany(sql, values)
        self._invalidate(account)
        return True

    def counts(self, account: str) -> list[DailyCounts]:
        now = self._monotonic()
        with self._cache_lock:
            cached = self._cache.get(account)
            if cached and cached[0] > now:
                return list(cached[1])
            version = self._versions.get(account, 0)
        with closing(sqlite3.connect(self._path, timeout=10)) as conn:  # read-only use: no writer lock
            result = conn.execute(
                "SELECT feed_id, day, impressions, opens, read_to_end, stars FROM signals "
                "WHERE account_digest = ? ORDER BY feed_id, day",
                (account,),
            ).fetchall()
        counts = [DailyCounts(r[0], date.fromisoformat(r[1]), r[2], r[3], r[4], r[5]) for r in result]
        with self._cache_lock:
            if self._versions.get(account, 0) == version:
                self._cache[account] = (now + CACHE_TTL_SECONDS, counts)
        return list(counts)

    def states(self, account: str) -> dict[int, str]:
        """Last reported affinity state per feed (hysteresis input). Read-only: no writer lock."""
        with closing(sqlite3.connect(self._path, timeout=10)) as conn:
            rows = conn.execute("SELECT feed_id, state FROM affinity_states WHERE account_digest = ?", (account,)).fetchall()
        return {feed_id: state for feed_id, state in rows}

    def save_states(self, account: str, current: dict[int, str], previous: dict[int, str]) -> int:
        """Writes only the difference between `previous` and `current`; takes the writer lock only when there is one.

        Feeds that no longer appear in `current` lose their stored state. Returns the number of changed rows.
        """
        changed = {feed_id: state for feed_id, state in current.items() if previous.get(feed_id) != state}
        removed = sorted(set(previous) - set(current))
        if not changed and not removed:
            return 0
        now = self._clock().astimezone(timezone.utc).isoformat()
        with self._lock, self._connect() as conn:
            conn.executemany(
                "INSERT INTO affinity_states (account_digest, feed_id, state, updated_at) VALUES (?, ?, ?, ?) "
                "ON CONFLICT (account_digest, feed_id) DO UPDATE SET state = excluded.state, updated_at = excluded.updated_at",
                [(account, feed_id, state, now) for feed_id, state in changed.items()],
            )
            conn.executemany(
                "DELETE FROM affinity_states WHERE account_digest = ? AND feed_id = ?",
                [(account, feed_id) for feed_id in removed],
            )
        return len(changed) + len(removed)

    def export(self, account: str) -> dict:
        return {
            "schema": SCHEMA_VERSION,
            "rows": [
                {
                    "feed_id": row.feed_id,
                    "day": row.day.isoformat(),
                    "impressions": row.impressions,
                    "opens": row.opens,
                    "read_to_end": row.read_to_end,
                    "stars": row.stars,
                }
                for row in self.counts(account)
            ],
        }

    def reset(self, account: str) -> int:
        with self._lock, self._connect() as conn:
            deleted = conn.execute("DELETE FROM signals WHERE account_digest = ?", (account,)).rowcount
            conn.execute("DELETE FROM affinity_states WHERE account_digest = ?", (account,))
        self._invalidate(account)
        return deleted

    def purge_unsubscribed(self, account: str, subscribed_feed_ids: set[int]) -> int:
        with closing(sqlite3.connect(self._path, timeout=10)) as conn:
            existing = {r[0] for r in conn.execute("SELECT DISTINCT feed_id FROM signals WHERE account_digest = ?", (account,))}
            existing |= {r[0] for r in conn.execute("SELECT feed_id FROM affinity_states WHERE account_digest = ?", (account,))}
        orphaned = sorted(existing - set(subscribed_feed_ids))
        if not orphaned:
            return 0  # nothing to delete: the writer lock is never taken
        with self._lock, self._connect() as conn:
            for table in ("signals", "affinity_states"):
                conn.executemany(
                    f"DELETE FROM {table} WHERE account_digest = ? AND feed_id = ?",
                    [(account, feed_id) for feed_id in orphaned],
                )
        self._invalidate(account)
        return len(orphaned)

    def prune(self, today: date) -> int:
        """Deletes expired rows and batch ids older than BATCH_RETENTION_DAYS."""
        cutoff = (today - timedelta(days=RETENTION_DAYS)).isoformat()
        batch_cutoff = (self._clock().astimezone(timezone.utc) - timedelta(days=BATCH_RETENTION_DAYS)).isoformat()
        with self._lock, self._connect() as conn:
            deleted = conn.execute("DELETE FROM signals WHERE day < ?", (cutoff,)).rowcount
            conn.execute("DELETE FROM processed_batches WHERE created_at < ?", (batch_cutoff,))
        if deleted:
            with self._cache_lock:
                self._cache.clear()
                self._versions = {k: v + 1 for k, v in self._versions.items()}
        return deleted

    def prune_if_due(self, today: date) -> bool:
        """Runs `prune` at most once per 24 hours (per process, first call included)."""
        with self._cache_lock:
            now = self._monotonic()
            if self._last_prune is not None and now - self._last_prune < PRUNE_INTERVAL_SECONDS:
                return False
            self._last_prune = now
        self.prune(today)
        return True
