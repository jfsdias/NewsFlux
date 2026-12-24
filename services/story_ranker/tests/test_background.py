from __future__ import annotations

import json
import os
import tempfile
import threading
import time
import unittest
from unittest.mock import Mock, patch
from urllib.parse import parse_qs, urlsplit

from services.content_fallback.http_client import FetchError, HTTPResponse
from services.story_ranker import background, core, server
from services.story_ranker.background import PAUSE_SECONDS, RESUME_SECONDS, BackgroundRanker, HomeList
from services.story_ranker.profiles import ProfileRegistry, parse_profiles
from services.story_ranker.server import InferenceGate
from services.story_ranker.tests import test_server as fixtures
from services.story_ranker.tests.test_qwen_cpu import Embeddings, adapter, entries

KEY = "fixture-not-a-secret"


def miniflux_entry(number, minute=0, **changes):
    return {
        "id": number, "title": f" Story {number} ", "published_at": f"2026-10-20T00:{minute:02d}:00-03:00",
        "feed": {"id": number + 1000}, "content": "<p>never used</p>", **changes,
    }


class GateTests(unittest.TestCase):
    def test_background_work_takes_only_an_idle_slot(self):
        gate = InferenceGate(max_waiting=2, wait_seconds=5)
        self.assertTrue(gate.acquire("reader"))
        self.assertFalse(gate.acquire_idle())
        gate.release("reader")
        self.assertTrue(gate.acquire_idle())
        self.assertFalse(gate.acquire_idle())
        self.assertFalse(gate.wanted())

    def test_a_request_that_waits_is_seen_and_goes_next(self):
        gate = InferenceGate(max_waiting=2, wait_seconds=5)
        self.assertTrue(gate.acquire_idle())
        answers = []
        waiting = threading.Thread(target=lambda: answers.append(gate.acquire("reader")))
        waiting.start()
        deadline = time.monotonic() + 5
        while not gate.wanted() and time.monotonic() < deadline:
            time.sleep(0.005)
        self.assertTrue(gate.wanted())
        self.assertFalse(gate.acquire_idle())
        gate.release_idle()
        waiting.join(5)
        self.assertEqual(answers, [True])
        self.assertFalse(gate.wanted())
        self.assertFalse(gate.acquire_idle())


class HomeListTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.key_file = os.path.join(folder.name, "key")
        with open(self.key_file, "w") as file:
            file.write(KEY + "\n")
        os.chmod(self.key_file, 0o600)
        self.http = Mock()
        self.answer([])

    def answer(self, rows, status=200, body=None):
        body = json.dumps({"total": 999, "entries": rows}).encode() if body is None else body
        self.http.get.return_value = HTTPResponse(status, {"content-type": "application/json"}, body, "")

    def read(self):
        return HomeList(fixtures.BASE, self.key_file, http=self.http)()

    def test_asks_for_the_list_home_asks_for(self):
        # src/utils/home-entry-request.js buildHomeEntryRequest, first page, at the ranker's 200-entry limit.
        self.read()
        (url,), options = self.http.get.call_args
        parts = urlsplit(url)
        self.assertEqual(f"{parts.scheme}://{parts.netloc}{parts.path}", f"{fixtures.BASE}/v1/entries")
        self.assertEqual({name: values[0] for name, values in parse_qs(parts.query).items()}, {
            "status": "unread", "order": "published_at", "direction": "desc", "limit": "200", "globally_visible": "true",
        })
        self.assertEqual(options["headers"]["X-Auth-Token"], KEY)
        self.assertEqual((options["max_redirects"], options["same_origin"]), (0, fixtures.BASE))

    def test_rows_become_what_a_reader_sends(self):
        self.answer([miniflux_entry(1), miniflux_entry(9, 5), miniflux_entry(3, 5)])
        self.assertEqual(self.read(), [
            {"id": 3, "feed_id": 1003, "published_at": "2026-10-20T00:05:00-03:00", "title": "Story 3"},
            {"id": 9, "feed_id": 1009, "published_at": "2026-10-20T00:05:00-03:00", "title": "Story 9"},
            {"id": 1, "feed_id": 1001, "published_at": "2026-10-20T00:00:00-03:00", "title": "Story 1"},
        ])

    def test_a_row_the_ranker_cannot_use_is_left_out(self):
        self.answer([
            miniflux_entry(1), miniflux_entry(2, title="  "), miniflux_entry(3, published_at="soon"),
            miniflux_entry(4, feed=None), miniflux_entry(True), "row", miniflux_entry(1),
        ])
        self.assertEqual([row["id"] for row in self.read()], [1])

    def test_failures_name_a_code_and_never_the_key(self):
        cases = {
            "MINIFLUX_HTTP_401": lambda: self.answer([], status=401),
            "MINIFLUX_RESPONSE_INVALID": lambda: self.answer([], body=b"<html>"),
            "MINIFLUX_KEY_FILE_UNUSABLE": lambda: os.chmod(self.key_file, 0o644),
        }
        for code, arrange in cases.items():
            with self.subTest(code):
                arrange()
                with self.assertRaises(RuntimeError) as raised:
                    self.read()
                self.assertEqual(str(raised.exception), code)
        self.answer([], body=b'{"entries": {}}')
        os.chmod(self.key_file, 0o600)
        with self.assertRaisesRegex(RuntimeError, "MINIFLUX_RESPONSE_INVALID"):
            self.read()


class BackgroundTests(unittest.TestCase):
    """The background work and real requests on the same service, gate and score cache."""

    def setUp(self):
        self.http = fixtures.ServerTests()
        self.addCleanup(self.http.doCleanups)
        self.http.setUp()
        runtime = self.http.service.default_runtime()
        runtime.embedder = Embeddings()
        self.model = runtime.reranker = adapter()
        self.enterContext(patch.object(server, "rank_story_candidates", core.rank_story_candidates))
        self.home = entries(6)
        self.work = BackgroundRanker(service=self.http.service, gate=self.http.gate, home_list=lambda: self.home)

    def request(self, count=6):
        return self.http.request("POST", "/v1/rank", {"entries": entries(count)})

    def scored(self):
        return len(self.model._model.pairs)

    def test_a_request_after_the_work_scores_nothing(self):
        self.assertEqual(self.work.cycle(), PAUSE_SECONDS)
        self.assertEqual(self.scored(), 30)
        status, body, _ = self.request()
        self.assertEqual((status, len(body["candidates"]), body["partial"]), (200, 15, False))
        self.assertEqual(self.scored(), 30)

    def test_only_new_headlines_are_scored_again(self):
        self.work.cycle()
        self.home = entries(7)
        self.work.cycle()
        self.assertEqual(self.scored(), 42)

    def test_it_stops_after_the_running_batch_when_a_request_waits_and_resumes_soon(self):
        with patch.object(self.http.gate, "wanted", lambda: self.scored() >= 8):
            self.assertEqual(self.work.cycle(), RESUME_SECONDS)
        self.assertEqual(self.scored(), 8)
        self.assertTrue(self.http.gate.acquire_idle(), "the slot is free again")
        self.http.gate.release_idle()
        self.assertEqual(self.work.cycle(), PAUSE_SECONDS)
        self.assertEqual(self.scored(), 30)

    def test_it_waits_while_a_request_runs(self):
        self.assertTrue(self.http.gate.acquire("reader"))
        self.assertEqual(self.work.cycle(), RESUME_SECONDS)
        self.assertEqual(self.scored(), 0)

    def test_it_prepares_the_first_home_page_and_the_longest_list_a_reader_can_send(self):
        sizes = []
        with patch.object(background, "rank_story_candidates", lambda rows, **_: sizes.append([row["id"] for row in rows])):
            for count, expected in ((230, [100, 200]), (100, [100]), (57, [57]), (0, [0])):
                with self.subTest(count):
                    sizes.clear()
                    self.home = entries(count)[:200]
                    self.work.cycle()
                    self.assertEqual([len(ids) for ids in sizes], expected)
                    self.assertTrue(all(ids == [row["id"] for row in self.home[:len(ids)]] for ids in sizes))

    def test_a_failure_waits_for_the_next_turn_and_frees_the_slot(self):
        for error, text in (
            (FetchError("DNS resolution failed"), "DNS resolution failed"),
            (KeyError("Story 1 title"), "KeyError"),
        ):
            with self.subTest(text), patch.object(self.model._model, "predict", side_effect=error), \
                    self.assertLogs(background._LOGGER, "WARNING") as logs:
                self.assertEqual(self.work.cycle(), PAUSE_SECONDS)
            self.assertIn(text, logs.output[0])
            self.assertNotIn("Story 1", logs.output[0])
        self.assertTrue(self.http.gate.acquire_idle())
        self.http.gate.release_idle()
        # Readers judge the profile by their own requests, never by a failure in the background.
        self.assertEqual(self.http.service.availability()["alpha-local"], (True, None))

    def test_a_profile_that_is_down_is_not_run(self):
        self.http.service.availability()
        self.http.service.mark_unavailable("alpha-local", "OLLAMA_UNREACHABLE")
        with self.assertLogs(background._LOGGER, "WARNING") as logs:
            self.assertEqual(self.work.cycle(), PAUSE_SECONDS)
        self.assertIn("FAILED OLLAMA_UNREACHABLE", logs.output[0])
        self.assertEqual(self.scored(), 0)

    def serve(self):
        """The same server with the background work wired in, as main() does."""
        self.http.server.RequestHandlerClass = server.make_handler(
            auth=self.http.auth, settings=self.http.settings, service=self.http.service, gate=self.http.gate,
            background=self.work,
        )

    def test_an_answer_cut_short_wakes_the_work_and_a_whole_one_does_not(self):
        self.serve()
        clock = Mock(monotonic=lambda: background.ANSWER_SECONDS + 1 if self.scored() >= 8 else 0)
        with patch.object(server, "time", clock):
            self.assertTrue(self.request()[1]["partial"])
        self.assertTrue(self.work._wake.is_set())
        self.work._wake.clear()
        self.assertFalse(self.request()[1]["partial"])
        self.assertFalse(self.work._wake.is_set())

    def test_a_reader_that_left_wakes_the_work(self):
        self.serve()
        with patch.object(server, "_client_gone", lambda sock: self.scored() > 0), self.assertRaises(ConnectionError):
            self.request()
        self.assertTrue(self.work._wake.wait(5))

    def test_only_the_prepared_profile_answers_early(self):
        self.assertEqual(server._max_compute_seconds({}, background.ANSWER_SECONDS), background.ANSWER_SECONDS)
        self.assertEqual(server._max_compute_seconds({"STORY_RANKER_MAX_COMPUTE_SECONDS": "30"}, 15), 30.0)
        self.assertLess(background.ANSWER_SECONDS, server.MAX_COMPUTE_SECONDS)
        self.work.profile_id = "another"
        self.serve()
        late = Mock(monotonic=lambda: background.ANSWER_SECONDS + 1 if self.scored() >= 8 else 0)
        with patch.object(server, "time", late):
            self.assertFalse(self.request()[1]["partial"])

    def test_run_goes_on_after_a_nudge(self):
        turns = threading.Semaphore(0)
        self.work.cycle = lambda: turns.release() or PAUSE_SECONDS
        threading.Thread(target=self.work.run, daemon=True).start()
        self.assertTrue(turns.acquire(timeout=5))
        self.assertFalse(turns.acquire(timeout=0.05))
        self.work.nudge()
        self.assertTrue(turns.acquire(timeout=5))


class BuildTests(unittest.TestCase):
    def service(self, default):
        registry = ProfileRegistry(parse_profiles(fixtures.PROFILES_DOC), [default], default)
        return Mock(registry=registry)

    def test_off_without_a_key_file(self):
        self.assertIsNone(background.build(self.service("alpha-local"), Mock(), fixtures.BASE, {}))
        self.assertIsNone(background.build(self.service("alpha-local"), Mock(), fixtures.BASE, {background.KEY_FILE_ENV: ""}))

    def test_on_only_when_both_models_run_on_this_host(self):
        environ = {background.KEY_FILE_ENV: "/run/secrets/key"}
        work = background.build(self.service("alpha-local"), Mock(), fixtures.BASE, environ)
        self.assertEqual(work.profile_id, "alpha-local")
        for remote in ("beta-hosted", "gamma-homebrain"):
            with self.subTest(remote), self.assertLogs(background._LOGGER, "WARNING") as logs:
                self.assertIsNone(background.build(self.service(remote), Mock(), fixtures.BASE, environ))
            self.assertIn(remote, logs.output[0])

    def check(self, default, home_list):
        with patch.object(ProfileRegistry, "from_env", lambda: self.service(default).registry), \
                patch.object(background, "HomeList", home_list), \
                patch.dict(os.environ, {
                    background.KEY_FILE_ENV: "/run/secrets/key", "NEWSFLUX_AI_MINIFLUX_BASE_URL": fixtures.BASE,
                    "NEWSFLUX_AI_ALLOWED_WEB_ORIGINS": "https://news.example.test",
                }):
            background.check()

    def test_the_deploy_check_reads_the_home_list_once(self):
        home_list = Mock()
        self.check("alpha-local", home_list)
        home_list.assert_called_once_with(fixtures.BASE, "/run/secrets/key")
        home_list.return_value.assert_called_once_with()

    def test_the_deploy_check_refuses_a_default_that_does_not_run_on_this_host(self):
        with self.assertRaisesRegex(RuntimeError, "^DEFAULT_PROFILE_NOT_LOCAL$"):
            self.check("beta-hosted", Mock())


if __name__ == "__main__":
    unittest.main()
