"""Chat-model reranker behind LiteLLM: logit scale, symmetry, cache, batching and refusals. No network is used."""

from __future__ import annotations

import json
import math
import tempfile
import threading
import unittest
from pathlib import Path

from services.story_ranker.adapters import (
    LITELLM_RERANK_DIFFERENT_PROBABILITY,
    LITELLM_RERANK_SAME_PROBABILITY,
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


# What mistral-small-2603 returned in production for a batch of 50 pairs (2026-12-09): finish_reason "stop", yet the
# JSON array is cut off. Any reply shaped like this must fail only its own batch.
TRUNCATED_MISTRAL_REPLY = '{"p": [' + ", ".join(["0.0"] * 46) + ", 0"

SAME = math.log(LITELLM_RERANK_SAME_PROBABILITY / (1 - LITELLM_RERANK_SAME_PROBABILITY))
DIFFERENT = math.log(LITELLM_RERANK_DIFFERENT_PROBABILITY / (1 - LITELLM_RERANK_DIFFERENT_PROBABILITY))


def same_lines(lines):
    """The model's compact answer: the 1-based numbers of the pairs whose headlines both contain "same"."""
    return json.dumps({"same": [pair["number"] for pair in lines if "same" in pair["a"] and "same" in pair["b"]]})


class FakeChat:
    """Answers /v1/chat/completions with the numbers of the pairs where both headlines contain "same"."""

    def __init__(self, *, reply=None, status=200, models=("story-rerank",)) -> None:
        self.reply = reply
        self.status = status
        self.models = list(models)
        self.batches: list[list[dict]] = []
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
                lines = json.loads(self._body["messages"][1]["content"])
                with fake.lock:
                    fake.batches.append(lines)
                if fake.reply is not None:
                    content = fake.reply(lines)
                else:
                    content = same_lines(lines)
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
    def test_same_event_pairs_score_above_the_reader_threshold_and_the_rest_below(self):
        scores = reranker(FakeChat()).score([("same a", "same b"), ("one", "other")])
        self.assertAlmostEqual(scores[0], SAME)
        self.assertAlmostEqual(scores[1], DIFFERENT)
        self.assertGreater(scores[0], 2.125)  # the Reader's threshold
        self.assertLess(scores[1], 0)

    def test_the_prompt_asks_for_the_numbers_of_the_matching_pairs_only(self):
        fake = FakeChat()
        reranker(fake).score([("a", "b")])
        self.assertEqual(fake.batches, [[{"number": 1, "a": "a", "b": "b"}]])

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

    def test_default_batches_hold_25_pairs_run_in_parallel_and_keep_the_order(self):
        fake = FakeChat()
        pairs = [(f"same {index}", f"same {index + 1}") if index % 3 == 0 else (f"a{index}", f"b{index}") for index in range(250)]
        scores = reranker(fake).score(pairs)
        self.assertEqual(sorted(len(batch) for batch in fake.batches), [25] * 10)
        for (left, _), score in zip(pairs, scores):
            self.assertEqual(score > 0, left.startswith("same"))

    def test_cache_is_bounded(self):
        ranker = reranker(FakeChat(), cache_pairs=3)
        ranker.score([(str(index), "z") for index in range(5)])
        self.assertEqual(len(ranker._cache), 3)

    def test_the_cache_namespace_is_part_of_every_pair_key_so_profiles_never_share_scores(self):
        alpha = reranker(FakeChat(), cache_namespace="alpha-local")
        beta = reranker(FakeChat(), cache_namespace="beta-hosted")
        alpha.score([("a", "b")])
        beta.score([("a", "b")])
        self.assertEqual(len(alpha._cache), 1)
        self.assertEqual(len(beta._cache), 1)
        self.assertNotEqual(next(iter(alpha._cache)), next(iter(beta._cache)))
        self.assertEqual(next(iter(alpha._cache))[0], "alpha-local")
        plain = reranker(FakeChat())
        plain.score([("a", "b")])
        self.assertEqual(next(iter(plain._cache)), ("a", "b"))

    def test_a_truncated_batch_fails_alone_and_its_pairs_read_as_different(self):
        def reply(lines):
            return TRUNCATED_MISTRAL_REPLY if lines[0]["a"].startswith("bad") else same_lines(lines)

        fake = FakeChat(reply=reply)
        pairs = [(f"bad same {index}", f"same {index}") for index in range(25)]
        pairs += [(f"good same {index}", f"same {index}") for index in range(25)]
        scores = reranker(fake).score(pairs)
        self.assertEqual(scores[:25], [DIFFERENT] * 25)
        self.assertEqual(scores[25:], [SAME] * 25)

    def test_a_failed_batch_is_not_asked_again_until_its_pairs_expire(self):
        now = [1000.0]

        def reply(lines):
            return TRUNCATED_MISTRAL_REPLY if lines[0]["a"].startswith("bad") else same_lines(lines)

        fake = FakeChat(reply=reply)
        ranker = reranker(fake, batch_size=1, clock=lambda: now[0])
        pairs = [("bad same", "same x"), ("ok", "fine")]
        self.assertEqual(ranker.score(pairs), [DIFFERENT, DIFFERENT])
        self.assertEqual(len(fake.batches), 2)
        self.assertEqual(ranker.score(pairs), [DIFFERENT, DIFFERENT])
        self.assertEqual(len(fake.batches), 2)  # neither pair was sent again
        now[0] += 31 * 60
        fake.reply = None
        self.assertEqual(ranker.score(pairs), [SAME, DIFFERENT])
        self.assertEqual(len(fake.batches), 3)  # only the failed pair, once it expired

    def test_when_every_batch_fails_the_call_fails(self):
        with self.assertRaisesRegex(RuntimeError, "GATEWAY_RESPONSE_INVALID"):
            reranker(FakeChat(reply=lambda lines: TRUNCATED_MISTRAL_REPLY)).score([("a", "b"), ("c", "d")])

    def test_refuses_replies_that_do_not_name_pairs_of_the_batch(self):
        for reply in (
            json.dumps({"same": [0]}),
            json.dumps({"same": [3]}),
            json.dumps({"same": ["1"]}),
            json.dumps({"same": [True]}),
            json.dumps({"same": [1.5]}),
            json.dumps({"same": 1}),
            json.dumps({"p": [0.9, 0.1]}),
            json.dumps([1]),
            "not json",
            TRUNCATED_MISTRAL_REPLY,
        ):
            with self.subTest(reply), self.assertRaises(RuntimeError):
                reranker(FakeChat(reply=lambda lines, reply=reply: reply)).score([("a", "b"), ("c", "d")])
        with self.assertRaisesRegex(RuntimeError, "GATEWAY_STATUS"):
            reranker(FakeChat(status=429)).score([("a", "b")])

    def test_an_empty_list_means_no_pair_is_the_same_event(self):
        fake = FakeChat(reply=lambda lines: json.dumps({"same": []}))
        self.assertEqual(reranker(fake).score([("a", "b"), ("c", "d")]), [DIFFERENT, DIFFERENT])

    def test_accepts_fenced_json(self):
        fake = FakeChat(reply=lambda lines: '```json\n{"same": [1]}\n```')
        self.assertAlmostEqual(reranker(fake).score([("a", "b")])[0], SAME)

    def test_transport_errors_escaping_the_client_become_runtime_errors_and_cool_down(self):
        # A raw URLError/socket.timeout escaping the gateway client is still an inference failure:
        # RuntimeError (the type the server maps to 400 PROFILE_UNAVAILABLE), recorded in the
        # FailureCooldown so the next call is refused without any request.
        import socket
        import urllib.error

        for error in (urllib.error.URLError("connection refused"), socket.timeout("timed out")):
            with self.subTest(error=type(error).__name__):
                now = [1000.0]
                ranker = reranker(FakeChat(), clock=lambda: now[0])

                class BrokenClient:
                    def list_models(self):
                        return ["story-rerank"]

                    def chat_json(self, *args, **kwargs):
                        raise error

                ranker._client = BrokenClient()
                with self.assertRaisesRegex(RuntimeError, "GATEWAY_UNREACHABLE"):
                    ranker.score([("a", "b")])
                with self.assertRaisesRegex(RuntimeError, "COOLDOWN"):
                    ranker.score([("c", "d")])

    def test_after_a_failed_call_the_model_is_not_asked_during_the_cooldown(self):
        now = [1000.0]
        fake = FakeChat(status=429)
        ranker = reranker(fake, clock=lambda: now[0])
        with self.assertRaisesRegex(RuntimeError, "GATEWAY_STATUS"):
            ranker.score([("a", "b")])
        asked = len(fake.batches)
        fake.status = 200
        for minutes in (1, 9):
            now[0] = 1000.0 + minutes * 60
            with self.assertRaisesRegex(RuntimeError, "COOLDOWN"):
                ranker.score([("c", "d")])
        self.assertEqual(len(fake.batches), asked)  # nothing was sent, so nothing was paid
        now[0] = 1000.0 + 11 * 60
        self.assertEqual(ranker.score([("c", "d")]), [DIFFERENT])

    def test_the_cooldown_doubles_up_to_an_hour_and_resets_after_a_success(self):
        now = [0.0]
        fake = FakeChat(status=500)
        ranker = reranker(fake, clock=lambda: now[0])
        expected = []
        for _ in range(5):
            with self.assertRaises(RuntimeError):
                ranker.score([(f"a{now[0]}", "b")])
            expected.append(ranker._cooldown.until - now[0])
            now[0] = ranker._cooldown.until
        self.assertEqual(expected, [600, 1200, 2400, 3600, 3600])
        fake.status = 200
        ranker.score([("x", "y")])
        fake.status = 500
        with self.assertRaises(RuntimeError):
            ranker.score([("z", "w")])
        self.assertEqual(ranker._cooldown.until - now[0], 600)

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
