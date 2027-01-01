from __future__ import annotations

import json
import socket
import tempfile
import time
import threading
import unittest
import urllib.error
import urllib.request
from datetime import date
from http.server import ThreadingHTTPServer
from pathlib import Path
from unittest import mock

from services.article_intel_auth.auth import AuthenticatedPrincipal
from services.article_intel_auth.errors import AuthError
from services.article_intel_auth.origin import OriginPolicy
from services.reading_signals import server as server_module
from services.reading_signals.affinity import DailyCounts
from services.reading_signals.choices import ChoicesStore
from services.reading_signals.server import ServerSettings, account_digest, make_handler
from services.reading_signals.store import SignalStore

ORIGIN = "https://newsflux.example"
BASE = "https://miniflux.example"
FORMER_BASE = "https://former.example"


class FakeAuth:
    def __init__(self) -> None:
        self.origin_policy = OriginPolicy([ORIGIN])
        self.calls = 0

    def authenticate(self, *, api_key, claimed_miniflux_base_url, request_origin, request_is_secure, **_):
        self.calls += 1
        if request_is_secure is not True:
            raise AuthError("https_required", 400)
        self.origin_policy.validate_origin(request_origin)
        if claimed_miniflux_base_url != BASE:
            raise AuthError("miniflux_origin_not_authorized", 403)
        users = {"key-user-1": 1, "key-user-2": 2}
        if api_key not in users:
            raise AuthError("unauthenticated", 401)
        return AuthenticatedPrincipal(miniflux_base_url=BASE, user_id=users[api_key], username="u", is_admin=False)


class MainTests(unittest.TestCase):
    def test_the_former_addresses_reach_the_handler(self) -> None:
        env = {
            "READING_SIGNALS_ENABLED": "true",
            "NEWSFLUX_AI_MINIFLUX_BASE_URL": BASE,
            "NEWSFLUX_AI_MINIFLUX_FORMER_BASE_URLS": FORMER_BASE,
            "NEWSFLUX_AI_ALLOWED_WEB_ORIGINS": ORIGIN,
            "READING_SIGNALS_TRUSTED_PROXY_IPS": "10.0.0.1",
        }
        with tempfile.TemporaryDirectory() as tmp, mock.patch.dict(
            server_module.os.environ, {**env, "READING_SIGNALS_DB_PATH": str(Path(tmp) / "s.sqlite3")}, clear=True
        ), mock.patch.object(server_module, "MaintenanceWorker"), mock.patch.object(
            server_module, "ThreadingHTTPServer"
        ), mock.patch.object(server_module.logging, "basicConfig"), mock.patch.object(
            server_module, "make_handler"
        ) as handler:
            server_module.main()
        self.assertEqual(handler.call_args.kwargs["former_miniflux_base_urls"], frozenset({FORMER_BASE}))


class ServerTests(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.store = SignalStore(Path(self.tmp.name) / "signals.sqlite3")
        self.choices = ChoicesStore(Path(self.tmp.name) / "reader-choices.sqlite3")
        self.auth = FakeAuth()
        handler = make_handler(
            store=self.store,
            choices=self.choices,
            auth=self.auth,
            settings=ServerSettings(trusted_proxy_ips=frozenset({"127.0.0.1"})),
            today=lambda: date(2026, 11, 28),
            former_miniflux_base_urls=frozenset({FORMER_BASE}),
        )
        self.server = ThreadingHTTPServer(("127.0.0.1", 0), handler)
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()
        self.base = f"http://127.0.0.1:{self.server.server_address[1]}"

    def tearDown(self) -> None:
        self.server.shutdown()
        self.server.server_close()
        self.tmp.cleanup()

    def request(self, method, path, body=None, key="key-user-1", headers=None, raw=None):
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
        request = urllib.request.Request(self.base + path, data=data, method=method, headers=all_headers)
        try:
            with urllib.request.urlopen(request, timeout=5) as response:
                return response.status, json.loads(response.read() or b"null"), dict(response.headers)
        except urllib.error.HTTPError as error:
            with error:
                return error.code, json.loads(error.read() or b"null"), dict(error.headers)

    def post_rows(self, *rows, key="key-user-1"):
        return self.request("POST", "/v1/signals", {"schema": 1, "rows": list(rows)}, key=key)

    def test_healthz_needs_no_auth(self) -> None:
        status, body, _ = self.request("GET", "/healthz", key=None, headers={"Origin": ""})
        self.assertEqual((status, body), (200, {"status": "ok"}))

    def test_signals_round_trip_into_affinity_and_export(self) -> None:
        status, body, headers = self.post_rows(
            {"feed_id": 9, "day": "2026-11-28", "impressions": 40, "opens": 8, "read_to_end": 2, "stars": 0}
        )
        self.assertEqual((status, body), (200, {"accepted": 1, "rejected": 0}))
        self.assertEqual(headers["Access-Control-Allow-Origin"], ORIGIN)
        self.assertEqual(headers["Cache-Control"], "no-store")
        status, body, _ = self.request("GET", "/v1/affinity")
        self.assertEqual(status, 200)
        self.assertEqual(body["sources"][0]["feed_id"], 9)
        status, body, _ = self.request("GET", "/v1/export")
        self.assertEqual((status, body["schema"], len(body["rows"])), (200, 1, 1))

    def test_affinity_purges_unsubscribed_feeds(self) -> None:
        self.post_rows(
            {"feed_id": 1, "day": "2026-11-28", "impressions": 1, "opens": 0, "read_to_end": 0, "stars": 0},
            {"feed_id": 2, "day": "2026-11-28", "impressions": 1, "opens": 0, "read_to_end": 0, "stars": 0},
        )
        status, body, _ = self.request("GET", "/v1/affinity?feeds=2")
        self.assertEqual(status, 200)
        self.assertEqual([s["feed_id"] for s in body["sources"]], [2])
        self.assertEqual(self.request("GET", "/v1/affinity?feeds=2,x")[0], 400)
        self.assertEqual(self.request("GET", "/v1/affinity?feeds=")[0], 400)
        self.assertEqual(len(self.request("GET", "/v1/export")[1]["rows"]), 1)

    def feed_row(self, feed_id, impressions, opens):
        return {"feed_id": feed_id, "day": "2026-11-28", "impressions": impressions, "opens": opens, "read_to_end": 0, "stars": 0}

    def feed_three(self):
        status, body, _ = self.request("GET", "/v1/affinity")
        self.assertEqual(status, 200)
        return next(source for source in body["sources"] if source["feed_id"] == 3)

    def test_affinity_persists_states_and_applies_hysteresis_across_requests(self) -> None:
        # Four ordinary feeds at 5%; feed 3 enters "preferred" at 50 opens in 600, then slides back.
        reference = [self.feed_row(feed_id, 600, 30) for feed_id in (1, 2, 4, 5)]
        self.post_rows(*reference, self.feed_row(3, 600, 50))
        self.assertEqual(self.feed_three()["state"], "preferred")
        self.assertEqual(self.store.states(self.account())[3], "preferred")
        for extra, expected in ((40, "preferred"), (40, "preferred"), (40, "neutral")):
            self.post_rows(self.feed_row(3, extra, 0))  # more impressions, no more opens
            self.assertEqual(self.feed_three()["state"], expected)
        self.assertEqual(self.store.states(self.account())[3], "neutral")
        # Without the stored state the same counts at 680 impressions would never have entered.

    def account(self):
        return account_digest(BASE, 1)

    def test_steady_state_requests_do_not_write_or_take_the_writer_lock(self) -> None:
        self.post_rows(self.feed_row(1, 60, 3), self.feed_row(2, 60, 3))
        self.assertEqual(self.request("GET", "/v1/affinity")[0], 200)
        saved = []
        original = self.store.save_states
        self.store.save_states = lambda *args: saved.append(original(*args)) or saved[-1]
        with self.store._lock:  # a second request must not need the writer lock, cached or not
            self.assertEqual(self.request("GET", "/v1/affinity")[0], 200)
            self.assertEqual(saved, [])  # answered from the cache: nothing computed, nothing written
            self.store._affinity_cache.clear()
            self.assertEqual(self.request("GET", "/v1/affinity")[0], 200)
        self.assertEqual(saved, [0])  # recomputed: the stored states already match, so no write

    def test_response_has_the_credible_interval(self) -> None:
        self.post_rows(self.feed_row(1, 60, 3), self.feed_row(2, 60, 3))
        source = self.request("GET", "/v1/affinity")[1]["sources"][0]
        self.assertLess(source["open_rate_low"], source["affinity"])
        self.assertGreater(source["open_rate_high"], source["affinity"])
        self.assertIn("weight", source)

    def test_reset_and_unsubscribe_clear_states(self) -> None:
        self.post_rows(self.feed_row(1, 60, 3), self.feed_row(2, 60, 3))
        self.request("GET", "/v1/affinity")
        self.assertEqual(set(self.store.states(self.account())), {1, 2})
        self.request("GET", "/v1/affinity?feeds=2")
        self.assertEqual(set(self.store.states(self.account())), {2})
        self.request("POST", "/v1/signals/reset")
        self.assertEqual(self.store.states(self.account()), {})
        self.assertEqual(self.request("GET", "/v1/affinity")[1]["sources"], [])

    def test_entry_level_fields_are_rejected(self) -> None:
        status, body, _ = self.post_rows(
            {"feed_id": 1, "day": "2026-11-28", "impressions": 1, "opens": 0, "read_to_end": 0, "stars": 0, "entry_id": 5}
        )
        self.assertEqual((status, body), (200, {"accepted": 0, "rejected": 1, "rejected_reasons": {"invalid_row": 1}}))
        self.assertEqual(self.store.export(self._digest(1))["rows"], [])

    def test_bad_rows_are_skipped_without_rejecting_the_batch(self) -> None:
        good = {"feed_id": 4, "day": "2026-11-28", "impressions": 2, "opens": 1, "read_to_end": 0, "stars": 0}
        stale = {**good, "feed_id": 5, "day": "2026-10-01"}
        status, body, _ = self.post_rows(stale, good, {"feed_id": "x"})
        self.assertEqual(
            (status, body),
            (200, {"accepted": 1, "rejected": 2, "rejected_reasons": {"day_out_of_range": 1, "invalid_row": 1}}),
        )
        self.assertEqual([r["feed_id"] for r in self.store.export(self._digest(1))["rows"]], [4])

    def test_malformed_envelopes_are_400(self) -> None:
        for body in ({"schema": 2, "rows": []}, {"schema": 1}, {"schema": 1, "rows": {}}, [],
                     {"schema": 1, "rows": [], "batch_id": "short"},
                     {"schema": 1, "rows": [], "batch_id": 12345678}):
            with self.subTest(body=body):
                self.assertEqual(self.request("POST", "/v1/signals", body)[0], 400)

    def test_repeated_batch_id_is_acknowledged_but_counted_once(self) -> None:
        row = {"feed_id": 6, "day": "2026-11-28", "impressions": 3, "opens": 1, "read_to_end": 0, "stars": 0}
        payload = {"schema": 1, "rows": [row], "batch_id": "11111111-2222-4333-8444-555555555555"}
        first = self.request("POST", "/v1/signals", payload)
        again = self.request("POST", "/v1/signals", payload)
        self.assertEqual((first[0], first[1]), (200, {"accepted": 1, "rejected": 0}))
        self.assertEqual((again[0], again[1]), (200, {"accepted": 1, "rejected": 0, "duplicate": True}))
        self.assertEqual(self.store.export(self._digest(1))["rows"][0]["impressions"], 3)
        # Another account may reuse the same id; without an id every post counts (old clients).
        self.assertEqual(self.request("POST", "/v1/signals", payload, key="key-user-2")[1].get("duplicate"), None)
        self.post_rows(row)
        self.post_rows(row)
        self.assertEqual(self.store.export(self._digest(1))["rows"][0]["impressions"], 9)

    def test_healthz_is_503_when_the_database_fails(self) -> None:
        def broken() -> None:
            raise RuntimeError("db down")

        self.store.ping = broken
        status, body, _ = self.request("GET", "/healthz", key=None, headers={"Origin": ""})
        self.assertEqual((status, body), (503, {"status": "unavailable"}))

    def test_a_get_never_prunes(self) -> None:
        calls = []
        self.store.prune = lambda today: calls.append(today) or 0
        for _ in range(3):
            self.assertEqual(self.request("GET", "/v1/affinity")[0], 200)
        self.assertEqual(calls, [])  # pruning belongs to the maintenance worker

    def test_accounts_are_isolated_and_reset_is_scoped(self) -> None:
        row = {"feed_id": 1, "day": "2026-11-28", "impressions": 3, "opens": 1, "read_to_end": 0, "stars": 0}
        self.post_rows(row, key="key-user-1")
        self.post_rows(row, key="key-user-2")
        status, body, _ = self.request("POST", "/v1/signals/reset", key="key-user-1")
        self.assertEqual((status, body), (200, {"deleted": 1}))
        self.assertEqual(self.request("GET", "/v1/export", key="key-user-1")[1]["rows"], [])
        self.assertEqual(len(self.request("GET", "/v1/export", key="key-user-2")[1]["rows"]), 1)

    def test_history_kept_under_a_former_address_follows_the_account_once(self) -> None:
        counts = DailyCounts(1, date(2026, 11, 27), 5, 2, 1, 0)
        former = account_digest(FORMER_BASE, 1)
        self.store.add(former, [counts])
        self.store.add(account_digest(FORMER_BASE, 2), [counts])
        row = {"feed_id": 1, "day": "2026-11-27", "impressions": 3, "opens": 1, "read_to_end": 0, "stars": 0}
        self.post_rows(row)
        merged = {**row, "impressions": 8, "opens": 3, "read_to_end": 1}
        self.assertEqual(self.request("GET", "/v1/export")[1]["rows"], [merged])
        self.assertEqual(self.store.counts(former), [])
        self.assertEqual(self.request("GET", "/v1/export")[1]["rows"], [merged])
        self.assertEqual(len(self.store.counts(account_digest(FORMER_BASE, 2))), 1)  # moves when that user shows up

    def test_auth_failures(self) -> None:
        self.assertEqual(self.request("GET", "/v1/affinity", key="wrong")[0], 401)
        self.assertEqual(self.request("GET", "/v1/affinity", headers={"Origin": "https://evil.example"})[0], 403)
        self.assertEqual(self.request("GET", "/v1/affinity", headers={"X-Forwarded-Proto": "http"})[0], 400)

    def test_untrusted_peer_cannot_claim_https(self) -> None:
        handler = make_handler(
            store=self.store,
            choices=self.choices,
            auth=self.auth,
            settings=ServerSettings(trusted_proxy_ips=frozenset({"10.0.0.1"})),
            today=lambda: date(2026, 11, 28),
        )
        server = ThreadingHTTPServer(("127.0.0.1", 0), handler)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        try:
            self.base = f"http://127.0.0.1:{server.server_address[1]}"
            self.assertEqual(self.request("GET", "/v1/affinity")[0], 400)
        finally:
            server.shutdown()
            server.server_close()

    def test_body_limits_and_content_type(self) -> None:
        big = b'{"schema":1,"rows":[' + b" " * 70_000 + b"]}"
        self.assertEqual(self.request("POST", "/v1/signals", raw=big)[0], 413)
        status = self.request("POST", "/v1/signals", raw=b"{}", headers={"Content-Type": "text/plain"})[0]
        self.assertEqual(status, 415)
        dup = b'{"schema":1,"schema":1,"rows":[]}'
        self.assertEqual(self.request("POST", "/v1/signals", raw=dup)[0], 400)

    def test_preflight_and_unknown_routes(self) -> None:
        status, _, headers = self.request(
            "OPTIONS",
            "/v1/signals",
            key=None,
            headers={"Access-Control-Request-Method": "POST", "Access-Control-Request-Headers": "content-type,x-miniflux-api-key"},
        )
        self.assertEqual(status, 204)
        self.assertEqual(headers["Access-Control-Allow-Origin"], ORIGIN)
        self.assertEqual(self.request("GET", "/v1/unknown")[0], 404)
        self.assertEqual(self.request("DELETE", "/v1/signals")[0], 405)

    def _digest(self, user_id: int) -> str:
        return account_digest(BASE, user_id)


class TimeoutTests(unittest.TestCase):
    """A client that stalls or trickles bytes must not hold a connection thread."""

    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        handler = make_handler(
            store=SignalStore(Path(self.tmp.name) / "signals.sqlite3"),
            choices=ChoicesStore(Path(self.tmp.name) / "reader-choices.sqlite3"),
            auth=FakeAuth(),
            settings=ServerSettings(
                trusted_proxy_ips=frozenset({"127.0.0.1"}), socket_timeout_seconds=0.3, request_deadline_seconds=0.9
            ),
            today=lambda: date(2026, 11, 28),
        )
        self.server = ThreadingHTTPServer(("127.0.0.1", 0), handler)
        threading.Thread(target=self.server.serve_forever, daemon=True).start()
        self.addCleanup(self.server.server_close)
        self.addCleanup(self.server.shutdown)

    def connect(self) -> socket.socket:
        client = socket.create_connection(self.server.server_address, timeout=5)
        self.addCleanup(client.close)
        return client

    def test_a_silent_connection_is_closed_after_the_socket_timeout(self) -> None:
        client = self.connect()
        started = time.monotonic()
        self.assertEqual(client.recv(1024), b"")  # closed by the server, nothing was sent
        self.assertLess(time.monotonic() - started, 0.8)

    def test_a_stalled_body_gets_408_and_counts_nothing(self) -> None:
        client = self.connect()
        client.sendall(
            b"POST /v1/signals HTTP/1.0\r\nContent-Type: application/json\r\nContent-Length: 500\r\n"
            b"Origin: " + ORIGIN.encode() + b"\r\nX-Forwarded-Proto: https\r\nX-Miniflux-API-Key: key-user-1\r\n"
            b"X-NewsFlux-Miniflux-Server: " + BASE.encode() + b"\r\n\r\n{\"schema\":"
        )
        reply = b""
        while chunk := client.recv(4096):
            reply += chunk
        self.assertIn(b" 408 ", reply.split(b"\r\n", 1)[0])

    def test_a_client_that_trickles_bytes_is_cut_off_at_the_total_deadline(self) -> None:
        client = self.connect()
        started = time.monotonic()
        try:
            for byte in b"GET /healthz HTTP/1.0\r\nX-Slow: " + b"a" * 200:
                client.sendall(bytes([byte]))  # each byte is inside the socket timeout
                time.sleep(0.1)
        except OSError:
            pass
        self.assertLess(time.monotonic() - started, 2.0)  # 200 bytes at 0.1 s would take 20 s


if __name__ == "__main__":
    unittest.main()
