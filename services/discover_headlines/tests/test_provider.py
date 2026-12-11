"""Upstream fetch through the pinned-DNS client. No socket is opened: resolver and requester are fakes."""
from __future__ import annotations

import unittest

from services.content_fallback.http_client import PinnedHTTPClient, UnsafeURL
from services.discover_headlines.editions import (
    BRAZIL_EDITION,
    TOPICS,
    WORLD_EDITIONS,
    parse_world_editions,
)
from services.discover_headlines.provider import (
    DEFAULT_RETRY_AFTER_SECONDS,
    AllowlistResolver,
    GoogleNewsProvider,
    UpstreamRateLimited,
    UpstreamUnavailable,
    parse_retry_after,
)
from services.discover_headlines.tests.support import feed, item, response

PUBLIC_IP = "203.0.113.10"  # documentation range; the fake requester never connects


class FakeUpstream:
    def __init__(self, *responses):
        self.responses = list(responses)
        self.requests = []
        self.resolved = []

    def resolve(self, host, port, allow_private):
        self.resolved.append((host, port, allow_private))
        return PUBLIC_IP

    def request(self, url, pinned_ip, port, headers, timeout, max_bytes):
        self.requests.append((url, pinned_ip, headers, timeout, max_bytes))
        result = self.responses.pop(0)
        return result(url) if callable(result) else result

    def provider(self):
        client = PinnedHTTPClient(resolver=AllowlistResolver(frozenset({"news.google.com"}), resolver=self.resolve),
                                  requester=self.request)
        return GoogleNewsProvider(client)


class EditionTests(unittest.TestCase):
    def test_urls_are_built_from_enums_only(self):
        self.assertEqual(BRAZIL_EDITION.feed_url("TOP"), "https://news.google.com/rss?hl=pt-BR&gl=BR&ceid=BR:pt-419")
        self.assertEqual(WORLD_EDITIONS["US"].feed_url("TECHNOLOGY"),
                         "https://news.google.com/rss/headlines/section/topic/TECHNOLOGY?hl=en-US&gl=US&ceid=US:en")
        self.assertEqual(WORLD_EDITIONS["PT"].feed_url("TOP"), "https://news.google.com/rss?hl=pt-PT&gl=PT&ceid=PT:pt-150")
        expected = {"US": "US:en", "PT": "PT:pt-150", "GB": "GB:en", "ES": "ES:es", "FR": "FR:fr", "DE": "DE:de",
                    "AR": "AR:es-419", "MX": "MX:es-419"}
        self.assertEqual({code: e.ceid for code, e in WORLD_EDITIONS.items()}, expected)
        for topic in TOPICS:
            self.assertTrue(WORLD_EDITIONS["GB"].feed_url(topic).startswith("https://news.google.com/rss"))
        with self.assertRaises(ValueError):
            BRAZIL_EDITION.feed_url("https://evil.example/")

    def test_world_editions_are_validated_and_capped(self):
        self.assertEqual(parse_world_editions(None), ("US",))
        self.assertEqual(parse_world_editions("US,PT,US"), ("US", "PT"))
        for raw in ("", "BR", "us", "US,XX", "US,PT,GB,ES,FR,DE", "US;PT", "news.google.com"):
            with self.subTest(raw):
                with self.assertRaises(ValueError):
                    parse_world_editions(raw)
        self.assertEqual(len(parse_world_editions("US,PT,GB,ES,FR")), 5)


class AllowlistTests(unittest.TestCase):
    def test_only_the_exact_host_on_443_is_resolved_and_never_as_private(self):
        calls = []
        resolver = AllowlistResolver(frozenset({"news.google.com"}),
                                     resolver=lambda h, p, private: calls.append((h, p, private)) or PUBLIC_IP)
        self.assertEqual(resolver("News.Google.com.", 443, True), PUBLIC_IP)
        self.assertEqual(calls, [("news.google.com", 443, False)])
        for host, port in (("news.google.com", 80), ("evil.news.google.com", 443), ("google.com", 443),
                           ("news.google.com.evil.test", 443), ("127.0.0.1", 443), ("", 443)):
            with self.subTest(host=host, port=port):
                with self.assertRaises(UnsafeURL):
                    resolver(host, port)
        self.assertEqual(len(calls), 1)


class GoogleNewsProviderTests(unittest.TestCase):
    def test_fetches_the_enum_url_and_parses(self):
        upstream = FakeUpstream(response(feed(item("Invented headline - Example Daily")).encode()))
        items = upstream.provider().fetch(WORLD_EDITIONS["US"], "SCIENCE", region="WORLD")
        self.assertEqual([i["title"] for i in items], ["Invented headline"])
        self.assertEqual(items[0]["topic"], "SCIENCE")
        url, ip, headers, timeout, max_bytes = upstream.requests[0]
        self.assertEqual(url, "https://news.google.com/rss/headlines/section/topic/SCIENCE?hl=en-US&gl=US&ceid=US:en")
        self.assertEqual(ip, PUBLIC_IP)
        self.assertNotIn("X-Miniflux-API-Key", headers)
        self.assertLessEqual(timeout, 10)
        self.assertLessEqual(max_bytes, 2 * 1024 * 1024)

    def test_redirect_off_the_allowlist_is_refused(self):
        for location in ("https://example-news.test/", "http://news.google.com/rss", "https://127.0.0.1/"):
            with self.subTest(location):
                upstream = FakeUpstream(response(b"", status=302, headers={"location": location}))
                with self.assertRaises(UpstreamUnavailable):
                    upstream.provider().fetch(BRAZIL_EDITION, "TOP", region="BR")
                self.assertEqual(len(upstream.requests), 1)

    def test_same_host_redirect_is_followed_within_limits(self):
        body = feed(item("After redirect - Example Daily")).encode()
        upstream = FakeUpstream(response(b"", status=302, headers={"location": "/rss?hl=pt-BR&gl=BR&ceid=BR:pt-419"}),
                                response(body))
        self.assertEqual(len(upstream.provider().fetch(BRAZIL_EDITION, "TOP", region="BR")), 1)
        loop = FakeUpstream(*[response(b"", status=302, headers={"location": "/rss"})] * 5)
        with self.assertRaises(UpstreamUnavailable):
            loop.provider().fetch(BRAZIL_EDITION, "TOP", region="BR")

    def test_rate_limit_carries_retry_after(self):
        upstream = FakeUpstream(response(b"", status=429, headers={"retry-after": "120"}))
        with self.assertRaises(UpstreamRateLimited) as ctx:
            upstream.provider().fetch(BRAZIL_EDITION, "TOP", region="BR")
        self.assertEqual(ctx.exception.retry_after_seconds, 120)
        self.assertEqual(parse_retry_after(None), DEFAULT_RETRY_AFTER_SECONDS)
        self.assertEqual(parse_retry_after("Fri, 11 Dec 2026 02:28:54 GMT"), DEFAULT_RETRY_AFTER_SECONDS)
        self.assertEqual(parse_retry_after("0"), 1)
        self.assertEqual(parse_retry_after("99999999"), 6 * 3600)

    def test_bad_upstream_answers_are_unavailable(self):
        cases = [response(b"", status=503), response(b"<html/>", headers={"content-type": "text/html"}),
                 response(b"<rss><channel><item>")]
        for case in cases:
            with self.subTest(case.status):
                with self.assertRaises(UpstreamUnavailable):
                    FakeUpstream(case).provider().fetch(BRAZIL_EDITION, "TOP", region="BR")


if __name__ == "__main__":
    unittest.main()
