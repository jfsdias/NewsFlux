from __future__ import annotations

import json
import os
import stat
import tempfile
import threading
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
    DEFAULT_TRIAGE_LLM_MODEL,
    KIND_CLICKBAIT,
    KIND_DUP_PAIR,
    REASON_KEY_FILE_UNREADABLE,
    REASON_MODEL_ALIAS_INVALID,
    REASON_NOT_CONFIGURED,
    TRIAGE_LLM_API_KEY_FILE_ENV,
    TRIAGE_LLM_MODEL_ENV,
    TRIAGE_REVIEW_BATCH_SIZE,
    TRIAGE_REVIEW_MAX_ITEMS,
    TriageReviewLRU,
    TriageReviewer,
    TriageReviewUnavailable,
    build_gateway_client,
    normalize_items,
    triage_llm_key,
    triage_llm_model,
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


class TriageReviewLRUTests(unittest.TestCase):
    def test_key_is_sha256_of_kind_and_titles(self):
        import hashlib

        items = [item(1, "Title A"), item(2, "Title B", kind=KIND_DUP_PAIR, pair_title="Title C")]
        expected = hashlib.sha256(
            json.dumps(
                [[KIND_CLICKBAIT, "Title A", None], [KIND_DUP_PAIR, "Title B", "Title C"]],
                ensure_ascii=False,
                separators=(",", ":"),
            ).encode("utf-8")
        ).hexdigest()
        self.assertEqual(TriageReviewLRU.key_for(items), expected)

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

    def request(self, path, body=None, key="key-user-1", headers=None, raw=None):
        all_headers = {
            "Origin": ORIGIN,
            "X-Forwarded-Proto": "https",
            "X-NewsFlux-Miniflux-Server": BASE,
            "Content-Type": "application/json",
            **({"X-Miniflux-API-Key": key} if key else {}),
            **(headers or {}),
        }
        data = raw if raw is not None else (None if body is None else json.dumps(body).encode())
        request = urllib.request.Request(self.base + path, data=data, method="POST", headers=all_headers)
        try:
            with urllib.request.urlopen(request, timeout=10) as response:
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

    def test_auth_and_origin_are_enforced_like_near_duplicates(self):
        items = [item(1)]
        status, body = self.request("/v1/triage-review", {"items": items}, key=None)
        self.assertEqual((status, body["error"]), (401, "unauthenticated"))
        status, body = self.request("/v1/triage-review", {"items": items}, headers={"Origin": "https://evil.example"})
        self.assertEqual((status, body["error"]), (403, "request_origin_not_allowed"))
        self.assertEqual(self.gateway.calls, [])


if __name__ == "__main__":
    unittest.main()
