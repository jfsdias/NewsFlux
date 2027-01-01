"""Background maintenance of the reading-signals databases: pruning, WAL checkpoints, online backups.

Both databases are maintained: the signals one of ADR 0002 and the choices one of ADR 0006, whose backups say
of themselves that they are copies. Request handlers never prune or back up; the worker does, on its own
thread. The operator can also run `python -m services.reading_signals.maintenance backup|list|checkpoint`
inside the container (`deploy.sh backup`); the CLI reads the same environment variables as the server.
"""

from __future__ import annotations

import logging
import os
import secrets
import sqlite3
import sys
import threading
import time
from collections.abc import Callable
from contextlib import closing, suppress
from dataclasses import dataclass
from datetime import date, datetime, timezone
from pathlib import Path

LOGGER = logging.getLogger("newsflux.reading_signals.maintenance")
DEFAULT_PREFIX = "reading-signals"
CHOICES_PREFIX = "reader-choices"
DEFAULT_INTERVAL_SECONDS = 3600
DEFAULT_BACKUP_INTERVAL_SECONDS = 24 * 60 * 60
DEFAULT_BACKUP_KEEP = 7
PRUNE_INTERVAL_SECONDS = 24 * 60 * 60
_SUFFIX = ".sqlite3"
_PARTIAL_SUFFIX = ".partial"
# Far longer than any backup takes: what is older was left by a process that was killed in the middle of one.
PARTIAL_LEFTOVER_SECONDS = 60 * 60


def backup_database(
    database_path: str | Path,
    directory: str | Path,
    *,
    prefix: str = DEFAULT_PREFIX,
    keep: int = DEFAULT_BACKUP_KEEP,
    now: datetime | None = None,
    prepare: Callable[[sqlite3.Connection], object] | None = None,
) -> Path:
    """Copies the live database with SQLite's online backup API (a consistent snapshot while writers keep going).

    The copy is written under a temporary name, verified with `PRAGMA quick_check`, made a single self-contained
    file (journal mode DELETE, mode 0600) and only then renamed, so a crash never leaves a half-written backup
    under a real name. `prepare` may change the copy before it gets its name. Older backups with the same `prefix`
    beyond `keep` are deleted, and so is what a killed process left half-written: it holds the same data, and no
    other count would ever reach it.
    """
    target_dir = Path(directory)
    target_dir.mkdir(mode=0o700, parents=True, exist_ok=True)
    stamp = (now or datetime.now(timezone.utc)).astimezone(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    final = target_dir / f"{prefix}-{stamp}{_SUFFIX}"
    # A name of its own: the operator can ask for a backup in the very second the worker makes one.
    partial = final.with_name(f"{final.name}.{secrets.token_hex(4)}{_PARTIAL_SUFFIX}")
    try:
        with closing(sqlite3.connect(str(database_path), timeout=10)) as source:
            with closing(sqlite3.connect(str(partial))) as copy:
                source.backup(copy, pages=1024, sleep=0.005)
                if copy.execute("PRAGMA quick_check").fetchone()[0] != "ok":
                    raise sqlite3.DatabaseError("backup failed its integrity check")
                copy.execute("PRAGMA journal_mode=DELETE")
                if prepare is not None:
                    with copy:
                        prepare(copy)
        os.chmod(partial, 0o600)
        os.replace(partial, final)
    finally:
        partial.unlink(missing_ok=True)
    existing = list_backups(target_dir, prefix)
    for stale in existing[: max(0, len(existing) - max(1, keep))]:
        stale.unlink(missing_ok=True)
    _remove_leftovers(target_dir)
    return final


def _remove_leftovers(directory: Path) -> None:
    for partial in directory.glob(f"*{_SUFFIX}*{_PARTIAL_SUFFIX}"):
        with suppress(FileNotFoundError):  # another process has just finished with it
            if time.time() - partial.stat().st_mtime > PARTIAL_LEFTOVER_SECONDS:
                partial.unlink()


def list_backups(directory: str | Path, prefix: str = DEFAULT_PREFIX) -> list[Path]:
    """Backups with this prefix, oldest first (the timestamp in the name sorts chronologically)."""
    return sorted(Path(directory).glob(f"{prefix}-[0-9]*{_SUFFIX}"))


@dataclass(frozen=True)
class MaintenanceSettings:
    database_path: str = "/data/reading-signals.sqlite3"
    choices_database_path: str = "/data/reader-choices.sqlite3"  # beside the signals database unless told otherwise
    backup_dir: str | None = None  # default: "backups" next to the database
    backup_keep: int = DEFAULT_BACKUP_KEEP  # 0 turns the scheduled backup off (the CLI still works)
    interval_seconds: float = DEFAULT_INTERVAL_SECONDS
    backup_interval_seconds: float = DEFAULT_BACKUP_INTERVAL_SECONDS

    @property
    def resolved_backup_dir(self) -> Path:
        return Path(self.backup_dir) if self.backup_dir else Path(self.database_path).parent / "backups"

    @classmethod
    def from_env(cls, environ: dict[str, str] | None = None) -> MaintenanceSettings:
        values = os.environ if environ is None else environ

        def number(name: str, default: float, minimum: float) -> float:
            raw = values.get(name)
            if raw is None or not raw.strip():
                return default
            try:
                parsed = float(raw)
            except ValueError:
                raise ValueError(f"{name} must be a number") from None
            if not parsed >= minimum:
                raise ValueError(f"{name} must be at least {minimum:g}")
            return parsed

        database_path = values.get("READING_SIGNALS_DB_PATH", cls.database_path)
        return cls(
            database_path=database_path,
            choices_database_path=values.get("READER_CHOICES_DB_PATH")
            or str(Path(database_path).with_name("reader-choices.sqlite3")),
            backup_dir=values.get("READING_SIGNALS_BACKUP_DIR") or None,
            backup_keep=int(number("READING_SIGNALS_BACKUP_KEEP", DEFAULT_BACKUP_KEEP, 0)),
            interval_seconds=number("READING_SIGNALS_MAINTENANCE_INTERVAL_SECONDS", DEFAULT_INTERVAL_SECONDS, 1),
            backup_interval_seconds=number(
                "READING_SIGNALS_BACKUP_INTERVAL_SECONDS", DEFAULT_BACKUP_INTERVAL_SECONDS, 60
            ),
        )


class MaintenanceWorker:
    """Runs prune (daily), WAL checkpoint (every tick) and backup (daily) off the request path, for both
    databases. Each step is independent: a failing one is logged and never stops the others."""

    def __init__(
        self,
        store,
        choices,
        settings: MaintenanceSettings,
        *,
        today: Callable[[], date],
        clock: Callable[[], datetime] = lambda: datetime.now(timezone.utc),
        monotonic: Callable[[], float] = time.monotonic,
    ) -> None:
        self._store = store
        self._choices = choices
        self._settings = settings
        self._today = today
        self._clock = clock
        self._monotonic = monotonic
        self._last_prune: float | None = None
        self._stop = threading.Event()
        self._thread: threading.Thread | None = None

    def run_once(self) -> None:
        """One tick. Each step is independent: a failing one is logged and never stops the others."""
        now = self._monotonic()
        if self._last_prune is None or now - self._last_prune >= PRUNE_INTERVAL_SECONDS:
            self._last_prune = now
            self._step("prune", lambda: self._store.prune(self._today()))
            self._step("prune-choices", lambda: self._choices.prune(self._today()))
        if self._backup_due():
            self._step("backup", self._backup)
        if self._backup_due(CHOICES_PREFIX):
            self._step("backup-choices", self._backup_choices)
        self._step("checkpoint", self._store.checkpoint)
        self._step("checkpoint-choices", self._choices.checkpoint)

    def _backup(self) -> None:
        backup_database(
            self._settings.database_path,
            self._settings.resolved_backup_dir,
            keep=self._settings.backup_keep,
            now=self._clock(),
        )

    def _backup_choices(self) -> None:
        self._choices.backup(
            self._settings.resolved_backup_dir, keep=self._settings.backup_keep, now=self._clock()
        )

    def _backup_due(self, prefix: str = DEFAULT_PREFIX) -> bool:
        if self._settings.backup_keep <= 0:
            return False
        existing = list_backups(self._settings.resolved_backup_dir, prefix)
        if not existing:
            return True
        try:
            age = self._clock().timestamp() - existing[-1].stat().st_mtime
        except OSError:
            return True
        return age >= self._settings.backup_interval_seconds

    @staticmethod
    def _step(name: str, action: Callable[[], object]) -> None:
        try:
            action()
        except Exception:
            LOGGER.exception("Reading signals maintenance step failed", extra={"step": name})

    def start(self) -> None:
        if self._thread is not None:
            return
        self._thread = threading.Thread(target=self._loop, name="reading-signals-maintenance", daemon=True)
        self._thread.start()

    def stop(self) -> None:
        self._stop.set()
        if self._thread is not None:
            self._thread.join(timeout=5)

    def _loop(self) -> None:
        while not self._stop.is_set():
            self.run_once()
            self._stop.wait(self._settings.interval_seconds)


def main(argv: list[str] | None = None, environ: dict[str, str] | None = None) -> int:
    args = sys.argv[1:] if argv is None else argv
    commands = ("backup", "list", "checkpoint")
    if len(args) != 1 or args[0] not in commands:
        print(f"usage: python -m services.reading_signals.maintenance {{{'|'.join(commands)}}}", file=sys.stderr)
        return 2
    try:
        settings = MaintenanceSettings.from_env(environ)
    except ValueError as exc:
        print(f"error: {exc}", file=sys.stderr)
        return 2
    os.umask(0o077)
    if not Path(settings.database_path).is_file():
        print("error: the database does not exist", file=sys.stderr)
        return 1
    if args[0] in ("backup", "checkpoint") and not Path(settings.choices_database_path).is_file():
        print("error: the choices database does not exist", file=sys.stderr)
        return 1
    if args[0] == "list":
        backups = list_backups(settings.resolved_backup_dir)
        backups += list_backups(settings.resolved_backup_dir, CHOICES_PREFIX)
        backups += list_backups(settings.resolved_backup_dir, "pre-migration-*")
        for path in backups:
            print(path)
    elif args[0] == "checkpoint":
        for path in (settings.database_path, settings.choices_database_path):
            with closing(sqlite3.connect(path, timeout=10)) as conn:
                busy, log_frames, checkpointed = conn.execute("PRAGMA wal_checkpoint(TRUNCATE)").fetchone()
            print(f"{path} busy={busy} wal_frames={log_frames} checkpointed={checkpointed}")
    else:
        # Same retention as the scheduled backups, so a manual backup never grows the folder without bound.
        # One path per line: deploy.sh prints one BACKUP_FILE= line per file.
        keep = max(1, settings.backup_keep)
        print(backup_database(settings.database_path, settings.resolved_backup_dir, keep=keep))
        from services.reading_signals.choices import mark_copy  # imported here: choices imports this module

        print(backup_database(settings.choices_database_path, settings.resolved_backup_dir, prefix=CHOICES_PREFIX,
                              keep=keep, prepare=mark_copy))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
