"""SQLite store of per-source daily counters, keyed by account digest (ADR 0002)."""

from __future__ import annotations

import sqlite3
import threading
import time
from collections import OrderedDict
from collections.abc import Callable, Iterable, Iterator
from contextlib import closing, contextmanager
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

from services.reading_signals.affinity import DailyCounts, compute_affinity
from services.reading_signals.maintenance import backup_database
from services.reading_signals.payload import COUNT_FIELDS, MAX_COUNT, SCHEMA_VERSION

RETENTION_DAYS = 180
BATCH_RETENTION_DAYS = 8  # clients keep unsent rows for 7 days; ids outlive that by one day
PRUNE_INTERVAL_SECONDS = 24 * 60 * 60
CACHE_TTL_SECONDS = 5.0
AFFINITY_CACHE_TTL_SECONDS = 300.0  # a safety net: every write for the account invalidates the entry sooner
MAX_CACHED_ACCOUNTS = 256
JOURNAL_SIZE_LIMIT_BYTES = 32 * 1024 * 1024  # the WAL file is truncated back to this size after a checkpoint

# Versioned schema (PRAGMA user_version). Entry N (1-based) upgrades a database from version N-1 to N and must be
# idempotent. Version 1 is the schema the first releases created without a version, so a database made by them
# (user_version 0) is adopted in place: every statement is IF NOT EXISTS and no data is touched. Append new
# entries; never edit an existing one. Releases that predate a version ignore `user_version`, so a rollback to
# them keeps working as long as an entry only adds objects.
_MIGRATIONS: tuple[tuple[str, ...], ...] = (
    (
        """CREATE TABLE IF NOT EXISTS signals (
            account_digest TEXT NOT NULL CHECK (length(account_digest) = 64),
            feed_id INTEGER NOT NULL CHECK (feed_id > 0),
            day TEXT NOT NULL,
            impressions INTEGER NOT NULL DEFAULT 0,
            opens INTEGER NOT NULL DEFAULT 0,
            read_to_end INTEGER NOT NULL DEFAULT 0,
            stars INTEGER NOT NULL DEFAULT 0,
            PRIMARY KEY (account_digest, feed_id, day)
        ) WITHOUT ROWID""",
        """CREATE TABLE IF NOT EXISTS processed_batches (
            account_digest TEXT NOT NULL CHECK (length(account_digest) = 64),
            batch_id TEXT NOT NULL,
            created_at TEXT NOT NULL,
            PRIMARY KEY (account_digest, batch_id)
        ) WITHOUT ROWID""",
        "CREATE INDEX IF NOT EXISTS processed_batches_created_at ON processed_batches (created_at)",
        """CREATE TABLE IF NOT EXISTS affinity_states (
            account_digest TEXT NOT NULL CHECK (length(account_digest) = 64),
            feed_id INTEGER NOT NULL CHECK (feed_id > 0),
            state TEXT NOT NULL,
            updated_at TEXT NOT NULL,
            PRIMARY KEY (account_digest, feed_id)
        ) WITHOUT ROWID""",
    ),
)
DB_VERSION = len(_MIGRATIONS)


class SchemaTooNewError(RuntimeError):
    """The database was upgraded by a newer release; this one must not touch it."""


class _BoundedCache:
    """LRU with a TTL and a hard size limit. Not thread-safe: callers hold the store's cache lock."""

    def __init__(self, max_entries: int, ttl: float) -> None:
        self._max = max_entries
        self._ttl = ttl
        self._items: OrderedDict[object, tuple[float, object]] = OrderedDict()

    def get(self, key: object, now: float):
        item = self._items.get(key)
        if item is None:
            return None
        if item[0] <= now:
            del self._items[key]
            return None
        self._items.move_to_end(key)
        return item[1]

    def put(self, key: object, value: object, now: float) -> None:
        self._items[key] = (now + self._ttl, value)
        self._items.move_to_end(key)
        while len(self._items) > self._max:
            self._items.popitem(last=False)

    def pop_account(self, account: str) -> None:
        for key in [k for k in self._items if k == account or (isinstance(k, tuple) and k[0] == account)]:
            del self._items[key]

    def clear(self) -> None:
        self._items.clear()

    def __len__(self) -> int:
        return len(self._items)


_CAP = f"MIN({MAX_COUNT} * 10, {{0}} + excluded.{{0}})"  # bounded counters per feed and day


class SignalStore:
    def __init__(
        self,
        path: str | Path,
        *,
        clock: Callable[[], datetime] = lambda: datetime.now(timezone.utc),
        monotonic: Callable[[], float] = time.monotonic,
        backup_dir: str | Path | None = None,
    ) -> None:
        self._path = str(path)
        self._clock = clock
        self._monotonic = monotonic
        self._backup_dir = Path(backup_dir) if backup_dir is not None else Path(self._path).parent / "backups"
        self._lock = threading.Lock()  # serialises writers only; WAL lets readers run concurrently
        self._cache_lock = threading.Lock()
        self._counts_cache = _BoundedCache(MAX_CACHED_ACCOUNTS, CACHE_TTL_SECONDS)
        self._affinity_cache = _BoundedCache(MAX_CACHED_ACCOUNTS, AFFINITY_CACHE_TTL_SECONDS)
        self._generation = 0  # bumped by every write, so a read that raced a write is not cached
        self._migrate()

    def _migrate(self) -> None:
        """Brings the database to DB_VERSION in one transaction; a snapshot is taken first when data is upgraded."""
        with closing(sqlite3.connect(self._path, timeout=10, isolation_level=None)) as conn:
            conn.execute("PRAGMA journal_mode=WAL")
            conn.execute(f"PRAGMA journal_size_limit={JOURNAL_SIZE_LIMIT_BYTES}")
            current = conn.execute("PRAGMA user_version").fetchone()[0]
            if current > DB_VERSION:
                raise SchemaTooNewError(f"database schema {current} is newer than this release ({DB_VERSION})")
            if current == DB_VERSION:
                return
            if conn.execute("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'signals'").fetchone():
                backup_database(
                    self._path, self._backup_dir, prefix=f"pre-migration-v{current}", keep=3, now=self._clock()
                )
            conn.execute("BEGIN IMMEDIATE")
            try:
                current = conn.execute("PRAGMA user_version").fetchone()[0]  # re-read under the write lock
                for statements in _MIGRATIONS[current:]:
                    for statement in statements:
                        conn.execute(statement)
                conn.execute(f"PRAGMA user_version = {DB_VERSION}")
                conn.execute("COMMIT")
            except BaseException:
                conn.execute("ROLLBACK")
                raise

    def schema_version(self) -> int:
        with closing(sqlite3.connect(self._path, timeout=2)) as conn:
            return conn.execute("PRAGMA user_version").fetchone()[0]

    def ping(self) -> None:
        """Raises when the database cannot answer a trivial query."""
        with closing(sqlite3.connect(self._path, timeout=2)) as conn:
            conn.execute("SELECT 1").fetchone()

    def checkpoint(self) -> None:
        """Folds the WAL into the database file and truncates it (skipped silently while a reader holds it)."""
        with closing(sqlite3.connect(self._path, timeout=10)) as conn:
            conn.execute("PRAGMA optimize")  # may write statistics, so it runs before the checkpoint
            conn.execute("PRAGMA wal_checkpoint(TRUNCATE)").fetchone()

    def _invalidate(self, account: str) -> None:
        with self._cache_lock:
            self._counts_cache.pop_account(account)
            self._affinity_cache.pop_account(account)
            self._generation += 1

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
            cached = self._counts_cache.get(account, now)
            if cached is not None:
                return list(cached)
            generation = self._generation
        with closing(sqlite3.connect(self._path, timeout=10)) as conn:  # read-only use: no writer lock
            result = conn.execute(
                "SELECT feed_id, day, impressions, opens, read_to_end, stars FROM signals "
                "WHERE account_digest = ? ORDER BY feed_id, day",
                (account,),
            ).fetchall()
        counts = [DailyCounts(r[0], date.fromisoformat(r[1]), r[2], r[3], r[4], r[5]) for r in result]
        with self._cache_lock:
            if self._generation == generation:
                self._counts_cache.put(account, counts, now)
        return list(counts)

    def affinity(self, account: str, today: date) -> dict:
        """Affinity of every source, cached until a write for the account (or a prune) changes its inputs.

        Computing it is the expensive part of a request (about 2 s for 500 sources over 180 days); the stored
        states it also persists are a fixed point of the computation, so a cached answer equals a fresh one.
        The result is shared between requests: callers must treat it as read-only.
        """
        key = (account, today)
        now = self._monotonic()
        with self._cache_lock:
            cached = self._affinity_cache.get(key, now)
            if cached is not None:
                return cached
            generation = self._generation
        previous = self.states(account)
        result = compute_affinity(self.counts(account), today=today, previous=previous)
        # Persist only what changed, so a steady state never takes the writer lock.
        self.save_states(account, {source["feed_id"]: source["state"] for source in result["sources"]}, previous)
        with self._cache_lock:
            if self._generation == generation:
                self._affinity_cache.put(key, result, now)
        return result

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

    def adopt(self, former_accounts: Iterable[str], account: str) -> int:
        """Moves everything stored under the digests the account had before into its current one.

        The digest includes the Miniflux address, so moving Miniflux to another address changes it. Counters of the
        same source and day are added; a state already stored for the current digest wins. Returns the rows moved.
        """
        former = sorted(set(former_accounts) - {account})
        tables = ("signals", "processed_batches", "affinity_states")
        marks = ",".join("?" * len(former))
        with closing(sqlite3.connect(self._path, timeout=10)) as conn:
            if not any(
                conn.execute(f"SELECT 1 FROM {table} WHERE account_digest IN ({marks}) LIMIT 1", former).fetchone()
                for table in tables
            ):
                return 0  # nothing to move: the writer lock is never taken
        fields = ", ".join(COUNT_FIELDS)
        updates = ", ".join(f"{field} = {_CAP.format(field)}" for field in COUNT_FIELDS)
        moved = 0
        with self._lock, self._connect() as conn:
            conn.execute("BEGIN IMMEDIATE")
            for digest in former:
                conn.execute(
                    f"INSERT INTO signals (account_digest, feed_id, day, {fields}) "
                    f"SELECT ?, feed_id, day, {fields} FROM signals WHERE account_digest = ? "
                    f"ON CONFLICT (account_digest, feed_id, day) DO UPDATE SET {updates}",
                    (account, digest),
                )
                conn.execute(
                    "INSERT OR IGNORE INTO processed_batches (account_digest, batch_id, created_at) "
                    "SELECT ?, batch_id, created_at FROM processed_batches WHERE account_digest = ?",
                    (account, digest),
                )
                conn.execute(
                    "INSERT OR IGNORE INTO affinity_states (account_digest, feed_id, state, updated_at) "
                    "SELECT ?, feed_id, state, updated_at FROM affinity_states WHERE account_digest = ?",
                    (account, digest),
                )
                for table in tables:
                    moved += conn.execute(f"DELETE FROM {table} WHERE account_digest = ?", (digest,)).rowcount
        for digest in (account, *former):
            self._invalidate(digest)
        return moved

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
                self._counts_cache.clear()
                self._affinity_cache.clear()
                self._generation += 1
        return deleted
