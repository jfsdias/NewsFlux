from __future__ import annotations

import sqlite3
import tempfile
from contextlib import closing
import unittest
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

from services.reading_signals.payload import MAX_COUNT, PayloadError, parse_signals_payload
from services.reading_signals.store import RETENTION_DAYS, SignalStore

TODAY = date(2026, 11, 28)
ACCOUNT = "a" * 64
OTHER = "b" * 64


def payload(*rows):
    return {"schema": 1, "rows": list(rows)}


def row(feed_id=1, day="2026-11-28", **counts):
    return {"feed_id": feed_id, "day": day, **{"impressions": 0, "opens": 0, "read_to_end": 0, "stars": 0, **counts}}


class PayloadTests(unittest.TestCase):
    def test_accepts_aggregate_rows(self) -> None:
        parsed = parse_signals_payload(payload(row(impressions=3, opens=1)), today=TODAY)
        self.assertEqual(parsed[0].feed_id, 1)
        self.assertEqual(parsed[0].impressions, 3)

    def test_rejects_entry_level_and_unknown_fields(self) -> None:
        for extra in ("entry_id", "title", "url", "content", "timestamp", "device"):
            with self.subTest(extra=extra), self.assertRaises(PayloadError):
                parse_signals_payload(payload({**row(), extra: "x"}), today=TODAY)
        with self.assertRaises(PayloadError):
            parse_signals_payload({**payload(row()), "entries": []}, today=TODAY)

    def test_rejects_bad_values(self) -> None:
        bad_rows = [
            row(feed_id=0),
            row(feed_id=True),
            row(feed_id="1"),
            row(day="2026-11-29T00:00:00"),
            row(day="2026-12-01"),
            row(day="2026-11-01"),
            row(impressions=-1),
            row(opens=1.5),
            row(opens=100_001),
        ]
        for bad in bad_rows:
            with self.subTest(bad=bad), self.assertRaises(PayloadError):
                parse_signals_payload(payload(bad), today=TODAY)

    def test_rejects_wrong_schema_and_too_many_rows(self) -> None:
        with self.assertRaises(PayloadError):
            parse_signals_payload({"schema": 2, "rows": [row()]}, today=TODAY)
        with self.assertRaises(PayloadError):
            parse_signals_payload(payload(*[row(feed_id=i) for i in range(1, 202)]), today=TODAY)

    def test_accepts_tomorrow_for_client_time_zones(self) -> None:
        parse_signals_payload(payload(row(day="2026-11-29")), today=TODAY)


class StoreTests(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.path = Path(self.tmp.name) / "signals.sqlite3"
        self.store = SignalStore(self.path)

    def tearDown(self) -> None:
        self.tmp.cleanup()

    def add(self, account, *rows):
        self.store.add(account, parse_signals_payload(payload(*rows), today=TODAY))

    def test_increments_merge_per_feed_and_day(self) -> None:
        self.add(ACCOUNT, row(impressions=2, opens=1))
        self.add(ACCOUNT, row(impressions=3, read_to_end=1))
        exported = self.store.export(ACCOUNT)
        self.assertEqual(
            exported["rows"],
            [{"feed_id": 1, "day": "2026-11-28", "impressions": 5, "opens": 1, "read_to_end": 1, "stars": 0}],
        )

    def test_accounts_are_isolated_and_reset_only_affects_one(self) -> None:
        self.add(ACCOUNT, row(impressions=2))
        self.add(OTHER, row(impressions=7))
        self.assertEqual(self.store.reset(ACCOUNT), 1)
        self.assertEqual(self.store.export(ACCOUNT)["rows"], [])
        self.assertEqual(self.store.export(OTHER)["rows"][0]["impressions"], 7)

    def test_adopt_moves_a_former_digest_without_losing_or_repeating_anything(self) -> None:
        batch = parse_signals_payload(payload(row(impressions=2)), today=TODAY)
        self.store.add(OTHER, batch, "batch-0001")
        self.add(OTHER, row(feed_id=2, opens=4))
        self.add(ACCOUNT, row(impressions=3, stars=1))
        self.store.save_states(OTHER, {1: "low", 2: "high"}, {})
        self.store.save_states(ACCOUNT, {1: "medium"}, {})
        self.assertEqual(len(self.store.counts(ACCOUNT)), 1)  # cached: the move must invalidate it

        self.assertEqual(self.store.adopt([OTHER, ACCOUNT], ACCOUNT), 5)

        self.assertEqual(self.store.export(ACCOUNT)["rows"], [row(impressions=5, stars=1), row(feed_id=2, opens=4)])
        self.assertEqual(self.store.states(ACCOUNT), {1: "medium", 2: "high"})
        self.assertFalse(self.store.add(ACCOUNT, batch, "batch-0001"))  # a retry after the move is not counted again
        self.assertEqual((self.store.counts(OTHER), self.store.states(OTHER)), ([], {}))
        self.assertEqual(self.store.adopt([OTHER], ACCOUNT), 0)

    def test_adopt_can_be_undone_and_keeps_the_counter_limit(self) -> None:
        self.add(ACCOUNT, row(impressions=2))
        self.store.adopt([ACCOUNT], OTHER)
        self.store.adopt([OTHER], ACCOUNT)
        self.assertEqual(self.store.export(ACCOUNT)["rows"], [row(impressions=2)])
        with closing(sqlite3.connect(self.path)) as conn, conn:
            conn.execute("UPDATE signals SET impressions = ?", (MAX_COUNT * 10,))
        self.add(OTHER, row(impressions=9))
        self.store.adopt([OTHER], ACCOUNT)
        self.assertEqual(self.store.export(ACCOUNT)["rows"][0]["impressions"], MAX_COUNT * 10)

    def test_orphan_feeds_are_purged(self) -> None:
        self.add(ACCOUNT, row(feed_id=1, impressions=2), row(feed_id=2, impressions=2))
        self.store.purge_unsubscribed(ACCOUNT, {2})
        self.assertEqual([r["feed_id"] for r in self.store.export(ACCOUNT)["rows"]], [2])

    def test_retention_prunes_old_rows(self) -> None:
        self.add(ACCOUNT, row(impressions=1))
        with closing(sqlite3.connect(self.path)) as conn, conn:
            conn.execute("UPDATE signals SET day = '2026-01-01'")
        self.assertEqual(self.store.prune(TODAY), 1)
        self.assertGreater((TODAY - date(2026, 1, 1)).days, RETENTION_DAYS)

    def test_schema_has_no_entry_level_columns(self) -> None:
        with closing(sqlite3.connect(self.path)) as conn:
            columns = {r[1] for r in conn.execute("PRAGMA table_info(signals)")}
        self.assertEqual(
            columns, {"account_digest", "feed_id", "day", "impressions", "opens", "read_to_end", "stars"}
        )

    def test_batch_id_is_processed_once_per_account(self) -> None:
        rows = parse_signals_payload(payload(row(impressions=2)), today=TODAY)
        self.assertTrue(self.store.add(ACCOUNT, rows, "batch-0001"))
        self.assertFalse(self.store.add(ACCOUNT, rows, "batch-0001"))
        self.assertTrue(self.store.add(OTHER, rows, "batch-0001"))
        self.assertEqual(self.store.export(ACCOUNT)["rows"][0]["impressions"], 2)

    def test_batch_ids_are_kept_8_days_and_pruned_by_prune(self) -> None:
        now = [datetime(2026, 11, 28, 12, tzinfo=timezone.utc)]
        mono = [0.0]
        store = SignalStore(Path(self.tmp.name) / "b.sqlite3", clock=lambda: now[0], monotonic=lambda: mono[0])
        rows = parse_signals_payload(payload(row(impressions=1)), today=TODAY)
        store.add(ACCOUNT, rows, "batch-0001")
        now[0] += timedelta(days=7, hours=23)  # still inside the 8-day window
        store.prune(TODAY)
        self.assertFalse(store.add(ACCOUNT, rows, "batch-0001"))
        now[0] += timedelta(days=1)
        store.prune(TODAY)
        self.assertTrue(store.add(ACCOUNT, rows, "batch-0001"))

    def test_counts_are_cached_briefly_and_invalidated_by_writes_to_that_account(self) -> None:
        mono = [0.0]
        store = SignalStore(Path(self.tmp.name) / "c.sqlite3", monotonic=lambda: mono[0])
        store.add(ACCOUNT, parse_signals_payload(payload(row(impressions=1)), today=TODAY))
        self.assertEqual(store.counts(ACCOUNT)[0].impressions, 1)
        with closing(sqlite3.connect(Path(self.tmp.name) / "c.sqlite3")) as conn, conn:
            conn.execute("UPDATE signals SET impressions = 50")  # outside the store: only visible after the TTL
        self.assertEqual(store.counts(ACCOUNT)[0].impressions, 1)
        store.add(OTHER, parse_signals_payload(payload(row(impressions=1)), today=TODAY))
        self.assertEqual(store.counts(ACCOUNT)[0].impressions, 1)  # other account's write keeps this cache
        store.add(ACCOUNT, parse_signals_payload(payload(row(impressions=1)), today=TODAY))
        self.assertEqual(store.counts(ACCOUNT)[0].impressions, 51)
        with closing(sqlite3.connect(Path(self.tmp.name) / "c.sqlite3")) as conn, conn:
            conn.execute("UPDATE signals SET impressions = 7 WHERE account_digest = ?", (ACCOUNT,))
        mono[0] += 60
        self.assertEqual(store.counts(ACCOUNT)[0].impressions, 7)

    def test_reads_do_not_wait_for_the_writer_lock(self) -> None:
        self.add(ACCOUNT, row(impressions=2))
        with self.store._lock:
            self.assertEqual(self.store.counts(ACCOUNT)[0].impressions, 2)
            self.assertEqual(len(self.store.export(ACCOUNT)["rows"]), 1)
            self.store.ping()

    def test_existing_database_without_batch_table_is_upgraded(self) -> None:
        path = Path(self.tmp.name) / "old.sqlite3"
        with closing(sqlite3.connect(path)) as conn, conn:
            conn.execute("CREATE TABLE signals (account_digest TEXT NOT NULL, feed_id INTEGER NOT NULL, day TEXT NOT NULL, "
                         "impressions INTEGER NOT NULL DEFAULT 0, opens INTEGER NOT NULL DEFAULT 0, "
                         "read_to_end INTEGER NOT NULL DEFAULT 0, stars INTEGER NOT NULL DEFAULT 0, "
                         "PRIMARY KEY (account_digest, feed_id, day))")
        store = SignalStore(path)
        self.assertTrue(store.add(ACCOUNT, parse_signals_payload(payload(row()), today=TODAY), "batch-0001"))

    def stored_states(self, account=ACCOUNT):
        with closing(sqlite3.connect(self.path)) as conn:
            return {
                r[0]: (r[1], r[2])
                for r in conn.execute(
                    "SELECT feed_id, state, updated_at FROM affinity_states WHERE account_digest = ?", (account,)
                )
            }

    def test_states_round_trip_and_only_changes_are_written(self) -> None:
        times = iter(datetime(2026, 11, 28, 12, minute, tzinfo=timezone.utc) for minute in range(60))
        store = SignalStore(self.path, clock=lambda: next(times))
        self.assertEqual(store.states(ACCOUNT), {})
        self.assertEqual(store.save_states(ACCOUNT, {1: "neutral", 2: "preferred"}, {}), 2)
        first = self.stored_states()
        self.assertEqual(store.states(ACCOUNT), {1: "neutral", 2: "preferred"})
        self.assertEqual(store.save_states(ACCOUNT, {1: "neutral", 2: "rarely_opened"}, store.states(ACCOUNT)), 1)
        second = self.stored_states()
        self.assertEqual(second[1], first[1])  # untouched row keeps its timestamp
        self.assertEqual(second[2][0], "rarely_opened")
        self.assertNotEqual(second[2][1], first[2][1])
        self.assertEqual(store.states(OTHER), {})  # accounts are isolated

    def test_unchanged_states_never_take_the_writer_lock(self) -> None:
        self.store.save_states(ACCOUNT, {1: "neutral"}, {})
        with self.store._lock:
            self.assertEqual(self.store.save_states(ACCOUNT, {1: "neutral"}, {1: "neutral"}), 0)

    def test_feeds_that_disappear_lose_their_state(self) -> None:
        self.store.save_states(ACCOUNT, {1: "preferred", 2: "neutral"}, {})
        self.assertEqual(self.store.save_states(ACCOUNT, {2: "neutral"}, {1: "preferred", 2: "neutral"}), 1)
        self.assertEqual(self.store.states(ACCOUNT), {2: "neutral"})

    def test_reset_and_purge_delete_states_too(self) -> None:
        self.add(ACCOUNT, row(feed_id=1, impressions=2), row(feed_id=2, impressions=2))
        self.add(OTHER, row(feed_id=1, impressions=2))
        self.store.save_states(ACCOUNT, {1: "preferred", 2: "neutral", 3: "neutral"}, {})
        self.store.save_states(OTHER, {1: "preferred"}, {})
        self.store.purge_unsubscribed(ACCOUNT, {2})
        self.assertEqual(self.store.states(ACCOUNT), {2: "neutral"})  # feed 3 had a state but no rows: gone as well
        self.assertEqual(self.store.reset(ACCOUNT), 1)
        self.assertEqual(self.store.states(ACCOUNT), {})
        self.assertEqual(self.store.states(OTHER), {1: "preferred"})
        self.assertEqual(len(self.store.export(OTHER)["rows"]), 1)

    def test_purge_with_nothing_orphaned_takes_no_writer_lock(self) -> None:
        self.add(ACCOUNT, row(feed_id=1, impressions=2))
        self.store.save_states(ACCOUNT, {1: "neutral"}, {})
        with self.store._lock:
            self.assertEqual(self.store.purge_unsubscribed(ACCOUNT, {1, 2}), 0)

    def test_counts_cache_is_untouched_by_state_writes_and_invalidated_by_reset(self) -> None:
        mono = [0.0]
        path = Path(self.tmp.name) / "c2.sqlite3"
        store = SignalStore(path, monotonic=lambda: mono[0])
        store.add(ACCOUNT, parse_signals_payload(payload(row(impressions=1)), today=TODAY))
        self.assertEqual(store.counts(ACCOUNT)[0].impressions, 1)
        with closing(sqlite3.connect(path)) as conn, conn:
            conn.execute("UPDATE signals SET impressions = 50")  # visible only once the cache is invalidated
        store.save_states(ACCOUNT, {1: "neutral"}, {})
        self.assertEqual(store.counts(ACCOUNT)[0].impressions, 1)  # a state write keeps the cache
        store.reset(ACCOUNT)
        self.assertEqual(store.counts(ACCOUNT), [])

    def test_existing_database_without_states_table_is_upgraded_in_place(self) -> None:
        path = Path(self.tmp.name) / "legacy.sqlite3"
        SignalStore(path).add(ACCOUNT, parse_signals_payload(payload(row(impressions=3)), today=TODAY))
        with closing(sqlite3.connect(path)) as conn, conn:
            conn.execute("DROP TABLE affinity_states")
            conn.execute("PRAGMA user_version = 0")  # what the release before versioning left behind
        store = SignalStore(path)
        self.assertEqual(store.states(ACCOUNT), {})
        self.assertEqual(store.counts(ACCOUNT)[0].impressions, 3)  # existing data is kept
        self.assertEqual(store.save_states(ACCOUNT, {1: "neutral"}, {}), 1)

    def test_states_table_holds_no_entry_level_data(self) -> None:
        with closing(sqlite3.connect(self.path)) as conn:
            columns = {r[1] for r in conn.execute("PRAGMA table_info(affinity_states)")}
        self.assertEqual(columns, {"account_digest", "feed_id", "state", "updated_at"})

    def test_counts_for_affinity(self) -> None:
        self.add(ACCOUNT, row(impressions=4, opens=2))
        counts = self.store.counts(ACCOUNT)
        self.assertEqual((counts[0].feed_id, counts[0].impressions, counts[0].opens), (1, 4, 2))


if __name__ == "__main__":
    unittest.main()
