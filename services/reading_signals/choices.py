"""Validation and the SQLite store of the reader's choices, synced across devices (ADR 0006).

The items are the reader's own (notes, muted words, pinned sources); they are stored because the owner turned the
feature on, and they never reach the logs. The server treats them as opaque: kinds are not listed here, so a new
kind in the app needs no deploy. The database is separate from the signals one on purpose: the counters of
ADR 0002 stay free of content, and an older image can still be rolled back to.
"""

from __future__ import annotations

import json
import os
import re
import secrets
import sqlite3
import threading
from collections.abc import Callable, Iterable, Iterator
from contextlib import closing, contextmanager
from dataclasses import dataclass
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

from services.reading_signals.maintenance import backup_database
from services.reading_signals.store import JOURNAL_SIZE_LIMIT_BYTES, SchemaTooNewError

SCHEMA_VERSION = 1
MAX_CHANGES = 200
MAX_ITEMS = 5_000  # live items per account; deletions do not count
MAX_ROWS = 20_000  # rows per account, deletions included
MAX_TOTAL_VALUE_BYTES = 8 * 1024 * 1024
MAX_VALUE_BYTES = 64 * 1024
MAX_PAGE_ITEMS = 200
MAX_PAGE_VALUE_BYTES = 512 * 1024
PURGE_RETENTION_DAYS = 400  # deletions are remembered this long, then forgotten (purged_rev)
MAX_EPOCH_CHARS = 64
MAX_KEY_CHARS = 300
_KIND = re.compile(r"^[a-z-]{1,32}$")
_HALF_CHARACTER = re.compile(r"[\ud800-\udfff]")
_CHANGE_FIELDS = frozenset(("kind", "key", "base", "at", "value"))

# Versioned schema (PRAGMA user_version), same convention as the signals store: entry N upgrades a database
# from version N-1 to N, must be idempotent, and a newer database is refused instead of touched.
_MIGRATIONS: tuple[tuple[str, ...], ...] = (
    (
        """CREATE TABLE IF NOT EXISTS choices_accounts (
            account_digest TEXT NOT NULL CHECK (length(account_digest) = 64) PRIMARY KEY,
            epoch TEXT NOT NULL,
            cause TEXT NOT NULL CHECK (cause IN ('new', 'erased', 'restored')),
            rev INTEGER NOT NULL DEFAULT 0,
            purged_rev INTEGER NOT NULL DEFAULT 0
        ) WITHOUT ROWID""",
        """CREATE TABLE IF NOT EXISTS choices (
            account_digest TEXT NOT NULL CHECK (length(account_digest) = 64),
            kind TEXT NOT NULL,
            key TEXT NOT NULL,
            rev INTEGER NOT NULL,
            at INTEGER NOT NULL,
            day TEXT NOT NULL,
            value TEXT,
            PRIMARY KEY (account_digest, kind, key)
        ) WITHOUT ROWID""",
        "CREATE INDEX IF NOT EXISTS choices_rev ON choices (account_digest, rev)",
        # The restored-copy mark of ADR 0006 "Operations": one row, mirrored in the .mark file beside the file.
        """CREATE TABLE IF NOT EXISTS choices_mark (
            id INTEGER PRIMARY KEY CHECK (id = 1),
            mark TEXT NOT NULL
        )""",
    ),
)
DB_VERSION = len(_MIGRATIONS)


class ChoicesEnvelopeError(ValueError):
    """The request envelope is wrong (400 invalid_choices); the message never echoes client content."""


class ChoicesError(RuntimeError):
    """The account cannot sync now (409). `reason` is "erased" or "resync" and carries no client content."""

    def __init__(self, reason: str) -> None:
        super().__init__(reason)
        self.reason = reason
        self.erased = reason == "erased"
        self.resync = reason == "resync"


@dataclass(frozen=True)
class SyncRequest:
    epoch: str | None
    since: int
    changes: list


@dataclass(frozen=True)
class Change:
    kind: str
    key: str
    base: int
    at: int
    value: object  # None is a deletion


class _Refused(Exception):
    """One change is not a storable item; it is reported in `refused`, never in logs."""


def _compact_json(value: object) -> str:
    """The value as stored. A browser cuts text by UTF-16 units, so the words around a highlight can begin or end
    with half an emoji: it has no UTF-8 form and is kept as its JSON escape."""
    text = json.dumps(value, separators=(",", ":"), ensure_ascii=False)
    return _HALF_CHARACTER.sub(lambda half: f"\\u{ord(half[0]):04x}", text)


def parse_sync_request(payload: object) -> SyncRequest:
    """Structural validation of POST /v1/choices/sync: anything wrong here is a 400, not a refusal."""
    if not isinstance(payload, dict) or set(payload) != {"schema", "epoch", "since", "changes"}:
        raise ChoicesEnvelopeError("invalid envelope")
    schema = payload["schema"]
    if isinstance(schema, bool) or schema != SCHEMA_VERSION:
        raise ChoicesEnvelopeError("unsupported schema")
    epoch = payload["epoch"]
    if epoch is not None and (not isinstance(epoch, str) or not 1 <= len(epoch) <= MAX_EPOCH_CHARS):
        raise ChoicesEnvelopeError("invalid epoch")
    since = payload["since"]
    if isinstance(since, bool) or not isinstance(since, int) or since < 0:
        raise ChoicesEnvelopeError("invalid since")
    changes = payload["changes"]
    if not isinstance(changes, list) or len(changes) > MAX_CHANGES:
        raise ChoicesEnvelopeError("invalid changes")
    seen: set[tuple[str, str]] = set()
    for item in changes:
        if not isinstance(item, dict) or set(item) != _CHANGE_FIELDS:
            raise ChoicesEnvelopeError("invalid change")
        kind, key = item["kind"], item["key"]
        if isinstance(kind, str) and isinstance(key, str):
            pair = (kind, key)
            if pair in seen:
                raise ChoicesEnvelopeError("duplicate item")  # each item once per request
            seen.add(pair)
    return SyncRequest(epoch, since, changes)


def _validate_change(item: dict) -> Change:
    """One change must be a storable item; otherwise it is refused with reason "invalid"."""
    kind = item["kind"]
    if not isinstance(kind, str) or not _KIND.fullmatch(kind):
        raise _Refused("invalid")
    key = item["key"]
    if not isinstance(key, str) or not 1 <= len(key) <= MAX_KEY_CHARS or _HALF_CHARACTER.search(key):
        raise _Refused("invalid")
    base = item["base"]
    if isinstance(base, bool) or not isinstance(base, int) or base < 0:
        raise _Refused("invalid")
    at = item["at"]
    if isinstance(at, bool) or not isinstance(at, int) or at < 0:
        raise _Refused("invalid")
    value = item["value"]
    try:
        size = 0 if value is None else len(_compact_json(value).encode("utf-8"))
    except RecursionError:
        raise _Refused("invalid") from None
    if size > MAX_VALUE_BYTES:
        raise _Refused("invalid")
    return Change(kind, key, base, at, value)


def _refused_entry(item: dict) -> dict:
    # A bounded echo of kind and key so the device can find the change; the value is never echoed.
    kind = item["kind"]
    key = item["key"]
    return {
        "kind": kind if isinstance(kind, str) and len(kind) <= 32 else None,
        "key": key if isinstance(key, str) and len(key) <= MAX_KEY_CHARS else None,
        "reason": "invalid",
    }


def _usage_after(usage: tuple[int, int, int], stored: tuple | None, text: str | None) -> tuple[int, int, int]:
    """What the account would use with this change in place."""
    items, rows, total = usage
    old = stored[2] if stored else None
    return (
        items + (text is not None) - (old is not None),
        rows + (stored is None),
        total + len((text or "").encode("utf-8")) - len((old or "").encode("utf-8")),
    )


def _fits(usage: tuple[int, int, int]) -> bool:
    items, rows, total = usage
    return items <= MAX_ITEMS and rows <= MAX_ROWS and total <= MAX_TOTAL_VALUE_BYTES


class ChoicesStore:
    """The second database of the sidecar: opaque, revisioned items per account (ADR 0006).

    One writer lock and one BEGIN IMMEDIATE transaction per sync, so an account's revisions are gapless per
    stored change and never reused. `secure_delete` is on for every writing connection, so erased values do not
    linger in freed pages. The database and the `.mark` file beside it hold the same random mark; when they
    differ at start, a backup was put back and every account joins again.
    """

    def __init__(
        self,
        path: str | Path,
        *,
        clock: Callable[[], datetime] = lambda: datetime.now(timezone.utc),
        backup_dir: str | Path | None = None,
        page_size: int = MAX_PAGE_ITEMS,
        page_value_bytes: int = MAX_PAGE_VALUE_BYTES,
    ) -> None:
        if not 1 <= page_size <= MAX_PAGE_ITEMS:
            raise ValueError("page_size must be between 1 and MAX_PAGE_ITEMS")
        if page_value_bytes < 1:
            raise ValueError("page_value_bytes must be positive")
        self._path = str(path)
        self._clock = clock
        self._backup_dir = Path(backup_dir) if backup_dir is not None else Path(self._path).parent / "backups"
        self._mark_path = Path(self._path).with_suffix(".mark")
        self._page_size = page_size
        self._page_value_bytes = page_value_bytes
        self._lock = threading.Lock()  # serialises writers; WAL lets readers run concurrently
        self._migrate()
        self._open_mark()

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
            if conn.execute("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'choices'").fetchone():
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

    def _read_mark_file(self) -> str | None:
        try:
            return self._mark_path.read_text(encoding="utf-8").strip() or None
        except OSError:
            return None

    def _write_mark_file(self, mark: str) -> None:
        # Temporary name plus rename, so a crash never leaves a half-written mark under the real name.
        partial = self._mark_path.with_name(self._mark_path.name + ".partial")
        partial.write_text(mark, encoding="utf-8")
        os.chmod(partial, 0o600)
        os.replace(partial, self._mark_path)

    def _draw_mark(self, conn: sqlite3.Connection) -> str:
        mark = secrets.token_hex(16)
        conn.execute(
            "INSERT INTO choices_mark (id, mark) VALUES (1, ?) ON CONFLICT (id) DO UPDATE SET mark = excluded.mark",
            (mark,),
        )
        return mark

    def _open_mark(self) -> None:
        """At start: marks that differ (or a missing file) mean a backup was put back, so every account gets a
        new epoch with cause `restored` — items and revisions stay. Then a new mark is drawn into both."""
        with self._lock, self._connect() as conn:
            conn.execute("BEGIN IMMEDIATE")
            accounts = conn.execute("SELECT account_digest FROM choices_accounts").fetchall()
            if accounts:
                row = conn.execute("SELECT mark FROM choices_mark WHERE id = 1").fetchone()
                file_mark = self._read_mark_file()
                if row is None or file_mark is None or row[0] != file_mark:
                    for (account,) in accounts:
                        conn.execute(
                            "UPDATE choices_accounts SET epoch = ?, cause = 'restored' WHERE account_digest = ?",
                            (secrets.token_hex(16), account),
                        )
            mark = self._draw_mark(conn)
        self._write_mark_file(mark)

    def renew_mark(self) -> None:
        """Draws a new mark into the database and the file. Run right after each backup, so no backup holds
        the mark the live database has."""
        with self._lock, self._connect() as conn:
            conn.execute("BEGIN IMMEDIATE")
            mark = self._draw_mark(conn)
        self._write_mark_file(mark)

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

    @contextmanager
    def _connect(self) -> Iterator[sqlite3.Connection]:
        """One short transaction per call; every writing connection turns secure_delete on and keeps the
        files private."""
        conn = sqlite3.connect(self._path, timeout=10)
        try:
            conn.execute("PRAGMA secure_delete=ON")
            with conn:
                yield conn
        finally:
            conn.close()
            for suffix in ("", "-wal", "-shm"):
                try:
                    os.chmod(self._path + suffix, 0o600)
                except FileNotFoundError:
                    pass

    def sync(self, account: str, epoch: str | None, since: int, changes: list, now_ms: int) -> dict:
        """One sync in a single transaction: find the account, the epoch rules, the changes, then the page."""
        with self._lock, self._connect() as conn:
            conn.execute("BEGIN IMMEDIATE")
            row = conn.execute(
                "SELECT epoch, cause, rev, purged_rev FROM choices_accounts WHERE account_digest = ?", (account,)
            ).fetchone()
            if row is None:
                if epoch is not None:
                    raise ChoicesError("resync")  # the volume was lost; nothing is created
                current_epoch = secrets.token_hex(16)
                conn.execute(
                    "INSERT INTO choices_accounts (account_digest, epoch, cause, rev, purged_rev) "
                    "VALUES (?, ?, 'new', 0, 0)",
                    (account, current_epoch),
                )
                rev, purged_rev = 0, 0
            else:
                current_epoch, cause, rev, purged_rev = row
                if epoch is None:
                    if since != 0:
                        raise ChoicesEnvelopeError("joining needs since 0")
                elif epoch != current_epoch:
                    # Nothing of the request is stored on a 409.
                    raise ChoicesError("erased" if cause == "erased" else "resync")
                elif since > rev:
                    # The server went back in time: a new epoch makes every device join again.
                    current_epoch = secrets.token_hex(16)
                    conn.execute(
                        "UPDATE choices_accounts SET epoch = ?, cause = 'restored' WHERE account_digest = ?",
                        (current_epoch, account),
                    )
                    conn.execute("COMMIT")
                    raise ChoicesError("resync")
                elif 0 < since < purged_rev:
                    raise ChoicesError("resync")  # the epoch stays; forgotten deletions are gone
            conflicts: list[dict] = []
            refused: list[dict] = []
            usage = self._usage(conn, account) if changes else (0, 0, 0)  # read once: it grows with the account
            for item in changes:
                if not isinstance(item, dict) or set(item) != _CHANGE_FIELDS:
                    raise ChoicesEnvelopeError("invalid change")
                try:
                    item_change = _validate_change(item)
                except _Refused:
                    refused.append(_refused_entry(item))
                    continue
                stored = conn.execute(
                    "SELECT rev, at, value FROM choices WHERE account_digest = ? AND kind = ? AND key = ?",
                    (account, item_change.kind, item_change.key),
                ).fetchone()
                current_rev = stored[0] if stored else 0
                if item_change.base != current_rev:
                    conflicts.append({
                        "kind": item_change.kind,
                        "key": item_change.key,
                        "rev": current_rev,
                        "at": stored[1] if stored else 0,
                        "value": json.loads(stored[2]) if stored and stored[2] is not None else None,
                    })
                    continue
                text = None if item_change.value is None else _compact_json(item_change.value)
                if text is None and stored is None:
                    continue  # a deletion of an item the account never had stores nothing
                next_usage = _usage_after(usage, stored, text)
                if text is not None and not _fits(next_usage):
                    refused.append({"kind": item_change.kind, "key": item_change.key, "reason": "full"})
                    continue
                usage = next_usage
                rev += 1
                conn.execute("UPDATE choices_accounts SET rev = ? WHERE account_digest = ?", (rev, account))
                conn.execute(
                    """INSERT INTO choices (account_digest, kind, key, rev, at, day, value) VALUES (?, ?, ?, ?, ?, ?, ?)
                       ON CONFLICT (account_digest, kind, key) DO UPDATE SET rev = excluded.rev, at = excluded.at,
                       day = excluded.day, value = excluded.value""",
                    (
                        account,
                        item_change.kind,
                        item_change.key,
                        rev,
                        min(item_change.at, now_ms),  # a device clock ahead of the server is stored as the server's
                        datetime.fromtimestamp(now_ms / 1000, timezone.utc).date().isoformat(),
                        text,
                    ),
                )
            items, more, cursor = self._page(conn, account, since, rev)
        return {
            "schema": SCHEMA_VERSION,
            "epoch": current_epoch,
            "cursor": cursor,
            "more": more,
            "items": items,
            "conflicts": conflicts,
            "refused": refused,
        }

    def _usage(self, conn: sqlite3.Connection, account: str) -> tuple[int, int, int]:
        """Live items, rows (deletions included) and bytes of values of the account."""
        return conn.execute(
            "SELECT COUNT(*) FILTER (WHERE value IS NOT NULL), COUNT(*), COALESCE(SUM(LENGTH(CAST(value AS BLOB))), 0) "
            "FROM choices WHERE account_digest = ?",
            (account,),
        ).fetchone()

    def _page(self, conn: sqlite3.Connection, account: str, since: int, rev: int) -> tuple[list, bool, int]:
        """Items with rev above `since`, oldest first, bounded by count and by value bytes, at least one when
        there is one. `cursor` is the last item's rev when there is more, else the account's rev."""
        rows = conn.execute(
            "SELECT kind, key, rev, at, value FROM choices WHERE account_digest = ? AND rev > ? ORDER BY rev",
            (account, since),
        ).fetchall()
        items: list[dict] = []
        total = 0
        more = False
        for kind, key, item_rev, at, value in rows:
            size = len(value.encode("utf-8")) if value is not None else 0
            if items and (len(items) >= self._page_size or total + size > self._page_value_bytes):
                more = True
                break
            items.append({
                "kind": kind,
                "key": key,
                "rev": item_rev,
                "at": at,
                "value": json.loads(value) if value is not None else None,
            })
            total += size
        cursor = items[-1]["rev"] if more else rev
        return items, more, cursor

    def reset(self, account: str) -> int:
        """Deletes every item of the account; the next epoch is marked erased, so the other devices stop."""
        with self._lock, self._connect() as conn:
            conn.execute("BEGIN IMMEDIATE")
            deleted = conn.execute("DELETE FROM choices WHERE account_digest = ?", (account,)).rowcount
            if conn.execute("SELECT 1 FROM choices_accounts WHERE account_digest = ?", (account,)).fetchone():
                conn.execute(
                    "UPDATE choices_accounts SET epoch = ?, cause = 'erased' WHERE account_digest = ?",
                    (secrets.token_hex(16), account),
                )
        return deleted

    def adopt(self, former_accounts: Iterable[str], account: str) -> int:
        """Moves the choices of a former Miniflux address, but only when the current account has none yet:
        rows, epoch and revisions as they are."""
        former = sorted(set(former_accounts) - {account})
        with closing(sqlite3.connect(self._path, timeout=10)) as conn:
            if conn.execute("SELECT 1 FROM choices_accounts WHERE account_digest = ?", (account,)).fetchone():
                return 0
            sources = [
                digest for digest in former
                if conn.execute("SELECT 1 FROM choices_accounts WHERE account_digest = ?", (digest,)).fetchone()
            ]
            if not sources:
                return 0  # nothing to move: the writer lock is never taken
        with self._lock, self._connect() as conn:
            conn.execute("BEGIN IMMEDIATE")
            if conn.execute("SELECT 1 FROM choices_accounts WHERE account_digest = ?", (account,)).fetchone():
                return 0  # another writer moved them first
            # Several former addresses: keep the one with the newest revisions.
            source = max(
                sources,
                key=lambda digest: conn.execute(
                    "SELECT rev FROM choices_accounts WHERE account_digest = ?", (digest,)
                ).fetchone()[0],
            )
            conn.execute(
                "INSERT INTO choices_accounts (account_digest, epoch, cause, rev, purged_rev) "
                "SELECT ?, epoch, cause, rev, purged_rev FROM choices_accounts WHERE account_digest = ?",
                (account, source),
            )
            moved = conn.execute(
                "INSERT INTO choices (account_digest, kind, key, rev, at, day, value) "
                "SELECT ?, kind, key, rev, at, day, value FROM choices WHERE account_digest = ?",
                (account, source),
            ).rowcount
            for digest in former:
                conn.execute("DELETE FROM choices WHERE account_digest = ?", (digest,))
                conn.execute("DELETE FROM choices_accounts WHERE account_digest = ?", (digest,))
        return moved

    def prune(self, today: date) -> int:
        """Forgets deletions older than PURGE_RETENTION_DAYS, raising purged_rev to the newest one forgotten
        (never lowering it), so a device that last spoke before it gets a resync."""
        cutoff = (today - timedelta(days=PURGE_RETENTION_DAYS)).isoformat()
        with self._lock, self._connect() as conn:
            conn.execute("BEGIN IMMEDIATE")
            forgotten = conn.execute(
                "SELECT account_digest, MAX(rev) FROM choices WHERE value IS NULL AND day < ? GROUP BY account_digest",
                (cutoff,),
            ).fetchall()
            for account, newest in forgotten:
                conn.execute(
                    "UPDATE choices_accounts SET purged_rev = MAX(purged_rev, ?) WHERE account_digest = ?",
                    (newest, account),
                )
            deleted = conn.execute("DELETE FROM choices WHERE value IS NULL AND day < ?", (cutoff,)).rowcount
        return deleted
