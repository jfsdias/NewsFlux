"""Chat-model reranker behind LiteLLM: logit scale, symmetry, cache, batching and refusals. No network is used."""

from __future__ import annotations

import json
import math
import tempfile
import threading
import unittest
from pathlib import Path

from services.story_ranker.adapters import (
    LITELLM_RERANK_PROBABILITY_FLOOR,
    LiteLLMReranker,
    QwenReranker,
    build_reranker,
)
from services.story_ranker.core import rank_story_candidates
from services.story_ranker.gateway import GatewayClient
from services.story_ranker.server import _model_contract

KEY = "sk-fixture-not-a-secret"
BASE = "http://litellm:4000"


class FakeResponse:
    def __init__(self, status: int, document: object) -> None:
        self.status = status
        self._body = json.dumps(document).encode()

    def read(self, _limit: int) -> bytes:
        return self._body


class FakeChat:
    """Answers /v1/chat/completions: p = 0.95 when both headlines contain "same", else 0.05."""

    def __init__(self, *, reply=None, status=200, models=("story-rerank",)) -> None:
        self.reply = reply
        self.status = status
        self.models = list(models)
        self.batches: list[list[str]] = []
        self.lock = threading.Lock()

    def __call__(self, host, port, peer, timeout):
        fake = self

        class Connection:
            def request(self, method, path, body=None, headers=None):
                self._path = path
                self._body = None if body is None else json.loads(body)

            def getresponse(self):
                if fake.status != 200:
                    return FakeResponse(fake.status, {"error": "nope"})
                if self._path.endswith("/v1/models"):
                    return FakeResponse(200, {"data": [{"id": name} for name in fake.models]})
                assert self._body["temperature"] == 0
                assert self._body["response_format"] == {"type": "json_object"}
                lines = self._body["messages"][1]["content"].splitlines()
                with fake.lock:
                    fake.batches.append(lines)
                if fake.reply is not None:
                    content = fake.reply(lines)
                else:
                    content = json.dumps({"p": [0.95 if line.count("same") == 2 else 0.05 for line in lines]})
                return FakeResponse(200, {"choices": [{"message": {"content": content}}]})

            def close(self):
                pass

        return Connection()


def reranker(fake, **kwargs) -> LiteLLMReranker:
    with tempfile.TemporaryDirectory() as tmp:
        key_file = Path(tmp) / "key"
        key_file.write_text(KEY)
        key_file.chmod(0o600)
        ranker = LiteLLMReranker(base_url=BASE, model_alias="story-rerank", api_key_file=str(key_file), **kwargs)
    ranker._client = GatewayClient(BASE, KEY, connection_factory=fake)
    return ranker


class LiteLLMRerankerTests(unittest.TestCase):
    def test_scores_are_logits_of_the_probability_on_the_reader_scale(self):
        scores = reranker(FakeChat()).score([("same a", "same b"), ("one", "other")])
        self.assertAlmostEqual(scores[0], math.log(0.95 / 0.05))
        self.assertAlmostEqual(scores[1], math.log(0.05 / 0.95))
        self.assertGreater(scores[0], 2.125)  # the Reader's threshold

    def test_both_directions_share_one_answer_and_the_cache_spares_repeats(self):
        fake = FakeChat()
        ranker = reranker(fake)
        pairs = [("same a", "same b"), ("x", "y")]
        forward = ranker.score(pairs)
        backward = ranker.score([(right, left) for left, right in pairs])
        self.assertEqual(forward, backward)
        self.assertEqual(sum(len(batch) for batch in fake.batches), 2)
        ranker.score(pairs + [("p", "q")])
        self.assertEqual(sum(len(batch) for batch in fake.batches), 3)

    def test_batches_run_in_parallel_and_keep_the_order(self):
        fake = FakeChat()
        pairs = [(f"same {index}", f"same {index + 1}") if index % 3 == 0 else (f"a{index}", f"b{index}") for index in range(250)]
        scores = reranker(fake, batch_size=50).score(pairs)
        self.assertEqual(sorted(len(batch) for batch in fake.batches), [50] * 5)
        for (left, _), score in zip(pairs, scores):
            self.assertEqual(score > 0, left.startswith("same"))

    def test_cache_is_bounded(self):
        ranker = reranker(FakeChat(), cache_pairs=3)
        ranker.score([(str(index), "z") for index in range(5)])
        self.assertEqual(len(ranker._cache), 3)

    def test_probabilities_are_clamped_before_the_logit(self):
        fake = FakeChat(reply=lambda lines: json.dumps({"p": [1, 0]}))
        scores = reranker(fake).score([("a", "b"), ("c", "d")])
        floor = LITELLM_RERANK_PROBABILITY_FLOOR
        self.assertAlmostEqual(scores[0], math.log((1 - floor) / floor))
        self.assertAlmostEqual(scores[1], -math.log((1 - floor) / floor))

    def test_refuses_a_wrong_count_a_non_number_or_a_failed_request(self):
        for reply in (
            lambda lines: json.dumps({"p": [0.5]}),
            lambda lines: json.dumps({"p": ["high", 0.1]}),
            lambda lines: json.dumps({"p": [True, 0.1]}),
            lambda lines: "not json",
            lambda lines: json.dumps([0.5, 0.5]),
        ):
            with self.subTest(reply), self.assertRaises(RuntimeError):
                reranker(FakeChat(reply=reply)).score([("a", "b"), ("c", "d")])
        with self.assertRaisesRegex(RuntimeError, "GATEWAY_STATUS"):
            reranker(FakeChat(status=429)).score([("a", "b")])

    def test_accepts_fenced_json(self):
        fake = FakeChat(reply=lambda lines: '```json\n{"p": [0.9]}\n```')
        self.assertAlmostEqual(reranker(fake).score([("a", "b")])[0], math.log(0.9 / 0.1))

    def test_verify_model_needs_the_listed_alias(self):
        reranker(FakeChat()).verify_model()
        with self.assertRaisesRegex(RuntimeError, "alias"):
            reranker(FakeChat(models=("other",))).verify_model()

    def test_rank_story_candidates_with_the_chat_reranker(self):
        class Embedder:
            def embed(self, titles):
                return [[1.0, float(index)] for index, _ in enumerate(titles)]

        entries = [
            {"id": 1, "feed_id": 1, "title": "same storm hits coast", "published_at": "2026-12-08T10:00:00Z"},
            {"id": 2, "feed_id": 2, "title": "same storm reaches coast", "published_at": "2026-12-08T11:00:00Z"},
            {"id": 3, "feed_id": 3, "title": "markets close higher", "published_at": "2026-12-08T11:30:00Z"},
        ]
        fake = FakeChat()
        candidates = rank_story_candidates(entries, embedder=Embedder(), reranker=reranker(fake))
        self.assertEqual((candidates[0]["entry_a_id"], candidates[0]["entry_b_id"]), (1, 2))
        self.assertGreater(candidates[0]["reranker_score"], 2.125)
        self.assertEqual(sum(len(batch) for batch in fake.batches), 3)  # B->A came from the cache

    def test_backend_choice_and_model_contract(self):
        self.assertIsInstance(build_reranker({}), QwenReranker)
        with self.assertRaises(ValueError):
            build_reranker({"STORY_RANKER_RERANKER_BACKEND": "other"})
        with self.assertRaises(ValueError):
            build_reranker({"STORY_RANKER_RERANKER_BACKEND": "litellm", "STORY_RANKER_LITELLM_BASE_URL": BASE})
        chat = build_reranker(
            {
                "STORY_RANKER_RERANKER_BACKEND": "litellm",
                "STORY_RANKER_LITELLM_BASE_URL": BASE,
                "STORY_RANKER_RERANKER_MODEL_ALIAS": "mistral/mistral-small-2603",
                "STORY_RANKER_LITELLM_API_KEY_FILE": "/run/secrets/key",
            }
        )
        self.assertIsInstance(chat, LiteLLMReranker)
        contract = _model_contract(reranker=chat)
        self.assertEqual(contract["reranker_backend"], "litellm")
        self.assertEqual(contract["reranker"], "mistral/mistral-small-2603")
        self.assertIsNone(contract["reranker_revision"])
        self.assertEqual(_model_contract()["reranker_backend"], "qwen")


if __name__ == "__main__":
    unittest.main()
