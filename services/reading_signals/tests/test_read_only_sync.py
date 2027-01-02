"""Tests for the optional "read_only" flag of POST /v1/choices/sync (review 2 of the news-mcp connector):
the connector's real request body is answered from a read transaction and changes no row on the server."""

from __future__ import annotations

import json
import shutil
import sqlite3
import ssl
import tempfile
import threading
import time
import unittest
from contextlib import closing
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit

from services.news_mcp.gatekeeper import HttpsTransport
from services.news_mcp.tests.test_gatekeeper import _generate_localhost_cert
from services.reading_signals.choices import ChoicesEnvelopeError, ChoicesError, ChoicesStore, parse_sync_request
from services.reading_signals.server import account_digest
from services.reading_signals.store import DailyCounts
from services.reading_signals.tests.test_choices import (
    ACCOUNT,
    FORMER_BASE,
    NOW,
    TODAY,
    change,
    http_request,
    start_server,
    sync_body,
)


def _dump(path: Path) -> dict:
    with closing(sqlite3.connect(path)) as conn:
        return {
            "accounts": conn.execute("SELECT * FROM choices_accounts ORDER BY account_digest").fetchall(),
            "choices": conn.execute("SELECT * FROM choices ORDER BY account_digest, kind, key").fetchall(),
        }


class ParseTests(unittest.TestCase):
    def test_read_only_is_accepted_only_with_empty_changes(self) -> None:
        request = parse_sync_request({**sync_body(None, 0, []), "read_only": True})
        self.assertTrue(request.read_only)
        with self.assertRaises(ChoicesEnvelopeError):
            parse_sync_request({**sync_body(None, 0, [change()]), "read_only": True})
        with self.assertRaises(ChoicesEnvelopeError):
            parse_sync_request({**sync_body(None, 0, []), "read_only": "yes"})
        with self.assertRaises(ChoicesEnvelopeError):
            parse_sync_request({**sync_body(None, 0, []), "extra": 1})  # unknown fields are still refused
        # without the field, exactly as before
        self.assertFalse(parse_sync_request(sync_body(None, 0, [])).read_only)
        self.assertFalse(parse_sync_request(sync_body("ab" * 16, 5, [change()])).read_only)


class StoreTests(unittest.TestCase):
    def test_read_only_never_creates_an_account_and_answers_epoch_null(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            db = Path(tmp) / "reader-choices.sqlite3"
            store = ChoicesStore(db)
            before = _dump(db)
            answer = store.sync(ACCOUNT, None, 0, [], NOW, read_only=True)
            self.assertEqual(
                answer,
                {"schema": 1, "epoch": None, "cursor": 0, "more": False, "items": [], "conflicts": [], "refused": []},
            )
            self.assertEqual(_dump(db), before)  # not one row inserted

    def test_read_only_reads_an_existing_account_and_the_409s_without_any_update(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            db = Path(tmp) / "reader-choices.sqlite3"
            store = ChoicesStore(db)
            made = store.sync(ACCOUNT, None, 0, [change()], NOW)  # a normal sync creates the account
            epoch = made["epoch"]
            before = _dump(db)
            answer = store.sync(ACCOUNT, None, 0, [], NOW, read_only=True)
            self.assertEqual(answer["epoch"], epoch)
            self.assertEqual(len(answer["items"]), 1)
            self.assertEqual(_dump(db), before)
            # another epoch: the same 409 as today, nothing stored
            with self.assertRaises(ChoicesError) as cm:
                store.sync(ACCOUNT, "cd" * 16, 0, [], NOW, read_only=True)
            self.assertEqual(cm.exception.reason, "resync")
            self.assertEqual(_dump(db), before)
            # a cursor ahead of the server: resync, and NO "restored" rotation of epoch/cause
            with self.assertRaises(ChoicesError) as cm2:
                store.sync(ACCOUNT, epoch, 999, [], NOW, read_only=True)
            self.assertEqual(cm2.exception.reason, "resync")
            self.assertEqual(_dump(db), before)
            self.assertEqual(_dump(db)["accounts"][0][2], "new")  # cause was not rotated to "restored"

    def test_without_the_field_the_old_behavior_is_unchanged(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            db = Path(tmp) / "reader-choices.sqlite3"
            store = ChoicesStore(db)
            made = store.sync(ACCOUNT, None, 0, [change()], NOW)
            self.assertIsNotNone(made["epoch"])
            # a cursor ahead of the server still rotates the epoch with cause "restored"
            with self.assertRaises(ChoicesError):
                store.sync(ACCOUNT, made["epoch"], 999, [], NOW)
            with closing(sqlite3.connect(db)) as conn:
                self.assertEqual(conn.execute("SELECT cause FROM choices_accounts").fetchone()[0], "restored")


class HandlerTests(unittest.TestCase):
    def test_read_only_sync_over_http_never_writes_and_400s_with_changes(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            server, base, _signals, _choices, _clock = start_server(Path(tmp))
            try:
                db = Path(tmp) / "reader-choices.sqlite3"
                body = {**sync_body(None, 0, []), "read_only": True}
                status, answer, _ = http_request(base, "POST", "/v1/choices/sync", body=body)
                self.assertEqual(status, 200)
                self.assertIsNone(answer["epoch"])
                self.assertEqual(answer["items"], [])
                self.assertEqual(_dump(db), {"accounts": [], "choices": []})  # no account was created

                status, err, _ = http_request(base, "POST", "/v1/choices/sync", body={**sync_body(None, 0, [change()]), "read_only": True})
                self.assertEqual((status, err), (400, {"error": "invalid_choices"}))

                # a request without the field behaves exactly as before: it creates the account
                status, made, _ = http_request(base, "POST", "/v1/choices/sync", body=sync_body(None, 0, [change()]))
                self.assertEqual(status, 200)
                self.assertIsNotNone(made["epoch"])

                before = _dump(db)
                status, answer, _ = http_request(base, "POST", "/v1/choices/sync", body=body)
                self.assertEqual(status, 200)
                self.assertEqual(answer["epoch"], made["epoch"])
                self.assertEqual(len(answer["items"]), 1)
                self.assertEqual(_dump(db), before)  # the read-only request changed no row
            finally:
                server.shutdown()
                server.server_close()


class FormerAddressTests(unittest.TestCase):
    def test_a_read_only_request_moves_no_row_of_a_former_address(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            server, base, signals, choices, _clock = start_server(
                Path(tmp), former_miniflux_base_urls=frozenset({FORMER_BASE})
            )
            try:
                former = account_digest(FORMER_BASE, 1)
                choices.sync(former, None, 0, [change()], NOW)
                signals.add(former, [DailyCounts(1, TODAY, 5, 2, 1, 0)])
                db = Path(tmp) / "reader-choices.sqlite3"
                before, counts = _dump(db), signals.counts(former)
                read_only = {**sync_body(None, 0, []), "read_only": True}

                status, answer, _ = http_request(base, "POST", "/v1/choices/sync", body=read_only)
                self.assertEqual((status, answer["epoch"], answer["items"]), (200, None, []))  # the current account
                status, _, _ = http_request(base, "POST", "/v1/choices/sync", body={**read_only, "changes": [change()]})
                self.assertEqual(status, 400)  # refused, and still nothing moves
                self.assertEqual(_dump(db), before)
                self.assertEqual(signals.counts(former), counts)

                # a request that may write still moves them, as before
                status, answer, _ = http_request(
                    base, "POST", "/v1/choices/sync", body={**sync_body(None, 0, []), "read_only": False}
                )
                self.assertEqual((status, [item["key"] for item in answer["items"]]), (200, ["42"]))
                self.assertEqual(signals.counts(former), [])
            finally:
                server.shutdown()
                server.server_close()


class _RecordingReaderHandler(BaseHTTPRequestHandler):
    recorded: list[dict] = []

    def do_POST(self) -> None:
        length = int(self.headers.get("Content-Length", "0") or 0)
        body = self.rfile.read(length) if length else b""
        type(self).recorded.append({"path": urlsplit(self.path).path, "body": body})
        data = json.dumps({"schema": 1, "epoch": "e1", "cursor": 0, "more": False, "items": [], "conflicts": [], "refused": []}).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def log_message(self, *args) -> None:
        pass


class ConnectorBodyTests(unittest.TestCase):
    """The connector's real request body (sent by the real HttpsTransport) against the real handler and store."""

    def test_the_real_request_body_is_read_only_and_the_database_is_untouched(self) -> None:
        if shutil.which("openssl") is None:
            self.skipTest("openssl unavailable")
        with tempfile.TemporaryDirectory() as tmpdir:
            cert, key = _generate_localhost_cert(tmpdir)
            key_file = str(Path(tmpdir) / "mf.key")
            with open(key_file, "w", encoding="ascii") as f:
                f.write("local-test-token")
            _RecordingReaderHandler.recorded = []
            srv = ThreadingHTTPServer(("127.0.0.1", 0), _RecordingReaderHandler)
            ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
            ctx.load_cert_chain(certfile=cert, keyfile=key)
            srv.socket = ctx.wrap_socket(srv.socket, server_side=True)
            threading.Thread(target=srv.serve_forever, daemon=True).start()
            try:
                base = f"https://127.0.0.1:{srv.server_address[1]}"
                transport = HttpsTransport(
                    miniflux_url=base,
                    key_file=key_file,
                    reader_url=base,
                    ssl_context=ssl.create_default_context(cafile=cert),
                )
                transport.post_choices_sync(time.monotonic() + 10, None, 0)
            finally:
                srv.shutdown()
                srv.server_close()

        self.assertEqual(len(_RecordingReaderHandler.recorded), 1)
        rec = _RecordingReaderHandler.recorded[0]
        self.assertEqual(rec["path"], "/api/reading-signals/v1/choices/sync")
        raw_body = rec["body"]
        self.assertEqual(
            json.loads(raw_body.decode("utf-8")),
            {"schema": 1, "epoch": None, "since": 0, "joined": False, "changes": [], "read_only": True},
        )

        # that exact body against the real handler and ChoicesStore: the same rows before and after
        with tempfile.TemporaryDirectory() as tmp:
            server, base, _signals, _choices, _clock = start_server(Path(tmp))
            try:
                db = Path(tmp) / "reader-choices.sqlite3"
                # an account already exists, with one item, as in production
                status, made, _ = http_request(base, "POST", "/v1/choices/sync", body=sync_body(None, 0, [change()]))
                self.assertEqual(status, 200)
                before = _dump(db)
                self.assertTrue(before["accounts"] and before["choices"])
                status, answer, _ = http_request(base, "POST", "/v1/choices/sync", raw=raw_body)
                self.assertEqual(status, 200)
                self.assertEqual(answer["epoch"], made["epoch"])
                self.assertEqual(len(answer["items"]), 1)
                self.assertEqual(_dump(db), before)  # byte-for-byte the same rows
            finally:
                server.shutdown()
                server.server_close()


if __name__ == "__main__":
    unittest.main()
