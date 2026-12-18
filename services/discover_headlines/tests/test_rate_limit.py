from __future__ import annotations

import json
import threading
import unittest
from unittest.mock import patch
import urllib.error
import urllib.request
from http.server import ThreadingHTTPServer

from services.article_intel_auth.auth import AuthenticatedPrincipal
from services.article_intel_auth.errors import AuthError
from services.article_intel_auth.origin import OriginPolicy
from services.discover_headlines.server import (
    RateLimiter,
    ServerSettings,
    client_ip,
    make_handler,
)
from services.discover_headlines.service import HeadlineCache

ORIGIN = "https://newsflux.example"
BASE = "https://miniflux.example"
PROXY = "127.0.0.1"


class FakeClock:
    def __init__(self) -> None:
        self.now = 1000.0

    def __call__(self) -> float:
        return self.now


class RateLimiterTests(unittest.TestCase):
    def test_a_burst_up_to_the_limit_then_a_retry_after(self) -> None:
        clock = FakeClock()
        limiter = RateLimiter(3, clock=clock)
        self.assertEqual([limiter.retry_after("ip:a") for _ in range(3)], [0, 0, 0])
        # Three a minute refill one token every 20 seconds, so the fourth request waits 20 seconds.
        self.assertEqual(limiter.retry_after("ip:a"), 20)

    def test_tokens_come_back_with_time(self) -> None:
        clock = FakeClock()
        limiter = RateLimiter(3, clock=clock)
        for _ in range(3):
            limiter.retry_after("ip:a")
        self.assertGreater(limiter.retry_after("ip:a"), 0)
        clock.now += 19.0
        self.assertGreater(limiter.retry_after("ip:a"), 0, "one token is not back after 19 seconds")
        clock.now += 1.0
        self.assertEqual(limiter.retry_after("ip:a"), 0)

    def test_each_key_has_its_own_bucket(self) -> None:
        limiter = RateLimiter(2, clock=FakeClock())
        self.assertEqual([limiter.retry_after("ip:a") for _ in range(2)], [0, 0])
        self.assertGreater(limiter.retry_after("ip:a"), 0)
        self.assertEqual(limiter.retry_after("ip:b"), 0)

    def test_the_table_is_bounded_and_idle_buckets_are_forgotten(self) -> None:
        clock = FakeClock()
        limiter = RateLimiter(5, clock=clock, max_keys=2)
        for key in ("ip:a", "ip:b", "ip:c"):
            limiter.retry_after(key)
        self.assertEqual(len(limiter._buckets), 2)
        clock.now += 61.0
        limiter.retry_after("ip:d")
        self.assertEqual(list(limiter._buckets), ["ip:d"], "every bucket refilled in a minute was dropped")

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
        for limit in (0, -1, 10_001):
            with self.subTest(limit=limit), self.assertRaises(ValueError):
                RateLimiter(limit)

    def test_concurrent_requests_never_overspend_the_bucket(self) -> None:
        limiter = RateLimiter(50, clock=FakeClock())
        granted = []
        lock = threading.Lock()

        def hammer() -> None:
            for _ in range(20):
                if limiter.retry_after("ip:a") == 0:
                    with lock:
                        granted.append(1)

        threads = [threading.Thread(target=hammer) for _ in range(8)]
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join()
        self.assertEqual(len(granted), 50)


class ClientIpTests(unittest.TestCase):
    def test_only_a_trusted_peer_is_allowed_to_name_the_client(self) -> None:
        self.assertEqual(client_ip("198.51.100.9", "203.0.113.5", frozenset({PROXY})), "198.51.100.9")

    def test_the_rightmost_untrusted_hop_is_the_client(self) -> None:
        trusted = frozenset({PROXY})
        self.assertEqual(client_ip(PROXY, "203.0.113.5", trusted), "203.0.113.5")
        self.assertEqual(client_ip(PROXY, "198.51.100.7, 203.0.113.5", trusted), "203.0.113.5")
        self.assertEqual(client_ip(PROXY, "203.0.113.5, 127.0.0.1", trusted), "203.0.113.5")

    def test_a_missing_or_garbled_header_falls_back_to_the_peer(self) -> None:
        trusted = frozenset({PROXY})
        self.assertEqual(client_ip(PROXY, None, trusted), PROXY)
        self.assertEqual(client_ip(PROXY, "", trusted), PROXY)
        self.assertEqual(client_ip(PROXY, "not-an-ip", trusted), PROXY)


class SettingsTests(unittest.TestCase):
    def test_rate_limit_is_configurable_with_a_generous_default(self) -> None:
        base = {"DISCOVER_TRUSTED_PROXY_IPS": "10.0.0.2"}
        self.assertEqual(ServerSettings.from_env(base).rate_limit_per_minute, 60)
        self.assertEqual(
            ServerSettings.from_env({**base, "DISCOVER_RATE_LIMIT_PER_MINUTE": "15"}).rate_limit_per_minute, 15
        )
        for limit in ("0", "10001", "many"):
            with self.subTest(limit=limit), self.assertRaises(ValueError):
                ServerSettings.from_env({**base, "DISCOVER_RATE_LIMIT_PER_MINUTE": limit})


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


class FakeProvider:
    name = "fake"

    def fetch(self, edition, topic, *, region):
        return []


class RateLimitHttpTests(unittest.TestCase):
    def setUp(self) -> None:
        self.auth = FakeAuth()
        self.start(rate_limit_per_minute=3)

    def start(self, *, rate_limit_per_minute: int) -> None:
        handler = make_handler(
            auth=self.auth,
            settings=ServerSettings(
                trusted_proxy_ips=frozenset({PROXY}), rate_limit_per_minute=rate_limit_per_minute
            ),
            cache=HeadlineCache(FakeProvider()),
        )
        self.server = ThreadingHTTPServer(("127.0.0.1", 0), handler)
        self.server.daemon_threads = True
        threading.Thread(target=self.server.serve_forever, daemon=True).start()
        self.base = f"http://127.0.0.1:{self.server.server_address[1]}"
        self.addCleanup(self.server.server_close)
        self.addCleanup(self.server.shutdown)

    def get(self, key="key-a", forwarded_for=None, path="/v1/headlines?region=BR&topic=TOP"):
        headers = {"Origin": ORIGIN, "X-Forwarded-Proto": "https", "X-NewsFlux-Miniflux-Server": BASE}
        if key is not None:
            headers["X-Miniflux-API-Key"] = key
        if forwarded_for is not None:
            headers["X-Forwarded-For"] = forwarded_for
        request = urllib.request.Request(self.base + path, headers=headers)
        try:
            with urllib.request.urlopen(request, timeout=10) as response:
                return response.status, json.loads(response.read()), response.headers
        except urllib.error.HTTPError as error:
            with error:
                return error.code, json.loads(error.read()), error.headers

    def test_the_request_over_the_limit_is_429_json_with_retry_after(self) -> None:
        for _ in range(3):
            self.assertEqual(self.get()[0], 200)
        status, body, headers = self.get()
        self.assertEqual((status, body), (429, {"error": "rate_limited"}))
        self.assertGreaterEqual(int(headers["Retry-After"]), 1)
        self.assertEqual(headers["content-type"], "application/json; charset=utf-8")
        self.assertEqual(headers["access-control-allow-origin"], ORIGIN, "the browser can read the refusal")
        self.assertEqual(self.auth.calls, 3, "a throttled request never reaches Miniflux")

    def test_denied_ip_does_not_create_key_buckets(self) -> None:
        calls = []
        original = RateLimiter.retry_after

        def record(limiter, key):
            calls.append(key)
            return original(limiter, key)

        with patch.object(RateLimiter, "retry_after", record):
            for _ in range(3):
                self.assertEqual(self.get(key=None)[0], 401)
            calls.clear()
            status, body, headers = self.get(key="untrusted-new-key")
        self.assertEqual((status, body), (429, {"error": "rate_limited"}))
        self.assertEqual(len(calls), 1)
        self.assertTrue(calls[0].startswith("ip:"))
        self.assertGreaterEqual(int(headers["Retry-After"]), 1)
        self.assertEqual(headers["Access-Control-Allow-Origin"], ORIGIN)

    def test_healthz_is_not_throttled(self) -> None:
        for _ in range(3):
            self.get()
        self.assertEqual(self.get()[0], 429)
        request = urllib.request.Request(self.base + "/healthz")
        with urllib.request.urlopen(request, timeout=10) as response:
            self.assertEqual(response.status, 200)

    def test_each_client_behind_the_proxy_has_its_own_bucket(self) -> None:
        for _ in range(3):
            self.assertEqual(self.get(key=None, forwarded_for="203.0.113.1")[0], 401)
        self.assertEqual(self.get(key="key-b", forwarded_for="203.0.113.1")[0], 429, "same client IP")
        self.assertEqual(self.get(key="key-c", forwarded_for="203.0.113.2")[0], 200, "another client IP")

    def test_one_api_key_is_limited_across_client_addresses(self) -> None:
        for index in range(3):
            self.assertEqual(self.get(key="key-a", forwarded_for=f"203.0.113.{index + 10}")[0], 200)
        self.assertEqual(self.get(key="key-a", forwarded_for="203.0.113.99")[0], 429)

    def test_a_request_with_no_key_still_counts_against_its_client(self) -> None:
        for _ in range(3):
            self.assertEqual(self.get(key=None)[0], 401)
        self.assertEqual(self.get(key=None)[0], 429)
        self.assertEqual(self.auth.calls, 3)


    def test_a_verified_key_is_not_locked_out_by_its_shared_client_ip(self) -> None:
        # Behind an untrusted proxy every client shares one IP; unauthenticated traffic must not lock out the owner.
        self.assertEqual(self.get(key="key-a")[0], 200)
        self.assertEqual([self.get(key=None)[0] for _ in range(3)], [401, 401, 429])
        self.assertEqual(self.get(key="key-guess")[0], 429, "an unknown key still pays the IP bucket")
        self.assertEqual(self.get(key="key-a")[0], 200, "the verified key only spends its own bucket")
        self.assertEqual(self.get(key="key-a")[0], 200)
        self.assertEqual(self.get(key="key-a")[0], 429, "and its own bucket still applies")

    def test_a_rejected_key_loses_its_verified_status(self) -> None:
        self.assertEqual(self.get(key="key-a")[0], 200)
        self.auth.authenticate = lambda **_: (_ for _ in ()).throw(AuthError("unauthenticated", 401))
        self.assertEqual(self.get(key="key-a")[0], 401)
        self.assertEqual([self.get(key=None)[0] for _ in range(2)], [401, 401])
        self.assertEqual(self.get(key="key-a")[0], 429, "once revoked, the key pays the IP bucket again")

    def test_a_transient_miniflux_failure_keeps_the_key_verified(self) -> None:
        self.assertEqual(self.get(key="key-a")[0], 200)
        authenticate = self.auth.authenticate
        self.auth.authenticate = lambda **_: (_ for _ in ()).throw(AuthError("miniflux_unavailable", 502))
        self.assertEqual(self.get(key="key-a")[0], 502)
        self.auth.authenticate = authenticate
        self.assertEqual([self.get(key=None)[0] for _ in range(3)], [401, 401, 429])
        self.assertEqual(self.get(key="key-a")[0], 200, "still verified after Miniflux recovers")

if __name__ == "__main__":
    unittest.main()
