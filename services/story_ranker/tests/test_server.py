from __future__ import annotations

import json
import socket
import threading
import time
import unittest
import urllib.error
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from unittest import mock

from services.article_intel_auth.auth import AuthenticatedPrincipal
from services.article_intel_auth.errors import AuthError
from services.article_intel_auth.origin import OriginPolicy
from services.story_ranker import server as ranker_server
from services.story_ranker.adapters import (
    QWEN_EMBEDDING_DIGEST,
    QWEN_EMBEDDING_MODEL,
    OllamaEmbedder,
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
ENTRIES = [
    {"id": 1, "feed_id": 10, "published_at": "2026-10-20T00:00:00Z", "title": "Alpha Tech ships a phone"},
    {"id": 2, "feed_id": 20, "published_at": "2026-10-20T01:00:00Z", "title": "Alpha Tech phone launch"},
]

THRESHOLDS = {"min_score": 2.125, "max_rank": 10, "min_local_similarity": 0.2, "near_dup_min_cosine": 0.92}
PROFILES_DOC = {
    "profiles": [
        {
            "id": "alpha-local",
            "label": "Alpha local",
            "locality": "local",
            "embedding": {"backend": "ollama", "model": "qwen3-embedding:0.6b", "digest": "abc"},
            "reranker": {"backend": "qwen", "model": "Qwen/Qwen3-Reranker-0.6B", "revision": "def"},
            "thresholds": dict(THRESHOLDS),
            "calibration": {"status": "calibrated", "dataset": "test", "date": "2026-12-18",
                            "precision_at_10": 0.9, "precision_at_20": 0.6},
        },
        {
            "id": "beta-hosted",
            "label": "Beta hosted",
            "locality": "hosted",
            "embedding": {"backend": "litellm", "model_alias_env": "STORY_RANKER_EMBEDDING_MODEL_ALIAS"},
            "reranker": {"backend": "litellm", "model_alias_env": "STORY_RANKER_RERANKER_MODEL_ALIAS"},
            "thresholds": dict(THRESHOLDS, min_score=2.5),
            "calibration": {"status": "provisional", "dataset": "test", "date": "2026-12-18",
                            "precision_at_10": None, "precision_at_20": None},
        },
        {
            "id": "gamma-homebrain",
            "label": "Local (HomeBrain)",
            "locality": "local",
            "embedding": {"backend": "ollama", "model": "qwen3-embedding:0.6b", "digest": "abc"},
            "reranker": {"backend": "litellm", "model_alias": "homebrain-qwen-m4",
                         "api_key_file_env": "STORY_RANKER_HOMEBRAIN_API_KEY_FILE",
                         "timeout_seconds": 30, "workers": 1},
            "thresholds": dict(THRESHOLDS),
            "calibration": {"status": "provisional", "dataset": "test", "date": "2026-12-18",
                            "precision_at_10": None, "precision_at_20": None},
        },
    ]
}


class FakeAuth:
    def __init__(self) -> None:
        self.origin_policy = OriginPolicy([ORIGIN])
        self.calls = 0

    def authenticate(self, *, api_key, claimed_miniflux_base_url, request_origin, request_is_secure, **_):
        self.calls += 1
        if request_is_secure is not True:
            raise AuthError("https_required", 400)
        self.origin_policy.validate_origin(request_origin)
        if claimed_miniflux_base_url != BASE:
            raise AuthError("miniflux_origin_not_authorized", 403)
        users = {"key-user-1": 1, "key-user-2": 2}
        if api_key not in users:
            raise AuthError("unauthenticated", 401)
        return AuthenticatedPrincipal(miniflux_base_url=BASE, user_id=users[api_key], username="u", is_admin=False)


class ServerTests(unittest.TestCase):
    def setUp(self) -> None:
        self.auth = FakeAuth()
        self.rank_calls: list[int] = []
        self.release_rank = threading.Event()
        self.release_rank.set()
        self.contract_builds = 0

        def fake_contract(*, embedder, reranker):
            self.contract_builds += 1
            return {
                "candidate_k": 250,
                "runtime_provenance": {
                    "embedding_digest_verified": self.contract_builds > 1,
                    "reranker_offline_snapshot_verified": self.contract_builds > 1,
                },
            }

        self.rank_error: Exception | None = None
        self.rank_kwargs: list[dict] = []

        def fake_rank(entries, **kwargs):
            self.rank_calls.append(len(entries))
            self.rank_kwargs.append(kwargs)
            if self.rank_error is not None:
                raise self.rank_error
            self.release_rank.wait(5)
            return [{"entry_a_id": 1, "entry_b_id": 2, "rank": 1, "qwen_score": 0.9, "reranker_score": 4.0}]

        patches = [
            mock.patch.object(ranker_server, "_model_contract", fake_contract),
            mock.patch.object(ranker_server, "rank_story_candidates", fake_rank),
        ]
        for patch in patches:
            patch.start()
            self.addCleanup(patch.stop)
        self.settings = ServerSettings(
            trusted_proxy_ips=frozenset({"127.0.0.1"}),
            max_waiting=1,
            queue_wait_seconds=0.3,
            retry_after_seconds=7,
        )
        self.gate = InferenceGate(max_waiting=1, wait_seconds=0.3)
        self.registry = ProfileRegistry(parse_profiles(PROFILES_DOC), ["alpha-local", "beta-hosted"], "alpha-local")
        self.unavailable_reason = "LITELLM_KEY_MISSING"
        self.service = ProfileService(
            self.registry,
            {},
            runtime_factory=lambda profile, environ, cache_namespace: ProfileRuntime(
                profile, object(), object()
            ),
            availability_probe=lambda profile: (
                (False, self.unavailable_reason) if profile.id == "beta-hosted" else (True, None)
            ),
        )
        self.contract = self.service.default_runtime().contract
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
        self.addCleanup(self.release_rank.set)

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

    def test_an_inference_failure_answers_400_profile_unavailable_and_marks_the_profile(self):
        self.rank_error = RuntimeError("LiteLLM reranking failed: GATEWAY_RESPONSE_INVALID")
        with self.assertLogs(ranker_server._LOGGER, level="WARNING") as logs:
            status, body, _ = self.request("POST", "/v1/rank", {"entries": ENTRIES})
        # Not a generic 503: PROFILE_UNAVAILABLE, so a client that chose the profile falls back once.
        self.assertEqual(status, 400)
        self.assertEqual(body["error"], "profile_unavailable")
        self.assertEqual(body["code"], "PROFILE_UNAVAILABLE")
        self.assertEqual(body["profile"], "alpha-local")
        self.assertEqual(body["reason_code"], "INFERENCE_FAILED")
        self.assertIn("GATEWAY_RESPONSE_INVALID", "\n".join(logs.output))
        for entry in ENTRIES:
            self.assertNotIn(entry["title"], "\n".join(logs.output))
        # The profile now reports unavailable until the periodic refresh probes it again.
        self.assertEqual(self.service.availability()["alpha-local"], (False, "INFERENCE_FAILED"))
        status, body, _ = self.request("POST", "/v1/rank", {"entries": ENTRIES, "profile": "alpha-local"})
        self.assertEqual((status, body["code"], body["reason_code"]), (400, "PROFILE_UNAVAILABLE", "INFERENCE_FAILED"))
        self.assertEqual(self.rank_calls, [2], "no second ranking runs after the failure")

    def test_rank_requires_a_valid_miniflux_key(self):
        status, body, _ = self.request("POST", "/v1/rank", {"entries": ENTRIES}, key=None)
        self.assertEqual((status, body["error"]), (401, "unauthenticated"))
        status, body, _ = self.request("POST", "/v1/rank", {"entries": ENTRIES}, key="wrong")
        self.assertEqual((status, body["error"]), (401, "unauthenticated"))
        self.assertEqual(self.rank_calls, [])

    def test_rank_rejects_wrong_server_origin_and_plain_http(self):
        status, body, _ = self.request("POST", "/v1/rank", {"entries": ENTRIES}, headers={"X-NewsFlux-Miniflux-Server": "https://other.example"})
        self.assertEqual((status, body["error"]), (403, "miniflux_origin_not_authorized"))
        status, body, _ = self.request("POST", "/v1/rank", {"entries": ENTRIES}, headers={"Origin": "https://evil.example"})
        self.assertEqual((status, body["error"]), (403, "request_origin_not_allowed"))
        status, body, _ = self.request("POST", "/v1/rank", {"entries": ENTRIES}, headers={"X-Forwarded-Proto": "http"})
        self.assertEqual((status, body["error"]), (400, "https_required"))
        self.assertEqual(self.rank_calls, [])

    def test_untrusted_peer_cannot_claim_https(self):
        untrusted = ServerSettings(trusted_proxy_ips=frozenset({"10.0.0.9"}))
        handler = make_handler(
            auth=self.auth, settings=untrusted, service=self.service, gate=self.gate
        )
        server = ThreadingHTTPServer(("127.0.0.1", 0), handler)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)
        self.base = f"http://127.0.0.1:{server.server_address[1]}"
        status, body, _ = self.request("POST", "/v1/rank", {"entries": ENTRIES})
        self.assertEqual((status, body["error"]), (400, "https_required"))

    def test_authenticated_rank_returns_candidates_and_model_contract(self):
        status, body, headers = self.request("POST", "/v1/rank", {"entries": ENTRIES})
        self.assertEqual(status, 200)
        self.assertEqual(body["candidates"][0]["rank"], 1)
        self.assertEqual(body["model"]["candidate_k"], 250)
        self.assertFalse(body["persistent_state"])
        self.assertEqual(headers["cache-control"], "no-store")
        self.assertEqual(self.rank_calls, [2])

    def test_rank_without_profile_uses_the_default_and_returns_profile_and_thresholds(self):
        status, body, _ = self.request("POST", "/v1/rank", {"entries": ENTRIES})
        self.assertEqual(status, 200)
        self.assertEqual(body["profile"], "alpha-local")
        self.assertEqual(body["thresholds"], THRESHOLDS)
        self.assertIs(self.rank_kwargs[-1]["embedder"], self.service.runtime_for("alpha-local").embedder)

    def test_rank_with_an_unavailable_profile_answers_400_profile_unavailable_without_ranking(self):
        status, body, _ = self.request("POST", "/v1/rank", {"entries": ENTRIES, "profile": "beta-hosted"})
        self.assertEqual(status, 400)
        self.assertEqual(body["error"], "profile_unavailable")
        self.assertEqual(body["code"], "PROFILE_UNAVAILABLE")
        self.assertEqual(body["profile"], "beta-hosted")
        self.assertEqual(body["reason_code"], self.unavailable_reason)
        self.assertNotIn("reason", body, "server text never leaves the server: codes only")
        self.assertEqual(self.rank_calls, [])

    def test_rank_with_an_unknown_profile_answers_400_profile_unavailable(self):
        status, body, _ = self.request("POST", "/v1/rank", {"entries": ENTRIES, "profile": "nope"})
        self.assertEqual((status, body["code"], body["profile"]), (400, "PROFILE_UNAVAILABLE", "nope"))
        self.assertEqual(self.rank_calls, [])

    def test_rank_with_a_malformed_profile_field_is_rejected(self):
        for bad in ("", "   ", 42, ["alpha-local"]):
            status, body, _ = self.request("POST", "/v1/rank", {"entries": ENTRIES, "profile": bad})
            self.assertEqual((status, body["error"]), (400, "invalid_profile"), repr(bad))
        self.assertEqual(self.rank_calls, [])

    def test_rank_with_an_available_profile_uses_that_profiles_runtime_and_thresholds(self):
        self.service._availability_probe = lambda profile: (True, None)
        self.service.availability(refresh=True)
        status, body, _ = self.request("POST", "/v1/rank", {"entries": ENTRIES, "profile": "beta-hosted"})
        self.assertEqual(status, 200)
        self.assertEqual(body["profile"], "beta-hosted")
        self.assertEqual(body["thresholds"]["min_score"], 2.5)
        self.assertIs(self.rank_kwargs[-1]["reranker"], self.service.runtime_for("beta-hosted").reranker)
        # The runtimes (and with them the LRU caches) are per profile.
        self.assertIsNot(
            self.service.runtime_for("alpha-local"), self.service.runtime_for("beta-hosted")
        )

    def test_profiles_endpoint_requires_authentication(self):
        status, body, _ = self.request("GET", "/v1/profiles", key=None)
        self.assertEqual((status, body["error"]), (401, "unauthenticated"))
        status, body, _ = self.request("GET", "/v1/profiles", key="wrong")
        self.assertEqual((status, body["error"]), (401, "unauthenticated"))

    def test_profiles_endpoint_lists_active_profiles_with_availability_and_no_secrets(self):
        status, body, _ = self.request("GET", "/v1/profiles")
        self.assertEqual(status, 200)
        self.assertEqual(body["default"], "alpha-local")
        self.assertEqual([profile["id"] for profile in body["profiles"]], ["alpha-local", "beta-hosted"])
        alpha, beta = body["profiles"]
        self.assertEqual((alpha["label"], alpha["locality"], alpha["available"]), ("Alpha local", "local", True))
        self.assertNotIn("reason", alpha)
        self.assertEqual(alpha["thresholds"], THRESHOLDS)
        self.assertEqual(alpha["calibration"]["status"], "calibrated")
        self.assertEqual((beta["locality"], beta["available"], beta["reason_code"]), ("hosted", False, self.unavailable_reason))
        self.assertNotIn("reason", beta)
        self.assertEqual(beta["calibration"]["status"], "provisional")
        # No gateway alias, base URL or key material ever leaves the server.
        self.assertNotIn("STORY_RANKER", json.dumps(body))
        self.assertNotIn("alias", json.dumps(body).lower().replace("model_alias_env", ""))

    def test_profiles_endpoint_reports_a_homebrain_profile_with_availability_and_no_internals(self):
        # A homebrain-style profile (local embedding + gateway chat model under its own key env)
        # is declared like any other: id, label, locality, availability, calibration, thresholds —
        # never the alias, the env names or key material.
        registry = ProfileRegistry(
            parse_profiles(PROFILES_DOC), ["alpha-local", "gamma-homebrain"], "alpha-local"
        )
        service = ProfileService(
            registry,
            {},
            runtime_factory=lambda profile, environ, cache_namespace: ProfileRuntime(
                profile, object(), object()
            ),
            availability_probe=lambda profile: (
                (False, "LITELLM_KEY_MISSING") if profile.id == "gamma-homebrain" else (True, None)
            ),
        )
        handler = make_handler(auth=self.auth, settings=self.settings, service=service, gate=self.gate)
        server = ThreadingHTTPServer(("127.0.0.1", 0), handler)
        server.daemon_threads = True
        threading.Thread(target=server.serve_forever, daemon=True).start()
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)
        previous_base = self.base
        self.base = f"http://127.0.0.1:{server.server_address[1]}"
        try:
            status, body, _ = self.request("GET", "/v1/profiles")
        finally:
            self.base = previous_base
        self.assertEqual(status, 200)
        self.assertEqual([profile["id"] for profile in body["profiles"]], ["alpha-local", "gamma-homebrain"])
        gamma = body["profiles"][1]
        self.assertEqual(gamma["label"], "Local (HomeBrain)")
        self.assertEqual(gamma["locality"], "local")
        self.assertEqual(gamma["available"], False)
        self.assertEqual(gamma["reason_code"], "LITELLM_KEY_MISSING")
        self.assertEqual(gamma["calibration"]["status"], "provisional")
        self.assertEqual(gamma["thresholds"], THRESHOLDS)
        # No backend internals leave the server: no alias, no env names, no key material.
        self.assertNotIn("homebrain-qwen-m4", json.dumps(body))
        self.assertNotIn("STORY_RANKER", json.dumps(body))
        self.assertNotIn("model_alias", json.dumps(body))

    def test_post_on_profiles_is_not_found(self):
        self.assertEqual(self.request("POST", "/v1/profiles", {"entries": ENTRIES})[0], 404)

    def test_request_shape_limits_are_checked_before_authentication(self):
        status, body, _ = self.request("POST", "/v1/rank", raw=b"{}", headers={"Content-Type": "text/plain"})
        self.assertEqual((status, body["error"]), (415, "json_required"))
        status, body, _ = self.request("POST", "/v1/rank", raw=b"x" * (ranker_server.MAX_REQUEST_BYTES + 1))
        self.assertEqual((status, body["error"]), (413, "invalid_body_size"))
        status, body, _ = self.request("POST", "/v1/rank", raw=b"")
        self.assertEqual((status, body["error"]), (413, "invalid_body_size"))
        self.assertEqual(self.auth.calls, 0)

    def test_invalid_payloads_are_rejected_without_ranking(self):
        status, body, _ = self.request("POST", "/v1/rank", raw=b"{not json")
        self.assertEqual((status, body["error"]), (400, "invalid_json"))
        status, body, _ = self.request("POST", "/v1/rank", raw=b'{"entries":[],"entries":[]}')
        self.assertEqual((status, body["error"]), (400, "invalid_json"))
        status, body, _ = self.request(
            "POST",
            "/v1/rank",
            raw=b'{"entries":[{"id":1,"id":2}]}',
        )
        self.assertEqual((status, body["error"]), (400, "invalid_json"))
        status, body, _ = self.request("POST", "/v1/rank", {"entries": "nope"})
        self.assertEqual((status, body["error"]), (400, "invalid_entries"))
        status, body, _ = self.request("POST", "/v1/rank", {"entries": [ENTRIES[0]] * (ranker_server.MAX_ENTRIES + 1)})
        self.assertEqual((status, body["error"]), (400, "invalid_entries"))
        self.assertEqual(self.rank_calls, [])

    def test_unknown_routes_are_not_found(self):
        self.assertEqual(self.request("GET", "/v1/rank")[0], 404)
        self.assertEqual(self.request("POST", "/healthz", {})[0], 404)
        self.assertEqual(self.request("POST", "/v1/other", {})[0], 404)

    def test_busy_ranker_answers_429_with_retry_after_instead_of_holding_the_connection(self):
        self.release_rank.clear()
        results: dict[str, tuple] = {}

        def call(name, key):
            results[name] = self.request("POST", "/v1/rank", {"entries": ENTRIES}, key=key)

        first = threading.Thread(target=call, args=("first", "key-user-1"))
        first.start()
        deadline = time.monotonic() + 3
        while not self.rank_calls and time.monotonic() < deadline:
            time.sleep(0.01)
        self.assertEqual(self.rank_calls, [2])

        # A second account waits in the room, but gives up after the bounded wait.
        started = time.monotonic()
        status, body, headers = self.request("POST", "/v1/rank", {"entries": ENTRIES}, key="key-user-2")
        self.assertEqual((status, body["error"], headers["retry-after"]), (429, "ranker_busy", "7"))
        self.assertLess(time.monotonic() - started, 3)

        # The account that already holds the slot cannot queue a second request at all.
        started = time.monotonic()
        status, body, _ = self.request("POST", "/v1/rank", {"entries": ENTRIES}, key="key-user-1")
        self.assertEqual((status, body["error"]), (429, "ranker_busy"))
        self.assertLess(time.monotonic() - started, 0.25)

        self.release_rank.set()
        first.join(5)
        self.assertEqual(results["first"][0], 200)
        self.assertEqual(self.request("POST", "/v1/rank", {"entries": ENTRIES}, key="key-user-2")[0], 200)

    def test_healthz_builds_provenance_once(self):
        self.assertEqual(self.request("GET", "/healthz")[0], 200)
        self.assertEqual(self.request("GET", "/healthz")[0], 200)
        status, body, _ = self.request("GET", "/healthz")
        self.assertEqual(status, 200)
        self.assertEqual(body["status"], "ok")
        self.assertEqual(self.contract_builds, 1)

    def test_provenance_is_refreshed_only_until_both_models_are_verified(self):
        self.contract.get()  # startup warm-up
        self.assertEqual(self.contract_builds, 1)
        self.assertEqual(self.request("POST", "/v1/rank", {"entries": ENTRIES})[0], 200)
        # Rebuilt once after the lazy model verification, then stable.
        self.assertEqual(self.contract_builds, 2)
        for _ in range(3):
            self.assertEqual(self.request("POST", "/v1/rank", {"entries": ENTRIES})[0], 200)
        self.assertEqual(self.contract_builds, 2)


class FlakyOllamaHandler(BaseHTTPRequestHandler):
    """A fake Ollama whose /api/embed can drop the connection or hang past the client's timeout."""

    mode = "ok"

    def _json(self, payload: dict) -> None:
        body = json.dumps(payload).encode("utf-8")
        self.send_response(200)
        self.send_header("content-type", "application/json")
        self.send_header("content-length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self) -> None:  # noqa: N802
        if self.path == "/api/tags":
            self._json({"models": [{"name": QWEN_EMBEDDING_MODEL, "digest": QWEN_EMBEDDING_DIGEST}]})
            return
        self.send_response(404)
        self.end_headers()

    def do_POST(self) -> None:  # noqa: N802
        if self.path != "/api/embed":
            self.send_response(404)
            self.end_headers()
            return
        if self.mode == "hang":
            time.sleep(5)  # past the embedder's timeout: socket.timeout on the client
            return
        if self.mode == "drop":
            # Answer nothing and close: the client's urlopen raises RemoteDisconnected (an
            # OSError/http.client error, the URLError family).
            self.close_connection = True
            return
        length = int(self.headers.get("content-length", "0"))
        payload = json.loads(self.rfile.read(length) or b"{}")
        count = len(payload.get("input", []))
        self._json({"embeddings": [[0.5] * 1024 for _ in range(count)]})

    def log_message(self, _format: str, *_args: object) -> None:
        pass


class CountingEmbedder:
    """Wraps a real embedder and counts embed() calls, so a test can prove no second call runs."""

    def __init__(self, inner) -> None:
        self.inner = inner
        self.calls = 0

    def embed(self, titles):
        self.calls += 1
        return self.inner.embed(titles)


class StubReranker:
    def score(self, pairs):
        return [4.0 for _ in pairs]


FLAKY_PROFILES_DOC = {
    "profiles": [
        {
            "id": "ollama-flaky",
            "label": "Flaky ollama",
            "locality": "local",
            "embedding": {"backend": "ollama", "model": QWEN_EMBEDDING_MODEL, "digest": QWEN_EMBEDDING_DIGEST},
            "reranker": {"backend": "qwen", "model": "Qwen/Qwen3-Reranker-0.6B", "revision": "def"},
            "thresholds": dict(THRESHOLDS),
            "calibration": {"status": "calibrated", "dataset": "test", "date": "2026-12-18",
                            "precision_at_10": 0.9, "precision_at_20": 0.6},
        },
    ]
}


class TransportFailureTests(unittest.TestCase):
    """P1 regression: a transport failure of a profile's backend (URLError, a dropped connection, a
    timeout) must surface as RuntimeError in the adapters, so /v1/rank answers 400 PROFILE_UNAVAILABLE
    with reason_code INFERENCE_FAILED — the answer the client falls back from exactly once — and the
    profile is marked unavailable. Before the fix these escaped as a 500 ranking_failed."""

    def setUp(self) -> None:
        self.auth = FakeAuth()
        patch = mock.patch.object(
            ranker_server,
            "_model_contract",
            lambda **_: {"candidate_k": 250, "runtime_provenance": {}},
        )
        patch.start()
        self.addCleanup(patch.stop)
        self.registry = ProfileRegistry(parse_profiles(FLAKY_PROFILES_DOC), ["ollama-flaky"], "ollama-flaky")
        self.ollama = ThreadingHTTPServer(("127.0.0.1", 0), FlakyOllamaHandler)
        self.ollama.daemon_threads = True
        threading.Thread(target=self.ollama.serve_forever, daemon=True).start()
        self.addCleanup(self.ollama.server_close)
        self.addCleanup(self.ollama.shutdown)
        self.ollama_url = f"http://127.0.0.1:{self.ollama.server_address[1]}"

    def start(self, base_url: str):
        embedder = CountingEmbedder(OllamaEmbedder(base_url=base_url, timeout_seconds=0.4))
        service = ProfileService(
            self.registry,
            {},
            runtime_factory=lambda profile, environ, cache_namespace: ProfileRuntime(
                profile, embedder, StubReranker()
            ),
            availability_probe=lambda profile: (True, None),
        )
        settings = ServerSettings(trusted_proxy_ips=frozenset({"127.0.0.1"}))
        handler = make_handler(
            auth=self.auth, settings=settings, service=service, gate=InferenceGate(max_waiting=2, wait_seconds=1)
        )
        server = ThreadingHTTPServer(("127.0.0.1", 0), handler)
        server.daemon_threads = True
        threading.Thread(target=server.serve_forever, daemon=True).start()
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)
        return f"http://127.0.0.1:{server.server_address[1]}", service, embedder

    def request(self, base, body):
        request = urllib.request.Request(
            base + "/v1/rank",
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
            with urllib.request.urlopen(request, timeout=15) as response:
                return response.status, json.loads(response.read() or b"null")
        except urllib.error.HTTPError as error:
            with error:
                return error.code, json.loads(error.read() or b"null")

    def test_a_healthy_backend_ranks(self):
        FlakyOllamaHandler.mode = "ok"
        base, service, embedder = self.start(self.ollama_url)
        status, body = self.request(base, {"entries": ENTRIES})
        self.assertEqual(status, 200)
        self.assertEqual(body["profile"], "ollama-flaky")
        self.assertEqual(body["candidates"][0]["rank"], 1)
        self.assertEqual(embedder.calls, 1)

    def test_transport_failures_answer_400_profile_unavailable_with_inference_failed(self):
        # A closed port: urlopen raises URLError. "drop": RemoteDisconnected. "hang": socket.timeout.
        probe = socket.socket()
        probe.bind(("127.0.0.1", 0))
        refused_url = f"http://127.0.0.1:{probe.getsockname()[1]}"
        probe.close()
        for mode, url in (("refused", refused_url), ("drop", self.ollama_url), ("hang", self.ollama_url)):
            with self.subTest(mode=mode):
                FlakyOllamaHandler.mode = mode if mode != "refused" else "ok"
                base, service, embedder = self.start(url)
                status, body = self.request(base, {"entries": ENTRIES})
                self.assertEqual(status, 400, body)
                self.assertEqual(body["error"], "profile_unavailable")
                self.assertEqual(body["code"], "PROFILE_UNAVAILABLE")
                self.assertEqual(body["profile"], "ollama-flaky")
                self.assertEqual(body["reason_code"], "INFERENCE_FAILED")
                self.assertEqual(embedder.calls, 1)
                # The profile now reports unavailable (until the periodic refresh probes it again)...
                self.assertEqual(service.availability()["ollama-flaky"], (False, "INFERENCE_FAILED"))
                # ...so the next rank is refused before any backend call: the client sees the same
                # 400 and falls back exactly once.
                status, body = self.request(base, {"entries": ENTRIES, "profile": "ollama-flaky"})
                self.assertEqual((status, body["code"], body["reason_code"]), (400, "PROFILE_UNAVAILABLE", "INFERENCE_FAILED"))
                self.assertEqual(embedder.calls, 1, "no second ranking runs after the transport failure")
                # GET /v1/profiles reports it too.
                request = urllib.request.Request(
                    base + "/v1/profiles",
                    method="GET",
                    headers={
                        "Origin": ORIGIN,
                        "X-Forwarded-Proto": "https",
                        "X-NewsFlux-Miniflux-Server": BASE,
                        "X-Miniflux-API-Key": "key-user-1",
                    },
                )
                with urllib.request.urlopen(request, timeout=10) as response:
                    document = json.loads(response.read())
                entry = document["profiles"][0]
                self.assertEqual((entry["id"], entry["available"], entry["reason_code"]), ("ollama-flaky", False, "INFERENCE_FAILED"))
        FlakyOllamaHandler.mode = "ok"


class LegacyDeploymentTests(unittest.TestCase):
    """A deployment that sets no STORY_RANKER_PROFILES: the server synthesizes one `server-default`
    profile from the legacy env, and /v1/rank without `profile` keeps the pre-profile behavior."""

    COMBOS = [
        ("ollama+qwen", {}),
        ("litellm+qwen", {
            "STORY_RANKER_EMBEDDING_BACKEND": "litellm",
            "STORY_RANKER_RERANKER_BACKEND": "qwen",
            "STORY_RANKER_LITELLM_BASE_URL": "https://llm.example.test",
            "STORY_RANKER_EMBEDDING_MODEL_ALIAS": "story-embed",
            "STORY_RANKER_LITELLM_API_KEY_FILE": "/run/secrets/story-ranker-litellm-key",
        }),
        ("litellm+litellm", {
            "STORY_RANKER_EMBEDDING_BACKEND": "litellm",
            "STORY_RANKER_RERANKER_BACKEND": "litellm",
            "STORY_RANKER_LITELLM_BASE_URL": "https://llm.example.test",
            "STORY_RANKER_EMBEDDING_MODEL_ALIAS": "story-embed",
            "STORY_RANKER_RERANKER_MODEL_ALIAS": "story-rerank",
            "STORY_RANKER_LITELLM_API_KEY_FILE": "/run/secrets/story-ranker-litellm-key",
        }),
    ]

    def setUp(self) -> None:
        self.auth = FakeAuth()
        self.rank_calls: list[int] = []

        def fake_rank(entries, **kwargs):
            self.rank_calls.append(len(entries))
            return [{"entry_a_id": 1, "entry_b_id": 2, "rank": 1, "qwen_score": 0.9, "reranker_score": 4.0}]

        for patch in (
            mock.patch.object(ranker_server, "_model_contract", lambda **_: {"candidate_k": 250, "runtime_provenance": {}}),
            mock.patch.object(ranker_server, "rank_story_candidates", fake_rank),
        ):
            patch.start()
            self.addCleanup(patch.stop)

    def start_server(self, env):
        registry = ProfileRegistry.from_env(env)
        service = ProfileService(
            registry,
            env,
            runtime_factory=lambda profile, environ, cache_namespace: ProfileRuntime(profile, object(), object()),
            availability_probe=lambda profile: (True, None),
        )
        settings = ServerSettings(trusted_proxy_ips=frozenset({"127.0.0.1"}))
        handler = make_handler(auth=self.auth, settings=settings, service=service, gate=InferenceGate(max_waiting=2, wait_seconds=1))
        server = ThreadingHTTPServer(("127.0.0.1", 0), handler)
        server.daemon_threads = True
        threading.Thread(target=server.serve_forever, daemon=True).start()
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)
        return f"http://127.0.0.1:{server.server_address[1]}", service, registry

    def request(self, base, method, path, body=None):
        data = None if body is None else json.dumps(body).encode()
        request = urllib.request.Request(base + path, data=data, method=method, headers={
            "Origin": ORIGIN,
            "X-Forwarded-Proto": "https",
            "X-NewsFlux-Miniflux-Server": BASE,
            "Content-Type": "application/json",
            "X-Miniflux-API-Key": "key-user-1",
        })
        try:
            with urllib.request.urlopen(request, timeout=10) as response:
                return response.status, json.loads(response.read() or b"null")
        except urllib.error.HTTPError as error:
            with error:
                return error.code, json.loads(error.read() or b"null")

    def test_each_legacy_combo_ranks_without_profile_exactly_as_before(self):
        from services.story_ranker.profiles import LEGACY_THRESHOLDS, SERVER_DEFAULT_PROFILE_ID

        for name, env in self.COMBOS:
            with self.subTest(combo=name):
                self.rank_calls.clear()
                base, service, registry = self.start_server(env)
                # One synthesized profile from the env; the profiles.json ids are inert.
                self.assertEqual([profile.id for profile in registry.active], [SERVER_DEFAULT_PROFILE_ID])
                self.assertEqual(registry.default_id, SERVER_DEFAULT_PROFILE_ID)
                status, body = self.request(base, "GET", "/v1/profiles")
                self.assertEqual(status, 200)
                self.assertEqual(body["default"], SERVER_DEFAULT_PROFILE_ID)
                self.assertEqual([entry["id"] for entry in body["profiles"]], [SERVER_DEFAULT_PROFILE_ID])
                self.assertEqual(body["profiles"][0]["label"], "Server default")
                self.assertEqual(body["profiles"][0]["calibration"]["status"], "provisional")
                # /v1/rank without `profile` answers like the pre-profile server did.
                status, body = self.request(base, "POST", "/v1/rank", {"entries": ENTRIES})
                self.assertEqual(status, 200)
                self.assertEqual(body["profile"], SERVER_DEFAULT_PROFILE_ID)
                self.assertEqual(body["thresholds"], dict(LEGACY_THRESHOLDS))
                self.assertEqual(body["candidates"][0]["rank"], 1)
                # Naming the synthesized profile explicitly works too.
                status, body = self.request(base, "POST", "/v1/rank", {"entries": ENTRIES, "profile": SERVER_DEFAULT_PROFILE_ID})
                self.assertEqual((status, body["profile"]), (200, SERVER_DEFAULT_PROFILE_ID))
                # A profiles.json id is unknown in this mode: PROFILE_UNAVAILABLE, no ranking.
                self.assertEqual(self.rank_calls, [2, 2])
                status, body = self.request(base, "POST", "/v1/rank", {"entries": ENTRIES, "profile": "qwen-local"})
                self.assertEqual((status, body["code"], body["reason_code"]), (400, "PROFILE_UNAVAILABLE", "UNKNOWN_PROFILE"))
                self.assertEqual(self.rank_calls, [2, 2])


class ServerSettingsTests(unittest.TestCase):
    def test_trusted_proxy_ips_are_required_and_validated(self):
        with self.assertRaises(ValueError):
            ServerSettings.from_env({})
        with self.assertRaises(ValueError):
            ServerSettings.from_env({"STORY_RANKER_TRUSTED_PROXY_IPS": "not-an-ip"})
        settings = ServerSettings.from_env({"STORY_RANKER_TRUSTED_PROXY_IPS": "172.20.0.2, 172.20.0.2"})
        self.assertEqual(settings.trusted_proxy_ips, frozenset({"172.20.0.2"}))
        self.assertEqual((settings.port, settings.max_waiting), (8787, 2))


class InferenceGateTests(unittest.TestCase):
    def test_waiters_are_served_in_order_and_one_account_holds_one_place(self):
        gate = InferenceGate(max_waiting=2, wait_seconds=2)
        order: list[str] = []
        self.assertTrue(gate.acquire("a"))
        self.assertFalse(gate.acquire("a"))

        def waiter(name):
            if gate.acquire(name):
                order.append(name)
                gate.release(name)

        threads = []
        for name in ("b", "c"):
            thread = threading.Thread(target=waiter, args=(name,))
            thread.start()
            threads.append(thread)
            time.sleep(0.1)
        self.assertFalse(gate.acquire("d"), "the waiting room is full")
        gate.release("a")
        for thread in threads:
            thread.join(3)
        self.assertEqual(order, ["b", "c"])
        self.assertTrue(gate.acquire("a"), "a released account may queue again")

    def test_more_places_for_one_account(self):
        gate = InferenceGate(max_waiting=5, wait_seconds=5, per_account=2)
        self.assertTrue(gate.acquire("a"))
        answers: list[bool] = []
        second = threading.Thread(target=lambda: answers.append(gate.acquire("a")))
        second.start()
        deadline = time.monotonic() + 5
        while not gate.wanted() and time.monotonic() < deadline:
            time.sleep(0.005)
        self.assertFalse(gate.acquire("a"), "two places are taken")
        gate.release("a")
        second.join(5)
        self.assertEqual(answers, [True])
        gate.release("a")
        for _ in range(3):
            self.assertTrue(gate.acquire("a"), "every place was given back")
            gate.release("a")


if __name__ == "__main__":
    unittest.main()
