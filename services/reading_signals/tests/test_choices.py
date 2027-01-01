"""Tests of the reader's choices store and routes (ADR 0006), including the contract replay.

The contract file `choices_contract.json` is plain data: the app's tests replay the same file against their
own imitation of the server, so nothing here may depend on app internals. `"$epoch"` in the file stands for
the epoch the server gave in the last answer.
"""

from __future__ import annotations

import http.client
import json
import logging
import os
import socket
import sqlite3
import tempfile
import threading
import unittest
import urllib.error
import urllib.request
from contextlib import closing
from datetime import date, datetime, timedelta, timezone
from http.server import ThreadingHTTPServer
from pathlib import Path
from unittest import mock

from services.article_intel_auth.auth import AuthenticatedPrincipal
from services.article_intel_auth.errors import AuthError
from services.article_intel_auth.origin import OriginPolicy
from services.reading_signals import choices as choices_module
from services.reading_signals.choices import (
    MAX_CHANGES,
    MAX_VALUE_BYTES,
    PURGE_RETENTION_DAYS,
    ChoicesEnvelopeError,
    ChoicesError,
    ChoicesStore,
    parse_sync_request,
)
from services.reading_signals.logfmt import JsonFormatter
from services.reading_signals.maintenance import backup_database
from services.reading_signals.server import LOGGER, ServerSettings, account_digest, make_handler
from services.reading_signals.store import SchemaTooNewError, SignalStore

ORIGIN = "https://newsflux.example"
BASE = "https://miniflux.example"
FORMER_BASE = "https://former.example"
ACCOUNT = "a" * 64
OTHER = "b" * 64
TODAY = date(2027, 1, 1)
NOW = 1_798_800_000_000  # 2027-01-01T10:40:00Z
CONTRACT = Path(__file__).parent / "choices_contract.json"


def change(kind="pin", key="42", base=0, at=NOW, value=True):
    return {"kind": kind, "key": key, "base": base, "at": at, "value": value}


def sync_body(epoch=None, since=0, changes=()):
    return {"schema": 1, "epoch": epoch, "since": since, "joined": epoch is not None, "changes": list(changes)}


class FakeAuth:
    def __init__(self) -> None:
        self.origin_policy = OriginPolicy([ORIGIN])

    def authenticate(self, *, api_key, claimed_miniflux_base_url, request_origin, request_is_secure, **_):
        if request_is_secure is not True:
            raise AuthError("https_required", 400)
        self.origin_policy.validate_origin(request_origin)
        if claimed_miniflux_base_url != BASE:
            raise AuthError("miniflux_origin_not_authorized", 403)
        users = {"key-user-1": 1, "key-user-2": 2}
        if api_key not in users:
            raise AuthError("unauthenticated", 401)
        return AuthenticatedPrincipal(miniflux_base_url=BASE, user_id=users[api_key], username="u", is_admin=False)


def http_request(base, method, path, body=None, key="key-user-1", headers=None, raw=None):
    all_headers = {
        "Origin": ORIGIN,
        "X-Forwarded-Proto": "https",
        "X-NewsFlux-Miniflux-Server": BASE,
        **({"X-Miniflux-API-Key": key} if key else {}),
        **(headers or {}),
    }
    data = raw if raw is not None else (None if body is None else json.dumps(body).encode())
    if data is not None:
        all_headers.setdefault("Content-Type", "application/json")
    request = urllib.request.Request(base + path, data=data, method=method, headers=all_headers)
    try:
        with urllib.request.urlopen(request, timeout=5) as response:
            return response.status, json.loads(response.read() or b"null"), dict(response.headers)
    except urllib.error.HTTPError as error:
        with error:
            return error.code, json.loads(error.read() or b"null"), dict(error.headers)


def start_server(directory: Path, *, page_size=200, now=None, settings=None, **handler_kwargs):
    """A real HTTP handler on an ephemeral port, with two stores in `directory`."""
    directory.mkdir(parents=True, exist_ok=True)
    clock = now if now is not None else [NOW]
    signals = SignalStore(directory / "signals.sqlite3")
    choices = ChoicesStore(directory / "reader-choices.sqlite3", page_size=page_size)
    handler = make_handler(
        store=signals,
        choices=choices,
        auth=FakeAuth(),
        settings=settings or ServerSettings(trusted_proxy_ips=frozenset({"127.0.0.1"})),
        today=lambda: TODAY,
        now_ms=lambda: clock[0],
        **handler_kwargs,
    )
    server = ThreadingHTTPServer(("127.0.0.1", 0), handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    base = f"http://127.0.0.1:{server.server_address[1]}"
    return server, base, signals, choices, clock


class EnvelopeTests(unittest.TestCase):
    def test_a_valid_envelope_parses(self) -> None:
        request = parse_sync_request(sync_body("ab" * 16, 5, [change()]))
        self.assertEqual((request.epoch, request.since, len(request.changes)), ("ab" * 16, 5, 1))
        parse_sync_request(sync_body(None, 0, []))

    def test_a_wrong_envelope_is_refused(self) -> None:
        bad = [
            [],
            {},
            {"schema": 1, "epoch": None, "since": 0, "joined": False},
            {"schema": 1, "epoch": None, "since": 0, "changes": []},
            {"schema": 1, "epoch": "e", "since": 0, "joined": 1, "changes": []},
            {"schema": 1, "epoch": None, "since": 0, "joined": True, "changes": []},
            {"schema": 1, "epoch": None, "since": 3, "joined": False, "changes": []},
            {"schema": 1, "epoch": None, "since": 0, "joined": False, "changes": [], "extra": 1},
            {"schema": 2, "epoch": None, "since": 0, "joined": False, "changes": []},
            {"schema": True, "epoch": None, "since": 0, "joined": False, "changes": []},
            {"schema": 1, "epoch": 5, "since": 0, "joined": False, "changes": []},
            {"schema": 1, "epoch": "x" * 65, "since": 0, "joined": False, "changes": []},
            {"schema": 1, "epoch": None, "since": -1, "joined": False, "changes": []},
            {"schema": 1, "epoch": None, "since": 1.5, "joined": False, "changes": []},
            {"schema": 1, "epoch": None, "since": True, "joined": False, "changes": []},
            {"schema": 1, "epoch": None, "since": 0, "joined": False, "changes": {}},
            {"schema": 1, "epoch": None, "since": 0, "joined": False, "changes": [{"kind": "pin"}]},
            {"schema": 1, "epoch": None, "since": 0, "joined": False,
             "changes": [{"kind": "pin", "key": "1", "base": 0, "at": 1, "value": 1, "x": 2}]},
            {"schema": 1, "epoch": None, "since": 0, "joined": False, "changes": ["nope"]},
            {"schema": 1, "epoch": None, "since": 0, "joined": False, "changes": [change()] * (MAX_CHANGES + 1)},
            # each item once per request
            {"schema": 1, "epoch": None, "since": 0, "joined": False, "changes": [change(), change(value=False)]},
        ]
        for payload in bad:
            with self.subTest(payload=payload):
                with self.assertRaises(ChoicesEnvelopeError):
                    parse_sync_request(payload)


class StoreCase(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.dir = Path(self.tmp.name)
        self.path = self.dir / "reader-choices.sqlite3"
        self.store = ChoicesStore(self.path, clock=lambda: datetime(2027, 1, 1, tzinfo=timezone.utc))

    def sync(self, account=ACCOUNT, epoch=None, since=0, changes=(), now_ms=NOW):
        return self.store.sync(account, epoch, since, list(changes), now_ms)

    def raw(self, sql, *args):
        with closing(sqlite3.connect(self.path)) as conn:
            return conn.execute(sql, args).fetchall()


class StoreTests(StoreCase):
    def test_first_sync_creates_the_account_and_echoes_the_change(self) -> None:
        answer = self.sync(changes=[change()])
        self.assertEqual(len(answer["epoch"]), 32)
        self.assertEqual(answer["cursor"], 1)
        self.assertEqual(answer["items"], [{"kind": "pin", "key": "42", "rev": 1, "at": NOW, "value": True}])
        self.assertEqual((answer["more"], answer["conflicts"], answer["refused"]), (False, [], []))
        self.assertEqual(self.raw("SELECT cause, rev, purged_rev FROM choices_accounts"), [("new", 1, 0)])

    def test_unknown_account_with_an_epoch_is_a_resync_and_creates_nothing(self) -> None:
        with self.assertRaises(ChoicesError) as caught:
            self.sync(epoch="ab" * 16)
        self.assertEqual(caught.exception.reason, "resync")
        self.assertTrue(caught.exception.resync)
        self.assertFalse(caught.exception.erased)
        self.assertEqual(self.raw("SELECT * FROM choices_accounts"), [])

    def test_joining_goes_on_page_by_page_whatever_was_forgotten(self) -> None:
        store = ChoicesStore(self.dir / "join.sqlite3", page_size=2)
        store.sync(ACCOUNT, None, 0, [change(key=key) for key in "12345"], NOW)
        store.sync(ACCOUNT, None, 0, [change(key="5", base=5, value=None)], NOW)
        store.prune(date(2029, 1, 1))  # the deletion, rev 6, is forgotten
        first = store.sync(ACCOUNT, None, 0, [], NOW)
        second = store.sync(ACCOUNT, first["epoch"], first["cursor"], [], NOW, joined=False)
        self.assertEqual([i["key"] for i in first["items"] + second["items"]], ["1", "2", "3", "4"])
        self.assertEqual((first["more"], second["more"], second["cursor"]), (True, False, 6))
        self.assertEqual(first["epoch"], second["epoch"])
        self.assertEqual(store.sync(ACCOUNT, second["epoch"], 6, [], NOW)["items"], [])
        for since in (0, 2, 5):  # who had agreed on something may show what was deleted
            with self.subTest(since=since), self.assertRaises(ChoicesError) as caught:
                store.sync(ACCOUNT, first["epoch"], since, [], NOW)
            self.assertEqual(caught.exception.reason, "resync")

    def test_erased_between_two_pages_is_told_to_the_one_that_is_joining(self) -> None:
        store = ChoicesStore(self.dir / "erased.sqlite3", page_size=2)
        first = store.sync(ACCOUNT, None, 0, [change(key=key) for key in "123"], NOW)
        store.reset(ACCOUNT)
        with self.assertRaises(ChoicesError) as caught:
            store.sync(ACCOUNT, first["epoch"], first["cursor"], [], NOW, joined=False)
        self.assertEqual(caught.exception.reason, "erased")

    def test_another_epoch_is_erased_only_when_the_cause_is_erased(self) -> None:
        answer = self.sync(changes=[change()])
        with self.assertRaises(ChoicesError) as caught:
            self.sync(epoch="cd" * 16)
        self.assertEqual(caught.exception.reason, "resync")  # the cause is still "new"
        self.store.reset(ACCOUNT)
        with self.assertRaises(ChoicesError) as caught:
            self.sync(epoch=answer["epoch"])
        self.assertEqual(caught.exception.reason, "erased")
        self.assertTrue(caught.exception.erased)

    def test_a_409_stores_nothing_of_the_request(self) -> None:
        answer = self.sync(changes=[change()])
        with self.assertRaises(ChoicesError):
            self.sync(epoch=answer["epoch"], since=99, changes=[change(key="9")])
        self.assertEqual(self.raw("SELECT kind, key, rev FROM choices"), [("pin", "42", 1)])
        self.assertEqual(self.raw("SELECT rev FROM choices_accounts"), [(1,)])

    def test_since_above_rev_starts_a_restored_epoch_and_resyncs(self) -> None:
        answer = self.sync(changes=[change()])
        with self.assertRaises(ChoicesError) as caught:
            self.sync(epoch=answer["epoch"], since=99)
        self.assertEqual(caught.exception.reason, "resync")
        epoch, cause, rev = self.raw("SELECT epoch, cause, rev FROM choices_accounts")[0]
        self.assertEqual((cause, rev), ("restored", 1))
        self.assertNotEqual(epoch, answer["epoch"])
        with self.assertRaises(ChoicesError):  # the old epoch now gets resync (cause restored)
            self.sync(epoch=answer["epoch"], since=0)
        rejoined = self.sync(epoch=None, since=0)
        self.assertEqual(rejoined["epoch"], epoch)
        self.assertEqual([i["rev"] for i in rejoined["items"]], [1])

    def test_since_below_purged_rev_resyncs_and_keeps_the_epoch(self) -> None:
        answer = self.sync(changes=[change(), change(key="7")])
        with closing(sqlite3.connect(self.path)) as conn, conn:
            conn.execute("UPDATE choices_accounts SET purged_rev = 2")
        with self.assertRaises(ChoicesError) as caught:
            self.sync(epoch=answer["epoch"], since=1)
        self.assertEqual(caught.exception.reason, "resync")
        self.assertEqual(self.raw("SELECT epoch, cause FROM choices_accounts"), [(answer["epoch"], "new")])
        self.assertEqual(self.sync(epoch=answer["epoch"], since=2)["cursor"], 2)

    def test_a_change_stores_only_with_the_right_base(self) -> None:
        answer = self.sync(changes=[change()])
        conflict = self.sync(epoch=answer["epoch"], since=1, changes=[change(base=7, value=False)])
        self.assertEqual(conflict["conflicts"], [{"kind": "pin", "key": "42", "rev": 1, "at": NOW, "value": True}])
        self.assertEqual(conflict["items"], [])
        self.assertEqual(self.raw("SELECT rev FROM choices_accounts"), [(1,)])
        stored = self.sync(epoch=answer["epoch"], since=1, changes=[change(base=1, value=False)])
        self.assertEqual(stored["items"], [{"kind": "pin", "key": "42", "rev": 2, "at": NOW, "value": False}])
        self.assertEqual(stored["cursor"], 2)

    def test_a_change_equal_to_the_stored_value_still_gets_a_new_rev(self) -> None:
        answer = self.sync(changes=[change()])
        again = self.sync(epoch=answer["epoch"], since=1, changes=[change(base=1, value=True)])
        self.assertEqual(again["items"][0]["rev"], 2)

    def test_a_deletion_of_an_unknown_item_stores_nothing_and_is_not_refused(self) -> None:
        answer = self.sync(changes=[change(value=None)])
        self.assertEqual((answer["items"], answer["conflicts"], answer["refused"], answer["cursor"]), ([], [], [], 0))
        self.assertEqual(self.raw("SELECT * FROM choices"), [])

    def test_a_deletion_keeps_the_row_and_a_later_change_conflicts_with_it(self) -> None:
        answer = self.sync(changes=[change()])
        deleted = self.sync(epoch=answer["epoch"], since=1, changes=[change(base=1, value=None)])
        self.assertEqual(deleted["items"], [{"kind": "pin", "key": "42", "rev": 2, "at": NOW, "value": None}])
        self.assertEqual(self.raw("SELECT rev, value FROM choices"), [(2, None)])
        conflict = self.sync(epoch=answer["epoch"], since=2, changes=[change(base=1, value=True)])
        self.assertEqual(conflict["conflicts"], [{"kind": "pin", "key": "42", "rev": 2, "at": NOW, "value": None}])

    def test_a_future_at_is_stored_as_the_servers_now(self) -> None:
        answer = self.sync(changes=[change(at=NOW + 3_600_000)])
        self.assertEqual(answer["items"][0]["at"], NOW)

    def test_bad_changes_are_refused_invalid_and_the_others_are_stored(self) -> None:
        big = "x" * (MAX_VALUE_BYTES + 1)
        answer = self.sync(changes=[
            change(kind="Pin"), change(kind="a" * 33), change(kind="pin!"),
            change(key=""), change(key="k" * 301), change(key=5),
            change(base=-1), change(base="0"), change(base=True),
            change(at=-1), change(at=1.5), change(at="now"),
            change(value=big),
            change(key="ok", base=0),
        ])
        self.assertEqual(answer["cursor"], 1)
        self.assertEqual([i["key"] for i in answer["items"]], ["ok"])
        self.assertEqual(len(answer["refused"]), 13)
        for entry in answer["refused"]:
            self.assertEqual(entry["reason"], "invalid")
            self.assertNotIn("value", entry)  # values are never echoed
        self.assertEqual(self.raw("SELECT key FROM choices"), [("ok",)])

    def test_a_value_of_exactly_64_kib_is_accepted(self) -> None:
        value = "x" * (MAX_VALUE_BYTES - 2)  # plus the two quotes of the compact JSON
        answer = self.sync(changes=[change(key="big", value=value)])
        self.assertEqual(answer["refused"], [])
        self.assertEqual(answer["items"][0]["value"], value)

    def test_half_an_emoji_is_kept_in_a_value_and_refused_in_a_key(self) -> None:
        # JavaScript cuts text by UTF-16 units: the words before a highlight can begin with half an emoji.
        value = {"prefix": "\ude00 news", "suffix": "caf\u00e9 \ud83d"}
        answer = self.sync(changes=[change(key="a", value=value), change(key="word:\ud83d")])
        self.assertEqual(answer["items"][0]["value"], value)
        self.assertEqual(json.loads(json.dumps(answer["refused"])), [
            {"kind": "pin", "key": "word:\ud83d", "reason": "invalid"}])
        self.assertEqual(self.sync()["items"][0]["value"], value)

    def test_the_limits_count_every_change_of_the_same_request(self) -> None:
        with mock.patch.object(choices_module, "MAX_ITEMS", 2), mock.patch.object(choices_module, "MAX_ROWS", 3):
            answer = self.sync(changes=[change(key=key) for key in ("1", "2", "3")])
            self.assertEqual([item["key"] for item in answer["refused"]], ["3"])
            # A deletion makes room for one more live item in the same request, but its row stays.
            answer = self.sync(epoch=answer["epoch"], since=2, changes=[
                change(key="1", base=1, value=None), change(key="3")])
            self.assertEqual(answer["refused"], [])
            answer = self.sync(epoch=answer["epoch"], since=4, changes=[
                change(key="2", base=2, value=None), change(key="4")])
            self.assertEqual([item["key"] for item in answer["refused"]], ["4"])

    def test_account_limits_refuse_full_but_never_a_deletion_or_a_non_growing_change(self) -> None:
        answer = self.sync(changes=[change(key="one", value="aaaa")])
        epoch = answer["epoch"]
        with mock.patch.object(choices_module, "MAX_ITEMS", 1), \
                mock.patch.object(choices_module, "MAX_ROWS", 2), \
                mock.patch.object(choices_module, "MAX_TOTAL_VALUE_BYTES", 10):
            full = self.sync(epoch=epoch, since=1, changes=[change(key="two", value="bb")])
            self.assertEqual(full["refused"], [{"kind": "pin", "key": "two", "reason": "full"}])
            grown = self.sync(epoch=epoch, since=1, changes=[change(key="one", base=1, value="c" * 20)])
            self.assertEqual(grown["refused"], [{"kind": "pin", "key": "one", "reason": "full"}])
            smaller = self.sync(epoch=epoch, since=1, changes=[change(key="one", base=1, value="z")])
            self.assertEqual(smaller["refused"], [])
            self.assertEqual(smaller["items"][0]["value"], "z")
            deleted = self.sync(epoch=epoch, since=2, changes=[change(key="one", base=2, value=None)])
            self.assertEqual(deleted["refused"], [])  # a deletion is never refused
            self.assertEqual(deleted["items"][0]["value"], None)

    def test_paging_by_count_with_a_small_page(self) -> None:
        store = ChoicesStore(self.dir / "paged.sqlite3", page_size=2)
        answer = store.sync(ACCOUNT, None, 0, [change(key=str(i)) for i in range(5)], NOW)
        self.assertEqual([i["rev"] for i in answer["items"]], [1, 2])
        self.assertTrue(answer["more"])
        self.assertEqual(answer["cursor"], 2)
        second = store.sync(ACCOUNT, answer["epoch"], 2, [], NOW)
        self.assertEqual([i["rev"] for i in second["items"]], [3, 4])
        self.assertTrue(second["more"])
        third = store.sync(ACCOUNT, answer["epoch"], 4, [], NOW)
        self.assertEqual([i["rev"] for i in third["items"]], [5])
        self.assertFalse(third["more"])
        self.assertEqual(third["cursor"], 5)

    def test_paging_by_value_bytes_always_keeps_at_least_one_item(self) -> None:
        store = ChoicesStore(self.dir / "bytes.sqlite3", page_size=200, page_bytes=100)
        answer = store.sync(ACCOUNT, None, 0, [change(key="a", value="x" * 90), change(key="b", value="y" * 90)], NOW)
        self.assertEqual([i["key"] for i in answer["items"]], ["a"])  # one oversized item still fits alone
        self.assertTrue(answer["more"])
        self.assertEqual(answer["cursor"], 1)

    def test_a_page_is_measured_as_it_travels(self) -> None:
        store = ChoicesStore(self.dir / "accents.sqlite3", page_bytes=4_000)
        store.sync(ACCOUNT, None, 0, [change(key=str(key), value="\u00e3" * 400) for key in range(5)], NOW)
        answer = store.sync(ACCOUNT, None, 0, [], NOW)
        self.assertEqual(len(answer["items"]), 1)  # 400 letters with a tilde are 800 bytes here and 2,400 on the way
        self.assertTrue(answer["more"])

    def test_reset_deletes_every_item_and_marks_the_next_epoch_erased(self) -> None:
        answer = self.sync(changes=[change(), change(key="7")])
        self.assertEqual(self.store.reset(ACCOUNT), 2)
        epoch, cause, rev = self.raw("SELECT epoch, cause, rev FROM choices_accounts")[0]
        self.assertEqual((cause, rev), ("erased", 2))  # revisions are never reused
        self.assertNotEqual(epoch, answer["epoch"])
        self.assertEqual(self.raw("SELECT * FROM choices"), [])
        self.assertEqual(self.store.reset(ACCOUNT), 0)
        self.assertEqual(self.store.reset(OTHER), 0)  # an unknown account is not created

    def test_revisions_are_gapless_per_stored_change_and_never_reused(self) -> None:
        answer = self.sync(changes=[change(), change(key="7")])
        self.sync(epoch=answer["epoch"], since=2, changes=[change(base=99), change(key="8", base=0, value=None)])
        # the conflict and the silent deletion consumed no revision
        stored = self.sync(epoch=answer["epoch"], since=2, changes=[change(key="9")])
        self.assertEqual(stored["items"][0]["rev"], 3)
        self.store.reset(ACCOUNT)
        after = self.sync(changes=[change(key="10")])
        self.assertEqual(after["items"][0]["rev"], 4)

    def test_concurrent_syncs_keep_the_revisions_gapless(self) -> None:
        answer = self.sync(changes=[change()])
        epoch = answer["epoch"]
        errors = []

        def worker(index: int) -> None:
            try:
                self.store.sync(ACCOUNT, epoch, 1, [change(key=str(index), base=0)], NOW)
            except Exception as exc:  # pragma: no cover - the assertion below reports it
                errors.append(exc)

        threads = [threading.Thread(target=worker, args=(i,)) for i in range(8)]
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join()
        self.assertEqual(errors, [])
        revs = sorted(rev for (rev,) in self.raw("SELECT rev FROM choices"))
        self.assertEqual(revs, list(range(1, 10)))
        self.assertEqual(self.raw("SELECT rev FROM choices_accounts"), [(9,)])

    def test_prune_forgets_old_deletions_and_raises_purged_rev_without_lowering_it(self) -> None:
        answer = self.sync(changes=[change(), change(key="7")])
        old_day = (TODAY - timedelta(days=PURGE_RETENTION_DAYS + 1)).isoformat()
        with closing(sqlite3.connect(self.path)) as conn, conn:
            conn.execute("UPDATE choices SET value = NULL, day = ? WHERE key = '42'", (old_day,))
            conn.execute("UPDATE choices_accounts SET purged_rev = 1")
        self.assertEqual(self.store.prune(TODAY), 1)
        self.assertEqual(self.raw("SELECT purged_rev FROM choices_accounts"), [(1,)])  # never lowered
        with closing(sqlite3.connect(self.path)) as conn, conn:
            conn.execute("UPDATE choices SET value = NULL, day = ? WHERE key = '7'", (old_day,))
        self.assertEqual(self.store.prune(TODAY), 1)
        self.assertEqual(self.raw("SELECT purged_rev FROM choices_accounts"), [(2,)])
        self.assertEqual(self.raw("SELECT * FROM choices"), [])
        # a recent deletion is kept
        self.sync(epoch=answer["epoch"], since=2, changes=[change(key="5", base=0, value="v")])
        self.sync(epoch=answer["epoch"], since=3, changes=[change(key="5", base=3, value=None)])
        self.assertEqual(self.store.prune(TODAY), 0)
        self.assertEqual(self.raw("SELECT key, value FROM choices"), [("5", None)])

    def test_adopt_moves_the_choices_only_when_the_current_account_has_none(self) -> None:
        answer = self.sync(account=OTHER, changes=[change()])
        self.assertEqual(self.store.adopt([OTHER], ACCOUNT), 1)
        self.assertEqual(self.raw("SELECT account_digest, epoch, cause, rev FROM choices_accounts"),
                         [(ACCOUNT, answer["epoch"], "new", 1)])
        self.assertEqual(self.raw("SELECT account_digest, key, rev FROM choices"), [(ACCOUNT, "42", 1)])
        self.assertEqual(self.raw("SELECT * FROM choices_accounts WHERE account_digest = ?", OTHER), [])
        self.assertEqual(self.store.adopt([OTHER], ACCOUNT), 0)  # already there: left alone
        own = self.sync(changes=[change(key="mine")])
        self.assertEqual(self.store.adopt([OTHER], ACCOUNT), 0)
        self.assertEqual(self.sync(epoch=own["epoch"], since=2)["cursor"], 2)

    def test_adopt_of_several_former_addresses_drops_nothing(self) -> None:
        third = "c" * 64
        kept = self.sync(account=OTHER, changes=[change(key="both", value=1), change(key="a")])
        self.sync(account=third, changes=[change(key="both", value=2)])
        self.sync(account=third, changes=[change(key="only-in-c")])
        self.assertEqual(self.store.adopt([OTHER, third], ACCOUNT), 3)
        joined = self.sync()
        self.assertEqual({i["key"]: i["value"] for i in joined["items"]}, {"both": 1, "a": True, "only-in-c": True})
        self.assertEqual(joined["cursor"], 3)
        self.assertEqual(self.raw("SELECT account_digest FROM choices_accounts"), [(ACCOUNT,)])
        # Who knew the larger one goes on from where they were.
        news = self.sync(epoch=kept["epoch"], since=2)
        self.assertEqual([i["key"] for i in news["items"]], ["only-in-c"])

    def test_schema_version_index_and_file_modes(self) -> None:
        self.assertEqual(self.raw("PRAGMA user_version"), [(1,)])
        names = {row[0] for row in self.raw("SELECT name FROM sqlite_master WHERE type IN ('table', 'index')")}
        self.assertTrue({"choices_accounts", "choices", "choices_rev"} <= names)
        self.assertEqual(os.stat(self.path).st_mode & 0o777, 0o600)

    def test_a_database_from_a_newer_release_is_refused(self) -> None:
        with closing(sqlite3.connect(self.path)) as conn:
            conn.execute("PRAGMA user_version = 2")
        with self.assertRaises(SchemaTooNewError):
            ChoicesStore(self.path)

    def test_erased_values_are_overwritten_in_the_file(self) -> None:
        secret = "unique-secret-value-9f3c1a"
        self.sync(changes=[change(value=secret)])
        self.store.reset(ACCOUNT)
        self.store.checkpoint()
        self.assertNotIn(secret.encode(), self.path.read_bytes())
        wal = Path(str(self.path) + "-wal")
        if wal.exists():
            self.assertNotIn(secret.encode(), wal.read_bytes())

    def test_ping_and_checkpoint(self) -> None:
        self.store.ping()
        gone = ChoicesStore(self.dir / "gone.sqlite3")
        (self.dir / "gone.sqlite3").unlink()
        with self.assertRaises(sqlite3.OperationalError):  # an empty file in its place is not a healthy database
            gone.ping()
        self.sync(changes=[change()])
        self.store.checkpoint()


class CopyTests(StoreCase):
    """A backup says of itself that it is a copy, so putting one back is noticed at the next start."""

    def reopen(self) -> ChoicesStore:
        return ChoicesStore(self.path, clock=lambda: datetime(2027, 1, 1, tzinfo=timezone.utc))

    def put_back(self, backup: Path) -> ChoicesStore:
        for suffix in ("-wal", "-shm"):
            Path(str(self.path) + suffix).unlink(missing_ok=True)
        os.replace(backup, self.path)
        return self.reopen()

    def assert_resync(self, store: ChoicesStore, epoch: str, since: int) -> None:
        with self.assertRaises(ChoicesError) as caught:
            store.sync(ACCOUNT, epoch, since, [], NOW)
        self.assertEqual(caught.exception.reason, "resync")

    def test_a_plain_restart_or_a_backup_does_not_resync(self) -> None:
        answer = self.sync(changes=[change()])
        self.store.backup(self.dir / "backups", keep=7)
        self.assertEqual(self.reopen().sync(ACCOUNT, answer["epoch"], 1, [], NOW)["epoch"], answer["epoch"])
        self.assertEqual(self.raw("SELECT cause, is_copy FROM choices_accounts"), [("new", 0)])

    def test_a_backup_put_back_makes_every_device_join_again(self) -> None:
        answer = self.sync(changes=[change()])
        backup = self.store.backup(self.dir / "backups", keep=7)
        self.sync(epoch=answer["epoch"], since=1, changes=[change(key="7")])  # written after the copy, then lost
        restored = self.put_back(backup)
        self.assertEqual(self.raw("SELECT cause, is_copy FROM choices_accounts"), [("restored", 0)])
        self.assert_resync(restored, answer["epoch"], 1)
        rejoined = restored.sync(ACCOUNT, None, 0, [], NOW)
        self.assertEqual([(i["key"], i["rev"]) for i in rejoined["items"]], [("42", 1)])  # items and revisions stay
        again = self.reopen().sync(ACCOUNT, rejoined["epoch"], 1, [], NOW)  # a restart after it is a plain one
        self.assertEqual(again["epoch"], rejoined["epoch"])

    def test_the_same_backup_put_back_twice_is_noticed_twice(self) -> None:
        self.sync(changes=[change()])
        backup = self.store.backup(self.dir / "backups", keep=7)
        kept = self.dir / "kept.sqlite3"
        kept.write_bytes(backup.read_bytes())
        epoch = self.put_back(backup).sync(ACCOUNT, None, 0, [], NOW)["epoch"]
        self.assert_resync(self.put_back(kept), epoch, 1)

    def test_an_erased_account_stays_erased_in_a_backup_put_back(self) -> None:
        answer = self.sync(changes=[change()])
        self.store.reset(ACCOUNT)
        restored = self.put_back(self.store.backup(self.dir / "backups", keep=7))
        with self.assertRaises(ChoicesError) as caught:  # away since before: it must not bring everything back
            restored.sync(ACCOUNT, answer["epoch"], 1, [], NOW)
        self.assertEqual(caught.exception.reason, "erased")


class ContractTests(unittest.TestCase):
    """Replays choices_contract.json against the real HTTP handler, with a small page (constructor argument)."""

    page_size = 2

    def test_the_contract(self) -> None:
        sequences = json.loads(CONTRACT.read_text())
        self.assertGreaterEqual(len(sequences), 9)
        for sequence in sequences:
            with self.subTest(sequence=sequence["name"]), tempfile.TemporaryDirectory() as tmp:
                self.replay(sequence, Path(tmp))

    def replay(self, sequence: dict, directory: Path) -> None:
        server, base, _, _, clock = start_server(directory, page_size=self.page_size,
                                                 former_miniflux_base_urls=frozenset({FORMER_BASE}))
        try:
            epoch = [None]

            def substitute(node):
                if isinstance(node, dict):
                    return {key: substitute(value) for key, value in node.items()}
                if isinstance(node, list):
                    return [substitute(value) for value in node]
                return epoch[0] if node == "$epoch" else node

            def matches(expected, actual) -> bool:
                if expected == "$epoch":
                    return isinstance(actual, str) and len(actual) > 0
                if isinstance(expected, dict):
                    return (isinstance(actual, dict) and set(actual) == set(expected)
                            and all(matches(expected[k], actual[k]) for k in expected))
                if isinstance(expected, list):
                    return (isinstance(actual, list) and len(actual) == len(expected)
                            and all(matches(e, a) for e, a in zip(expected, actual)))
                return expected == actual

            for step in sequence["steps"]:
                clock[0] = step["now"]
                status, answer, _ = http_request(base, "POST", step["path"], substitute(step["body"]))
                self.assertEqual(status, step["status"], f"{sequence['name']}: {step}")
                self.assertTrue(matches(step["answer"], answer), f"{sequence['name']}: {step}\n{answer}")
                if isinstance(answer, dict) and isinstance(answer.get("epoch"), str):
                    epoch[0] = answer["epoch"]
        finally:
            server.shutdown()
            server.server_close()


class ServerTests(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.dir = Path(self.tmp.name)
        self.server, self.base, self.signals, self.choices, self.clock = start_server(
            self.dir, former_miniflux_base_urls=frozenset({FORMER_BASE}))
        self.addCleanup(self.server.shutdown)
        self.addCleanup(self.server.server_close)

    def post(self, path, body=None, **kwargs):
        return http_request(self.base, "POST", path, body, **kwargs)

    def test_unknown_choices_routes_are_404(self) -> None:
        self.assertEqual(http_request(self.base, "GET", "/v1/choices/sync")[0], 404)
        self.assertEqual(self.post("/v1/choices/unknown", {})[0], 404)
        self.assertEqual(http_request(self.base, "DELETE", "/v1/choices/sync")[0], 405)

    def announce(self, path: str, length: int) -> int:
        """Only the headers of a body of `length`: a refused one is never read, so sending it would race the close."""
        connection = http.client.HTTPConnection(self.base.removeprefix("http://"), timeout=5)
        with closing(connection):
            connection.putrequest("POST", path)
            for name, value in {
                "Origin": ORIGIN, "X-Forwarded-Proto": "https", "Content-Type": "application/json",
                "X-Miniflux-API-Key": "key-user-1", "X-NewsFlux-Miniflux-Server": BASE, "Content-Length": str(length),
            }.items():
                connection.putheader(name, value)
            connection.endheaders()
            return connection.getresponse().status

    def test_body_limit_content_type_and_json_strictness(self) -> None:
        prefix = b'{"schema":1,"epoch":null,"since":0,"joined":false,"changes":[{"kind":"pin","key":"1","base":0,"at":1,"value":"'
        suffix = b'"}]}'
        at_limit = prefix + b"x" * (512 * 1024 - len(prefix) - len(suffix)) + suffix
        self.assertEqual(len(at_limit), 512 * 1024)
        status, answer, _ = self.post("/v1/choices/sync", raw=at_limit)
        self.assertEqual(status, 200)
        self.assertEqual(answer["refused"][0]["reason"], "invalid")  # 64 KiB per value, not per body
        self.assertEqual(self.announce("/v1/choices/sync", 512 * 1024 + 1), 413)
        self.assertEqual(self.post("/v1/choices/sync", {}, headers={"Content-Type": "text/plain"})[0], 415)
        dup = b'{"schema":1,"schema":1,"epoch":null,"since":0,"joined":false,"changes":[]}'
        self.assertEqual(self.post("/v1/choices/sync", raw=dup)[0], 400)
        for raw in (
            b'{"schema":1,"epoch":null,"since":0,"joined":false,"changes":[{"kind":"pin","key":"1","base":0,"at":1,"value":NaN}]}',
            b'{"schema":1,"epoch":null,"since":0,"joined":false,"changes":[{"kind":"pin","key":"1","base":0,"at":Infinity,"value":1}]}',
            b'{"schema":1,"epoch":null,"since":0,"joined":false,"changes":[{"kind":"pin","key":"1","base":0,"at":1e999,"value":1}]}',
        ):
            with self.subTest(raw=raw):
                self.assertEqual(self.post("/v1/choices/sync", raw=raw)[0], 400)
        endless = b'{"schema":1,"epoch":null,"since":0,"joined":false,"changes":' + b"[" * 200_000 + b"]" * 200_000 + b"}"
        self.assertEqual(self.post("/v1/choices/sync", raw=endless)[0], 400)
        # the signals route keeps its own 64 KiB limit
        self.assertEqual(self.announce("/v1/signals", 64 * 1024 + 1), 413)

    def test_healthz_also_pings_the_choices_database(self) -> None:
        status, body, _ = http_request(self.base, "GET", "/healthz", key=None, headers={"Origin": ""})
        self.assertEqual((status, body), (200, {"status": "ok"}))

        def broken() -> None:
            raise RuntimeError("db down")

        self.choices.ping = broken
        self.assertEqual(http_request(self.base, "GET", "/healthz", key=None, headers={"Origin": ""})[0], 503)

    def test_neither_keys_nor_values_of_choices_reach_the_log(self) -> None:
        key = "logprobe-key-9f3c1a"
        value = "logprobe-value-7b2d8e"
        refused_value = "logprobe-refused-4c5f"
        with self.assertLogs(LOGGER, level="INFO") as logs:
            _, first, _ = self.post("/v1/choices/sync", sync_body(changes=[
                change(key=key, value=value), change(key="bad", value=refused_value, base=-1)]))
            self.assertEqual(first["refused"][0]["reason"], "invalid")
            status, answer, _ = self.post("/v1/choices/sync", sync_body(epoch=first["epoch"], since=99))
            self.assertEqual((status, answer), (409, {"error": "resync"}))
            self.post("/v1/choices/reset", {})
        self.assertTrue(logs.records)  # the requests were logged at all
        text = "\n".join(JsonFormatter().format(record) for record in logs.records)  # the real log lines
        for secret in (key, value, refused_value):
            self.assertNotIn(secret, text)

    def test_adopt_of_a_former_address_moves_the_choices_over_http(self) -> None:
        former = account_digest(FORMER_BASE, 1)
        self.choices.sync(former, None, 0, [change()], NOW)
        _, answer, _ = self.post("/v1/choices/sync", sync_body())  # first request of the current address
        self.assertEqual([i["key"] for i in answer["items"]], ["42"])
        with closing(sqlite3.connect(self.dir / "reader-choices.sqlite3")) as conn:
            self.assertEqual(conn.execute("SELECT * FROM choices WHERE account_digest = ?", (former,)).fetchall(), [])

    def test_a_stalled_choices_body_gets_408(self) -> None:
        server, base, _, _, _ = start_server(
            self.dir / "stalled",
            settings=ServerSettings(trusted_proxy_ips=frozenset({"127.0.0.1"}),
                                    socket_timeout_seconds=0.3, request_deadline_seconds=0.9),
        )
        try:
            client = socket.create_connection(server.server_address, timeout=5)
            self.addCleanup(client.close)
            client.sendall(
                b"POST /v1/choices/sync HTTP/1.0\r\nContent-Type: application/json\r\nContent-Length: 500\r\n"
                b"Origin: " + ORIGIN.encode() + b"\r\nX-Forwarded-Proto: https\r\nX-Miniflux-API-Key: key-user-1\r\n"
                b"X-NewsFlux-Miniflux-Server: " + BASE.encode() + b"\r\n\r\n{\"schema\":"
            )
            reply = b""
            while chunk := client.recv(4096):
                reply += chunk
            self.assertIn(b" 408 ", reply.split(b"\r\n", 1)[0])
        finally:
            server.shutdown()
            server.server_close()


if __name__ == "__main__":
    unittest.main()
