from __future__ import annotations

import json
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
from services.story_ranker.core import (
    AFFINITY_CANDIDATE_LIMIT,
    AFFINITY_HISTORY_LIMIT,
    AFFINITY_TITLE_MAX_CHARS,
    AffinityValidationError,
    affinity_scores,
    normalize_title_items,
)
from services.story_ranker.profiles import ProfileRegistry, parse_profiles
from services.story_ranker.server import (
    InferenceGate,
    ProfileRuntime,
    ProfileService,
    ServerSettings,
    make_handler,
)

ORIGIN = "https://newsflux.example"
BASE = "https://miniflux.example"

# 4-dimension fake vectors; cosine is controlled exactly by the test.
VECTORS = {
    "Harbour reopening timeline announced": [1.0, 0.0, 0.0, 0.0],
    "Harbour reopening timeline confirmed": [0.98, 0.199, 0.0, 0.0],  # cosine vs the above ~ 0.9799
    "Ferry schedule update published": [1.0, 0.0, 0.0, 0.0],  # identical to the harbour title
    "Markets rally after the central bank": [0.0, 1.0, 0.0, 0.0],  # orthogonal
    "Different topic entirely": [0.0, 0.0, 1.0, 0.0],
}


class FakeEmbedder:
    def __init__(self, vectors=None) -> None:
        self.vectors = vectors if vectors is not None else VECTORS
        self.calls: list[list[str]] = []

    def embed(self, titles):
        titles = list(titles)
        self.calls.append(titles)
        return [self.vectors[title] for title in titles]


class FailingEmbedder:
    def embed(self, titles):
        raise RuntimeError("INFERENCE_FAILED: ollama unreachable")


def item(item_id, title):
    return {"id": item_id, "title": title}


class NormalizeTitleItemsTests(unittest.TestCase):
    def test_happy_path_strips_titles_and_keeps_ids(self):
        records = normalize_title_items([item(3, "  Title  "), item(1, "Other")], field="history", max_items=100)
        self.assertEqual(records, [{"id": 3, "title": "Title"}, {"id": 1, "title": "Other"}])

    def test_history_id_is_optional(self):
        # A read-to-end title has no entry id: the row carries no id and no exclusion applies.
        records = normalize_title_items(
            [{"title": "read to end"}, {"id": 5, "title": "starred"}], field="history", max_items=100, id_required=False
        )
        self.assertEqual(records, [{"id": None, "title": "read to end"}, {"id": 5, "title": "starred"}])
        # Candidates keep a required id.
        with self.assertRaises(AffinityValidationError) as caught:
            normalize_title_items([{"title": "no id"}], field="candidates", max_items=200)
        self.assertEqual(caught.exception.reason_code, "ID_INVALID")

    def test_non_list_is_rejected_with_a_reason_code(self):
        for raw in (None, "x", 5, {"id": 1}):
            with self.subTest(raw=raw):
                with self.assertRaises(AffinityValidationError) as caught:
                    normalize_title_items(raw, field="candidates", max_items=200)
                self.assertEqual(caught.exception.reason_code, "CANDIDATES_INVALID")

    def test_over_the_limit_is_rejected_with_a_reason_code(self):
        with self.assertRaises(AffinityValidationError) as caught:
            normalize_title_items([item(i, "t") for i in range(1, AFFINITY_CANDIDATE_LIMIT + 2)], field="candidates", max_items=AFFINITY_CANDIDATE_LIMIT)
        self.assertEqual(caught.exception.reason_code, "CANDIDATES_TOO_MANY")
        with self.assertRaises(AffinityValidationError) as caught:
            normalize_title_items([item(i, "t") for i in range(1, AFFINITY_HISTORY_LIMIT + 2)], field="history", max_items=AFFINITY_HISTORY_LIMIT)
        self.assertEqual(caught.exception.reason_code, "HISTORY_TOO_MANY")

    def test_title_rules(self):
        for raw in (None, "", "   ", 5):
            with self.subTest(raw=raw):
                with self.assertRaises(AffinityValidationError) as caught:
                    normalize_title_items([{"id": 1, "title": raw}], field="history", max_items=100)
                self.assertEqual(caught.exception.reason_code, "TITLE_INVALID")
        with self.assertRaises(AffinityValidationError) as caught:
            normalize_title_items([item(1, "x" * (AFFINITY_TITLE_MAX_CHARS + 1))], field="history", max_items=100)
        self.assertEqual(caught.exception.reason_code, "TITLE_TOO_LONG")
        # Exactly 300 code points is accepted (len() counts code points, like the client's truncation).
        long_title = "\U0001F680" * AFFINITY_TITLE_MAX_CHARS
        self.assertEqual(len(long_title), AFFINITY_TITLE_MAX_CHARS)
        records = normalize_title_items([{"title": long_title}], field="history", max_items=100, id_required=False)
        self.assertEqual(records[0]["title"], long_title)

    def test_id_rules(self):
        for raw in (None, 0, -1, 1.5, "3", True, 1.0):
            with self.subTest(raw=raw):
                with self.assertRaises(AffinityValidationError) as caught:
                    normalize_title_items([{"id": raw, "title": "t"}], field="candidates", max_items=200)
                self.assertEqual(caught.exception.reason_code, "ID_INVALID")
        # A negative id is invalid even in history (the old client sent synthetic negative ids).
        with self.assertRaises(AffinityValidationError) as caught:
            normalize_title_items([{"id": -5, "title": "t"}], field="history", max_items=100, id_required=False)
        self.assertEqual(caught.exception.reason_code, "ID_INVALID")
        # An explicit "id": null is rejected like any other non-integer — the key's presence is
        # what matters, not the value ("id" in item, not item.get): only an ABSENT key means no id.
        for raw in (None, True, 1.0, "3"):
            with self.subTest(raw=raw):
                with self.assertRaises(AffinityValidationError) as caught:
                    normalize_title_items([{"id": raw, "title": "t"}], field="history", max_items=100, id_required=False)
                self.assertEqual(caught.exception.reason_code, "ID_INVALID")
        # An absent key is still fine in history (and required in candidates).
        records = normalize_title_items([{"title": "t"}], field="history", max_items=100, id_required=False)
        self.assertEqual(records, [{"id": None, "title": "t"}])
        with self.assertRaises(AffinityValidationError) as caught:
            normalize_title_items([item(1, "a"), item(1, "b")], field="candidates", max_items=200)
        self.assertEqual(caught.exception.reason_code, "ID_NOT_UNIQUE")
        # Id-less history rows do not collide on uniqueness.
        records = normalize_title_items(
            [{"title": "a"}, {"title": "a"}], field="history", max_items=100, id_required=False
        )
        self.assertEqual(len(records), 2)


class AffinityScoresTests(unittest.TestCase):
    def setUp(self) -> None:
        self.embedder = FakeEmbedder()

    def test_happy_path_reports_the_max_cosine_per_candidate(self):
        candidates = [
            item(1, "Harbour reopening timeline announced"),
            item(2, "Markets rally after the central bank"),
        ]
        history = [
            item(10, "Harbour reopening timeline confirmed"),  # ~0.9799 with candidate 1
            item(11, "Ferry schedule update published"),  # cosine 1.0 with candidate 1
            item(12, "Different topic entirely"),  # orthogonal
        ]
        scores = affinity_scores(candidates, history, embedder=self.embedder)
        self.assertEqual([row["id"] for row in scores], [1, 2], "the response keeps the request order")
        self.assertAlmostEqual(scores[0]["max_cosine"], 1.0, places=6, msg="the max wins, not the first")
        # cosine(Markets rally, Harbour ... confirmed) = 0.199; the other history rows are orthogonal.
        self.assertAlmostEqual(scores[1]["max_cosine"], 0.199, places=3)

    def test_same_id_history_rows_are_excluded(self):
        candidates = [item(1, "Harbour reopening timeline announced")]
        history = [
            item(1, "Ferry schedule update published"),  # same id as the candidate: excluded
            item(2, "Markets rally after the central bank"),  # orthogonal: max 0
        ]
        scores = affinity_scores(candidates, history, embedder=self.embedder)
        self.assertEqual(scores, [{"id": 1, "max_cosine": 0.0}])

    def test_idless_history_rows_are_never_excluded(self):
        # A read-to-end title carries no id: it still counts towards the max.
        candidates = [item(1, "Harbour reopening timeline announced")]
        history = [{"title": "Ferry schedule update published"}]
        scores = affinity_scores(candidates, history, embedder=self.embedder)
        self.assertAlmostEqual(scores[0]["max_cosine"], 1.0, places=6)

    def test_all_history_rows_sharing_the_candidate_id_answer_zero(self):
        scores = affinity_scores(
            [item(1, "Harbour reopening timeline announced")],
            [item(1, "Ferry schedule update published")],
            embedder=self.embedder,
        )
        self.assertEqual(scores, [{"id": 1, "max_cosine": 0.0}])

    def test_empty_history_answers_zeros_and_never_embeds(self):
        scores = affinity_scores(
            [item(1, "Harbour reopening timeline announced"), item(2, "Markets rally after the central bank")],
            [],
            embedder=self.embedder,
        )
        self.assertEqual(scores, [{"id": 1, "max_cosine": 0.0}, {"id": 2, "max_cosine": 0.0}])
        self.assertEqual(self.embedder.calls, [])

    def test_empty_candidates_answer_nothing(self):
        self.assertEqual(affinity_scores([], [item(1, "t")], embedder=self.embedder), [])
        self.assertEqual(self.embedder.calls, [])

    def test_one_embed_call_over_the_distinct_titles(self):
        candidates = [item(1, "Harbour reopening timeline announced"), item(2, "Harbour reopening timeline announced")]
        history = [item(3, "Harbour reopening timeline announced"), item(4, "Markets rally after the central bank")]
        affinity_scores(candidates, history, embedder=self.embedder)
        self.assertEqual(
            self.embedder.calls,
            [["Harbour reopening timeline announced", "Markets rally after the central bank"]],
        )

    def test_only_id_and_title_are_read(self):
        candidates = [
            {**item(1, "Harbour reopening timeline announced"), "content": "secret body", "url": "https://x.example/a"},
        ]
        history = [{**item(2, "Ferry schedule update published"), "content": "secret body 2"}]
        scores = affinity_scores(candidates, history, embedder=self.embedder)
        self.assertEqual(set(scores[0]), {"id", "max_cosine"})
        self.assertAlmostEqual(scores[0]["max_cosine"], 1.0, places=6)

    def test_validation_errors_carry_reason_codes(self):
        with self.assertRaises(AffinityValidationError) as caught:
            affinity_scores([item(i, "t") for i in range(AFFINITY_CANDIDATE_LIMIT + 1)], [], embedder=self.embedder)
        self.assertEqual(caught.exception.reason_code, "CANDIDATES_TOO_MANY")
        self.assertEqual(self.embedder.calls, [], "validation happens before any embedding")


class HashEmbedder:
    """Deterministic embedder for arbitrary titles (the shared fixture's titles are unknown)."""

    def embed(self, titles):
        return [
            [1.0, float(len(title) % 7) + 0.25, float(len(title) % 5) + 0.5, 0.125]
            for title in titles
        ]


class SharedPayloadFixtureTests(unittest.TestCase):
    """The real client payload — tests/aux/prominence-affinity-payload-v1.json, which
    src/utils/prominence/server-affinity.test.js asserts the JS builders reproduce exactly — must
    pass the server-side validation, and its negative mutations must be rejected."""

    FIXTURE = Path(__file__).resolve().parents[3] / "tests" / "aux" / "prominence-affinity-payload-v1.json"

    def setUp(self) -> None:
        self.fixture = json.loads(self.FIXTURE.read_text(encoding="utf-8"))

    def test_client_payload_passes_validation_and_scores(self):
        candidates = normalize_title_items(
            self.fixture["candidates"], field="candidates", max_items=AFFINITY_CANDIDATE_LIMIT
        )
        history = normalize_title_items(
            self.fixture["history"], field="history", max_items=AFFINITY_HISTORY_LIMIT, id_required=False
        )
        self.assertTrue(all(record["id"] is not None for record in candidates), "candidates keep their id")
        self.assertTrue(
            any(record["id"] is None for record in history), "the fixture has id-less read-to-end rows"
        )
        # The astral-plane title is exactly 300 code points on both sides of the contract.
        emoji = next(row["title"] for row in self.fixture["candidates"] if row["id"] == 8001)
        self.assertEqual(len(emoji), AFFINITY_TITLE_MAX_CHARS)
        scores = affinity_scores(self.fixture["candidates"], self.fixture["history"], embedder=HashEmbedder())
        self.assertEqual([row["id"] for row in scores], [row["id"] for row in self.fixture["candidates"]])
        self.assertTrue(all(-1.0 <= row["max_cosine"] <= 1.0 for row in scores))

    def test_negative_mutations_of_the_client_payload_are_rejected(self):
        with self.assertRaises(AffinityValidationError) as caught:
            normalize_title_items([{"id": -5, "title": "t"}], field="history", max_items=100, id_required=False)
        self.assertEqual(caught.exception.reason_code, "ID_INVALID", "synthetic negative ids are rejected")
        with self.assertRaises(AffinityValidationError) as caught:
            normalize_title_items([{"id": None, "title": "t"}], field="history", max_items=100, id_required=False)
        self.assertEqual(caught.exception.reason_code, "ID_INVALID", "an explicit id:null is rejected, only an absent key is id-less")
        with self.assertRaises(AffinityValidationError) as caught:
            normalize_title_items([{"title": "x" * (AFFINITY_TITLE_MAX_CHARS + 1)}], field="history", max_items=100, id_required=False)
        self.assertEqual(caught.exception.reason_code, "TITLE_TOO_LONG")
        with self.assertRaises(AffinityValidationError) as caught:
            normalize_title_items([{"title": "t"}], field="candidates", max_items=AFFINITY_CANDIDATE_LIMIT)
        self.assertEqual(caught.exception.reason_code, "ID_INVALID", "candidates require an id")
        with self.assertRaises(AffinityValidationError) as caught:
            normalize_title_items([{"id": 1, "title": "a"}, {"id": 1, "title": "b"}], field="history", max_items=100, id_required=False)
        self.assertEqual(caught.exception.reason_code, "ID_NOT_UNIQUE")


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


def fake_contract(*, embedder, reranker):
    return {"candidate_k": 250, "runtime_provenance": {}}


AFFINITY_PROFILES_DOC = {
    "profiles": [
        {
            "id": "default-profile",
            "label": "Default",
            "locality": "local",
            "embedding": {"backend": "ollama", "model": "qwen3-embedding:0.6b", "digest": "abc"},
            "reranker": {"backend": "qwen", "model": "Qwen/Qwen3-Reranker-0.6B", "revision": "def"},
            "thresholds": {
                "min_score": 2.125,
                "max_rank": 10,
                "min_local_similarity": 0.2,
                "near_dup_min_cosine": 0.92,
            },
            "calibration": {"status": "provisional", "dataset": "test", "date": "2026-12-18",
                            "precision_at_10": None, "precision_at_20": None},
        },
    ]
}


class AffinityEndpointTests(unittest.TestCase):
    def setUp(self) -> None:
        self.auth = FakeAuth()
        self.embedder = FakeEmbedder()
        self.settings = ServerSettings(
            trusted_proxy_ips=frozenset({"127.0.0.1"}),
            max_waiting=1,
            queue_wait_seconds=0.3,
            retry_after_seconds=7,
        )
        self.gate = InferenceGate(max_waiting=1, wait_seconds=0.3)
        contract_patch = mock.patch.object(ranker_server, "_model_contract", fake_contract)
        contract_patch.start()
        self.addCleanup(contract_patch.stop)
        self.registry = ProfileRegistry(parse_profiles(AFFINITY_PROFILES_DOC), ["default-profile"], "default-profile")
        self.service = ProfileService(
            self.registry,
            {},
            runtime_factory=lambda profile, environ, cache_namespace: ProfileRuntime(
                profile, self.embedder, object()
            ),
            availability_probe=lambda profile: (True, None),
        )
        handler = make_handler(
            auth=self.auth,
            settings=self.settings,
            service=self.service,
            gate=self.gate,
        )
        self.server = ThreadingHTTPServer(("127.0.0.1", 0), handler)
        self.server.daemon_threads = True
        threading.Thread(target=self.server.serve_forever, daemon=True).start()
        self.base = f"http://127.0.0.1:{self.server.server_address[1]}"
        self.addCleanup(self.server.server_close)
        self.addCleanup(self.server.shutdown)

    def request(self, method, path, body=None, key="key-user-1", headers=None, raw=None):
        all_headers = {
            "Origin": ORIGIN,
            "X-Forwarded-Proto": "https",
            "X-NewsFlux-Miniflux-Server": BASE,
            "Content-Type": "application/json",
            **({"X-Miniflux-API-Key": key} if key else {}),
            **(headers or {}),
        }
        data = raw if raw is not None else (None if body is None else json.dumps(body).encode())
        request = urllib.request.Request(self.base + path, data=data, method=method, headers=all_headers)
        try:
            with urllib.request.urlopen(request, timeout=10) as response:
                return response.status, json.loads(response.read() or b"null"), response.headers
        except urllib.error.HTTPError as error:
            with error:
                return error.code, json.loads(error.read() or b"null"), error.headers

    def test_affinity_contract_happy_path(self):
        body = {
            "candidates": [
                item(1, "Harbour reopening timeline announced"),
                item(2, "Markets rally after the central bank"),
            ],
            "history": [
                item(10, "Harbour reopening timeline confirmed"),
                item(11, "Ferry schedule update published"),
            ],
        }
        status, response, headers = self.request("POST", "/v1/affinity", body)
        self.assertEqual(status, 200)
        self.assertEqual([row["id"] for row in response["scores"]], [1, 2])
        self.assertAlmostEqual(response["scores"][0]["max_cosine"], 1.0, places=6)
        self.assertAlmostEqual(response["scores"][1]["max_cosine"], 0.199, places=3)
        self.assertFalse(response["persistent_state"])
        self.assertIn("model", response)
        self.assertEqual(response["profile"], "default-profile")
        self.assertEqual(headers["cache-control"], "no-store")

    def test_affinity_same_id_exclusion_over_http(self):
        body = {
            "candidates": [item(1, "Harbour reopening timeline announced")],
            "history": [item(1, "Ferry schedule update published"), item(2, "Different topic entirely")],
        }
        status, response, _ = self.request("POST", "/v1/affinity", body)
        self.assertEqual(status, 200)
        self.assertEqual(response["scores"], [{"id": 1, "max_cosine": 0.0}])

    def test_affinity_history_rows_without_id_are_accepted_over_http(self):
        # A read-to-end title carries no id: it is accepted and never excluded.
        body = {
            "candidates": [item(1, "Harbour reopening timeline announced")],
            "history": [{"title": "Ferry schedule update published"}],
        }
        status, response, _ = self.request("POST", "/v1/affinity", body)
        self.assertEqual(status, 200)
        self.assertAlmostEqual(response["scores"][0]["max_cosine"], 1.0, places=6)

    def test_affinity_negative_history_id_is_400_id_invalid(self):
        body = {"candidates": [item(1, "t")], "history": [{"id": -5, "title": "t"}]}
        status, response, _ = self.request("POST", "/v1/affinity", body)
        self.assertEqual(status, 400)
        self.assertEqual(response["reason_code"], "ID_INVALID")
        self.assertEqual(self.embedder.calls, [])

    def test_affinity_explicit_null_history_id_is_400_id_invalid(self):
        # "id": null must be rejected (the key is present), while an absent key is accepted —
        # the e2e stand-in validates exactly the same way.
        for raw_id in (None, True, 1.0):
            with self.subTest(raw_id=raw_id):
                body = {"candidates": [item(1, "t")], "history": [{"id": raw_id, "title": "t"}]}
                status, response, _ = self.request("POST", "/v1/affinity", body)
                self.assertEqual(status, 400)
                self.assertEqual(response["reason_code"], "ID_INVALID")
        self.assertEqual(self.embedder.calls, [])

    def test_affinity_empty_history_answers_zeros(self):
        status, response, _ = self.request(
            "POST", "/v1/affinity", {"candidates": [item(1, "Harbour reopening timeline announced")], "history": []}
        )
        self.assertEqual(status, 200)
        self.assertEqual(response["scores"], [{"id": 1, "max_cosine": 0.0}])
        self.assertEqual(self.embedder.calls, [])

    def test_affinity_limits_are_400_with_reason_code(self):
        status, response, _ = self.request(
            "POST",
            "/v1/affinity",
            {"candidates": [item(i, "t") for i in range(1, AFFINITY_CANDIDATE_LIMIT + 2)], "history": []},
        )
        self.assertEqual(status, 400)
        self.assertEqual(response["reason_code"], "CANDIDATES_TOO_MANY")
        self.assertEqual(self.embedder.calls, [])

        status, response, _ = self.request(
            "POST",
            "/v1/affinity",
            {"candidates": [item(1, "t")], "history": [item(i, "t") for i in range(1, AFFINITY_HISTORY_LIMIT + 2)]},
        )
        self.assertEqual(status, 400)
        self.assertEqual(response["reason_code"], "HISTORY_TOO_MANY")

        status, response, _ = self.request(
            "POST", "/v1/affinity", {"candidates": [item(1, "x" * (AFFINITY_TITLE_MAX_CHARS + 1))], "history": []}
        )
        self.assertEqual(status, 400)
        self.assertEqual(response["reason_code"], "TITLE_TOO_LONG")

        status, response, _ = self.request(
            "POST", "/v1/affinity", {"candidates": [{"id": 0, "title": "t"}], "history": []}
        )
        self.assertEqual(status, 400)
        self.assertEqual(response["reason_code"], "ID_INVALID")

        status, response, _ = self.request("POST", "/v1/affinity", {"candidates": "nope", "history": []})
        self.assertEqual(status, 400)
        self.assertEqual(response["reason_code"], "CANDIDATES_INVALID")

    def test_affinity_requires_auth_and_allowed_origin(self):
        body = {"candidates": [item(1, "Harbour reopening timeline announced")], "history": [item(2, "Ferry schedule update published")]}
        status, response, _ = self.request("POST", "/v1/affinity", body, key=None)
        self.assertEqual((status, response["error"]), (401, "unauthenticated"))
        status, response, _ = self.request("POST", "/v1/affinity", body, headers={"Origin": "https://evil.example"})
        self.assertEqual((status, response["error"]), (403, "request_origin_not_allowed"))
        self.assertEqual(self.embedder.calls, [])

    def test_affinity_body_size_limit_is_enforced(self):
        raw = json.dumps({"candidates": [item(1, "x" * 1000)], "history": []}).encode()
        raw = raw + b" " * (ranker_server.MAX_REQUEST_BYTES + 1)
        status, response, _ = self.request("POST", "/v1/affinity", raw=raw)
        self.assertEqual((status, response["error"]), (413, "invalid_body_size"))

    def test_affinity_unknown_profile_is_400_profile_unavailable(self):
        body = {"candidates": [item(1, "t")], "history": [], "profile": "no-such-profile"}
        status, response, _ = self.request("POST", "/v1/affinity", body)
        self.assertEqual(status, 400)
        self.assertEqual(response["error"], "profile_unavailable")
        self.assertEqual(response["code"], "PROFILE_UNAVAILABLE")
        self.assertEqual(response["profile"], "no-such-profile")
        self.assertEqual(self.embedder.calls, [])

    def test_affinity_embedder_failure_is_profile_unavailable(self):
        self.service = ProfileService(
            self.registry,
            {},
            runtime_factory=lambda profile, environ, cache_namespace: ProfileRuntime(
                profile, FailingEmbedder(), object()
            ),
            availability_probe=lambda profile: (True, None),
        )
        handler = make_handler(auth=self.auth, settings=self.settings, service=self.service, gate=self.gate)
        server = ThreadingHTTPServer(("127.0.0.1", 0), handler)
        server.daemon_threads = True
        threading.Thread(target=server.serve_forever, daemon=True).start()
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)
        base = f"http://127.0.0.1:{server.server_address[1]}"
        body = {"candidates": [item(1, "Harbour reopening timeline announced")], "history": [item(2, "Ferry schedule update published")]}
        request = urllib.request.Request(
            base + "/v1/affinity",
            data=json.dumps(body).encode(),
            method="POST",
            headers={
                "Origin": ORIGIN,
                "X-Forwarded-Proto": "https",
                "X-NewsFlux-Miniflux-Server": BASE,
                "Content-Type": "application/json",
                "X-Miniflux-API-Key": "key-user-1",
            },
        )
        try:
            with urllib.request.urlopen(request, timeout=10) as response:
                status, payload = response.status, json.loads(response.read())
        except urllib.error.HTTPError as error:
            with error:
                status, payload = error.code, json.loads(error.read())
        self.assertEqual(status, 400)
        self.assertEqual(payload["code"], "PROFILE_UNAVAILABLE")
        self.assertEqual(payload["reason_code"], "INFERENCE_FAILED")
        self.assertEqual(self.service.availability()["default-profile"], (False, "INFERENCE_FAILED"))

    def test_other_routes_are_untouched_on_the_same_server(self):
        # /v1/near-duplicates still answers pairs; /v1/affinity does not interfere.
        entries = [
            {"id": 1, "feed_id": 10, "published_at": "2026-12-18T12:00:00Z", "title": "Harbour reopening timeline announced"},
            {"id": 2, "feed_id": 10, "published_at": "2026-12-18T12:00:00Z", "title": "Ferry schedule update published"},
        ]
        status, response, _ = self.request("POST", "/v1/near-duplicates", {"entries": entries})
        self.assertEqual(status, 200)
        self.assertEqual(response["pairs"], [{"entry_a_id": 1, "entry_b_id": 2, "cosine": 1.0}])
        status, response, _ = self.request(
            "POST", "/v1/affinity", {"candidates": [item(1, "Harbour reopening timeline announced")], "history": [item(2, "Ferry schedule update published")]}
        )
        self.assertEqual(status, 200)
        self.assertAlmostEqual(response["scores"][0]["max_cosine"], 1.0, places=6)
        # Both routes embed exactly once per request, titles only.
        self.assertEqual(
            self.embedder.calls,
            [
                ["Harbour reopening timeline announced", "Ferry schedule update published"],
                ["Harbour reopening timeline announced", "Ferry schedule update published"],
            ],
        )


if __name__ == "__main__":
    unittest.main()
