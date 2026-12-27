from __future__ import annotations

import json
import math
import threading
import time
import unittest
from datetime import datetime, timezone
from unittest.mock import Mock, patch
from urllib.parse import parse_qs, urlsplit

from services.content_fallback.http_client import HTTPResponse
from services.story_ranker import background, server
from services.story_ranker.adapters import OllamaEmbedder, TitleVectorCache
from services.story_ranker.core import RankingStopped
from services.story_ranker.same_story import SameStoryIndex
from services.story_ranker.tests import test_server as fixtures

NOW = 1_800_000_000
DAY = 86400
KEY = "synthetic-index-key"
PATH = "/v1/same-story"
NEWEST = "/v1/entries?status=read&status=unread&limit=1&order=id&direction=desc"


def entry(number, age=0, feed=None, title=None):
    return {"id": number, "feed": {"id": feed or number}, "title": f"Launch {number}" if title is None else title,
            "published_at": datetime.fromtimestamp(NOW - age, timezone.utc).isoformat(), "content": "Discard me"}


class Source:
    def __init__(self):
        self.pages = []
        self.paths = []
        self.owner = 1
        self.newest = None  # the highest id when a full load starts; by default, that of the pages to come

    def get(self, url, **options):
        path = url.removeprefix(fixtures.BASE)
        if path == NEWEST:
            ids = [self.newest] if self.newest else [row["id"] for page in self.pages for row in page if row]
            return HTTPResponse(200, {}, json.dumps({"entries": [{"id": max(ids)}] if ids else []}).encode(), "")
        self.paths.append(path)
        payload = {"id": self.owner} if self.paths[-1] == "/v1/me" else {"entries": self.pages.pop(0)}
        return HTTPResponse(200, {}, json.dumps(payload).encode(), "")


class Models:
    def __init__(self):
        self.embedder = self.reranker = self
        self.vectors = {}
        self.batches = []
        self.pairs = []
        self.scores = {}

    def embed_uncached(self, titles):
        self.batches.append(titles)
        return [self.vectors.get(title, [2, 0]) for title in titles]

    def score_interruptible(self, pairs, should_stop):
        assert len(pairs) <= 16
        for first, second in zip(pairs[::2], pairs[1::2], strict=True):
            assert first == second[::-1]
        self.pairs.extend(pairs)
        return [self.scores.get(pair, 4.0) for pair in pairs]


class IndexTests(unittest.TestCase):
    def setUp(self):
        self.source = Source()
        self.http = Mock(wraps=self.source)
        self.home = background.HomeList(fixtures.BASE, "fixture", http=self.http)
        self.enterContext(patch.object(background, "read_private_key_file", return_value=KEY))
        self.index = SameStoryIndex(self.home)
        self.models = Models()
        self.gate = server.InferenceGate(max_waiting=2, wait_seconds=3)

    def load(self, *pages, now=NOW):
        self.source.pages.extend(pages)
        list(self.index.refresh(now))

    def prepare(self):
        """Every step before the first score."""
        while self.index._missing or self.index._uncounted:
            self.assertTrue(self.index.step(self.models, self.gate))

    def finish(self):
        while self.index.pending:
            self.assertTrue(self.index.step(self.models, self.gate))

    def test_pages_cursor_age_limits_and_validation(self):
        self.load([entry(i, feed=1) for i in range(1, 101)],
                  [entry(101, 7 * DAY + 1), entry(102, -DAY - 1), entry(103, title=" "),
                   entry(104, 7 * DAY, title="x" * 500), entry(105, -DAY), {}, entry(106, title="")])
        self.assertEqual(self.source.paths[0], "/v1/me")
        for path, offset in zip(self.source.paths[1:], ("0", "100"), strict=True):
            self.assertEqual(urlsplit(path).path, "/v1/entries")
            self.assertEqual(parse_qs(urlsplit(path).query), {
                "status": ["read", "unread"], "order": ["published_at"], "direction": ["desc"],
                "limit": ["100"], "published_after": [str(NOW - 7 * DAY)], "offset": [offset]})
        for call in self.http.get.call_args_list:
            self.assertEqual(call.kwargs["headers"]["X-Auth-Token"], KEY)
            self.assertEqual(call.kwargs["same_origin"], fixtures.BASE)
            self.assertEqual(call.kwargs["max_redirects"], 0)
            self.assertTrue(call.kwargs["allow_private_origin"])
        self.assertEqual(self.index.answer(1, list(range(101, 107)))["pending"], [104, 105])
        self.finish()
        self.assertIn("x" * 300, sum(self.models.batches, []))
        self.assertEqual(self.models.batches[0][0], "Launch 105")
        self.assertLessEqual(max(map(len, self.models.batches)), 32)
        self.load([entry(i, feed=1) for i in range(107, 207)], [entry(207)], now=NOW + 1)
        self.assertEqual(self.source.paths.count("/v1/me"), 1)
        for path, cursor in zip(self.source.paths[-2:], ("106", "206"), strict=True):
            self.assertEqual(parse_qs(urlsplit(path).query), {
                "status": ["read", "unread"], "order": ["id"], "direction": ["asc"],
                "after_entry_id": [cursor], "limit": ["100"]})
        self.assertEqual(self.index.answer(1, [104, 207])["pending"], [207])

    def test_limit_and_home_vector_cache_survive_large_build(self):
        embedder = self.models.embedder = OllamaEmbedder()
        embedder._cache = TitleVectorCache(2)
        embedder._embed = Mock(side_effect=self.models.embed_uncached)
        embedder.embed(["Home"])
        self.load(*([entry(i + j, feed=1) for j in range(100)] for i in range(1, 6001, 100)))
        self.assertEqual(len(self.index.pending), 6000)
        self.assertEqual(len(self.source.paths), 61)
        while len(self.models.batches) < 189:
            self.index.step(self.models, self.gate)
        self.assertEqual(list(embedder._cache.vectors), ["Home"])

    def test_direct_links_window_feed_floor_and_mean(self):
        self.models.vectors = {"Launch 2": [0.66, math.sqrt(1 - 0.66**2)], "Launch 3": [0, 1],
                               "Launch 4": [0.64, math.sqrt(1 - 0.64**2)]}
        self.models.scores = {("Launch 1", "Launch 2"): 1, ("Launch 2", "Launch 1"): 3}
        self.load([entry(1), entry(2, 3 * DAY), entry(3), entry(4), entry(5, feed=1), entry(6, 3 * DAY + 1)])
        self.finish()
        self.assertEqual([b for a, b in self.models.pairs if a == "Launch 1"], ["Launch 2"])
        stories = self.index.answer(1, [1, 2, 3])["stories"]
        self.assertEqual([other["id"] for other in stories["1"]["others"]], [2])
        self.assertEqual(stories["1"]["others"][0]["score"], 2)
        self.assertAlmostEqual(stories["1"]["others"][0]["cosine"], 0.66)
        self.assertIn(3, [other["id"] for other in stories["2"]["others"]])
        self.assertEqual({k: v for k, v in stories["1"].items() if k != "others"}, {
            "feed_id": 1, "published_at": entry(1)["published_at"], "title": "Launch 1", "near": 0})

    def test_reload_replaces_titles_and_drops_missing_without_rescoring_survivors(self):
        self.load([entry(i) for i in range(1, 5)])
        self.finish()
        self.models.pairs.clear()
        self.load([entry(1), entry(2, title="New launch"), entry(4)], now=NOW + 6 * 3600)
        self.assertIn("offset=0", self.source.paths[-1])
        self.assertEqual(self.index.answer(1, [1, 2, 3, 4])["pending"], [2])
        self.finish()
        self.assertEqual(len(self.models.pairs), 4)
        self.assertTrue(all("New launch" in pair for pair in self.models.pairs))
        self.assertEqual(set(self.index.answer(1, [1, 2, 3, 4])["stories"]), {"1", "2", "4"})

    def test_near_before_cap_arrivals_expiry_and_sorted_top_twenty(self):
        self.load([entry(i, 7 * DAY if i == 1 else 5 * DAY, feed=1) for i in range(1, 46)])
        self.finish()
        self.models.scores = {("Launch 46", "Launch 8"): 8}
        self.load([entry(46, 5 * DAY)])
        self.finish()
        self.assertEqual(len(self.models.pairs), 80)
        story = self.index.answer(1, [46])["stories"]["46"]
        self.assertEqual(story["near"], 45)
        self.assertEqual([item["id"] for item in story["others"]], [8] + [i for i in range(1, 21) if i != 8])
        self.assertEqual(story["others"][0]["near"], 1)
        self.load([entry(47, 5 * DAY, feed=1)], now=NOW + 1)
        self.finish()
        answer = self.index.answer(1, [1, 46, 47])
        self.assertNotIn("1", answer["stories"])
        self.assertEqual(answer["stories"]["46"]["near"], 45)
        self.assertEqual(answer["stories"]["47"]["others"][0]["near"], 45)
        self.assertNotIn(1, [item["id"] for item in answer["stories"]["46"]["others"]])

    def test_waiting_reader_preempts_then_resume_does_not_repeat_even_low_scores(self):
        self.load([entry(i) for i in range(1, 13)])
        self.prepare()
        score = self.models.score_interruptible
        reader = threading.Thread(target=lambda: self.gate.acquire("reader"))

        def interrupt(pairs, should_stop):
            score(pairs, should_stop)
            reader.start()
            deadline = time.monotonic() + 2
            while not self.gate.wanted() and time.monotonic() < deadline:
                time.sleep(0.001)
            return [1] * len(pairs)

        with patch.object(self.models, "score_interruptible", interrupt):
            self.assertFalse(self.index.step(self.models, self.gate))
        reader.join(2)
        self.assertFalse(self.index.step(self.models, self.gate))
        self.gate.release("reader")
        self.finish()
        self.assertEqual(len(set(self.models.pairs)), 132)
        self.assertEqual(len(self.models.pairs), 132)
        self.assertNotIn(2, [item["id"] for item in self.index.answer(1, [1])["stories"]["1"]["others"]])

    def test_thresholds_are_inclusive_at_vector_precision_and_closest_win(self):
        for i in range(1, 44):
            cosine = 0.64 if i == 1 else 0.65 if i == 2 else 0.75 if i == 3 else 0.8
            self.models.vectors[f"Launch {i}"] = [cosine, math.sqrt(1 - cosine**2)]
        self.load([entry(i, feed=1) for i in range(1, 44)])
        self.finish()
        self.load([entry(44, feed=2)])
        self.finish()
        self.assertEqual({b for a, b in self.models.pairs if a == "Launch 44"},
                         {f"Launch {i}" for i in range(4, 44)})
        self.assertEqual(self.index.answer(1, [44])["stories"]["44"]["near"], 41)
        self.load([entry(1, feed=1), entry(2, feed=1), entry(45, feed=2)], now=NOW + 6 * 3600)
        self.finish()
        self.assertEqual([b for a, b in self.models.pairs if a == "Launch 45"], ["Launch 2"])

    def test_an_entry_that_arrives_behind_a_page_already_read_comes_with_the_next_turn(self):
        self.source.newest = 200
        # 201 is dated now and 202 three days ago: only 202 is on a page still to be read.
        self.load([entry(i, feed=1) for i in range(101, 201)], [entry(202, 3 * DAY)])
        self.load([entry(201), entry(202, 3 * DAY)], now=NOW + 60)
        self.assertIn("after_entry_id=200&", self.source.paths[-1])
        self.assertEqual(self.index.answer(1, [201, 202])["pending"], [201, 202])

    def test_a_crowded_subject_is_crowded_from_the_first_score(self):
        self.load([entry(i) for i in range(1, 46)])
        while not self.models.pairs:
            self.index.step(self.models, self.gate)
        story = self.index.answer(1, [1])["stories"]["1"]
        self.assertEqual({story["near"], *(item["near"] for item in story["others"])}, {44})

    def test_no_answer_before_the_account_is_known(self):
        self.assertEqual(self.index.answer(1, [1]), {"available": False, "reason_code": "INDEX_STARTING"})

    def test_accounts_never_share_rows_on_key_rotation(self):
        self.load([entry(1), entry(2)])
        self.finish()
        self.source.owner = 2
        with patch.object(background, "read_private_key_file", return_value="rotated"):
            self.load([entry(1, title="Replacement")])
        self.assertEqual(self.index.answer(1, [1]), {"available": False, "reason_code": "OTHER_ACCOUNT"})
        self.assertEqual(self.index.answer(2, [1, 2])["stories"], {})
        self.assertEqual(self.index.answer(2, [1, 2])["pending"], [1])

    def test_interrupted_batch_keeps_noncontiguous_whole_pairs(self):
        self.load([entry(i) for i in range(1, 5)])
        self.prepare()
        with patch.object(self.models, "score_interruptible",
                          side_effect=RankingStopped([None, None, 3, 5, None, None])):
            self.index.step(self.models, self.gate)
        self.assertEqual(self.index.answer(1, [1])["stories"]["1"]["others"][0]["id"], 3)
        self.finish()
        self.assertNotIn(("Launch 1", "Launch 3"), self.models.pairs)
        self.assertNotIn(("Launch 3", "Launch 1"), self.models.pairs)
        self.assertEqual(len(self.models.pairs), 10)

    def test_expired_slot_is_reused_without_reviving_links(self):
        self.load([entry(1, 7 * DAY), entry(2, 5 * DAY), entry(3, 5 * DAY)])
        self.finish()
        self.load([], now=NOW + 1)
        self.load([entry(4)], now=NOW + 2)
        self.finish()
        stories = self.index.answer(1, [1, 2, 3, 4])["stories"]
        self.assertEqual(set(stories), {"2", "3"})
        self.assertEqual(stories["2"]["others"][0]["id"], 3)
        self.assertEqual(stories["3"]["near"], 1)

    def work(self):
        service = Mock(resolve=Mock(return_value=(None, self.models)))
        self.enterContext(patch.object(background, "rank_story_candidates"))
        self.enterContext(patch.object(background.time, "time", return_value=NOW))
        return background.BackgroundRanker(service=service, gate=self.gate, home_list=Mock(return_value=[]),
                                           index=self.index)

    def test_home_checked_mid_build_and_changed_page_goes_first(self):
        work = self.work()
        clock = [1000]
        events = []
        work._home_list.side_effect = [[], [entry(1)]]
        background.rank_story_candidates.side_effect = lambda rows, **kw: events.append(len(rows))
        embed = self.models.embed_uncached

        def slow(titles):
            events.append("embed")
            clock[0] += 60
            return embed(titles)

        self.models.embed_uncached = slow
        self.source.pages = [[entry(i) for i in range(1, 35)], []]
        with patch.object(background.time, "monotonic", lambda: clock[0]):
            self.assertEqual(work.cycle(), 0)
            work.cycle()
        self.assertEqual(events, [0, "embed", 1, "embed"])

    def test_age_out_even_when_miniflux_fails(self):
        work = self.work()
        self.load([entry(1, 7 * DAY), entry(2, 5 * DAY)])
        self.finish()
        with patch.object(background.time, "time", return_value=NOW + 1), \
                patch.object(self.home, "page", side_effect=RuntimeError("MINIFLUX_HTTP_502")), \
                self.assertLogs(background._LOGGER, "WARNING") as logs:
            work.cycle()
        self.assertIn("background index FAILED MINIFLUX_HTTP_502", logs.output[0])
        self.assertEqual(self.index.answer(1, [1, 2])["stories"], {})

    def test_a_finished_index_needs_no_model(self):
        work = self.work()
        work._home_list.side_effect = ValueError("failed")
        work._service.resolve.side_effect = RuntimeError("PROFILE_UNAVAILABLE")
        self.source.pages = [[], []]
        with self.assertLogs(background._LOGGER, "WARNING") as logs:
            work.cycle()
            work.cycle()
        self.assertEqual([line for line in logs.output if "background index" in line], [])
        self.assertEqual(len(self.source.paths), 3)

    def test_a_reader_wakes_home_after_its_failure(self):
        work = self.work()
        self.source.pages = [[]]
        work._home_list.side_effect = ValueError("failed")
        with self.assertLogs(background._LOGGER, "WARNING"):
            work.cycle()
        work._home_list.side_effect = None
        work.cycle()
        self.assertEqual(work._home_list.call_count, 1)
        work.nudge()
        work.cycle()
        self.assertEqual(work._home_list.call_count, 2)

    def test_a_reader_who_comes_while_home_fails_is_not_forgotten(self):
        work = self.work()
        self.source.pages = [[]]

        def fail():
            work.nudge()
            raise ValueError("failed")

        work._home_list.side_effect = fail
        with self.assertLogs(background._LOGGER, "WARNING"):
            self.assertEqual(work.cycle(), 0)
            work._wake.clear()
            work.cycle()
        self.assertEqual(work._home_list.call_count, 2)

    def test_failure_backoff_is_independent_and_identity_checked_again(self):
        work = self.work()
        clock = [1000]
        self.enterContext(patch.object(background.time, "monotonic", lambda: clock[0]))
        self.source.pages = [[entry(987654), entry(2)]]
        with patch.object(self.models, "embed_uncached", side_effect=ValueError("Launch 987654 " + KEY)), \
                self.assertLogs(background._LOGGER, "WARNING") as logs:
            self.assertEqual(work.cycle(), background.CHECK_SECONDS)
        for secret in ("Launch", "987654", KEY):
            self.assertNotIn(secret, str(logs.output))
        clock[0] += 60
        work._home_list.return_value = [entry(3)]
        work.cycle()
        self.assertEqual(background.rank_story_candidates.call_count, 2)
        self.assertEqual(len(self.source.paths), 2)
        clock[0] += background.PAUSE_SECONDS
        self.source.owner = 2
        self.source.pages = [[entry(4), entry(5)]]
        work._home_list.side_effect = ValueError("failed")
        with self.assertLogs(background._LOGGER, "WARNING"):
            work.cycle()
        self.assertEqual(self.source.paths.count("/v1/me"), 2)
        self.assertEqual(set(self.index.answer(2, [987654, 4, 5])["stories"]), {"4", "5"})
        self.assertEqual(self.index.answer(1, [4]), {"available": False, "reason_code": "OTHER_ACCOUNT"})


class EndpointTests(unittest.TestCase):
    def setUp(self):
        self.http = fixtures.ServerTests()
        self.addCleanup(self.http.doCleanups)
        self.http.setUp()

    def request(self, body=None, **kw):
        return self.http.request("POST", PATH, body, **kw)[:2]

    def test_off_and_auth_before_json(self):
        self.assertEqual(self.request({"ids": [1]}), (200, {"available": False, "reason_code": "INDEX_OFF"}))
        self.assertEqual(self.request(raw=b"{", key=None)[0], 401)
        self.assertEqual(self.request(raw=b"{", headers={"Origin": "null"})[0], 403)

    def test_bad_requests_have_codes(self):
        for body in ([], {}, {"ids": []}, {"ids": {}}, {"ids": list(range(1, 502))}, {"ids": [1, 1]},
                     {"ids": [1], "profile": "x"}, *({"ids": [v]} for v in (None, True, "1", 1.0, 0, -1, []))):
            with self.subTest(body=body):
                status, answer = self.request(body)
                self.assertEqual(status, 400)
                self.assertTrue(answer["reason_code"])
        for raw in (b"{", b'{"ids":[1],"ids":[2]}', b"\xff"):
            status, answer = self.request(raw=raw)
            self.assertEqual(status, 400)
            self.assertTrue(answer["reason_code"])
        self.assertEqual(self.request({"ids": list(range(1, 501))})[0], 200)

    def test_live_snapshot_owner_only_during_inference(self):
        source = Source()
        source.pages = [[entry(987654), entry(2), entry(3)]]
        with patch.object(background, "PinnedHTTPClient", return_value=source), \
                patch.object(background, "read_private_key_file", return_value=KEY):
            work = background.build(self.http.service, self.http.gate, fixtures.BASE, {background.KEY_FILE_ENV: "key"})
            list(work.index.refresh(NOW))
        self.http.server.RequestHandlerClass = server.make_handler(
            auth=self.http.auth, settings=self.http.settings, service=self.http.service, gate=self.http.gate,
            background=work)
        ids = {"ids": [987654, 2, 99]}
        self.assertEqual(self.request(ids, key="key-user-2"), (200, {"available": False, "reason_code": "OTHER_ACCOUNT"}))
        models = Models()
        work.index.step(models, self.http.gate)
        with self.assertLogs(server._LOGGER, "INFO") as logs:
            asked = []

            def during_inference(pairs, should_stop):
                asked.append(len(pairs))
                self.assertFalse(self.http.gate.acquire_idle())
                self.assertEqual(self.request(ids), (200, {"available": True, "complete": False, "stories": {},
                                                          "pending": [987654, 2], "persistent_state": False}))
                return [4] * len(pairs)
            with patch.object(models, "score_interruptible", during_inference):
                while not asked:
                    work.index.step(models, self.http.gate)
            while work.index.pending:
                work.index.step(models, self.http.gate)
            status, result = self.request(ids)
        self.assertEqual(status, 200)
        self.assertEqual(result["pending"], [])
        self.assertTrue(result["complete"])
        self.assertEqual(result["stories"]["987654"]["others"][0], {
            "id": 2, "title": "Launch 2", "feed_id": 2, "published_at": entry(2)["published_at"],
            "cosine": 1, "score": 4, "near": 2})
        for secret in ("987654", "Launch", KEY, "key-user-1"):
            self.assertNotIn(secret, str(logs.output))
