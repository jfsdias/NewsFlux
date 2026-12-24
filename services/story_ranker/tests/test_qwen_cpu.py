import json
import os
import socket
import sys
import types
import unittest
from unittest.mock import Mock, patch

from services.story_ranker import core, server
from services.story_ranker.adapters import QwenReranker, build_runtime_provenance_receipt
from services.story_ranker.tests import test_server as fixtures


class Encoder:
    def __init__(self):
        self.pairs = []

    def predict(self, pairs, **kwargs):
        self.pairs.extend(pairs)
        return [float(2 * sum(map(ord, a)) - sum(map(ord, b))) for a, b in pairs]


class Embeddings:
    def embed(self, titles):
        return [[1., 0.] for _ in titles]


def entries(count):
    return [dict(fixtures.ENTRIES[0], id=i, feed_id=i, title=f"Story {i}") for i in range(1, count + 1)]


def adapter(size=20000):
    model = QwenReranker(batch_size=8, environ={"STORY_RANKER_RERANK_CACHE_SIZE": str(size)})
    model._model = Encoder()
    return model


def rank(model, count):
    return json.dumps(core.rank_story_candidates(entries(count), embedder=Embeddings(), reranker=model)).encode()


class CacheTests(unittest.TestCase):
    def test_incremental_parity(self):
        cached, disabled = adapter(), adapter(0)
        self.assertEqual(rank(cached, 10), rank(disabled, 10))
        old = set(cached._model.pairs)
        self.assertEqual(len(old), 90)
        cached._model.pairs.clear()
        self.assertEqual(rank(cached, 10), rank(disabled, 10))
        self.assertEqual(cached._model.pairs, [])
        disabled._model.pairs.clear()
        self.assertEqual(rank(cached, 20), rank(disabled, 20))
        self.assertEqual(cached._model.pairs, [p for p in disabled._model.pairs if p not in old])
        self.assertEqual(len(cached._model.pairs), 290)

    def test_failure_lru_and_expiry(self):
        model = adapter(2)
        a, b, c = ("a", "b"), ("b", "a"), ("c", "a")
        with patch.object(model._model, "predict", side_effect=RuntimeError), self.assertRaises(RuntimeError):
            model.score([a, b])
        with patch("services.story_ranker.adapters.time.monotonic", return_value=0) as clock:
            self.assertEqual(model.score([a, b]), [96., 99.])
            model.score([a])
            model.score([c])
            model.score([a, b])
            self.assertEqual(model._model.pairs, [a, b, c, b])
            clock.return_value = 21600
            model.score([a])
            self.assertEqual(model._model.pairs, [a, b, c, b, a])

    def test_plain_socket_probe(self):
        left, right = socket.socketpair()
        with left, right:
            self.assertFalse(server._client_gone(left))
            right.sendall(b"GET /healthz HTTP/1.1\r\n")  # pipelined bytes are not a disconnect
            self.assertFalse(server._client_gone(left))
            left.recv(64)
            right.close()
            self.assertTrue(server._client_gone(left))

    def test_max_compute_seconds_falls_back_to_120(self):
        for raw in ("abc", "0", "-5", "nan", "inf"):
            self.assertEqual(server._max_compute_seconds({"STORY_RANKER_MAX_COMPUTE_SECONDS": raw}), 120.0)
        self.assertEqual(server._max_compute_seconds({}), 120.0)
        self.assertEqual(server._max_compute_seconds({"STORY_RANKER_MAX_COMPUTE_SECONDS": "30"}), 30.0)


class LoadTests(unittest.TestCase):
    """How the reranker is loaded, with stand-ins for the two heavy libraries (the tests run without torch)."""

    def load(self, **environ):
        calls = {}

        def cross_encoder(name, **kwargs):
            calls["model_kwargs"] = kwargs.get("model_kwargs")
            return Encoder()

        fakes = {
            "torch": types.SimpleNamespace(
                manual_seed=lambda seed: None,
                set_num_threads=lambda count: calls.update(threads=count),
            ),
            "sentence_transformers": types.SimpleNamespace(CrossEncoder=cross_encoder),
        }
        with patch.dict(sys.modules, fakes), patch.dict(os.environ, {"STORY_RANKER_OFFLINE": "0"}):
            QwenReranker(environ=environ).score([("a", "b")])
            calls["omp"], calls["openblas"] = os.environ["OMP_NUM_THREADS"], os.environ["OPENBLAS_NUM_THREADS"]
        return calls

    def test_default_is_float32_on_one_thread(self):
        self.assertEqual(
            self.load(), {"model_kwargs": {"dtype": "float32"}, "threads": 1, "omp": "1", "openblas": "1"}
        )

    def test_dtype_and_threads_come_from_the_environment(self):
        calls = self.load(STORY_RANKER_RERANKER_DTYPE="bfloat16", STORY_RANKER_RERANKER_THREADS="4")
        self.assertEqual(calls, {"model_kwargs": {"dtype": "bfloat16"}, "threads": 4, "omp": "4", "openblas": "1"})

    def test_invalid_settings_are_refused(self):
        for name, values in {
            "STORY_RANKER_RERANKER_DTYPE": ("float16", "auto", "FLOAT32"),
            "STORY_RANKER_RERANKER_THREADS": ("0", "-1", "two", "1.5", "65"),
            "STORY_RANKER_RERANKER_CANDIDATES": ("0", "-1", "many", "251"),
        }.items():
            for value in values:
                with self.subTest(name=name, value=value), self.assertRaisesRegex(ValueError, name):
                    QwenReranker(environ={name: value})

    def test_empty_settings_mean_the_defaults(self):
        model = QwenReranker(environ={
            "STORY_RANKER_RERANKER_DTYPE": "", "STORY_RANKER_RERANKER_THREADS": "", "STORY_RANKER_RERANKER_CANDIDATES": "",
        })
        self.assertEqual((model.dtype, model.threads, model.candidate_limit), ("float32", 1, 40))

    def test_receipt_says_how_the_reranker_runs(self):
        model = QwenReranker(environ={"STORY_RANKER_RERANKER_THREADS": "2"}, hf_home="/nonexistent")
        receipt = build_runtime_provenance_receipt(reranker=model)
        self.assertEqual((receipt["reranker_dtype"], receipt["reranker_threads"]), ("float32", 2))


class RequestTests(unittest.TestCase):
    def setUp(self):
        self.http = fixtures.ServerTests()
        self.addCleanup(self.http.doCleanups)
        self.http.setUp()
        runtime = self.http.service.default_runtime()
        runtime.embedder = Embeddings()
        self.model = runtime.reranker = adapter()
        self.enterContext(patch.object(server, "rank_story_candidates", core.rank_story_candidates))

    def request(self):
        return self.http.request("POST", "/v1/rank", {"entries": entries(6)})

    def test_disconnect_releases_gate_and_preserves_batch(self):
        with patch.object(server, "_client_gone", lambda sock: bool(self.model._model.pairs)):
            with self.assertLogs(server._LOGGER, "INFO") as logs, self.assertRaises(ConnectionError):
                self.request()
        self.assertEqual(len(logs.output), 1)
        self.assertIn("/v1/rank CLIENT_GONE", logs.output[0])
        self.assertEqual(len(self.model._model.pairs), 8)
        self.assertEqual(self.request()[0], 200)
        self.assertEqual(len(self.model._model.pairs), 30)

    def test_local_reranker_scores_only_its_closest_candidates(self):
        self.model.candidate_limit = 4
        status, body, _ = self.request()
        self.assertEqual((status, len(body["candidates"])), (200, 4))
        self.assertEqual(len(self.model._model.pairs), 8)  # 4 candidates, both directions

    def test_timeout(self):
        clock = Mock(monotonic=lambda: 121 if self.model._model.pairs else 0)
        with patch.object(server, "time", clock):
            status, body, headers = self.request()
        self.assertEqual((status, body), (503, {"error": "ranking_timeout"}))
        self.assertEqual(headers["retry-after"], "7")
        self.assertEqual(len(self.model._model.pairs), 8)
