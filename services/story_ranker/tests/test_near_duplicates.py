from __future__ import annotations

import json
import os
import threading
import time
import unittest
import urllib.error
import urllib.request
from http.server import ThreadingHTTPServer
from unittest import mock

from services.article_intel_auth.auth import AuthenticatedPrincipal
from services.article_intel_auth.errors import AuthError
from services.article_intel_auth.origin import OriginPolicy
from services.story_ranker import server as ranker_server
from services.story_ranker.core import (
    NEAR_DUP_MIN_COSINE,
    NEAR_DUP_TOP_K,
    find_near_duplicates,
    near_duplicate_min_cosine,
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
    "Same story A": [1.0, 0.0, 0.0, 0.0],
    "Same story B": [1.0, 0.0, 0.0, 0.0],
    "Same story C": [0.98, 0.199, 0.0, 0.0],  # cosine vs A: 0.98 / sqrt(0.98^2+0.199^2) ~ 0.9799
    "Different topic": [0.0, 0.0, 1.0, 0.0],
    "Orthogonal pair": [0.0, 1.0, 0.0, 0.0],
}


class FakeEmbedder:
    def __init__(self, vectors=None) -> None:
        self.vectors = vectors if vectors is not None else VECTORS
        self.calls: list[list[str]] = []

    def embed(self, titles):
        titles = list(titles)
        self.calls.append(titles)
        return [self.vectors[title] for title in titles]


def entry(entry_id, title, feed_id=10, published_at="2026-12-18T12:00:00Z"):
    return {"id": entry_id, "feed_id": feed_id, "published_at": published_at, "title": title}


class NearDuplicateEnvTests(unittest.TestCase):
    def test_default_is_092(self):
        with mock.patch.dict(os.environ, {}, clear=True):
            self.assertEqual(near_duplicate_min_cosine(), 0.92)
            self.assertEqual(near_duplicate_min_cosine({}), NEAR_DUP_MIN_COSINE)

    def test_env_override_within_range(self):
        self.assertEqual(near_duplicate_min_cosine({"STORY_RANKER_NEAR_DUP_MIN_COSINE": "0.85"}), 0.85)
        self.assertEqual(near_duplicate_min_cosine({"STORY_RANKER_NEAR_DUP_MIN_COSINE": "0.80"}), 0.80)
        self.assertEqual(near_duplicate_min_cosine({"STORY_RANKER_NEAR_DUP_MIN_COSINE": "0.99"}), 0.99)

    def test_env_outside_the_closed_range_fails_fast(self):
        for raw in ("0.79", "1.0", "0.5", "abc", "-0.92"):
            with self.subTest(raw=raw):
                with self.assertRaises(ValueError):
                    near_duplicate_min_cosine({"STORY_RANKER_NEAR_DUP_MIN_COSINE": raw})


class FindNearDuplicatesTests(unittest.TestCase):
    def setUp(self) -> None:
        self.embedder = FakeEmbedder()

    def test_same_feed_pairs_are_included(self):
        entries = [entry(1, "Same story A"), entry(2, "Same story B")]  # both feed_id=10
        pairs = find_near_duplicates(entries, embedder=self.embedder)
        self.assertEqual(len(pairs), 1)
        self.assertEqual(pairs[0]["entry_a_id"], 1)
        self.assertEqual(pairs[0]["entry_b_id"], 2)
        self.assertAlmostEqual(pairs[0]["cosine"], 1.0)

    def test_cross_feed_pairs_are_included(self):
        entries = [entry(1, "Same story A", feed_id=10), entry(2, "Same story B", feed_id=20)]
        pairs = find_near_duplicates(entries, embedder=self.embedder)
        self.assertEqual([(p["entry_a_id"], p["entry_b_id"]) for p in pairs], [(1, 2)])

    def test_orthogonal_titles_are_below_the_threshold(self):
        entries = [entry(1, "Same story A"), entry(2, "Different topic")]
        self.assertEqual(find_near_duplicates(entries, embedder=self.embedder), [])

    def test_min_cosine_boundary_is_inclusive(self):
        # cosine(Same story A, Same story C) = 0.98 / sqrt(0.98^2 + 0.199^2) ~ 0.9799
        entries = [entry(1, "Same story A"), entry(2, "Same story C")]
        pairs = find_near_duplicates(entries, embedder=self.embedder, min_cosine=0.92)
        self.assertEqual(len(pairs), 1)
        self.assertGreaterEqual(pairs[0]["cosine"], 0.92)
        self.assertLess(pairs[0]["cosine"], 0.98)
        self.assertEqual(find_near_duplicates(entries, embedder=self.embedder, min_cosine=0.99), [])

    def test_window_is_72_hours(self):
        entries = [
            entry(1, "Same story A", published_at="2026-12-18T12:00:00Z"),
            entry(2, "Same story B", published_at="2026-12-21T11:59:59Z"),  # 71h59m59s apart
            entry(3, "Same story C", published_at="2026-12-21T12:00:01Z"),  # 72h00m01s apart
        ]
        pairs = find_near_duplicates(entries, embedder=self.embedder)
        keys = {(p["entry_a_id"], p["entry_b_id"]) for p in pairs}
        self.assertIn((1, 2), keys)
        self.assertNotIn((1, 3), keys)
        self.assertIn((2, 3), keys)  # 2 and 3 are ~2s apart and above the threshold

    def test_window_hours_parameter_is_respected(self):
        entries = [
            entry(1, "Same story A", published_at="2026-12-18T12:00:00Z"),
            entry(2, "Same story B", published_at="2026-12-19T12:00:01Z"),  # 24h apart
        ]
        self.assertEqual(find_near_duplicates(entries, embedder=self.embedder, window_hours=24), [])
        self.assertEqual(len(find_near_duplicates(entries, embedder=self.embedder, window_hours=25)), 1)

    def test_top_k_caps_the_pairs(self):
        entries = [entry(i, "Same story A") for i in range(1, 31)]  # C(30,2) = 435 pairs
        pairs = find_near_duplicates(entries, embedder=self.embedder)
        self.assertEqual(30 * 29 // 2, 435)
        self.assertEqual(len(pairs), NEAR_DUP_TOP_K)

    def test_pairs_are_sorted_by_cosine_desc_then_pair_key_and_a_lt_b(self):
        entries = [
            entry(5, "Same story A"),
            entry(2, "Same story B"),  # cosine 1.0 with A
            entry(9, "Same story C"),  # cosine ~0.98 with A and B
            entry(7, "Orthogonal pair"),
        ]
        pairs = find_near_duplicates(entries, embedder=self.embedder)
        for pair in pairs:
            self.assertLess(pair["entry_a_id"], pair["entry_b_id"])
        keys = [(p["entry_a_id"], p["entry_b_id"]) for p in pairs]
        # cosine(2,5)=1.0; A and B are the same vector, so (2,9) and (5,9) tie at ~0.98 and the
        # pair key breaks the tie: "2:9" < "5:9".
        self.assertEqual(keys, [(2, 5), (2, 9), (5, 9)])
        cosines = [p["cosine"] for p in pairs]
        self.assertEqual(cosines, sorted(cosines, reverse=True))

    def test_fewer_than_two_entries_returns_nothing_and_never_embeds(self):
        self.assertEqual(find_near_duplicates([entry(1, "Same story A")], embedder=self.embedder), [])
        self.assertEqual(find_near_duplicates([], embedder=self.embedder), [])
        self.assertEqual(self.embedder.calls, [])

    def test_invalid_entries_raise_value_error(self):
        with self.assertRaises(ValueError):
            find_near_duplicates([entry(1, "Same story A"), entry(1, "Same story B")], embedder=self.embedder)
        with self.assertRaises(ValueError):
            find_near_duplicates(
                [entry(1, "Same story A"), entry(2, "Same story B", published_at="not-a-date")],
                embedder=self.embedder,
            )
        with self.assertRaises(ValueError):
            find_near_duplicates([entry(1, "Same story A"), entry(2, "  ")], embedder=self.embedder)

    def test_only_id_feed_published_title_are_read(self):
        entries = [
            {**entry(1, "Same story A"), "content": "secret body", "url": "https://x.example/a", "extra": 1},
            {**entry(2, "Same story B"), "content": "secret body 2"},
        ]
        pairs = find_near_duplicates(entries, embedder=self.embedder)
        self.assertEqual(len(pairs), 1)
        self.assertEqual(set(pairs[0]), {"entry_a_id", "entry_b_id", "cosine"})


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


NEAR_DUP_PROFILES_DOC = {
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
        {
            "id": "strict-profile",
            "label": "Strict",
            "locality": "local",
            "embedding": {"backend": "ollama", "model": "qwen3-embedding:0.6b", "digest": "abc"},
            "reranker": {"backend": "qwen", "model": "Qwen/Qwen3-Reranker-0.6B", "revision": "def"},
            "thresholds": {
                "min_score": 2.125,
                "max_rank": 10,
                "min_local_similarity": 0.2,
                "near_dup_min_cosine": 0.99,
            },
            "calibration": {"status": "provisional", "dataset": "test", "date": "2026-12-18",
                            "precision_at_10": None, "precision_at_20": None},
        },
    ]
}


class NearDuplicatesEndpointTests(unittest.TestCase):
    def setUp(self) -> None:
        self.auth = FakeAuth()
        self.embedder = FakeEmbedder()
        self.settings = ServerSettings(
            trusted_proxy_ips=frozenset({"127.0.0.1"}),
            max_waiting=1,
            queue_wait_seconds=5,
            retry_after_seconds=7,
        )
        self.gate = InferenceGate(max_waiting=1, wait_seconds=0.3)
        contract_patch = mock.patch.object(ranker_server, "_model_contract", fake_contract)
        contract_patch.start()
        self.addCleanup(contract_patch.stop)
        self.registry = ProfileRegistry(
            parse_profiles(NEAR_DUP_PROFILES_DOC), ["default-profile", "strict-profile"], "default-profile"
        )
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

    def test_near_duplicates_contract_includes_same_feed_pairs(self):
        entries = [entry(1, "Same story A", feed_id=10), entry(2, "Same story B", feed_id=10)]
        status, body, headers = self.request("POST", "/v1/near-duplicates", {"entries": entries})
        self.assertEqual(status, 200)
        self.assertEqual(body["pairs"], [{"entry_a_id": 1, "entry_b_id": 2, "cosine": 1.0}])
        self.assertFalse(body["persistent_state"])
        self.assertIn("model", body)
        self.assertEqual(headers["cache-control"], "no-store")

    TITLE_REQUESTS = (
        ("/v1/near-duplicates", {"entries": [entry(1, "Same story A"), entry(2, "Same story B")]}),
        ("/v1/affinity", {"candidates": [{"id": 1, "title": "Same story A"}], "history": [{"id": 2, "title": "Same story B"}]}),
    )

    def test_comparing_titles_does_not_wait_for_a_ranking(self):
        # Home asks for the ranking and for these at the same moment, and a ranking can take more than a minute.
        self.assertTrue(self.gate.acquire(f"{BASE}\n1"))
        for path, body in self.TITLE_REQUESTS:
            with self.subTest(path):
                self.assertEqual(self.request("POST", path, body)[0], 200)

    def test_title_requests_of_one_account_at_the_same_moment_are_all_answered(self):
        embed = self.embedder.embed
        self.embedder.embed = lambda titles: time.sleep(0.05) or embed(titles)
        answers = []
        threads = [
            threading.Thread(target=lambda path=path, body=body: answers.append(self.request("POST", path, body)[0]))
            for path, body in (*self.TITLE_REQUESTS, self.TITLE_REQUESTS[0])
        ]
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join(10)
        self.assertEqual(answers, [200, 200, 200])

    def test_a_refused_body_gives_its_place_back(self):
        for path, good in self.TITLE_REQUESTS:
            bad = {name: [{}] for name in good}
            answers = [self.request("POST", path, bad)[0] for _ in range(ranker_server.TITLES_PER_ACCOUNT + 1)]
            with self.subTest(path):
                self.assertEqual(set(answers), {400})
                self.assertEqual(self.request("POST", path, good)[0], 200)

    def test_near_duplicates_uses_the_active_profiles_threshold(self):
        # cosine(Same story A, Same story C) ~ 0.9799: above the default 0.92, below strict 0.99.
        # Raw pairs are reported down to the 0.85 review floor either way; the echoed
        # near_dup_min_cosine is the grouping threshold the active profile dictates.
        entries = [entry(1, "Same story A"), entry(2, "Same story C")]
        status, body, _ = self.request("POST", "/v1/near-duplicates", {"entries": entries})
        self.assertEqual(status, 200)
        self.assertEqual(len(body["pairs"]), 1)
        self.assertEqual(body["near_dup_min_cosine"], 0.92)
        self.assertEqual(body["profile"], "default-profile")
        status, body, _ = self.request(
            "POST", "/v1/near-duplicates", {"entries": entries, "profile": "strict-profile"}
        )
        self.assertEqual(status, 200)
        self.assertEqual(len(body["pairs"]), 1, "raw pairs still reach the 0.85 review floor")
        self.assertEqual(body["near_dup_min_cosine"], 0.99)
        self.assertEqual(body["profile"], "strict-profile")

    def test_pairs_below_the_review_floor_are_not_reported(self):
        # cosine(Orthogonal pair, Same story A) = 0: below even the 0.85 review floor.
        entries = [entry(1, "Same story A"), entry(2, "Orthogonal pair")]
        status, body, _ = self.request("POST", "/v1/near-duplicates", {"entries": entries})
        self.assertEqual(status, 200)
        self.assertEqual(body["pairs"], [])

    def test_near_duplicates_falls_back_to_the_env_threshold_without_a_profile_value(self):
        from services.story_ranker.profiles import Profile

        profile = Profile(
            id="legacy-profile",
            label="Legacy",
            locality="local",
            embedding={"backend": "ollama", "model": "m", "digest": "d"},
            reranker={"backend": "qwen", "model": "r", "revision": "v"},
            thresholds={"min_score": 2.125, "max_rank": 10, "min_local_similarity": 0.2},
            calibration={},
        )
        registry = ProfileRegistry([profile], ["legacy-profile"], "legacy-profile")
        service = ProfileService(
            registry,
            {"STORY_RANKER_NEAR_DUP_MIN_COSINE": "0.99"},
            runtime_factory=lambda p, environ, cache_namespace: ProfileRuntime(p, self.embedder, object()),
            availability_probe=lambda p: (True, None),
        )
        handler = make_handler(auth=self.auth, settings=self.settings, service=service, gate=self.gate)
        server = ThreadingHTTPServer(("127.0.0.1", 0), handler)
        server.daemon_threads = True
        threading.Thread(target=server.serve_forever, daemon=True).start()
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)
        base = f"http://127.0.0.1:{server.server_address[1]}"
        entries = [entry(1, "Same story A"), entry(2, "Same story C")]
        request = urllib.request.Request(
            base + "/v1/near-duplicates",
            data=json.dumps({"entries": entries}).encode(),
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
            body = json.loads(response.read())
        # The env fallback is the grouping threshold; the raw pair (0.9799) is still reported.
        self.assertEqual(len(body["pairs"]), 1)
        self.assertEqual(body["near_dup_min_cosine"], 0.99)

    def test_near_duplicates_unknown_profile_is_400_profile_unavailable(self):
        entries = [entry(1, "Same story A"), entry(2, "Same story B")]
        status, body, _ = self.request(
            "POST", "/v1/near-duplicates", {"entries": entries, "profile": "no-such-profile"}
        )
        self.assertEqual(status, 400)
        self.assertEqual(body["error"], "profile_unavailable")
        self.assertEqual(body["code"], "PROFILE_UNAVAILABLE")
        self.assertEqual(body["profile"], "no-such-profile")
        self.assertEqual(self.embedder.calls, [])

    def test_near_duplicates_requires_auth_and_allowed_origin(self):
        entries = [entry(1, "Same story A"), entry(2, "Same story B")]
        status, body, _ = self.request("POST", "/v1/near-duplicates", {"entries": entries}, key=None)
        self.assertEqual((status, body["error"]), (401, "unauthenticated"))
        status, body, _ = self.request(
            "POST", "/v1/near-duplicates", {"entries": entries}, headers={"Origin": "https://evil.example"}
        )
        self.assertEqual((status, body["error"]), (403, "request_origin_not_allowed"))
        self.assertEqual(self.embedder.calls, [])

    def test_near_duplicates_entry_limit_is_enforced(self):
        entries = [entry(i, "Same story A") for i in range(1, ranker_server.MAX_ENTRIES + 2)]
        status, body, _ = self.request("POST", "/v1/near-duplicates", {"entries": entries})
        self.assertEqual((status, body["error"]), (400, "invalid_entries"))
        self.assertEqual(self.embedder.calls, [])

    def test_near_duplicates_body_size_limit_is_enforced(self):
        raw = json.dumps({"entries": [entry(1, "x" * 1000)]}).encode()
        raw = raw + b" " * (ranker_server.MAX_REQUEST_BYTES + 1)
        status, body, _ = self.request("POST", "/v1/near-duplicates", raw=raw)
        self.assertEqual((status, body["error"]), (413, "invalid_body_size"))

    def test_unknown_post_route_is_not_found(self):
        status, body, _ = self.request("POST", "/v1/other", {"entries": []})
        self.assertEqual((status, body["error"]), (404, "not_found"))

    def test_rank_route_is_untouched_on_the_same_server(self):
        def fake_rank(entries, **_):
            return [{"entry_a_id": 1, "entry_b_id": 2, "rank": 1, "qwen_score": 0.9, "reranker_score": 4.0}]

        with mock.patch.object(ranker_server, "rank_story_candidates", fake_rank):
            entries = [entry(1, "Same story A", feed_id=10), entry(2, "Same story B", feed_id=10)]
            status, body, _ = self.request("POST", "/v1/rank", {"entries": entries})
        self.assertEqual(status, 200)
        self.assertEqual(body["candidates"][0]["rank"], 1)
        self.assertFalse(body["persistent_state"])
        # The near-duplicates route embeds exactly once per request, titles only.
        self.request("POST", "/v1/near-duplicates", {"entries": entries})
        self.assertEqual(self.embedder.calls, [["Same story A", "Same story B"]])


if __name__ == "__main__":
    unittest.main()
