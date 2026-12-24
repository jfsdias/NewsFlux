import importlib.util
import json
import os
import socket
import sys
import types
import unittest
from unittest.mock import Mock, patch

from services.story_ranker import core, server
from services.story_ranker.adapters import QwenReranker, SharedPromptEncoder, build_runtime_provenance_receipt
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

    def test_a_score_in_use_does_not_expire(self):
        # The background work reads the current pairs every few minutes; only pairs nobody asks for run out.
        model = adapter()
        used, unused = ("a", "b"), ("b", "a")
        with patch("services.story_ranker.adapters.time.monotonic", return_value=0) as clock:
            model.score([used, unused])
            clock.return_value = 21599
            model.score([used])
            clock.return_value = 21600
            model.score([used, unused])
        self.assertEqual(model._model.pairs, [used, unused, unused])

    def test_plain_socket_probe(self):
        left, right = socket.socketpair()
        with left, right:
            self.assertFalse(server._client_gone(left))
            right.sendall(b"GET /healthz HTTP/1.1\r\n")  # pipelined bytes are not a disconnect
            self.assertFalse(server._client_gone(left))
            left.recv(64)
            right.close()
            self.assertTrue(server._client_gone(left))

    def test_max_compute_seconds_default_answers_before_the_proxy_gives_up(self):
        # Nginx Proxy Manager closes a request that has sent nothing for 90 s; a batch of 8 may start just before the end.
        default = server._max_compute_seconds({})
        self.assertEqual(default, 75.0)
        for raw in ("abc", "0", "-5", "nan", "inf"):
            self.assertEqual(server._max_compute_seconds({"STORY_RANKER_MAX_COMPUTE_SECONDS": raw}), default)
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
            QwenReranker(environ=environ)._load()
            calls["omp"], calls["openblas"] = os.environ["OMP_NUM_THREADS"], os.environ["OPENBLAS_NUM_THREADS"]
        return calls

    def test_default_is_float32_on_one_thread(self):
        self.assertEqual(
            self.load(), {"model_kwargs": {"dtype": "float32"}, "threads": 1, "omp": "1", "openblas": "1"}
        )

    def test_an_invalid_format_stops_the_server_from_starting(self):
        with patch.dict(os.environ, {"STORY_RANKER_RERANKER_DTYPE": "float16"}), \
                patch.object(server.ServerSettings, "from_env"), patch.object(server, "AuthSettings"), \
                patch.object(server, "MinifluxAuthService"), patch.object(server, "configure_deterministic_cpu_runtime"), \
                patch.object(server.ProfileRegistry, "from_env", side_effect=AssertionError("went on to start")), \
                self.assertRaisesRegex(ValueError, "STORY_RANKER_RERANKER_DTYPE"):
            server.main()

    def test_dtype_and_threads_come_from_the_environment(self):
        calls = self.load(STORY_RANKER_RERANKER_DTYPE="bfloat16", STORY_RANKER_RERANKER_THREADS="4")
        self.assertEqual(calls, {"model_kwargs": {"dtype": "bfloat16"}, "threads": 4, "omp": "4", "openblas": "1"})

    def test_invalid_settings_are_refused(self):
        for name, values in {
            "STORY_RANKER_RERANKER_DTYPE": ("float16", "auto", "FLOAT32"),
            "STORY_RANKER_RERANKER_THREADS": ("0", "-1", "two", "1.5", "65"),
        }.items():
            for value in values:
                with self.subTest(name=name, value=value), self.assertRaisesRegex(ValueError, name):
                    QwenReranker(environ={name: value})

    def test_empty_settings_mean_the_defaults(self):
        model = QwenReranker(environ={"STORY_RANKER_RERANKER_DTYPE": "", "STORY_RANKER_RERANKER_THREADS": ""})
        self.assertEqual((model.dtype, model.threads), ("float32", 1))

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

    def clock(self, limit):
        """Time is over once `limit` directions were scored."""
        return patch.object(server, "time", Mock(monotonic=lambda: 121 if len(self.model._model.pairs) >= limit else 0))

    def test_complete_answer_is_not_partial(self):
        status, body, _ = self.request()
        self.assertEqual((status, len(body["candidates"]), body["partial"]), (200, 15, False))

    def test_time_over_answers_with_the_closest_pairs_already_scored(self):
        with self.clock(8):
            status, body, _ = self.request()
        self.assertEqual((status, body["partial"]), (200, True))
        # 8 directions are both sides of the 4 closest pairs (equal cosine here, so pair-key order).
        scored = self.model._model.pairs
        self.assertEqual(scored[:4], [("Story 1", "Story 2"), ("Story 2", "Story 1"), ("Story 1", "Story 3"), ("Story 3", "Story 1")])
        self.assertEqual(len(scored), 8)
        ids = {(row["entry_a_id"], row["entry_b_id"]) for row in body["candidates"]}
        self.assertEqual(ids, {(1, 2), (1, 3), (1, 4), (1, 5)})
        self.assertEqual([row["rank"] for row in body["candidates"]], [1, 2, 3, 4])

    def test_next_request_continues_where_the_time_ended(self):
        with self.clock(8):
            self.request()
        with self.clock(24):
            _, body, _ = self.request()
        self.assertEqual((len(body["candidates"]), body["partial"]), (12, True))
        _, body, _ = self.request()
        self.assertEqual((len(body["candidates"]), body["partial"]), (15, False))
        self.assertEqual(len(self.model._model.pairs), 30)  # no direction was scored twice
        fresh = self.model = self.http.service.default_runtime().reranker = adapter()
        self.assertEqual(self.request()[1]["candidates"], body["candidates"])
        self.assertEqual(len(fresh._model.pairs), 30)

    def test_partial_answer_uses_cached_pairs_beyond_the_first_missing_one(self):
        self.model.score([("Story 5", "Story 6"), ("Story 6", "Story 5")])
        with self.clock(10):
            _, body, _ = self.request()
        ids = {(row["entry_a_id"], row["entry_b_id"]) for row in body["candidates"]}
        self.assertEqual(ids, {(1, 2), (1, 3), (1, 4), (1, 5), (5, 6)})

    def test_timeout_with_nothing_scored(self):
        with self.clock(0), patch.object(server, "_max_compute_seconds", lambda *_: 0):
            status, body, headers = self.request()
        self.assertEqual((status, body), (503, {"error": "ranking_timeout"}))
        self.assertEqual(headers["retry-after"], "7")
        self.assertEqual(self.model._model.pairs, [])


@unittest.skipUnless(importlib.util.find_spec("torch") and importlib.util.find_spec("transformers"), "needs torch")
class SharedPromptTests(unittest.TestCase):
    """The shared start of the prompt is computed once, on a tiny random model of the real architecture."""

    @classmethod
    def setUpClass(cls):
        import torch
        from transformers import Qwen3Config, Qwen3ForCausalLM

        torch.manual_seed(0)
        cls.torch = torch
        cls.lm = Qwen3ForCausalLM(Qwen3Config(
            vocab_size=300, hidden_size=32, intermediate_size=64, num_hidden_layers=2, num_attention_heads=4,
            num_key_value_heads=2, head_dim=8, max_position_embeddings=256,
        )).eval()

    def encoder(self, start="instruction: "):
        torch, lm, calls = self.torch, self.lm, []

        class CrossEncoder:
            prompts = {"story_identity": start}
            default_prompt_name = "story_identity"
            tokenizer = types.SimpleNamespace(pad_token_id=0)
            activation_fn = torch.nn.Identity()

            def preprocess(self, pairs, prompt=None):
                rows = [list(f"{prompt}{a} | {b} ?".encode()) for a, b in pairs]
                width = max(map(len, rows))
                return {
                    "input_ids": torch.tensor([[0] * (width - len(row)) + row for row in rows]),
                    "attention_mask": torch.tensor([[0] * (width - len(row)) + [1] * len(row) for row in rows]),
                }

            def __getitem__(self, index):
                score = lambda f: {"scores": (f["causal_logits"][:, -1, 7] - f["causal_logits"][:, -1, 9]).unsqueeze(1)}
                return (types.SimpleNamespace(model=lm), score)[index]

            def predict(self, pairs, **kwargs):
                calls.append(list(pairs))
                with torch.inference_mode():
                    logits = lm(**self.preprocess(pairs, prompt=start), logits_to_keep=1).logits
                return self[1]({"causal_logits": logits})["scores"][:, 0].tolist()

        return CrossEncoder(), calls

    PAIRS = [("Chuva em Salvador", "Temporal atinge Salvador"), ("a", "b"), ("Eleição", "Resultado da eleição sai hoje"), ("b", "a")]

    def test_same_scores_as_the_whole_prompt(self):
        whole, calls = self.encoder()
        shared = SharedPromptEncoder(whole)
        expected = whole.predict(self.PAIRS)
        calls.clear()
        lengths = []
        with patch.object(self.lm, "forward", wraps=self.lm.forward) as forward:
            first, second = shared.predict(self.PAIRS), shared.predict(self.PAIRS)
            lengths = [call.kwargs["input_ids"].shape for call in forward.call_args_list]
        for got, want in zip(first, expected, strict=True):
            self.assertAlmostEqual(got, want, places=4)
        self.assertEqual(first, second)
        self.assertEqual(calls, [])
        start = len("instruction: ")
        rest = max(len(f"{a} | {b} ?".encode()) for a, b in self.PAIRS)
        self.assertEqual(lengths, [(1, start), (4, rest), (4, rest)])  # the start once, then only the rest

    def test_pair_that_does_not_start_like_the_others_is_scored_whole(self):
        whole, calls = self.encoder()
        shared = SharedPromptEncoder(whole)
        shared.predict([("a", "b")])
        with patch.object(shared, "_start", [1, 2, 3]):
            self.assertEqual(shared.predict(self.PAIRS), whole.predict(self.PAIRS))
        self.assertEqual(calls, [self.PAIRS, self.PAIRS])
