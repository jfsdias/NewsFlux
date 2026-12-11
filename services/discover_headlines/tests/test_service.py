from __future__ import annotations

import threading
import time
import unittest

from services.discover_headlines.editions import BRAZIL_EDITION, WORLD_EDITIONS
from services.discover_headlines.provider import UpstreamRateLimited, UpstreamUnavailable
from services.discover_headlines.service import HeadlineCache, headlines, is_brazilian_host, merge_items


def headline(title, host="example-news.test", published="2026-12-11T02:00:00Z", link=None, lang="en-US"):
    return {"id": title, "title": title, "source_name": host, "source_url": f"https://{host}", "source_host": host,
            "link": link or f"https://news.google.com/rss/articles/{title.replace(' ', '')}", "published_at": published,
            "topic": "TOP", "region": "WORLD", "lang": lang}


class Clock:
    def __init__(self):
        self.now = 1000.0

    def __call__(self):
        return self.now


class FakeProvider:
    name = "fake"

    def __init__(self, *outcomes):
        self.outcomes = list(outcomes)
        self.calls = []

    def fetch(self, edition, topic, *, region):
        self.calls.append((edition.code, topic, region))
        outcome = self.outcomes.pop(0) if len(self.outcomes) > 1 else self.outcomes[0]
        if isinstance(outcome, Exception):
            raise outcome
        return outcome() if callable(outcome) else outcome


class CacheTests(unittest.TestCase):
    def cache(self, provider, clock):
        return HeadlineCache(provider, ttl_seconds=1800, failure_backoff_seconds=60, clock=clock,
                             wall_clock=lambda: 1_765_420_000.0)

    def test_fresh_within_ttl_then_refetched(self):
        clock = Clock()
        provider = FakeProvider([headline("a")], [headline("b")])
        cache = self.cache(provider, clock)
        self.assertEqual(cache.get(BRAZIL_EDITION, "TOP", region="BR").items[0]["title"], "a")
        clock.now += 1799
        result = cache.get(BRAZIL_EDITION, "TOP", region="BR")
        self.assertFalse(result.stale)
        self.assertEqual(len(provider.calls), 1)
        clock.now += 2
        self.assertEqual(cache.get(BRAZIL_EDITION, "TOP", region="BR").items[0]["title"], "b")
        self.assertEqual(len(provider.calls), 2)
        cache.get(BRAZIL_EDITION, "SPORTS", region="BR")
        self.assertEqual(len(provider.calls), 3, "each (edition, topic) has its own entry")

    def test_failure_serves_the_last_good_items_as_stale(self):
        clock = Clock()
        provider = FakeProvider([headline("a")], UpstreamUnavailable("fetch_failed"))
        cache = self.cache(provider, clock)
        cache.get(BRAZIL_EDITION, "TOP", region="BR")
        clock.now += 3600
        result = cache.get(BRAZIL_EDITION, "TOP", region="BR")
        self.assertTrue(result.stale)
        self.assertEqual([i["title"] for i in result.items], ["a"])
        self.assertEqual(result.fetched_at, 1_765_420_000.0)
        # Backoff: no new upstream request for a minute.
        cache.get(BRAZIL_EDITION, "TOP", region="BR")
        self.assertEqual(len(provider.calls), 2)

    def test_failure_without_cache_is_empty_and_stale(self):
        result = self.cache(FakeProvider(UpstreamUnavailable("x")), Clock()).get(BRAZIL_EDITION, "TOP", region="BR")
        self.assertEqual((result.items, result.fetched_at, result.stale), ([], None, True))

    def test_rate_limit_honours_retry_after(self):
        clock = Clock()
        provider = FakeProvider(UpstreamRateLimited(900), [headline("later")])
        cache = self.cache(provider, clock)
        self.assertTrue(cache.get(BRAZIL_EDITION, "TOP", region="BR").stale)
        clock.now += 899
        self.assertTrue(cache.get(BRAZIL_EDITION, "TOP", region="BR").stale)
        self.assertEqual(len(provider.calls), 1)
        clock.now += 2
        result = cache.get(BRAZIL_EDITION, "TOP", region="BR")
        self.assertFalse(result.stale)
        self.assertEqual(len(provider.calls), 2)

    def test_single_flight_per_key(self):
        gate = threading.Event()

        def slow():
            gate.wait(2)
            return [headline("a")]

        provider = FakeProvider(slow)
        cache = HeadlineCache(provider)
        threads = [threading.Thread(target=cache.get, args=(BRAZIL_EDITION, "TOP"), kwargs={"region": "BR"})
                   for _ in range(8)]
        for thread in threads:
            thread.start()
        time.sleep(0.1)
        gate.set()
        for thread in threads:
            thread.join(3)
        self.assertEqual(len(provider.calls), 1)


class MergeTests(unittest.TestCase):
    def test_world_drops_brazilian_hosts(self):
        self.assertTrue(is_brazilian_host("example.com.br"))
        self.assertTrue(is_brazilian_host("example.br."))
        self.assertFalse(is_brazilian_host("example-br.test"))
        self.assertFalse(is_brazilian_host("brazil-news.test"))
        items = [headline("a", host="jornal-exemplo.com.br"), headline("b", host="example-news.test")]
        self.assertEqual([i["title"] for i in merge_items([items], exclude_brazil=True)], ["b"])
        self.assertEqual(len(merge_items([items], exclude_brazil=False)), 2)

    def test_merge_dedupes_sorts_newest_first_and_caps(self):
        us = [headline("Same story", published="2026-12-11T01:00:00Z"), headline("Old", published="2026-12-10T01:00:00Z"),
              headline("Undated", published=None)]
        pt = [headline("same STORY", published="2026-12-11T01:00:00Z", link="https://news.google.com/rss/articles/other"),
              headline("New", host="exemplo-noticias.test", published="2026-12-11T03:00:00Z")]
        merged = merge_items([us, pt], exclude_brazil=True)
        self.assertEqual([i["title"] for i in merged], ["New", "Same story", "Old", "Undated"])
        many = [[headline(f"s{n}", published=f"2026-12-11T{n % 24:02d}:00:00Z") for n in range(80)]]
        self.assertEqual(len(merge_items(many, exclude_brazil=True)), 50)

    def test_world_merges_the_chosen_editions(self):
        provider = FakeProvider(lambda: [headline("x")])
        cache = HeadlineCache(provider)
        payload = headlines(cache, region="WORLD", topic="TOP", editions=("US", "PT", "MX"))
        self.assertEqual([c[0] for c in provider.calls], ["US", "PT", "MX"])
        self.assertEqual(len(payload["items"]), 1)
        self.assertFalse(payload["stale"])
        self.assertRegex(payload["fetched_at"], r"^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$")

    def test_one_failing_edition_marks_the_answer_stale(self):
        provider = FakeProvider([headline("us")], UpstreamUnavailable("x"))
        payload = headlines(HeadlineCache(provider), region="WORLD", topic="TOP", editions=("US", "PT"))
        self.assertTrue(payload["stale"])
        self.assertEqual([i["title"] for i in payload["items"]], ["us"])

    def test_brazil_uses_only_the_brazil_edition(self):
        provider = FakeProvider([headline("a", host="jornal-exemplo.com.br")])
        payload = headlines(HeadlineCache(provider), region="BR", topic="NATION", editions=())
        self.assertEqual(provider.calls, [("BR", "NATION", "BR")])
        self.assertEqual(len(payload["items"]), 1, "Brazil keeps .br sources")
        self.assertIs(WORLD_EDITIONS.get("BR"), None)


if __name__ == "__main__":
    unittest.main()
