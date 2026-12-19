from __future__ import annotations

import json
import math
import os
import stat
import tempfile
import threading
import time
import unittest
import urllib.error
import urllib.request
from http.server import ThreadingHTTPServer
from pathlib import Path
from unittest import mock

from services.article_intel_auth.auth import AuthenticatedPrincipal
from services.article_intel_auth.errors import AuthError
from services.article_intel_auth.origin import OriginPolicy
from services.story_ranker import server as ranker_server
from services.story_ranker import triage_review as triage_review_module
from services.story_ranker.gateway import GatewayError
from services.story_ranker.profiles import ProfileRegistry, parse_profiles
from services.story_ranker.server import (
    InferenceGate,
    ProfileRuntime,
    ProfileService,
    ServerSettings,
    make_handler,
)
from services.story_ranker.triage_review import (
    DEFAULT_TRIAGE_LLM_MAX_CALLS_PER_DAY,
    DEFAULT_TRIAGE_LLM_MODEL,
    KIND_CLICKBAIT,
    KIND_DUP_PAIR,
    REASON_BUSY,
    REASON_DAILY_CAP,
    REASON_HOSTED_NOT_ALLOWED,
    REASON_KEY_FILE_UNREADABLE,
    REASON_MODEL_ALIAS_INVALID,
    REASON_MONTHLY_TOKEN_CAP,
    REASON_NOT_CONFIGURED,
    TRIAGE_LLM_ALLOW_HOSTED_ENV,
    TRIAGE_LLM_API_KEY_FILE_ENV,
    TRIAGE_LLM_LOCAL_ALIASES_ENV,
    TRIAGE_LLM_MAX_CALLS_PER_DAY_ENV,
    TRIAGE_LLM_MAX_TOKENS_PER_MONTH_ENV,
    TRIAGE_LLM_MODEL_ENV,
    TRIAGE_REVIEW_BATCH_SIZE,
    TRIAGE_REVIEW_MAX_ITEMS,
    TRIAGE_REVIEW_TITLE_MAX_CHARS,
    TriageReviewLRU,
    TriageReviewer,
    TriageReviewUnavailable,
    build_gateway_client,
    check_triage_alias,
    estimate_call_tokens,
    has_lone_surrogate,
    normalize_items,
    normalize_title,
    triage_llm_allow_hosted,
    triage_llm_key,
    triage_llm_local_aliases,
    triage_llm_max_calls_per_day,
    triage_llm_max_tokens_per_month,
    triage_llm_model,
    triage_review_worst_case_budget,
    usage_tokens,
    valid_item_id,
)

ORIGIN = "https://newsflux.example"
BASE = "https://miniflux.example"


def item(item_id, title="Some headline", kind=KIND_CLICKBAIT, feed_id=10, pair_title=None):
    return {
        "id": item_id,
        "feed_id": feed_id,
        "kind": kind,
        "title": title,
        **({"pair_title": pair_title} if pair_title is not None else {}),
    }


class FakeGateway:
    """A mocked LiteLLM chat endpoint: records calls, answers per-batch from a script."""

    def __init__(self, replies=None, error=None) -> None:
        self.calls: list[tuple[str, list[dict]]] = []
        self.replies = replies if replies is not None else {}
        self.error = error
        self.lock = threading.Lock()

    def chat_json(self, model, messages, *, max_tokens):
        with self.lock:
            self.calls.append((model, list(messages)))
            if self.error is not None:
                raise self.error
            user = messages[-1]["content"]
            batch = json.loads(user.split("\n", 1)[1])
            results = []
            for entry in batch:
                scripted = self.replies.get(entry["id"])
                if scripted is None:
                    if entry["kind"] == KIND_CLICKBAIT:
                        scripted = {"id": entry["id"], "clickbait": 1, "signals": ["curiosity_gap"]}
                    else:
                        scripted = {"id": entry["id"], "dup": 1, "signals": ["same_event"]}
                results.append(scripted)
            return {"results": results}


class KeyFileMixin:
    def make_key_file(self, directory: Path, name: str = "key.txt", content: str = "sk-test-key") -> str:
        path = directory / name
        path.write_text(content + "\n", encoding="ascii")
        os.chmod(path, stat.S_IRUSR | stat.S_IWUSR)
        return str(path)


class BlockingGateway:
    """A chat endpoint that blocks inside chat_json until released: records every call."""

    def __init__(self) -> None:
        self.calls: list[tuple[str, list[dict]]] = []
        self.entered = threading.Event()
        self.release = threading.Event()
        self.lock = threading.Lock()

    def chat_json(self, model, messages, *, max_tokens):
        with self.lock:
            self.calls.append((model, list(messages)))
        self.entered.set()
        self.release.wait(timeout=15)
        batch = json.loads(messages[-1]["content"].split("\n", 1)[1])
        results = []
        for entry in batch:
            if entry["kind"] == KIND_CLICKBAIT:
                results.append({"id": entry["id"], "clickbait": 1, "signals": ["curiosity_gap"]})
            else:
                results.append({"id": entry["id"], "dup": 1, "signals": ["same_event"]})
        return {"results": results}


class NormalizeItemsTests(unittest.TestCase):
    def test_valid_items_are_whitelisted_to_titles_only(self):
        items = normalize_items(
            {
                "items": [
                    {**item(1, "A"), "content": "secret body", "url": "https://x.example/a"},
                    item(2, "B", kind=KIND_DUP_PAIR, pair_title="B again"),
                ]
            }
        )
        self.assertEqual(len(items), 2)
        self.assertEqual(set(items[0]), {"id", "feed_id", "kind", "title"})
        self.assertEqual(set(items[1]), {"id", "feed_id", "kind", "title", "pair_title"})

    def test_over_40_items_is_rejected(self):
        with self.assertRaises(ValueError) as ctx:
            normalize_items({"items": [item(i) for i in range(1, TRIAGE_REVIEW_MAX_ITEMS + 2)]})
        self.assertEqual(str(ctx.exception), "too_many_items")
        self.assertEqual(len(normalize_items({"items": [item(i) for i in range(1, TRIAGE_REVIEW_MAX_ITEMS + 1)]})), 40)

    def test_titles_over_300_chars_are_rejected_with_a_reason_code(self):
        # The server-side cap: longer input is a 400, the reason code rides in `detail`.
        with self.assertRaises(ValueError) as ctx:
            normalize_items({"items": [item(1, "x" * (TRIAGE_REVIEW_TITLE_MAX_CHARS + 1))]})
        self.assertEqual(str(ctx.exception), "title_too_long")
        with self.assertRaises(ValueError) as ctx:
            normalize_items(
                {
                    "items": [
                        item(
                            1,
                            "ok title",
                            kind=KIND_DUP_PAIR,
                            pair_title="y" * (TRIAGE_REVIEW_TITLE_MAX_CHARS + 1),
                        )
                    ]
                }
            )
        self.assertEqual(str(ctx.exception), "pair_title_too_long")
        # exactly at the cap is accepted, for both title and pair_title
        at_cap = normalize_items(
            {
                "items": [
                    item(
                        1,
                        "x" * TRIAGE_REVIEW_TITLE_MAX_CHARS,
                        kind=KIND_DUP_PAIR,
                        pair_title="y" * TRIAGE_REVIEW_TITLE_MAX_CHARS,
                    )
                ]
            }
        )
        self.assertEqual(at_cap[0]["title"], "x" * TRIAGE_REVIEW_TITLE_MAX_CHARS)
        self.assertEqual(at_cap[0]["pair_title"], "y" * TRIAGE_REVIEW_TITLE_MAX_CHARS)

    def test_invalid_shapes_are_rejected(self):
        for bad in [
            None,
            {},
            {"items": []},
            {"items": "nope"},
            {"items": [item(1), item(1)]},  # duplicate id+kind
            {"items": [{**item(1), "kind": "other"}]},
            {"items": [{**item(1), "id": 0}]},
            {"items": [{**item(1), "id": "1"}]},
            {"items": [{**item(1), "title": "  "}]},
            {"items": [{**item(1), "feed_id": None}]},
            {"items": [item(1, kind=KIND_DUP_PAIR)]},  # pair without pair_title
            {"items": [{**item(1, kind=KIND_CLICKBAIT, pair_title="x")}]},  # clickbait with pair_title
        ]:
            with self.subTest(bad=bad):
                with self.assertRaises(ValueError):
                    normalize_items(bad)

    def test_pair_string_ids_are_valid_for_dup_pairs_and_unique_per_pair(self):
        items = normalize_items(
            {
                "items": [
                    {"id": "pair:1:2", "feed_id": 10, "kind": KIND_DUP_PAIR, "title": "A", "pair_title": "B"},
                    {"id": "pair:1:3", "feed_id": 10, "kind": KIND_DUP_PAIR, "title": "A", "pair_title": "C"},
                ]
            }
        )
        self.assertEqual([entry["id"] for entry in items], ["pair:1:2", "pair:1:3"])
        for bad_id in ["pair:1:1", "pair:0:2", "pair:1", "1:2", "pair:a:b", "pair:1:2:3"]:
            with self.subTest(bad_id=bad_id):
                with self.assertRaises(ValueError) as ctx:
                    normalize_items(
                        {
                            "items": [
                                {"id": bad_id, "feed_id": 10, "kind": KIND_DUP_PAIR, "title": "A", "pair_title": "B"}
                            ]
                        }
                    )
                self.assertEqual(str(ctx.exception), "invalid_item_id")
        # a pair id on a clickbait item is rejected
        with self.assertRaises(ValueError) as ctx:
            normalize_items(
                {"items": [{"id": "pair:1:2", "feed_id": 10, "kind": KIND_CLICKBAIT, "title": "A"}]}
            )
        self.assertEqual(str(ctx.exception), "invalid_item_id")
        # the same pair twice is a duplicate item
        with self.assertRaises(ValueError) as ctx:
            normalize_items(
                {
                    "items": [
                        {"id": "pair:1:2", "feed_id": 10, "kind": KIND_DUP_PAIR, "title": "A", "pair_title": "B"},
                        {"id": "pair:1:2", "feed_id": 10, "kind": KIND_DUP_PAIR, "title": "A", "pair_title": "B"},
                    ]
                }
            )
        self.assertEqual(str(ctx.exception), "duplicate_item")

    def test_valid_item_id_accepts_positive_ints_and_pair_ids(self):
        self.assertTrue(valid_item_id(1, KIND_CLICKBAIT))
        self.assertTrue(valid_item_id(5, KIND_DUP_PAIR))
        self.assertTrue(valid_item_id("pair:2:9", KIND_DUP_PAIR))
        self.assertFalse(valid_item_id(0, KIND_CLICKBAIT))
        self.assertFalse(valid_item_id(True, KIND_CLICKBAIT))
        self.assertFalse(valid_item_id("pair:2:9", KIND_CLICKBAIT))
        self.assertFalse(valid_item_id("pair:9:2", KIND_CLICKBAIT))
        self.assertFalse(valid_item_id("1", KIND_DUP_PAIR))


class WorstCaseBudgetTests(unittest.TestCase):
    def test_budget_is_derived_from_the_constants_and_scales_with_the_cap(self):
        budget = triage_review_worst_case_budget()
        self.assertEqual(budget["calls_per_day"], DEFAULT_TRIAGE_LLM_MAX_CALLS_PER_DAY)
        self.assertEqual(budget["items_per_call"], TRIAGE_REVIEW_BATCH_SIZE)
        self.assertEqual(budget["titles_per_item_worst_case"], 2)
        self.assertEqual(budget["chars_per_title_cap"], TRIAGE_REVIEW_TITLE_MAX_CHARS)
        # The per-item JSON overhead is the MEASURED one (20.5 tokens), so the per-call input
        # estimate includes the actual prompt overhead: 3,589 tokens, not the old 3,499.
        expected_input_per_call = math.ceil(
            len(triage_review_module.SYSTEM_PROMPT) / 4.0
            + TRIAGE_REVIEW_BATCH_SIZE * (2 * (TRIAGE_REVIEW_TITLE_MAX_CHARS / 4.0) + 20.5)
        )
        self.assertEqual(expected_input_per_call, 3589)
        expected_output_per_call = 64 * TRIAGE_REVIEW_BATCH_SIZE + 256
        self.assertEqual(budget["input_tokens_per_call"], expected_input_per_call)
        self.assertEqual(budget["output_tokens_per_call_cap"], expected_output_per_call)
        self.assertEqual(budget["input_tokens_per_day"], budget["calls_per_day"] * expected_input_per_call)
        self.assertEqual(budget["output_tokens_per_day"], budget["calls_per_day"] * expected_output_per_call)
        self.assertEqual(
            budget["tokens_per_day"],
            budget["input_tokens_per_day"] + budget["output_tokens_per_day"],
        )
        self.assertEqual(budget["tokens_per_month_30d"], budget["tokens_per_day"] * 30)
        # the bound is linear in the daily cap
        half = triage_review_worst_case_budget(DEFAULT_TRIAGE_LLM_MAX_CALLS_PER_DAY // 2)
        self.assertEqual(half["tokens_per_day"], budget["tokens_per_day"] // 2)
        self.assertEqual(triage_review_worst_case_budget(0)["tokens_per_day"], 0)


class TriageReviewConfigTests(KeyFileMixin, unittest.TestCase):
    def test_default_model_alias(self):
        self.assertEqual(triage_llm_model({}), DEFAULT_TRIAGE_LLM_MODEL)
        self.assertEqual(triage_llm_model({TRIAGE_LLM_MODEL_ENV: "my-alias"}), "my-alias")
        with self.assertRaises(TriageReviewUnavailable) as ctx:
            triage_llm_model({TRIAGE_LLM_MODEL_ENV: "bad alias!"})
        self.assertEqual(ctx.exception.reason_code, REASON_MODEL_ALIAS_INVALID)

    def test_key_file_falls_back_to_the_litellm_one(self):
        with tempfile.TemporaryDirectory() as tmp:
            key_file = self.make_key_file(Path(tmp))
            self.assertEqual(
                triage_llm_key({TRIAGE_LLM_API_KEY_FILE_ENV: key_file}),
                "sk-test-key",
            )
            self.assertEqual(triage_llm_key({"STORY_RANKER_LITELLM_API_KEY_FILE": key_file}), "sk-test-key")
            with self.assertRaises(TriageReviewUnavailable) as ctx:
                triage_llm_key({})
            self.assertEqual(ctx.exception.reason_code, REASON_KEY_FILE_UNREADABLE)
            with self.assertRaises(TriageReviewUnavailable):
                triage_llm_key({TRIAGE_LLM_API_KEY_FILE_ENV: "/nonexistent/key"})

    def test_gateway_client_requires_a_base_url(self):
        with tempfile.TemporaryDirectory() as tmp:
            key_file = self.make_key_file(Path(tmp))
            with self.assertRaises(TriageReviewUnavailable) as ctx:
                build_gateway_client({TRIAGE_LLM_API_KEY_FILE_ENV: key_file})
            self.assertEqual(ctx.exception.reason_code, REASON_NOT_CONFIGURED)
            client = build_gateway_client(
                {
                    TRIAGE_LLM_API_KEY_FILE_ENV: key_file,
                    "STORY_RANKER_LITELLM_BASE_URL": "https://litellm.example",
                }
            )
            self.assertEqual(client._host, "litellm.example")


class UsageGateway(FakeGateway):
    """FakeGateway that also answers chat_json_with_usage with a fixed `usage` object."""

    def __init__(self, prompt_tokens=600, completion_tokens=400, **kwargs) -> None:
        super().__init__(**kwargs)
        self.usage = {
            "prompt_tokens": prompt_tokens,
            "completion_tokens": completion_tokens,
            "total_tokens": prompt_tokens + completion_tokens,
        }

    def chat_json_with_usage(self, model, messages, *, max_tokens):
        reply = self.chat_json(model, messages, max_tokens=max_tokens)
        return reply, self.usage


class TriageAliasPolicyTests(unittest.TestCase):
    def test_local_allowlist_defaults_to_the_local_model_only(self):
        self.assertEqual(triage_llm_local_aliases({}), frozenset({DEFAULT_TRIAGE_LLM_MODEL}))
        self.assertEqual(
            triage_llm_local_aliases({TRIAGE_LLM_LOCAL_ALIASES_ENV: "homebrain-qwen-m4, my-local"}),
            frozenset({"homebrain-qwen-m4", "my-local"}),
        )
        # invalid entries are dropped; an empty value falls back to the default
        self.assertEqual(
            triage_llm_local_aliases({TRIAGE_LLM_LOCAL_ALIASES_ENV: "bad alias!,,"}),
            frozenset({DEFAULT_TRIAGE_LLM_MODEL}),
        )

    def test_a_hosted_alias_is_refused_by_default(self):
        # default: only the local allowlist runs; anything else -> HOSTED_NOT_ALLOWED
        self.assertIsNone(check_triage_alias(DEFAULT_TRIAGE_LLM_MODEL, {}))
        self.assertEqual(check_triage_alias("mistral-small", {}), REASON_HOSTED_NOT_ALLOWED)
        # opt-in alone is not enough: the monthly cap defaults to 0 (= disabled)
        self.assertEqual(
            check_triage_alias("mistral-small", {TRIAGE_LLM_ALLOW_HOSTED_ENV: "1"}),
            REASON_HOSTED_NOT_ALLOWED,
        )
        self.assertEqual(
            check_triage_alias("mistral-small", {TRIAGE_LLM_MAX_TOKENS_PER_MONTH_ENV: "1000"}),
            REASON_HOSTED_NOT_ALLOWED,
        )
        # both together allow the hosted path
        self.assertIsNone(
            check_triage_alias(
                "mistral-small",
                {TRIAGE_LLM_ALLOW_HOSTED_ENV: "1", TRIAGE_LLM_MAX_TOKENS_PER_MONTH_ENV: "1000"},
            )
        )
        # a custom allowlist admits its own aliases without any opt-in
        self.assertIsNone(
            check_triage_alias("my-local", {TRIAGE_LLM_LOCAL_ALIASES_ENV: "my-local"})
        )
        # parsing helpers
        self.assertFalse(triage_llm_allow_hosted({}))
        self.assertTrue(triage_llm_allow_hosted({TRIAGE_LLM_ALLOW_HOSTED_ENV: "1"}))
        self.assertEqual(triage_llm_max_tokens_per_month({}), 0)
        self.assertEqual(triage_llm_max_tokens_per_month({TRIAGE_LLM_MAX_TOKENS_PER_MONTH_ENV: "5000"}), 5000)
        self.assertEqual(triage_llm_max_tokens_per_month({TRIAGE_LLM_MAX_TOKENS_PER_MONTH_ENV: "bogus"}), 0)

    def test_usage_tokens_reads_prompt_plus_completion(self):
        self.assertEqual(usage_tokens({"prompt_tokens": 600, "completion_tokens": 400}), 1000)
        self.assertIsNone(usage_tokens(None))
        self.assertIsNone(usage_tokens({"prompt_tokens": "x", "completion_tokens": 1}))
        self.assertIsNone(usage_tokens({"prompt_tokens": True, "completion_tokens": 1}))
        self.assertIsNone(usage_tokens({"prompt_tokens": 5}))

    def test_fallback_estimate_is_chars_over_3_of_the_real_prompt(self):
        batch = [item(1, "Some headline")]
        estimate = estimate_call_tokens(batch)
        expected = math.ceil(
            (len(triage_review_module.SYSTEM_PROMPT) + len(triage_review_module._user_prompt(batch)))
            / 3.0
        )
        self.assertEqual(estimate, expected)
        self.assertGreater(estimate, 0)


class LoneSurrogateTests(unittest.TestCase):
    def test_lone_surrogates_are_rejected_with_machine_readable_codes(self):
        self.assertTrue(has_lone_surrogate("abc\ud800def"))
        self.assertFalse(has_lone_surrogate("abc😀def"))
        self.assertFalse(has_lone_surrogate(42))
        with self.assertRaises(ValueError) as ctx:
            normalize_items({"items": [item(1, "ok \ud800 title")]})
        self.assertEqual(str(ctx.exception), "lone_surrogate_title")
        with self.assertRaises(ValueError) as ctx:
            normalize_items({"items": [item(1, "ok", kind=KIND_DUP_PAIR, pair_title="bad \udfff")]})
        self.assertEqual(str(ctx.exception), "lone_surrogate_pair_title")
        # a proper surrogate pair (an emoji) is fine
        normalized = normalize_items({"items": [item(1, "Title with 😀 emoji")]})
        self.assertEqual(normalized[0]["title"], "Title with 😀 emoji")

    def test_key_and_prompt_building_never_raise_on_lone_surrogates(self):
        items = [item(1, "bad \ud800 title", kind=KIND_DUP_PAIR, pair_title="also \udfff bad")]
        # the cache key hashes instead of raising
        key = TriageReviewLRU.key_for(items)
        self.assertEqual(len(key), 64)
        # the prompt builds and is UTF-8 encodable (lone surrogates replaced)
        prompt = triage_review_module._user_prompt(items)
        prompt.encode("utf-8")  # must not raise
        self.assertNotIn("\ud800", prompt)


class TriageReviewLRUTests(unittest.TestCase):
    def test_key_is_sha256_of_kind_and_normalized_titles(self):
        import hashlib

        items = [item(1, "Title A"), item(2, "Title B", kind=KIND_DUP_PAIR, pair_title="Title C")]
        expected = hashlib.sha256(
            json.dumps(
                [
                    [KIND_CLICKBAIT, normalize_title("Title A"), normalize_title(None)],
                    [KIND_DUP_PAIR, normalize_title("Title B"), normalize_title("Title C")],
                ],
                ensure_ascii=False,
                separators=(",", ":"),
            ).encode("utf-8")
        ).hexdigest()
        self.assertEqual(TriageReviewLRU.key_for(items), expected)

    def test_key_ignores_ids_case_and_whitespace(self):
        # The cache is keyed by content, not by the request's ids: the same title under another id
        # (or with different case/whitespace) is the same cache entry.
        self.assertEqual(
            TriageReviewLRU.key_for([item(1, "Some Headline")]),
            TriageReviewLRU.key_for([item(999, "  some   headline ")]),
        )
        self.assertNotEqual(
            TriageReviewLRU.key_for([item(1, "Headline A")]),
            TriageReviewLRU.key_for([item(1, "Headline B")]),
        )

    def test_lru_evicts_oldest_and_serves_copies(self):
        cache = TriageReviewLRU(max_size=2)
        cache.put("a", [{"id": 1}])
        cache.put("b", [{"id": 2}])
        self.assertEqual(cache.get("a"), [{"id": 1}])
        cache.put("c", [{"id": 3}])
        self.assertIsNone(cache.get("b"))
        self.assertEqual(cache.get("a"), [{"id": 1}])
        self.assertEqual(cache.get("c"), [{"id": 3}])
        self.assertEqual(len(cache), 2)
        verdicts = cache.get("a")
        verdicts[0]["id"] = 999
        self.assertEqual(cache.get("a"), [{"id": 1}], "cached verdicts are copied out")


class TriageReviewerTests(unittest.TestCase):
    def test_batches_of_20_with_concurrency_1(self):
        gateway = FakeGateway()
        reviewer = TriageReviewer({}, client=gateway)
        items = [item(i, f"Title {i}") for i in range(1, 42)]  # 41 items -> 3 calls (20/20/1)
        verdicts, reason = reviewer.review(items)
        self.assertIsNone(reason)
        self.assertEqual(len(verdicts), 41)
        self.assertEqual(len(gateway.calls), 3)
        batch_sizes = [len(json.loads(call[1][-1]["content"].split("\n", 1)[1])) for call in gateway.calls]
        self.assertEqual(batch_sizes, [20, 20, 1])
        self.assertEqual(batch_sizes[0] + batch_sizes[1] + batch_sizes[2], 41)
        # temperature 0 / strict JSON are set by the gateway client itself; here: one model alias.
        self.assertEqual({call[0] for call in gateway.calls}, {DEFAULT_TRIAGE_LLM_MODEL})
        # titles only: no body/url field exists in the prompt payload
        for _, messages in gateway.calls:
            for entry in json.loads(messages[-1]["content"].split("\n", 1)[1]):
                self.assertEqual(set(entry), {"id", "kind", "title"})

    def test_invalid_json_batch_yields_no_verdict_and_continues(self):
        gateway = FakeGateway()
        original = gateway.chat_json

        def flaky(model, messages, *, max_tokens):
            batch = json.loads(messages[-1]["content"].split("\n", 1)[1])
            if batch[0]["id"] == 1:
                return {"results": [{"id": 999}]}  # wrong shape -> invalid
            return original(model, messages, max_tokens=max_tokens)

        gateway.chat_json = flaky
        reviewer = TriageReviewer({}, client=gateway)
        items = [item(i, f"Title {i}") for i in range(1, 22)]  # two batches: 1..20, 21
        verdicts, reason = reviewer.review(items)
        self.assertIsNone(reason)
        self.assertEqual([v["id"] for v in verdicts], [21], "only the valid batch got verdicts")

    def test_gateway_failure_returns_partial_verdicts_plus_reason_code(self):
        gateway = FakeGateway()
        calls = {"n": 0}
        original = gateway.chat_json

        def failing(model, messages, *, max_tokens):
            calls["n"] += 1
            if calls["n"] == 2:
                raise GatewayError("GATEWAY_UNREACHABLE")
            return original(model, messages, max_tokens=max_tokens)

        gateway.chat_json = failing
        reviewer = TriageReviewer({}, client=gateway)
        items = [item(i, f"Title {i}") for i in range(1, 42)]
        verdicts, reason = reviewer.review(items)
        self.assertEqual(reason, "GATEWAY_UNREACHABLE")
        self.assertEqual(len(verdicts), 20, "the first batch's verdicts are kept")

    def test_cache_avoids_a_second_gateway_call(self):
        gateway = FakeGateway()
        reviewer = TriageReviewer({}, client=gateway)
        items = [item(1, "Title A"), item(2, "Title B")]
        first, _ = reviewer.review(items)
        second, _ = reviewer.review(items)
        self.assertEqual(first, second)
        self.assertEqual(len(gateway.calls), 1)

    def test_cache_hit_maps_verdicts_onto_the_current_requests_ids(self):
        # Regression: the cache is keyed by titles, so a request for id 2 used to receive the
        # verdict cached for id 1. The cached content is id-less and re-mapped per request.
        gateway = FakeGateway()
        reviewer = TriageReviewer({}, client=gateway)
        first, _ = reviewer.review([item(1, "Same headline")])
        second, _ = reviewer.review([item(2, "Same headline")])
        self.assertEqual([v["id"] for v in first], [1])
        self.assertEqual([v["id"] for v in second], [2], "the response carries the NEW id")
        self.assertEqual(second[0]["verdict"], first[0]["verdict"])
        self.assertEqual(second[0]["signals"], first[0]["signals"])
        self.assertEqual(len(gateway.calls), 1, "still one upstream call")
        # Same for a whole batch: same titles in the same order, different ids.
        batch_first, _ = reviewer.review([item(10, "Alpha"), item(11, "Beta")])
        batch_second, _ = reviewer.review([item(20, "Alpha"), item(21, "Beta")])
        self.assertEqual([v["id"] for v in batch_first], [10, 11])
        self.assertEqual([v["id"] for v in batch_second], [20, 21])
        self.assertEqual(len(gateway.calls), 2)

    def test_concurrent_identical_misses_share_one_llm_call(self):
        gateway = BlockingGateway()
        reviewer = TriageReviewer({}, client=gateway)
        results: dict[str, tuple] = {}

        def call(name, items):
            try:
                results[name] = reviewer.review(items)
            except TriageReviewUnavailable as exc:
                results[name] = ("unavailable", exc.reason_code)

        first = threading.Thread(target=call, args=("a", [item(1, "Same headline")]))
        first.start()
        self.assertTrue(gateway.entered.wait(timeout=5), "the first call reached the gateway")
        second = threading.Thread(target=call, args=("b", [item(2, "Same headline")]))
        second.start()
        time.sleep(0.3)
        gateway.release.set()
        first.join(timeout=15)
        second.join(timeout=15)
        self.assertEqual(len(gateway.calls), 1, "two parallel identical misses -> one upstream call")
        self.assertEqual([v["id"] for v in results["a"][0]], [1])
        self.assertEqual([v["id"] for v in results["b"][0]], [2], "each request keeps its own ids")

    def test_single_flight_barrier_between_gateway_return_and_entry_release_makes_one_call(self):
        # Deterministic interleaving: request B arrives after the gateway returned but before the
        # owner released the single-flight entry. B must share A's call: exactly one gateway call.
        gateway = FakeGateway()
        reviewer = TriageReviewer({}, client=gateway)
        gateway_returned = threading.Event()
        release = threading.Event()
        original_parse = triage_review_module._parse_batch_reply

        def pausing_parse(reply, batch):
            gateway_returned.set()  # the gateway has returned; the flight entry is still present
            self.assertTrue(release.wait(timeout=15))
            return original_parse(reply, batch)

        results: dict[str, tuple] = {}

        def call(name, items):
            try:
                results[name] = reviewer.review(items)
            except TriageReviewUnavailable as exc:
                results[name] = ("unavailable", exc.reason_code)

        with mock.patch.object(triage_review_module, "_parse_batch_reply", pausing_parse):
            first = threading.Thread(target=call, args=("a", [item(1, "Same headline")]))
            first.start()
            self.assertTrue(gateway_returned.wait(timeout=5), "the owner reached the barrier")
            second = threading.Thread(target=call, args=("b", [item(2, "Same headline")]))
            second.start()
            time.sleep(0.3)  # B arrives inside the window: flight present, cache not yet written
            self.assertEqual(len(gateway.calls), 1)
            release.set()
            first.join(timeout=15)
            second.join(timeout=15)
        self.assertEqual(len(gateway.calls), 1, "two requests in the window -> one upstream call")
        self.assertEqual([v["id"] for v in results["a"][0]], [1])
        self.assertEqual([v["id"] for v in results["b"][0]], [2], "each request keeps its own ids")
        # The cache was written before the flight entry was released.
        key = TriageReviewLRU.key_for([item(1, "Same headline")])
        self.assertIsNotNone(reviewer.cache.get(key))
        self.assertNotIn(key, reviewer._flights)

    def test_cache_write_precedes_flight_release_so_no_second_call_can_slip_in(self):
        # Regression for the reported race: the entry used to be removed BEFORE the cache write,
        # so a request arriving in that gap became a second owner and fired a second gateway
        # call for the same key. The barrier sits inside the cache write: while it is blocked, a
        # concurrent identical miss must still not reach the gateway.
        gateway = FakeGateway()
        reviewer = TriageReviewer({}, client=gateway)
        cache = reviewer.cache
        original_put = cache.put
        in_put = threading.Event()
        release_put = threading.Event()

        def blocking_put(key, verdicts):
            in_put.set()
            self.assertTrue(release_put.wait(timeout=15))
            original_put(key, verdicts)

        cache.put = blocking_put
        results: dict[str, tuple] = {}

        def call(name, items):
            try:
                results[name] = reviewer.review(items)
            except TriageReviewUnavailable as exc:
                results[name] = ("unavailable", exc.reason_code)

        first = threading.Thread(target=call, args=("a", [item(1, "Same headline")]))
        first.start()
        self.assertTrue(in_put.wait(timeout=5), "the owner is inside the cache write")
        second = threading.Thread(target=call, args=("b", [item(2, "Same headline")]))
        second.start()
        time.sleep(0.3)  # B arrives while the owner holds the lock inside the cache write
        self.assertEqual(len(gateway.calls), 1, "no gap: B cannot become a second owner")
        release_put.set()
        first.join(timeout=15)
        second.join(timeout=15)
        self.assertEqual(len(gateway.calls), 1, "exactly one gateway call for the shared key")
        self.assertEqual([v["id"] for v in results["a"][0]], [1])
        self.assertEqual([v["id"] for v in results["b"][0]], [2])

    def test_failed_flight_caches_nothing_and_the_next_request_retries(self):
        gateway = FakeGateway(error=GatewayError("GATEWAY_UNREACHABLE"))
        reviewer = TriageReviewer({}, client=gateway)
        items = [item(1, "Same headline")]
        verdicts, reason = reviewer.review(items)
        self.assertEqual(reason, "GATEWAY_UNREACHABLE")
        self.assertEqual(verdicts, [])
        key = TriageReviewLRU.key_for(items)
        self.assertIsNone(reviewer.cache.get(key), "a failed call is not cached")
        self.assertNotIn(key, reviewer._flights, "the waiters were released with the entry")
        # The next request retries (and here fails again): nothing was poisoned.
        gateway.error = None
        verdicts, reason = reviewer.review([item(2, "Same headline")])
        self.assertIsNone(reason)
        self.assertEqual([v["id"] for v in verdicts], [2])
        self.assertEqual(len(gateway.calls), 2, "the retry made its own call")

    def test_queue_overflow_answers_busy_immediately(self):
        gateway = BlockingGateway()
        reviewer = TriageReviewer({}, client=gateway)

        def call(title):
            try:
                return reviewer.review([item(1, title)])
            except TriageReviewUnavailable as exc:
                return exc.reason_code

        running = threading.Thread(target=lambda: results.append(call("Title A")))
        results: list = []
        running.start()
        self.assertTrue(gateway.entered.wait(timeout=5), "one call in flight")
        waiting = threading.Thread(target=lambda: results.append(call("Title B")))
        waiting.start()
        time.sleep(0.3)  # the second request holds the single waiting slot
        # A third concurrent request is beyond 1 in flight + 1 waiting -> BUSY, not queued.
        self.assertEqual(call("Title C"), REASON_BUSY)
        gateway.release.set()
        running.join(timeout=15)
        waiting.join(timeout=15)
        self.assertEqual(len(gateway.calls), 2, "only the in-flight and the waiting call ran")
        self.assertNotIn(REASON_BUSY, results)

    def test_daily_call_cap_answers_daily_cap(self):
        self.assertEqual(triage_llm_max_calls_per_day({}), DEFAULT_TRIAGE_LLM_MAX_CALLS_PER_DAY)
        self.assertEqual(triage_llm_max_calls_per_day({TRIAGE_LLM_MAX_CALLS_PER_DAY_ENV: "7"}), 7)
        self.assertEqual(
            triage_llm_max_calls_per_day({TRIAGE_LLM_MAX_CALLS_PER_DAY_ENV: "bogus"}),
            DEFAULT_TRIAGE_LLM_MAX_CALLS_PER_DAY,
        )
        gateway = FakeGateway()
        reviewer = TriageReviewer({TRIAGE_LLM_MAX_CALLS_PER_DAY_ENV: "1"}, client=gateway)
        verdicts, reason = reviewer.review([item(1, "Title A")])
        self.assertIsNone(reason)
        self.assertEqual(len(verdicts), 1)
        self.assertEqual(len(gateway.calls), 1)
        with self.assertRaises(TriageReviewUnavailable) as ctx:
            reviewer.review([item(2, "Title B")])
        self.assertEqual(ctx.exception.reason_code, REASON_DAILY_CAP)
        self.assertEqual(len(gateway.calls), 1, "the capped call never reached the gateway")
        # A cache hit is free: it does not spend the cap.
        cached, reason = reviewer.review([item(3, "Title A")])
        self.assertIsNone(reason)
        self.assertEqual([v["id"] for v in cached], [3])
        self.assertEqual(len(gateway.calls), 1)

    def test_hosted_alias_is_refused_by_default_and_never_reaches_the_gateway(self):
        gateway = FakeGateway()
        reviewer = TriageReviewer({TRIAGE_LLM_MODEL_ENV: "mistral-small"}, client=gateway)
        self.assertEqual(reviewer.available(), (False, REASON_HOSTED_NOT_ALLOWED))
        with self.assertRaises(TriageReviewUnavailable) as ctx:
            reviewer.review([item(1, "Title A")])
        self.assertEqual(ctx.exception.reason_code, REASON_HOSTED_NOT_ALLOWED)
        self.assertEqual(gateway.calls, [], "a refused alias never fires a gateway call")

    def test_hosted_opt_in_counts_real_usage_tokens_and_refuses_at_the_monthly_cap(self):
        environ = {
            TRIAGE_LLM_MODEL_ENV: "mistral-small",
            TRIAGE_LLM_ALLOW_HOSTED_ENV: "1",
            TRIAGE_LLM_MAX_TOKENS_PER_MONTH_ENV: "1000",
        }
        gateway = UsageGateway(prompt_tokens=600, completion_tokens=400)
        reviewer = TriageReviewer(environ, client=gateway)
        self.assertEqual(reviewer.available(), (True, None), "opt-in + cap allows the hosted alias")
        verdicts, reason = reviewer.review([item(1, "Title A")])
        self.assertIsNone(reason)
        self.assertEqual(len(verdicts), 1)
        self.assertEqual(reviewer.month_tokens_used(), 1000, "real usage: prompt 600 + completion 400")
        # the cap is reached -> the next call is refused with MONTHLY_TOKEN_CAP, no gateway call
        with self.assertRaises(TriageReviewUnavailable) as ctx:
            reviewer.review([item(2, "Title B")])
        self.assertEqual(ctx.exception.reason_code, REASON_MONTHLY_TOKEN_CAP)
        self.assertEqual(len(gateway.calls), 1, "the capped call never reached the gateway")

    def test_hosted_fallback_estimate_when_the_gateway_sends_no_usage(self):
        batch = [item(1, "Title A")]
        estimate = estimate_call_tokens(batch)
        environ = {
            TRIAGE_LLM_MODEL_ENV: "mistral-small",
            TRIAGE_LLM_ALLOW_HOSTED_ENV: "1",
            TRIAGE_LLM_MAX_TOKENS_PER_MONTH_ENV: str(estimate),
        }
        gateway = FakeGateway()  # no chat_json_with_usage -> usage absent -> fallback estimate
        reviewer = TriageReviewer(environ, client=gateway)
        verdicts, reason = reviewer.review(batch)
        self.assertIsNone(reason)
        self.assertEqual(len(verdicts), 1)
        self.assertEqual(
            reviewer.month_tokens_used(),
            estimate,
            "chars/3 over the real prompt (JSON overhead included) is charged when usage is absent",
        )
        with self.assertRaises(TriageReviewUnavailable) as ctx:
            reviewer.review([item(2, "Title B")])
        self.assertEqual(ctx.exception.reason_code, REASON_MONTHLY_TOKEN_CAP)

    def test_a_local_allowlisted_alias_does_not_spend_the_token_cap(self):
        gateway = UsageGateway(prompt_tokens=600, completion_tokens=400)
        reviewer = TriageReviewer({}, client=gateway)  # default local model
        self.assertEqual(reviewer.available(), (True, None))
        verdicts, reason = reviewer.review([item(1, "Title A")])
        self.assertIsNone(reason)
        self.assertEqual(len(verdicts), 1)
        self.assertEqual(reviewer.month_tokens_used(), 0, "local aliases cost $0, no token counting")

    def test_cache_put_exception_releases_waiters_caches_nothing_and_the_next_request_works(self):
        # Regression: cache.put() raising used to skip the flight pop and the event.set(), so
        # every waiter on that key hung forever. Now the pop+set happen in a finally.
        gateway = BlockingGateway()
        reviewer = TriageReviewer({}, client=gateway)
        cache = reviewer.cache
        original_put = cache.put

        def exploding_put(key, verdicts):
            raise RuntimeError("cache backend down")

        cache.put = exploding_put
        results: dict[str, tuple] = {}

        def call(name, items):
            try:
                results[name] = reviewer.review(items)
            except TriageReviewUnavailable as exc:
                results[name] = ("unavailable", exc.reason_code)

        first = threading.Thread(target=call, args=("owner", [item(1, "Same headline")]))
        first.start()
        self.assertTrue(gateway.entered.wait(timeout=5), "the owner reached the gateway")
        waiter = threading.Thread(target=call, args=("waiter", [item(2, "Same headline")]))
        waiter.start()
        time.sleep(0.3)  # the waiter is parked on the flight event
        gateway.release.set()  # the gateway returns; the owner's cache.put raises
        first.join(timeout=15)
        waiter.join(timeout=15)
        self.assertEqual(len(gateway.calls), 1)
        # the waiter was RELEASED and got the shared verdicts (not stuck, not BUSY)
        self.assertIsInstance(results["waiter"][0], list)
        self.assertEqual([v["id"] for v in results["waiter"][0]], [2])
        self.assertEqual([v["id"] for v in results["owner"][0]], [1])
        key = TriageReviewLRU.key_for([item(1, "Same headline")])
        self.assertIsNone(cache.get(key), "nothing was cached")
        self.assertNotIn(key, reviewer._flights, "the flight entry was popped anyway")
        # the next request works: the gateway is retried and the (restored) cache stores it
        cache.put = original_put
        verdicts, reason = reviewer.review([item(3, "Same headline")])
        self.assertIsNone(reason)
        self.assertEqual([v["id"] for v in verdicts], [3])
        self.assertEqual(len(gateway.calls), 2, "the next request made its own call")
        self.assertIsNotNone(cache.get(key), "and this time the verdict is cached")

    def test_a_waiter_waits_at_most_the_bound_and_then_answers_busy(self):
        # Bounded wait: the owner's gateway call has a 30 s timeout; a waiter must not hang past
        # timeout + margin. With a short injected bound, a wedged owner yields BUSY for the waiter.
        gateway = BlockingGateway()
        reviewer = TriageReviewer({}, client=gateway, wait_timeout_seconds=0.2)
        outcomes: list = []

        def call(name, items):
            try:
                outcomes.append((name, reviewer.review(items)))
            except TriageReviewUnavailable as exc:
                outcomes.append((name, exc.reason_code))

        owner = threading.Thread(target=call, args=("owner", [item(1, "Same headline")]))
        owner.start()
        self.assertTrue(gateway.entered.wait(timeout=5), "the owner is inside the gateway call")
        started = time.monotonic()
        call("waiter", [item(2, "Same headline")])
        waited = time.monotonic() - started
        self.assertLess(waited, 5, "the waiter did not hang")
        self.assertIn(("waiter", REASON_BUSY), outcomes, "the waiter answers BUSY on timeout")
        gateway.release.set()
        owner.join(timeout=15)
        self.assertEqual(len(gateway.calls), 1)
        owner_outcome = next(outcome for outcome in outcomes if outcome[0] == "owner")
        self.assertIsInstance(owner_outcome[1][0], list, "the owner still got its verdicts")

    def test_available_reports_missing_key_file_or_gateway(self):
        with tempfile.TemporaryDirectory() as tmp:
            key_file = KeyFileMixin().make_key_file(Path(tmp))
            reviewer = TriageReviewer({}, client=FakeGateway())
            self.assertEqual(reviewer.available(), (True, None))
            no_key = TriageReviewer({"STORY_RANKER_LITELLM_BASE_URL": "https://litellm.example"})
            self.assertEqual(no_key.available(), (False, REASON_KEY_FILE_UNREADABLE))
            no_gateway = TriageReviewer({TRIAGE_LLM_API_KEY_FILE_ENV: key_file})
            self.assertEqual(no_gateway.available(), (False, REASON_NOT_CONFIGURED))


class FakeAuth:
    def __init__(self) -> None:
        self.origin_policy = OriginPolicy([ORIGIN])

    def authenticate(self, *, api_key, claimed_miniflux_base_url, request_origin, request_is_secure, **_):
        if request_is_secure is not True:
            raise AuthError("https_required", 400)
        self.origin_policy.validate_origin(request_origin)
        if claimed_miniflux_base_url != BASE:
            raise AuthError("miniflux_origin_not_authorized", 403)
        users = {"key-user-1": 1}
        if api_key not in users:
            raise AuthError("unauthenticated", 401)
        return AuthenticatedPrincipal(miniflux_base_url=BASE, user_id=users[api_key], username="u", is_admin=False)


PROFILES_DOC = {
    "profiles": [
        {
            "id": "default-profile",
            "label": "Default",
            "locality": "local",
            "embedding": {"backend": "ollama", "model": "qwen3-embedding:0.6b", "digest": "abc"},
            "reranker": {"backend": "qwen", "model": "Qwen/Qwen3-Reranker-0.6B", "revision": "def"},
            "thresholds": {"min_score": 2.125, "max_rank": 10, "min_local_similarity": 0.2, "near_dup_min_cosine": 0.92},
            "calibration": {"status": "provisional", "dataset": "test", "date": "2026-12-18",
                            "precision_at_10": None, "precision_at_20": None},
        }
    ]
}


class TriageReviewEndpointTests(KeyFileMixin, unittest.TestCase):
    def setUp(self) -> None:
        self.auth = FakeAuth()
        self.settings = ServerSettings(trusted_proxy_ips=frozenset({"127.0.0.1"}))
        self.gate = InferenceGate(max_waiting=1, wait_seconds=0.3)
        self.registry = ProfileRegistry(parse_profiles(PROFILES_DOC), ["default-profile"], "default-profile")
        self.service = ProfileService(
            self.registry,
            {},
            runtime_factory=lambda profile, environ, cache_namespace: ProfileRuntime(profile, object(), object()),
            availability_probe=lambda profile: (True, None),
        )
        self.gateway = FakeGateway()
        self.reviewer = TriageReviewer({}, client=self.gateway)
        handler = make_handler(
            auth=self.auth,
            settings=self.settings,
            service=self.service,
            gate=self.gate,
            triage_reviewer=self.reviewer,
        )
        self.server = ThreadingHTTPServer(("127.0.0.1", 0), handler)
        self.server.daemon_threads = True
        threading.Thread(target=self.server.serve_forever, daemon=True).start()
        self.base = f"http://127.0.0.1:{self.server.server_address[1]}"
        self.addCleanup(self.server.server_close)
        self.addCleanup(self.server.shutdown)

    def start_server(self, reviewer):
        handler = make_handler(
            auth=self.auth,
            settings=self.settings,
            service=self.service,
            gate=self.gate,
            triage_reviewer=reviewer,
        )
        server = ThreadingHTTPServer(("127.0.0.1", 0), handler)
        server.daemon_threads = True
        threading.Thread(target=server.serve_forever, daemon=True).start()
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)
        return f"http://127.0.0.1:{server.server_address[1]}"

    def request(self, path, body=None, key="key-user-1", headers=None, raw=None, base=None):
        all_headers = {
            "Origin": ORIGIN,
            "X-Forwarded-Proto": "https",
            "X-NewsFlux-Miniflux-Server": BASE,
            "Content-Type": "application/json",
            **({"X-Miniflux-API-Key": key} if key else {}),
            **(headers or {}),
        }
        data = raw if raw is not None else (None if body is None else json.dumps(body).encode())
        request = urllib.request.Request((base or self.base) + path, data=data, method="POST", headers=all_headers)
        try:
            with urllib.request.urlopen(request, timeout=20) as response:
                return response.status, json.loads(response.read() or b"null")
        except urllib.error.HTTPError as error:
            with error:
                return error.code, json.loads(error.read() or b"null")

    def test_review_returns_verdicts(self):
        items = [item(1, "You won't believe this"), item(2, "Rate decision", kind=KIND_DUP_PAIR, pair_title="Rate decision again")]
        status, body = self.request("/v1/triage-review", {"items": items})
        self.assertEqual(status, 200)
        self.assertTrue(body["available"])
        self.assertIsNone(body["reason_code"])
        self.assertFalse(body["persistent_state"])
        self.assertEqual([v["id"] for v in body["verdicts"]], [1, 2])
        self.assertEqual(body["verdicts"][0]["verdict"], "confirm")
        self.assertEqual(body["verdicts"][1]["verdict"], "confirm")

    def test_review_echoes_pair_string_ids(self):
        items = [
            {
                "id": "pair:5:6",
                "feed_id": 10,
                "kind": KIND_DUP_PAIR,
                "title": "Rate held",
                "pair_title": "Rate held again",
            },
            {
                "id": "pair:5:7",
                "feed_id": 10,
                "kind": KIND_DUP_PAIR,
                "title": "Rate held",
                "pair_title": "Rate cut",
            },
        ]
        status, body = self.request("/v1/triage-review", {"items": items})
        self.assertEqual(status, 200)
        self.assertTrue(body["available"])
        self.assertEqual([v["id"] for v in body["verdicts"]], ["pair:5:6", "pair:5:7"])
        self.assertTrue(all(v["verdict"] == "confirm" for v in body["verdicts"]))

    def test_same_title_different_id_gets_the_new_id_in_the_response(self):
        status, body = self.request("/v1/triage-review", {"items": [item(1, "Same headline")]})
        self.assertEqual(status, 200)
        self.assertEqual([v["id"] for v in body["verdicts"]], [1])
        status, body = self.request("/v1/triage-review", {"items": [item(2, "Same headline")]})
        self.assertEqual(status, 200)
        self.assertEqual([v["id"] for v in body["verdicts"]], [2], "the cached verdict is re-mapped to the new id")
        self.assertEqual(len(self.gateway.calls), 1, "served from the cache, one upstream call")

    def test_daily_cap_answers_200_available_false_never_500(self):
        reviewer = TriageReviewer({TRIAGE_LLM_MAX_CALLS_PER_DAY_ENV: "0"}, client=FakeGateway())
        base = self.start_server(reviewer)
        status, body = self.request("/v1/triage-review", {"items": [item(1)]}, base=base)
        self.assertEqual(status, 200)
        self.assertFalse(body["available"])
        self.assertEqual(body["reason_code"], REASON_DAILY_CAP)
        self.assertEqual(body["verdicts"], [])
        self.assertFalse(body["persistent_state"])

    def test_queue_overflow_answers_200_busy_never_500(self):
        gateway = BlockingGateway()
        reviewer = TriageReviewer({}, client=gateway)
        base = self.start_server(reviewer)
        outcomes = []

        def call(title):
            outcomes.append(self.request("/v1/triage-review", {"items": [item(1, title)]}, base=base))

        running = threading.Thread(target=call, args=("Title A",))
        running.start()
        self.assertTrue(gateway.entered.wait(timeout=5), "one call in flight")
        waiting = threading.Thread(target=call, args=("Title B",))
        waiting.start()
        time.sleep(0.3)  # the second request holds the single waiting slot
        # A third concurrent request is beyond 1 in flight + 1 waiting -> BUSY immediately.
        status, body = self.request("/v1/triage-review", {"items": [item(1, "Title C")]}, base=base)
        self.assertEqual(status, 200)
        self.assertFalse(body["available"])
        self.assertEqual(body["reason_code"], REASON_BUSY)
        self.assertEqual(body["verdicts"], [])
        gateway.release.set()
        running.join(timeout=20)
        waiting.join(timeout=20)
        self.assertEqual(len(gateway.calls), 2, "only the in-flight and the waiting call ran")
        self.assertTrue(all(status == 200 and body["available"] for status, body in outcomes))

    def test_over_40_items_is_400(self):
        items = [item(i) for i in range(1, TRIAGE_REVIEW_MAX_ITEMS + 2)]
        status, body = self.request("/v1/triage-review", {"items": items})
        self.assertEqual(status, 400)
        self.assertEqual(body["error"], "invalid_items")
        self.assertEqual(self.gateway.calls, [])

    def test_invalid_items_are_400(self):
        status, body = self.request("/v1/triage-review", {"items": [{"id": 1}]})
        self.assertEqual(status, 400)
        self.assertEqual(body["error"], "invalid_items")

    def test_over_length_titles_are_400_with_reason_code_and_no_gateway_call(self):
        status, body = self.request("/v1/triage-review", {"items": [item(1, "x" * 301)]})
        self.assertEqual(status, 400)
        self.assertEqual(body["error"], "invalid_items")
        self.assertEqual(body["detail"], "title_too_long")
        status, body = self.request(
            "/v1/triage-review",
            {"items": [item(1, "ok", kind=KIND_DUP_PAIR, pair_title="y" * 301)]},
        )
        self.assertEqual(status, 400)
        self.assertEqual(body["detail"], "pair_title_too_long")
        self.assertEqual(self.gateway.calls, [], "rejected before any LLM call")
        # at the cap the request is accepted
        status, body = self.request(
            "/v1/triage-review",
            {"items": [item(1, "x" * TRIAGE_REVIEW_TITLE_MAX_CHARS)]},
        )
        self.assertEqual(status, 200)
        self.assertTrue(body["available"])

    def test_missing_key_file_or_gateway_answers_available_false_never_500(self):
        # base url present, key file missing -> the key file reason code
        reviewer = TriageReviewer({"STORY_RANKER_LITELLM_BASE_URL": "https://litellm.example"})
        handler = make_handler(
            auth=self.auth, settings=self.settings, service=self.service, gate=self.gate, triage_reviewer=reviewer
        )
        server = ThreadingHTTPServer(("127.0.0.1", 0), handler)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)
        base = f"http://127.0.0.1:{server.server_address[1]}"
        request = urllib.request.Request(
            base + "/v1/triage-review",
            data=json.dumps({"items": [item(1)]}).encode(),
            method="POST",
            headers={
                "Origin": ORIGIN,
                "X-Forwarded-Proto": "https",
                "X-NewsFlux-Miniflux-Server": BASE,
                "Content-Type": "application/json",
                "X-Miniflux-API-Key": "key-user-1",
            },
        )
        with urllib.request.urlopen(request, timeout=10) as response:
            self.assertEqual(response.status, 200)
            body = json.loads(response.read())
        self.assertFalse(body["available"])
        self.assertEqual(body["reason_code"], REASON_KEY_FILE_UNREADABLE)
        self.assertEqual(body["verdicts"], [])

    def test_gateway_failure_returns_partial_verdicts_plus_reason_code(self):
        def failing(model, messages, *, max_tokens):
            batch = json.loads(messages[-1]["content"].split("\n", 1)[1])
            if batch[0]["id"] == 21:
                raise GatewayError("GATEWAY_KEY_REJECTED", 401)
            return FakeGateway().chat_json(model, messages, max_tokens=max_tokens)

        self.gateway.chat_json = failing
        items = [item(i, f"Title {i}") for i in range(1, 41)]  # 40 items -> 2 batches of 20
        status, body = self.request("/v1/triage-review", {"items": items})
        self.assertEqual(status, 200)
        self.assertTrue(body["available"])
        self.assertEqual(body["reason_code"], "GATEWAY_KEY_REJECTED")
        self.assertEqual(len(body["verdicts"]), 20)

    def test_hosted_alias_refused_by_default_answers_200_hosted_not_allowed_never_500(self):
        reviewer = TriageReviewer({TRIAGE_LLM_MODEL_ENV: "mistral-small"}, client=FakeGateway())
        base = self.start_server(reviewer)
        status, body = self.request("/v1/triage-review", {"items": [item(1, "Title A")]}, base=base)
        self.assertEqual(status, 200)
        self.assertFalse(body["available"])
        self.assertEqual(body["reason_code"], REASON_HOSTED_NOT_ALLOWED)
        self.assertEqual(body["verdicts"], [])
        self.assertFalse(body["persistent_state"])
        self.assertEqual(len(reviewer._client.calls), 0, "no gateway call for a refused alias")

    def test_monthly_token_cap_answers_200_available_false_never_500(self):
        environ = {
            TRIAGE_LLM_MODEL_ENV: "mistral-small",
            TRIAGE_LLM_ALLOW_HOSTED_ENV: "1",
            TRIAGE_LLM_MAX_TOKENS_PER_MONTH_ENV: "1000",
        }
        gateway = UsageGateway(prompt_tokens=600, completion_tokens=400)
        reviewer = TriageReviewer(environ, client=gateway)
        base = self.start_server(reviewer)
        status, body = self.request("/v1/triage-review", {"items": [item(1, "Title A")]}, base=base)
        self.assertEqual(status, 200)
        self.assertTrue(body["available"])
        self.assertEqual(reviewer.month_tokens_used(), 1000, "real usage counted")
        # cap reached -> refused with MONTHLY_TOKEN_CAP (200, never a 500), no second gateway call
        status, body = self.request("/v1/triage-review", {"items": [item(2, "Title B")]}, base=base)
        self.assertEqual(status, 200)
        self.assertFalse(body["available"])
        self.assertEqual(body["reason_code"], REASON_MONTHLY_TOKEN_CAP)
        self.assertEqual(body["verdicts"], [])
        self.assertEqual(len(gateway.calls), 1)

    def test_lone_surrogate_title_is_400_invalid_items_and_no_gateway_call(self):
        # json.dumps escapes the lone surrogate as \ud800 on the wire; the server must reject it
        # with 400 invalid_items (detail lone_surrogate_title), never raise (never a 500).
        status, body = self.request("/v1/triage-review", {"items": [item(1, "bad \ud800 title")]})
        self.assertEqual(status, 400)
        self.assertEqual(body["error"], "invalid_items")
        self.assertEqual(body["detail"], "lone_surrogate_title")
        status, body = self.request(
            "/v1/triage-review",
            {"items": [item(1, "ok", kind=KIND_DUP_PAIR, pair_title="bad \udfff pair")]},
        )
        self.assertEqual(status, 400)
        self.assertEqual(body["detail"], "lone_surrogate_pair_title")
        self.assertEqual(self.gateway.calls, [], "rejected before any LLM call")
        # an emoji (a valid surrogate pair) is accepted
        status, body = self.request("/v1/triage-review", {"items": [item(1, "Title with 😀 emoji")]})
        self.assertEqual(status, 200)
        self.assertTrue(body["available"])

    def test_auth_and_origin_are_enforced_like_near_duplicates(self):
        items = [item(1)]
        status, body = self.request("/v1/triage-review", {"items": items}, key=None)
        self.assertEqual((status, body["error"]), (401, "unauthenticated"))
        status, body = self.request("/v1/triage-review", {"items": items}, headers={"Origin": "https://evil.example"})
        self.assertEqual((status, body["error"]), (403, "request_origin_not_allowed"))
        self.assertEqual(self.gateway.calls, [])


if __name__ == "__main__":
    unittest.main()
