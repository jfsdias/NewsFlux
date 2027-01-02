"""Schema versioning, WAL maintenance, online backups, bounded caches and the affinity cache."""

from __future__ import annotations

import io
import json
import logging
import os
import shutil
import sqlite3
import tempfile
import time
import unittest
from contextlib import closing, redirect_stdout
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

from services.reading_signals import maintenance
from services.reading_signals.affinity import DailyCounts
from services.reading_signals.logfmt import JsonFormatter
from services.reading_signals.choices import ChoicesStore
from services.reading_signals.maintenance import (
    CHOICES_PREFIX,
    MaintenanceSettings,
    MaintenanceWorker,
    backup_database,
    list_backups,
)
from services.reading_signals.store import DB_VERSION, MAX_CACHED_ACCOUNTS, SchemaTooNewError, SignalStore

TODAY = date(2026, 11, 28)
ACCOUNT = "a" * 64
OTHER = "b" * 64

# The schema exactly as the releases before versioning created it (user_version 0).
UNVERSIONED_SCHEMA = """
CREATE TABLE signals (
    account_digest TEXT NOT NULL CHECK (length(account_digest) = 64),
    feed_id INTEGER NOT NULL CHECK (feed_id > 0),
    day TEXT NOT NULL,
    impressions INTEGER NOT NULL DEFAULT 0,
    opens INTEGER NOT NULL DEFAULT 0,
    read_to_end INTEGER NOT NULL DEFAULT 0,
    stars INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (account_digest, feed_id, day)
) WITHOUT ROWID;
CREATE TABLE processed_batches (
    account_digest TEXT NOT NULL CHECK (length(account_digest) = 64),
    batch_id TEXT NOT NULL,
    created_at TEXT NOT NULL,
    PRIMARY KEY (account_digest, batch_id)
) WITHOUT ROWID;
CREATE INDEX processed_batches_created_at ON processed_batches (created_at);
CREATE TABLE affinity_states (
    account_digest TEXT NOT NULL CHECK (length(account_digest) = 64),
    feed_id INTEGER NOT NULL CHECK (feed_id > 0),
    state TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    PRIMARY KEY (account_digest, feed_id)
) WITHOUT ROWID
"""


def counts(feed_id=1, impressions=10, opens=1, day=TODAY):
    return DailyCounts(feed_id, day, impressions, opens, 0, 0)


class TempDirCase(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.dir = Path(self.tmp.name)

    def legacy_database(self) -> Path:
        path = self.dir / "legacy.sqlite3"
        with closing(sqlite3.connect(path)) as conn, conn:
            conn.executescript(UNVERSIONED_SCHEMA)
            conn.execute("INSERT INTO signals VALUES (?, 7, '2026-11-27', 40, 8, 2, 1)", (ACCOUNT,))
            conn.execute("INSERT INTO processed_batches VALUES (?, 'batch-0001', '2026-11-27T10:00:00+00:00')", (ACCOUNT,))
            conn.execute("INSERT INTO affinity_states VALUES (?, 7, 'neutral', '2026-11-27T10:00:00+00:00')", (ACCOUNT,))
        return path


class MigrationTests(TempDirCase):
    def test_a_database_made_before_versioning_is_upgraded_in_place_without_losing_data(self) -> None:
        path = self.legacy_database()
        store = SignalStore(path)
        self.assertEqual(store.schema_version(), DB_VERSION)
        self.assertEqual([(c.feed_id, c.impressions, c.opens, c.read_to_end, c.stars) for c in store.counts(ACCOUNT)], [(7, 40, 8, 2, 1)])
        self.assertEqual(store.states(ACCOUNT), {7: "neutral"})
        self.assertFalse(store.add(ACCOUNT, [], "batch-0001"))  # processed batch ids survive
        with closing(sqlite3.connect(path)) as conn:
            self.assertEqual(conn.execute("PRAGMA journal_mode").fetchone()[0], "wal")

    def test_upgrade_takes_a_snapshot_first_and_it_holds_the_old_data(self) -> None:
        path = self.legacy_database()
        SignalStore(path, clock=lambda: datetime(2026, 11, 28, 9, tzinfo=timezone.utc))
        snapshots = list_backups(self.dir / "backups", "pre-migration-v0")
        self.assertEqual(len(snapshots), 1)
        with closing(sqlite3.connect(snapshots[0])) as conn:
            self.assertEqual(conn.execute("SELECT impressions FROM signals").fetchone()[0], 40)
            self.assertEqual(conn.execute("PRAGMA user_version").fetchone()[0], 0)

    def test_migration_is_idempotent_and_a_fresh_database_needs_no_snapshot(self) -> None:
        path = self.dir / "fresh.sqlite3"
        for _ in range(3):
            store = SignalStore(path)
            store.add(ACCOUNT, [counts()])
        self.assertEqual(store.schema_version(), DB_VERSION)
        self.assertEqual(list_backups(self.dir / "backups", "pre-migration-v0"), [])
        self.assertEqual(store.counts(ACCOUNT)[0].impressions, 30)

    def test_a_database_from_a_newer_release_is_refused_untouched(self) -> None:
        path = self.dir / "newer.sqlite3"
        SignalStore(path)
        with closing(sqlite3.connect(path)) as conn:
            conn.execute(f"PRAGMA user_version = {DB_VERSION + 1}")
        with self.assertRaises(SchemaTooNewError):
            SignalStore(path)
        with closing(sqlite3.connect(path)) as conn:
            self.assertEqual(conn.execute("PRAGMA user_version").fetchone()[0], DB_VERSION + 1)

    def test_a_failed_migration_rolls_back_and_leaves_the_version_alone(self) -> None:
        path = self.legacy_database()
        from services.reading_signals import store as store_module

        original = store_module._MIGRATIONS
        store_module._MIGRATIONS = (*original[:1], ("CREATE TABLE ok_table (x)", "THIS IS NOT SQL"))
        store_module.DB_VERSION = 2
        try:
            with self.assertRaises(sqlite3.Error):
                SignalStore(path)
        finally:
            store_module._MIGRATIONS = original
            store_module.DB_VERSION = len(original)
        with closing(sqlite3.connect(path)) as conn:
            self.assertEqual(conn.execute("PRAGMA user_version").fetchone()[0], 0)
            self.assertIsNone(conn.execute("SELECT 1 FROM sqlite_master WHERE name = 'ok_table'").fetchone())


class BackupTests(TempDirCase):
    def test_backup_is_a_consistent_self_contained_copy_with_private_mode(self) -> None:
        store = SignalStore(self.dir / "live.sqlite3")
        store.add(ACCOUNT, [counts(impressions=5)])
        copy = backup_database(self.dir / "live.sqlite3", self.dir / "b", now=datetime(2026, 11, 28, 1, 2, 3, tzinfo=timezone.utc))
        self.assertEqual(copy.name, "reading-signals-20261128T010203Z.sqlite3")
        self.assertEqual(os.stat(copy).st_mode & 0o777, 0o600)
        self.assertEqual(os.stat(copy.parent).st_mode & 0o777, 0o700)
        self.assertEqual(sorted(p.name for p in copy.parent.iterdir()), [copy.name])  # no -wal, -shm or .partial left
        with closing(sqlite3.connect(copy)) as conn:
            self.assertEqual(conn.execute("PRAGMA integrity_check").fetchone()[0], "ok")
            self.assertEqual(conn.execute("SELECT impressions FROM signals").fetchone()[0], 5)
            self.assertEqual(conn.execute("PRAGMA user_version").fetchone()[0], DB_VERSION)

    def test_backup_keeps_only_the_newest_and_only_of_its_own_prefix(self) -> None:
        SignalStore(self.dir / "live.sqlite3")
        start = datetime(2026, 11, 20, tzinfo=timezone.utc)
        for day in range(5):
            backup_database(self.dir / "live.sqlite3", self.dir / "b", keep=3, now=start + timedelta(days=day))
        backup_database(self.dir / "live.sqlite3", self.dir / "b", prefix="pre-migration-v0", keep=3, now=start)
        names = [p.name for p in list_backups(self.dir / "b")]
        self.assertEqual(names, [f"reading-signals-202611{d}T000000Z.sqlite3" for d in (22, 23, 24)])
        self.assertEqual(len(list_backups(self.dir / "b", "pre-migration-v0")), 1)

    def test_backup_runs_while_writers_keep_going(self) -> None:
        store = SignalStore(self.dir / "live.sqlite3")
        for feed in range(1, 200):
            store.add(ACCOUNT, [counts(feed_id=feed)])
        errors = []

        def write() -> None:
            try:
                for i in range(50):
                    store.add(OTHER, [counts(feed_id=1 + i % 5)])
            except Exception as exc:  # pragma: no cover - the assertion below reports it
                errors.append(exc)

        import threading

        thread = threading.Thread(target=write)
        thread.start()
        copy = backup_database(self.dir / "live.sqlite3", self.dir / "b")
        thread.join()
        self.assertEqual(errors, [])
        with closing(sqlite3.connect(copy)) as conn:
            self.assertEqual(conn.execute("PRAGMA integrity_check").fetchone()[0], "ok")

    def test_cli_backup_list_and_checkpoint(self) -> None:
        SignalStore(self.dir / "live.sqlite3").add(ACCOUNT, [counts()])
        ChoicesStore(self.dir / "reader-choices.sqlite3")
        env = {"READING_SIGNALS_DB_PATH": str(self.dir / "live.sqlite3"), "READING_SIGNALS_BACKUP_KEEP": "2"}
        for command in ("backup", "list", "checkpoint"):
            out = io.StringIO()
            with redirect_stdout(out):
                self.assertEqual(maintenance.main([command], env), 0)
            self.assertTrue(out.getvalue().strip())
        self.assertEqual(len(list_backups(self.dir / "backups")), 1)
        self.assertEqual(len(list_backups(self.dir / "backups", CHOICES_PREFIX)), 1)
        out = io.StringIO()
        with redirect_stdout(out):
            self.assertEqual(maintenance.main(["backup"], env), 0)
        lines = out.getvalue().splitlines()  # one path per line: deploy.sh prints one BACKUP_FILE= per file
        self.assertEqual(len(lines), 2)
        self.assertIn("reading-signals-", lines[0])
        self.assertIn("reader-choices-", lines[1])
        out = io.StringIO()
        with redirect_stdout(out):
            self.assertEqual(maintenance.main(["list"], env), 0)
        listed = out.getvalue().splitlines()  # both databases are listed
        self.assertTrue(any("reading-signals-" in line for line in listed))
        self.assertTrue(any("reader-choices-" in line for line in listed))
        self.assertEqual(maintenance.main(["bogus"], env), 2)
        self.assertEqual(maintenance.main(["backup"], {"READING_SIGNALS_DB_PATH": str(self.dir / "missing.sqlite3")}), 1)
        self.assertEqual(maintenance.main(["backup"], {**env, "READING_SIGNALS_BACKUP_KEEP": "x"}), 2)
        # a missing choices database blocks backup and checkpoint (list only reads names)
        missing = {**env, "READER_CHOICES_DB_PATH": str(self.dir / "missing-choices.sqlite3")}
        self.assertEqual(maintenance.main(["backup"], missing), 1)
        self.assertEqual(maintenance.main(["checkpoint"], missing), 1)

    def test_settings_validate_the_environment(self) -> None:
        self.assertEqual(MaintenanceSettings.from_env({}).backup_keep, 7)
        self.assertEqual(MaintenanceSettings.from_env({}).choices_database_path, "/data/reader-choices.sqlite3")
        self.assertEqual(
            MaintenanceSettings.from_env({"READING_SIGNALS_DB_PATH": "/x/signals.sqlite3"}).choices_database_path,
            "/x/reader-choices.sqlite3",
        )
        self.assertEqual(
            MaintenanceSettings.from_env({"READING_SIGNALS_DB_PATH": "/x/signals.sqlite3",
                                          "READER_CHOICES_DB_PATH": "/z/choices.sqlite3"}).choices_database_path,
            "/z/choices.sqlite3",
        )
        for bad in ({"READING_SIGNALS_BACKUP_KEEP": "-1"}, {"READING_SIGNALS_MAINTENANCE_INTERVAL_SECONDS": "0"}):
            with self.subTest(bad=bad), self.assertRaises(ValueError):
                MaintenanceSettings.from_env(bad)


class WorkerTests(TempDirCase):
    def worker(self, store, choices=None, **settings):
        now = [datetime(2026, 11, 28, 12, tzinfo=timezone.utc)]
        mono = [1000.0]
        config = MaintenanceSettings(
            database_path=str(self.dir / "w.sqlite3"),
            choices_database_path=str(self.dir / "w-choices.sqlite3"),
            **settings,
        )
        choices = choices or ChoicesStore(self.dir / "w-choices.sqlite3")
        worker = MaintenanceWorker(store, choices, config, today=lambda: TODAY, clock=lambda: now[0], monotonic=lambda: mono[0])
        return worker, now, mono

    def test_prunes_once_a_day_and_checkpoints_every_tick(self) -> None:
        store = SignalStore(self.dir / "w.sqlite3")
        calls = []
        store.prune = lambda today: calls.append(("prune", today)) or 0
        store.checkpoint = lambda: calls.append(("checkpoint",))
        worker, _, mono = self.worker(store, backup_keep=0)
        worker.run_once()
        mono[0] += 3600
        worker.run_once()
        self.assertEqual(calls, [("prune", TODAY), ("checkpoint",), ("checkpoint",)])
        mono[0] += 24 * 3600
        worker.run_once()
        self.assertEqual([c[0] for c in calls].count("prune"), 2)

    def test_backs_up_when_none_is_recent_and_not_on_every_tick(self) -> None:
        store = SignalStore(self.dir / "w.sqlite3")
        worker, now, _ = self.worker(store, backup_keep=2)
        worker.run_once()
        worker.run_once()
        self.assertEqual(len(list_backups(self.dir / "backups")), 1)
        now[0] = datetime.fromtimestamp(time.time(), timezone.utc) + timedelta(days=2)  # newest file is now 2 days old
        worker.run_once()
        self.assertEqual(len(list_backups(self.dir / "backups")), 2)

    def test_a_failing_step_is_logged_and_does_not_stop_the_others(self) -> None:
        store = SignalStore(self.dir / "w.sqlite3")
        ran = []

        def broken(_today):
            raise RuntimeError("disk full")

        store.prune = broken
        store.checkpoint = lambda: ran.append("checkpoint")
        worker, _, _ = self.worker(store, backup_keep=1)
        with self.assertLogs("newsflux.reading_signals.maintenance", level="ERROR") as logs:
            worker.run_once()
        self.assertEqual(ran, ["checkpoint"])
        self.assertEqual(len(list_backups(self.dir / "backups")), 1)
        self.assertEqual(logs.records[0].step, "prune")

    def test_the_worker_backs_up_each_database_on_its_own_schedule(self) -> None:
        store = SignalStore(self.dir / "w.sqlite3")
        backup_database(self.dir / "w.sqlite3", self.dir / "backups")  # as the release before left it: signals only
        choices = ChoicesStore(self.dir / "w-choices.sqlite3")
        choices.sync("a" * 64, None, 0, [{"kind": "pin", "key": "1", "base": 0, "at": 1, "value": True}], 1)
        worker, _, _ = self.worker(store, choices=choices, backup_keep=2)
        worker.run_once()
        self.assertEqual(len(list_backups(self.dir / "backups")), 1)
        (copy,) = list_backups(self.dir / "backups", CHOICES_PREFIX)
        for path, expected in ((copy, 1), (self.dir / "w-choices.sqlite3", 0)):
            with closing(sqlite3.connect(path)) as conn:
                self.assertEqual(conn.execute("SELECT is_copy FROM choices_accounts").fetchone()[0], expected)

    def test_what_a_killed_backup_left_goes_with_the_next_one(self) -> None:
        SignalStore(self.dir / "w.sqlite3")
        directory = self.dir / "backups"
        directory.mkdir()
        left = directory / "reader-choices-20261101T030000Z.sqlite3.0a1b2c3d.partial"
        running = directory / "reading-signals-20261128T030000Z.sqlite3.4e5f6071.partial"
        for path in (left, running):
            path.write_bytes(b"half a copy")
        past = time.time() - maintenance.PARTIAL_LEFTOVER_SECONDS - 60
        os.utime(left, (past, past))
        final = backup_database(self.dir / "w.sqlite3", directory)
        # Another process may be writing the recent one at this moment.
        self.assertEqual({p.name for p in directory.iterdir()}, {final.name, running.name})

    def test_two_backups_in_the_same_second_do_not_meet(self) -> None:
        SignalStore(self.dir / "w.sqlite3")
        now = datetime(2027, 1, 1, tzinfo=timezone.utc)

        def another(_copy) -> None:
            backup_database(self.dir / "w.sqlite3", self.dir / "backups", now=now)

        path = backup_database(self.dir / "w.sqlite3", self.dir / "backups", now=now, prepare=another)
        self.assertEqual(list(path.parent.iterdir()), [path])

    def test_checkpoint_truncates_the_wal_file(self) -> None:
        path = self.dir / "w.sqlite3"
        store = SignalStore(path)
        with closing(sqlite3.connect(path)) as holder:  # an open connection keeps the -wal file around
            holder.execute("SELECT count(*) FROM signals").fetchone()
            for feed in range(1, 300):
                with holder:
                    holder.execute("INSERT INTO signals (account_digest, feed_id, day) VALUES (?, ?, '2026-11-28')", (ACCOUNT, feed))
            self.assertGreater(os.path.getsize(f"{path}-wal"), 0)
            store.checkpoint()
            self.assertEqual(os.path.getsize(f"{path}-wal"), 0)


class RestoreTests(TempDirCase):
    """A backup of each database restores into a fresh folder and reads back the rows of the backup moment."""

    def fresh_restore(self, copy: Path, db_name: str, old_db: Path) -> tuple[Path, Path]:
        """Puts `copy` as `db_name` in a new folder next to the old database's -wal/-shm leftovers.

        Returns (restored, hazard): `hazard` still has the leftovers next to it (a leftover -wal is
        replayed into the restored copy, so the README says to remove them); `restored` had them removed.
        """
        fresh = self.dir / "fresh"
        fresh.mkdir()
        shutil.copy(copy, fresh / db_name)
        for suffix in ("-wal", "-shm"):
            leftover = Path(f"{old_db}{suffix}")
            self.assertTrue(leftover.exists(), f"no old {suffix} leftover to restore next to")
            shutil.copy(leftover, fresh / f"{db_name}{suffix}")
        hazard = self.dir / "hazard"
        hazard.mkdir()
        for item in fresh.iterdir():
            shutil.copy(item, hazard / item.name)
        for suffix in ("-wal", "-shm"):
            (fresh / f"{db_name}{suffix}").unlink()  # the README's restore step
        return fresh / db_name, hazard / db_name

    def test_a_signals_backup_restores_into_a_fresh_folder_with_the_same_rows(self) -> None:
        old = self.dir / "old"
        old.mkdir()
        path = old / "reading-signals.sqlite3"
        store = SignalStore(path)
        store.add(ACCOUNT, [counts(1, 40, 8), counts(2, 10, 1)])
        at_backup = [(c.feed_id, c.day, c.impressions, c.opens, c.read_to_end, c.stars) for c in store.counts(ACCOUNT)]
        copy = backup_database(path, old / "backups", now=datetime(2027, 1, 2, 3, 4, 5, tzinfo=timezone.utc))
        # Write after the backup; a connection that holds the WAL open keeps it in the old -wal, as a
        # service that was killed would leave it.
        holder = sqlite3.connect(str(path))
        self.addCleanup(holder.close)
        holder.execute("SELECT count(*) FROM signals").fetchone()
        store.add(ACCOUNT, [counts(3, 99, 9)])
        restored_db, hazard_db = self.fresh_restore(copy, "reading-signals.sqlite3", path)
        # With the leftovers next to it, the restored copy would read back the post-backup write.
        leaked = SignalStore(hazard_db)
        self.assertIn(3, [c.feed_id for c in leaked.counts(ACCOUNT)])
        # Without them, as the README says, the rows are exactly those of the backup moment.
        restored = SignalStore(restored_db)
        self.assertEqual(
            [(c.feed_id, c.day, c.impressions, c.opens, c.read_to_end, c.stars) for c in restored.counts(ACCOUNT)],
            at_backup,
        )

    def test_a_choices_backup_restores_into_a_fresh_folder_with_the_same_rows(self) -> None:
        old = self.dir / "old"
        old.mkdir()
        path = old / "reader-choices.sqlite3"
        choices = ChoicesStore(path)
        first = choices.sync(ACCOUNT, None, 0, [{"kind": "pin", "key": "1", "base": 0, "at": 1, "value": True}], 1000)
        at_backup = choices.sync(ACCOUNT, first["epoch"], 0, [], 1000)["items"]
        copy = choices.backup(old / "backups", keep=7, now=datetime(2027, 1, 2, 3, 4, 5, tzinfo=timezone.utc))
        # Write after the backup; a connection that holds the WAL open keeps it in the old -wal.
        holder = sqlite3.connect(str(path))
        self.addCleanup(holder.close)
        holder.execute("SELECT count(*) FROM choices").fetchone()
        choices.sync(ACCOUNT, first["epoch"], first["cursor"],
                     [{"kind": "mute", "key": "w", "base": 0, "at": 2, "value": "word"}], 2000)
        restored_db, hazard_db = self.fresh_restore(copy, "reader-choices.sqlite3", path)
        # With the leftovers next to it, the restored copy would read back the post-backup write.
        leaked = ChoicesStore(hazard_db)
        self.assertIn("mute", [item["kind"] for item in leaked.sync(ACCOUNT, None, 0, [], 3000)["items"]])
        # Without them, as the README says, the items are exactly those of the backup moment (the epoch
        # is new: a restored copy says so itself, and every device joins again).
        restored = ChoicesStore(restored_db)
        self.assertEqual(restored.sync(ACCOUNT, None, 0, [], 3000)["items"], at_backup)


class CacheTests(TempDirCase):
    def test_caches_are_bounded_by_account_count(self) -> None:
        store = SignalStore(self.dir / "c.sqlite3")
        for index in range(MAX_CACHED_ACCOUNTS + 40):
            account = f"{index:064x}"
            store.add(account, [counts()])
            store.counts(account)
            store.affinity(account, TODAY)
        self.assertLessEqual(len(store._counts_cache), MAX_CACHED_ACCOUNTS)
        self.assertLessEqual(len(store._affinity_cache), MAX_CACHED_ACCOUNTS)
        self.assertFalse(hasattr(store, "_versions"))  # no per-account bookkeeping grows with the account count

    def test_affinity_is_cached_and_every_write_for_the_account_invalidates_it(self) -> None:
        store = SignalStore(self.dir / "a.sqlite3")
        store.add(ACCOUNT, [counts(1, 40, 8), counts(2, 40, 8)])
        first = store.affinity(ACCOUNT, TODAY)
        self.assertIs(store.affinity(ACCOUNT, TODAY), first)
        store.add(OTHER, [counts(1, 5, 1)])  # another account: this entry stays valid
        self.assertEqual(store.affinity(ACCOUNT, TODAY)["sources"], first["sources"])
        store.add(ACCOUNT, [counts(1, 40, 30)])
        second = store.affinity(ACCOUNT, TODAY)
        self.assertIsNot(second, first)
        self.assertNotEqual(second["sources"], first["sources"])
        store.reset(ACCOUNT)
        self.assertEqual(store.affinity(ACCOUNT, TODAY)["sources"], [])
        store.add(ACCOUNT, [counts(1, 40, 8), counts(2, 40, 8)])
        cached = store.affinity(ACCOUNT, TODAY)
        store.purge_unsubscribed(ACCOUNT, {2})
        self.assertEqual([s["feed_id"] for s in store.affinity(ACCOUNT, TODAY)["sources"]], [2])
        self.assertIsNot(store.affinity(ACCOUNT, TODAY), cached)

    def test_affinity_cache_expires_and_follows_the_day(self) -> None:
        mono = [0.0]
        store = SignalStore(self.dir / "t.sqlite3", monotonic=lambda: mono[0])
        store.add(ACCOUNT, [counts()])
        first = store.affinity(ACCOUNT, TODAY)
        self.assertIsNot(store.affinity(ACCOUNT, TODAY + timedelta(days=1)), first)  # decay depends on the day
        mono[0] += 301
        self.assertIsNot(store.affinity(ACCOUNT, TODAY), first)

    def test_cached_answer_equals_a_fresh_one_once_states_have_settled(self) -> None:
        store = SignalStore(self.dir / "f.sqlite3")
        rows = [counts(feed, 600, opens) for feed, opens in ((1, 30), (2, 30), (3, 56), (4, 30), (5, 30))]
        store.add(ACCOUNT, rows)
        first = store.affinity(ACCOUNT, TODAY)
        store._affinity_cache.clear()
        self.assertEqual(store.affinity(ACCOUNT, TODAY), first)  # hysteresis input is a fixed point

    def test_benchmark_500_feeds_over_180_days_is_served_from_the_cache(self) -> None:
        store = SignalStore(self.dir / "big.sqlite3")
        rows = [
            counts(feed, 12 + feed % 7, 1 + (feed + day) % 4, TODAY - timedelta(days=day))
            for feed in range(1, 501)
            for day in range(180)
        ]
        for start in range(0, len(rows), 5000):
            store.add(ACCOUNT, rows[start : start + 5000])
        began = time.perf_counter()
        first = store.affinity(ACCOUNT, TODAY)
        cold = time.perf_counter() - began
        began = time.perf_counter()
        for _ in range(100):
            store.affinity(ACCOUNT, TODAY)
        warm = (time.perf_counter() - began) / 100
        self.assertEqual(len(first["sources"]), 500)
        print(f"\naffinity 500 feeds x 180 days: cold {cold * 1000:.0f} ms, cached {warm * 1000:.3f} ms")
        self.assertLess(warm, cold / 100)  # ratio, not an absolute time: stable on a slow CI machine
        self.assertLess(warm, 0.005)


class JsonFormatterTests(unittest.TestCase):
    def record(self, **extra):
        logger = logging.getLogger("fmt-test")
        record = logger.makeRecord("fmt-test", logging.INFO, __file__, 1, "Reading signals HTTP request", (), None, extra=extra)
        return json.loads(JsonFormatter().format(record))

    def test_extra_fields_are_kept(self) -> None:
        entry = self.record(method="GET", path="/v1/affinity", status=200)
        self.assertEqual((entry["method"], entry["path"], entry["status"]), ("GET", "/v1/affinity", 200))
        self.assertEqual((entry["level"], entry["message"]), ("INFO", "Reading signals HTTP request"))

    def test_credentials_and_identities_are_never_logged_and_values_are_bounded(self) -> None:
        entry = self.record(api_key="k", token="t", authorization="a", account_digest="d", email="e", user_id=3, note="x" * 500)
        for name in ("api_key", "token", "authorization", "account_digest", "email", "user_id"):
            self.assertNotIn(name, entry)
        self.assertLessEqual(len(entry["note"]), 203)

    def test_exceptions_are_included(self) -> None:
        try:
            raise RuntimeError("boom")
        except RuntimeError:
            import sys

            record = logging.getLogger("x").makeRecord("x", logging.ERROR, __file__, 1, "failed", (), sys.exc_info())
        self.assertIn("RuntimeError: boom", json.loads(JsonFormatter().format(record))["exception"])


if __name__ == "__main__":
    unittest.main()
