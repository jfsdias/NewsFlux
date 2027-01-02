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

from services.reading_signals.maintenance import CHOICES_PREFIX, backup_database
from services.reading_signals.store import JOURNAL_SIZE_LIMIT_BYTES, SchemaTooNewError

SCHEMA_VERSION = 1
MAX_CHANGES = 200
MAX_ITEMS = 5_000  # live items per account; deletions do not count
MAX_ROWS = 20_000  # rows per account, deletions included
MAX_TOTAL_VALUE_BYTES = 8 * 1024 * 1024
MAX_VALUE_BYTES = 64 * 1024
MAX_PAGE_ITEMS = 200
MAX_PAGE_BYTES = 512 * 1024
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
            purged_rev INTEGER NOT NULL DEFAULT 0,
            is_copy INTEGER NOT NULL DEFAULT 0  -- 1 only in a backup, see mark_copy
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
    joined: bool
    changes: list
    read_only: bool = False  # a reader that only asks: never creates the account nor changes a row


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
    base_fields = {"schema", "epoch", "since", "joined", "changes"}
    if not isinstance(payload, dict) or not base_fields <= set(payload) <= base_fields | {"read_only"}:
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
    joined = payload["joined"]
    if not isinstance(joined, bool) or (epoch is None and (joined or since)):
        raise ChoicesEnvelopeError("the first request starts at 0")
    changes = payload["changes"]
    if not isinstance(changes, list) or len(changes) > MAX_CHANGES:
        raise ChoicesEnvelopeError("invalid changes")
    read_only = payload.get("read_only", False)
    if not isinstance(read_only, bool):
        raise ChoicesEnvelopeError("invalid read_only")
    if read_only and changes:
        raise ChoicesEnvelopeError("read_only accepts no changes")  # a read-only ask never writes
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
    return SyncRequest(epoch, since, joined, changes, read_only)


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


def mark_copy(conn: sqlite3.Connection) -> None:
    """Run on every backup before it gets its name: whoever puts it back opens a database that says it is a copy."""
    conn.execute("UPDATE choices_accounts SET is_copy = 1")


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
    linger in freed pages. A backup says of itself that it is one; when one was put back, every account joins again.
    """

    def __init__(
        self,
        path: str | Path,
        *,
        clock: Callable[[], datetime] = lambda: datetime.now(timezone.utc),
        backup_dir: str | Path | None = None,
        page_size: int = MAX_PAGE_ITEMS,
        page_bytes: int = MAX_PAGE_BYTES,
    ) -> None:
        if not 1 <= page_size <= MAX_PAGE_ITEMS:
            raise ValueError("page_size must be between 1 and MAX_PAGE_ITEMS")
        if page_bytes < 1:
            raise ValueError("page_bytes must be positive")
        self._path = str(path)
        self._clock = clock
        self._backup_dir = Path(backup_dir) if backup_dir is not None else Path(self._path).parent / "backups"
        self._page_size = page_size
        self._page_bytes = page_bytes
        self._lock = threading.Lock()  # serialises writers; WAL lets readers run concurrently
        self._migrate()
        self._open_copy()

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
                    self._path, self._backup_dir, prefix=f"pre-migration-choices-v{current}", keep=3,
                    now=self._clock(), prepare=mark_copy,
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

    def _open_copy(self) -> None:
        """A backup was put back: what the devices agreed on later is gone, so each account gets a new epoch and
        every device joins again. Items and revisions stay. An erased account stays erased, or a device that was
        away since before would bring everything back."""
        with self._lock, self._connect() as conn:
            conn.execute("BEGIN IMMEDIATE")
            for (account,) in conn.execute("SELECT account_digest FROM choices_accounts WHERE is_copy = 1").fetchall():
                conn.execute(
                    "UPDATE choices_accounts SET epoch = ?, is_copy = 0, "
                    "cause = CASE cause WHEN 'erased' THEN 'erased' ELSE 'restored' END WHERE account_digest = ?",
                    (secrets.token_hex(16), account),
                )

    def schema_version(self) -> int:
        with closing(sqlite3.connect(self._path, timeout=2)) as conn:
            return conn.execute("PRAGMA user_version").fetchone()[0]

    def ping(self) -> None:
        """Raises when the database cannot answer about the choices: a missing file would open as an empty one."""
        with closing(sqlite3.connect(self._path, timeout=2)) as conn:
            conn.execute("SELECT 1 FROM choices_accounts LIMIT 1").fetchone()

    def backup(self, directory: str | Path, *, keep: int, now: datetime | None = None) -> Path:
        return backup_database(self._path, directory, prefix=CHOICES_PREFIX, keep=keep, now=now, prepare=mark_copy)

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

    @contextmanager
    def _connect_read(self) -> Iterator[sqlite3.Connection]:
        """A read transaction: query_only forbids any write on the connection, so a read-only sync
        can never insert or update a row."""
        conn = sqlite3.connect(self._path, timeout=10)
        try:
            conn.execute("PRAGMA query_only=ON")
            conn.execute("BEGIN")
            yield conn
            conn.execute("COMMIT")
        finally:
            conn.close()

    def sync(
        self,
        account: str,
        epoch: str | None,
        since: int,
        changes: list,
        now_ms: int,
        *,
        joined: bool = True,
        read_only: bool = False,
    ) -> dict:
        """One sync in a single transaction: find the account, the epoch rules, the changes, then the page.
        With read_only the same answers come from a read transaction: no account is created and no
        row is inserted or updated (the "restored" epoch rotation does not happen either)."""
        if read_only:
            return self._sync_read_only(account, epoch, since, joined=joined)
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
                    pass  # the first request of a device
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
                elif joined and since < purged_rev:
                    # The epoch stays; a deletion this device never heard of is forgotten. One that is still joining,
                    # page by page, holds nothing yet that it could contradict.
                    raise ChoicesError("resync")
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

    def _sync_read_only(self, account: str, epoch: str | None, since: int, *, joined: bool) -> dict:
        """The read-only sync: the same answers as `sync`, from a read transaction. No account is
        created (epoch null is answered with epoch null), and an epoch or cursor ahead of the server
        gets the same resync/erased, without the UPDATE of the "restored" case."""
        with self._connect_read() as conn:
            row = conn.execute(
                "SELECT epoch, cause, rev, purged_rev FROM choices_accounts WHERE account_digest = ?", (account,)
            ).fetchone()
            if row is None:
                if epoch is not None:
                    raise ChoicesError("resync")  # the volume was lost; nothing is created
                return {
                    "schema": SCHEMA_VERSION,
                    "epoch": None,
                    "cursor": 0,
                    "more": False,
                    "items": [],
                    "conflicts": [],
                    "refused": [],
                }
            current_epoch, cause, rev, purged_rev = row
            if epoch is not None:
                if epoch != current_epoch:
                    # Nothing of the request is stored on a 409.
                    raise ChoicesError("erased" if cause == "erased" else "resync")
                if since > rev:
                    raise ChoicesError("resync")  # no UPDATE of the "restored" case in read-only
                if joined and since < purged_rev:
                    raise ChoicesError("resync")
            items, more, cursor = self._page(conn, account, since, rev)
        return {
            "schema": SCHEMA_VERSION,
            "epoch": current_epoch,
            "cursor": cursor,
            "more": more,
            "items": items,
            "conflicts": [],
            "refused": [],
        }

    def _usage(self, conn: sqlite3.Connection, account: str) -> tuple[int, int, int]:
        """Live items, rows (deletions included) and bytes of values of the account."""
        return conn.execute(
            "SELECT COUNT(*) FILTER (WHERE value IS NOT NULL), COUNT(*), COALESCE(SUM(LENGTH(CAST(value AS BLOB))), 0) "
            "FROM choices WHERE account_digest = ?",
            (account,),
        ).fetchone()

    def _page(self, conn: sqlite3.Connection, account: str, since: int, rev: int) -> tuple[list, bool, int]:
        """Items with rev above `since`, oldest first, bounded by count and by bytes as they travel, at least one
        when there is one. `cursor` is the last item's rev when there is more, else the account's rev."""
        rows = conn.execute(
            "SELECT kind, key, rev, at, value FROM choices WHERE account_digest = ? AND rev > ? ORDER BY rev LIMIT ?",
            (account, since, self._page_size + 1),
        ).fetchall()
        items: list[dict] = []
        total = 0
        for kind, key, item_rev, at, value in rows[: self._page_size]:
            item = {
                "kind": kind,
                "key": key,
                "rev": item_rev,
                "at": at,
                "value": json.loads(value) if value is not None else None,
            }
            total += len(json.dumps(item, separators=(",", ":")))  # the answer escapes what is not ASCII
            if items and total > self._page_bytes:
                break
            items.append(item)
        more = len(items) < len(rows)
        return items, more, items[-1]["rev"] if more else rev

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
        """Moves the choices of the former Miniflux addresses, but only when the current account has none yet: the
        most used one as it is, and from the others what it lacks, as changes of their own."""
        former = sorted(set(former_accounts) - {account})
        with closing(sqlite3.connect(self._path, timeout=10)) as conn:
            if not self._revisions(conn, former) or self._revisions(conn, [account]):
                return 0  # nothing to move: the writer lock is never taken
        with self._lock, self._connect() as conn:
            conn.execute("BEGIN IMMEDIATE")
            revisions = self._revisions(conn, former)
            if not revisions or self._revisions(conn, [account]):
                return 0  # another writer moved them first
            first, *others = sorted(revisions, key=revisions.__getitem__, reverse=True)
            conn.execute("UPDATE choices_accounts SET account_digest = ? WHERE account_digest = ?", (account, first))
            moved = conn.execute(
                "UPDATE choices SET account_digest = ? WHERE account_digest = ?", (account, first)
            ).rowcount
            rev = revisions[first]
            for other in others:
                lacking = conn.execute(
                    "SELECT kind, key, at, day, value FROM choices AS theirs WHERE account_digest = ? "
                    "AND value IS NOT NULL AND NOT EXISTS (SELECT 1 FROM choices AS ours WHERE "
                    "ours.account_digest = ? AND ours.kind = theirs.kind AND ours.key = theirs.key) ORDER BY rev",
                    (other, account),
                ).fetchall()
                for kind, key, at, day, value in lacking:
                    rev += 1
                    conn.execute(
                        "INSERT INTO choices (account_digest, kind, key, rev, at, day, value) VALUES (?, ?, ?, ?, ?, ?, ?)",
                        (account, kind, key, rev, at, day, value),
                    )
                moved += len(lacking)
                conn.execute("DELETE FROM choices WHERE account_digest = ?", (other,))
                conn.execute("DELETE FROM choices_accounts WHERE account_digest = ?", (other,))
            conn.execute("UPDATE choices_accounts SET rev = ? WHERE account_digest = ?", (rev, account))
        return moved

    @staticmethod
    def _revisions(conn: sqlite3.Connection, accounts: list[str]) -> dict[str, int]:
        """The last rev of each of these accounts that exists."""
        marks = ",".join("?" * len(accounts))
        return dict(conn.execute(
            f"SELECT account_digest, rev FROM choices_accounts WHERE account_digest IN ({marks})", accounts
        ).fetchall())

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
