from __future__ import annotations

import json
import tempfile
import threading
import unittest
from unittest.mock import patch
import urllib.error
import urllib.request
from datetime import date
from http.server import ThreadingHTTPServer
from pathlib import Path

from services.article_intel_auth.auth import AuthenticatedPrincipal
from services.article_intel_auth.errors import AuthError
from services.article_intel_auth.origin import OriginPolicy
from services.reading_signals.server import (
    RateLimiter,
    ServerSettings,
    client_ip,
    make_handler,
)
from services.reading_signals.choices import ChoicesStore
from services.reading_signals.store import SignalStore

ORIGIN = "https://newsflux.example"
BASE = "https://miniflux.example"
PROXY = "127.0.0.1"


class FakeClock:
    def __init__(self) -> None:
        self.now = 500.0

    def __call__(self) -> float:
        return self.now


class RateLimiterTests(unittest.TestCase):
    def test_a_burst_up_to_the_limit_then_a_retry_after(self) -> None:
        limiter = RateLimiter(120, clock=FakeClock())
        self.assertEqual([limiter.retry_after("ip:a") for _ in range(120)], [0] * 120)
        # 120 a minute refill one token every half second: the 121st request waits one second.
        self.assertEqual(limiter.retry_after("ip:a"), 1)

    def test_tokens_come_back_with_time(self) -> None:
        clock = FakeClock()
        limiter = RateLimiter(2, clock=clock)
        limiter.retry_after("ip:a")
        limiter.retry_after("ip:a")
        self.assertEqual(limiter.retry_after("ip:a"), 30)
        clock.now += 29.0
        self.assertGreater(limiter.retry_after("ip:a"), 0)
        clock.now += 1.0
        self.assertEqual(limiter.retry_after("ip:a"), 0)

    def test_the_table_is_bounded_and_idle_buckets_are_forgotten(self) -> None:
        clock = FakeClock()
        limiter = RateLimiter(5, clock=clock, max_keys=2)
        for key in ("ip:a", "ip:b", "ip:c"):
            limiter.retry_after(key)
        self.assertEqual(len(limiter._buckets), 2)
        clock.now += 61.0
        limiter.retry_after("ip:d")
        self.assertEqual(list(limiter._buckets), ["ip:d"])

    def test_saturation_preserves_active_limits_and_recovers_after_idle(self) -> None:
        clock = FakeClock()
        limiter = RateLimiter(1, clock=clock, max_keys=2)
        self.assertEqual(limiter.retry_after("victim"), 0)
        self.assertEqual(limiter.retry_after("attacker"), 0)
        for index in range(100):
            self.assertEqual(limiter.retry_after(f"new-{index}"), 60)
        self.assertEqual(limiter.retry_after("victim"), 60)
        self.assertEqual(len(limiter._buckets), 2)
        clock.now += 60
        self.assertEqual(limiter.retry_after("new-client"), 0)

    def test_invalid_capacity_is_rejected(self) -> None:
        with self.assertRaises(ValueError):
            RateLimiter(1, max_keys=0)

    def test_concurrent_new_keys_cannot_evict_an_active_bucket(self) -> None:
        limiter = RateLimiter(1, clock=FakeClock(), max_keys=2)
        self.assertEqual(limiter.retry_after("victim"), 0)
        self.assertEqual(limiter.retry_after("attacker"), 0)
        threads = [threading.Thread(target=limiter.retry_after, args=(f"new-{i}",)) for i in range(100)]
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join()
        self.assertEqual(limiter.retry_after("victim"), 60)
        self.assertEqual(len(limiter._buckets), 2)

    def test_invalid_limits_are_rejected(self) -> None:
        for limit in (0, 10_001):
            with self.subTest(limit=limit), self.assertRaises(ValueError):
                RateLimiter(limit)

    def test_client_ip_reads_the_forwarded_hop_only_from_a_trusted_proxy(self) -> None:
        trusted = frozenset({PROXY})
        self.assertEqual(client_ip("198.51.100.9", "203.0.113.5", trusted), "198.51.100.9")
        self.assertEqual(client_ip(PROXY, "198.51.100.7, 203.0.113.5", trusted), "203.0.113.5")
        self.assertEqual(client_ip(PROXY, "garbage", trusted), PROXY)
        self.assertEqual(client_ip(PROXY, None, trusted), PROXY)


class SettingsTests(unittest.TestCase):
    def test_rate_limit_defaults_to_120_a_minute_and_is_configurable(self) -> None:
        base = {"READING_SIGNALS_TRUSTED_PROXY_IPS": "10.0.0.2"}
        self.assertEqual(ServerSettings.from_env(base).rate_limit_per_minute, 120)
        self.assertEqual(
            ServerSettings.from_env({**base, "READING_SIGNALS_RATE_LIMIT_PER_MINUTE": "30"}).rate_limit_per_minute, 30
        )
        for limit in ("0", "10001", "fast"):
            with self.subTest(limit=limit), self.assertRaises(ValueError):
                ServerSettings.from_env({**base, "READING_SIGNALS_RATE_LIMIT_PER_MINUTE": limit})


class FakeAuth:
    """Accepts any key that starts with `key-`, and counts calls: each call stands for one Miniflux /v1/me."""

    def __init__(self) -> None:
        self.origin_policy = OriginPolicy([ORIGIN])
        self.calls = 0

    def authenticate(self, *, api_key, claimed_miniflux_base_url, request_origin, request_is_secure, **_):
        self.calls += 1
        if not api_key or not api_key.startswith("key-"):
            raise AuthError("unauthenticated", 401)
        return AuthenticatedPrincipal(miniflux_base_url=BASE, user_id=1, username="u", is_admin=False)


class RateLimitHttpTests(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.store = SignalStore(Path(self.tmp.name) / "signals.sqlite3")
        self.auth = FakeAuth()
        handler = make_handler(
            store=self.store,
            choices=ChoicesStore(Path(self.tmp.name) / "reader-choices.sqlite3"),
            auth=self.auth,
            settings=ServerSettings(trusted_proxy_ips=frozenset({PROXY}), rate_limit_per_minute=3),
            today=lambda: date(2026, 12, 16),
        )
        server = ThreadingHTTPServer(("127.0.0.1", 0), handler)
        server.daemon_threads = True
        threading.Thread(target=server.serve_forever, daemon=True).start()
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)
        self.base = f"http://127.0.0.1:{server.server_address[1]}"

    def request(self, method="GET", path="/v1/affinity", key="key-a", forwarded_for=None):
        headers = {"Origin": ORIGIN, "X-Forwarded-Proto": "https", "X-NewsFlux-Miniflux-Server": BASE}
        if key is not None:
            headers["X-Miniflux-API-Key"] = key
        if forwarded_for is not None:
            headers["X-Forwarded-For"] = forwarded_for
        data = b"{}" if method == "POST" else None
        if data is not None:
            headers["Content-Type"] = "application/json"
        request = urllib.request.Request(self.base + path, data=data, method=method, headers=headers)
        try:
            with urllib.request.urlopen(request, timeout=5) as response:
                return response.status, json.loads(response.read() or b"null"), response.headers
        except urllib.error.HTTPError as error:
            with error:
                return error.code, json.loads(error.read() or b"null"), error.headers

    def test_the_request_over_the_limit_is_429_json_with_retry_after(self) -> None:
        for _ in range(3):
            self.assertEqual(self.request()[0], 200)
        status, body, headers = self.request()
        self.assertEqual((status, body), (429, {"error": "rate_limited"}))
        self.assertGreaterEqual(int(headers["Retry-After"]), 1)
        self.assertEqual(headers["Content-Type"], "application/json")
        self.assertEqual(headers["Access-Control-Allow-Origin"], ORIGIN, "the browser can read the refusal")
        self.assertEqual(self.auth.calls, 3, "a throttled request never reaches Miniflux")

    def test_writes_share_the_same_budget(self) -> None:
        self.assertEqual(self.request("POST", "/v1/signals/reset")[0], 200)
        self.assertEqual(self.request("GET", "/v1/export")[0], 200)
        self.assertEqual(self.request("GET", "/v1/affinity")[0], 200)
        self.assertEqual(self.request("POST", "/v1/signals/reset")[0], 429)

    def test_denied_ip_does_not_create_key_buckets(self) -> None:
        calls = []
        original = RateLimiter.retry_after

        def record(limiter, key):
            calls.append(key)
            return original(limiter, key)

        with patch.object(RateLimiter, "retry_after", record):
            for _ in range(3):
                self.assertEqual(self.request(key=None)[0], 401)
            calls.clear()
            status, body, headers = self.request(key="untrusted-new-key")
        self.assertEqual((status, body), (429, {"error": "rate_limited"}))
        self.assertEqual(len(calls), 1)
        self.assertTrue(calls[0].startswith("ip:"))
        self.assertGreaterEqual(int(headers["Retry-After"]), 1)
        self.assertEqual(headers["Access-Control-Allow-Origin"], ORIGIN)

    def test_healthz_is_not_throttled(self) -> None:
        for _ in range(3):
            self.request()
        self.assertEqual(self.request()[0], 429)
        self.assertEqual(self.request("GET", "/healthz", key=None)[0], 200)

    def test_each_client_behind_the_proxy_has_its_own_bucket(self) -> None:
        for _ in range(3):
            self.assertEqual(self.request(key=None, forwarded_for="203.0.113.1")[0], 401)
        self.assertEqual(self.request(key="key-b", forwarded_for="203.0.113.1")[0], 429, "same client IP")
        self.assertEqual(self.request(key="key-c", forwarded_for="203.0.113.2")[0], 200, "another client IP")

    def test_one_api_key_is_limited_across_client_addresses(self) -> None:
        for index in range(3):
            self.assertEqual(self.request(key="key-a", forwarded_for=f"203.0.113.{index + 10}")[0], 200)
        self.assertEqual(self.request(key="key-a", forwarded_for="203.0.113.99")[0], 429)

    def test_a_request_with_no_key_still_counts_against_its_client(self) -> None:
        for _ in range(3):
            self.assertEqual(self.request(key=None)[0], 401)
        self.assertEqual(self.request(key=None)[0], 429)
        self.assertEqual(self.auth.calls, 3)


    def test_a_verified_key_is_not_locked_out_by_its_shared_client_ip(self) -> None:
        # Behind an untrusted proxy every client shares one IP; unauthenticated traffic must not lock out the owner.
        self.assertEqual(self.request(key="key-a")[0], 200)
        self.assertEqual([self.request(key=None)[0] for _ in range(3)], [401, 401, 429])
        self.assertEqual(self.request(key="key-guess")[0], 429, "an unknown key still pays the IP bucket")
        self.assertEqual(self.request(key="key-a")[0], 200, "the verified key only spends its own bucket")
        self.assertEqual(self.request(key="key-a")[0], 200)
        self.assertEqual(self.request(key="key-a")[0], 429, "and its own bucket still applies")

    def test_a_rejected_key_loses_its_verified_status(self) -> None:
        self.assertEqual(self.request(key="key-a")[0], 200)
        self.auth.authenticate = lambda **_: (_ for _ in ()).throw(AuthError("unauthenticated", 401))
        self.assertEqual(self.request(key="key-a")[0], 401)
        self.assertEqual([self.request(key=None)[0] for _ in range(2)], [401, 401])
        self.assertEqual(self.request(key="key-a")[0], 429, "once revoked, the key pays the IP bucket again")

    def test_a_transient_miniflux_failure_keeps_the_key_verified(self) -> None:
        self.assertEqual(self.request(key="key-a")[0], 200)
        authenticate = self.auth.authenticate
        self.auth.authenticate = lambda **_: (_ for _ in ()).throw(AuthError("miniflux_unavailable", 502))
        self.assertEqual(self.request(key="key-a")[0], 502)
        self.auth.authenticate = authenticate
        self.assertEqual([self.request(key=None)[0] for _ in range(3)], [401, 401, 429])
        self.assertEqual(self.request(key="key-a")[0], 200, "still verified after Miniflux recovers")

if __name__ == "__main__":
    unittest.main()
