"""LiteLLM (OpenAI-compatible) embedding backend and the deploy preflight's backend decision. No network is used."""

from __future__ import annotations

import http.client
import io
import json
import socket
import threading
import time
import os
import subprocess
import sys
import tempfile
import unittest
import urllib.error
from contextlib import redirect_stdout
from pathlib import Path
from unittest import mock

from services.story_ranker import gateway
from services.story_ranker.adapters import (
    QWEN_EMBEDDING_DIGEST,
    LiteLLMEmbedder,
    OllamaEmbedder,
    TitleVectorCache,
    build_embedder,
)
from services.story_ranker.gateway import GatewayClient, GatewayError, decide_backend, probe_litellm
from services.story_ranker.server import ModelContract, _model_contract

KEY = "sk-fixture-not-a-secret"
BASE = "https://gateway.example.test"
GATEWAY_FILE = Path(gateway.__file__)


class FakeResponse:
    def __init__(self, status: int, document: object) -> None:
        self.status = status
        self._body = json.dumps(document).encode()

    def read(self, _limit: int) -> bytes:
        return self._body


class FakeGateway:
    """Answers /v1/models and /v1/embeddings; records every connection and request."""

    def __init__(self, *, models=("story-embed",), dimension=1024, status=200, unreachable=False) -> None:
        self.models = list(models)
        self.dimension = dimension
        self.status = status
        self.unreachable = unreachable
        self.connections: list[tuple[str, int, str | None]] = []
        self.requests: list[tuple[str, str, dict, object]] = []

    def __call__(self, host, port, peer, timeout):
        self.connections.append((host, port, peer))
        fake = self

        class Connection:
            def request(self, method, path, body=None, headers=None):
                if fake.unreachable:
                    raise OSError("connection refused")
                fake.requests.append((method, path, dict(headers or {}), None if body is None else json.loads(body)))
                self._last = (method, path, None if body is None else json.loads(body))

            def getresponse(self):
                method, path, body = self._last
                if fake.status != 200:
                    return FakeResponse(fake.status, {"error": "nope"})
                if path.endswith("/v1/models"):
                    return FakeResponse(200, {"data": [{"id": name} for name in fake.models]})
                texts = body["input"]
                return FakeResponse(200, {"data": [
                    {"index": index, "embedding": [0.5] * fake.dimension} for index in reversed(range(len(texts)))
                ]})

            def close(self):
                pass

        return Connection()


def private_key_file(directory: str, content: str = KEY + "\n", mode: int = 0o600) -> str:
    path = Path(directory) / "litellm.key"
    path.write_text(content)
    path.chmod(mode)
    return str(path)


class GatewayClientTests(unittest.TestCase):
    def test_bearer_key_host_and_private_peer(self):
        fake = FakeGateway()
        client = GatewayClient(f"{BASE}/proxy/", KEY, private_peer="npm", connection_factory=fake)
        self.assertEqual(client.list_models(), ["story-embed"])
        vectors = client.embed("story-embed", ["a", "b"])
        self.assertEqual([len(vector) for vector in vectors], [1024, 1024])
        self.assertEqual(fake.connections[0], ("gateway.example.test", 443, "npm"))
        method, path, headers, _ = fake.requests[0]
        self.assertEqual((method, path), ("GET", "/proxy/v1/models"))
        self.assertEqual(headers["Authorization"], f"Bearer {KEY}")
        self.assertEqual(headers["Host"], "gateway.example.test")
        method, path, _, body = fake.requests[1]
        self.assertEqual((method, path), ("POST", "/proxy/v1/embeddings"))
        self.assertEqual(body, {"model": "story-embed", "input": ["a", "b"], "encoding_format": "float"})

    def test_direct_docker_container_over_http(self):
        fake = FakeGateway()
        client = GatewayClient("http://litellm:4000", KEY, connection_factory=fake)
        self.assertEqual(client.list_models(), ["story-embed"])
        self.assertEqual(fake.connections[0], ("litellm", 4000, None))
        method, path, headers, _ = fake.requests[0]
        self.assertEqual((method, path, headers["Host"]), ("GET", "/v1/models", "litellm:4000"))
        self.assertIsInstance(gateway._docker_http_connection("litellm", 4000, None, 5), gateway.http.client.HTTPConnection)
        self.assertNotIsInstance(gateway._docker_http_connection("litellm", 4000, None, 5), gateway.http.client.HTTPSConnection)

    def test_plain_http_only_for_a_named_container_with_a_port_and_no_peer(self):
        for url in ("http://litellm", "http://litellm.example.test:4000", "http://10.0.0.5:4000",
                    "http://user@litellm:4000", "ftp://litellm:4000"):
            with self.subTest(url):
                self.assertFalse(gateway.valid_base_url(url))
        self.assertTrue(gateway.valid_base_url("http://litellm:4000"))
        with self.assertRaises(GatewayError):
            GatewayClient("http://litellm:4000", KEY, private_peer="npm")

    def test_refuses_plain_http_and_bad_peers(self):
        for url in ("http://gateway.example.test", "https://user:pw@gateway.example.test", "gateway"):
            with self.assertRaises(GatewayError):
                GatewayClient(url, KEY)
        with self.assertRaises(GatewayError):
            GatewayClient(BASE, KEY, private_peer="npm;rm")

    def test_errors_never_carry_the_key(self):
        for fake, code in ((FakeGateway(status=401), "GATEWAY_KEY_REJECTED"), (FakeGateway(status=500), "GATEWAY_STATUS"),
                           (FakeGateway(unreachable=True), "GATEWAY_UNREACHABLE")):
            with self.subTest(code), self.assertRaises(GatewayError) as caught:
                GatewayClient(BASE, KEY, connection_factory=fake).list_models()
            self.assertEqual(caught.exception.code, code)
            self.assertNotIn(KEY, str(caught.exception))


class KeyFileTests(unittest.TestCase):
    def test_reads_only_a_private_regular_file(self):
        with tempfile.TemporaryDirectory() as tmp:
            self.assertEqual(gateway.read_private_key_file(private_key_file(tmp)), KEY)
            self.assertIsNone(gateway.read_private_key_file(private_key_file(tmp, mode=0o644)))
            self.assertIsNone(gateway.read_private_key_file(private_key_file(tmp, content="two words\n")))
            self.assertIsNone(gateway.read_private_key_file(private_key_file(tmp, content="")))
            link = Path(tmp) / "link"
            link.symlink_to(private_key_file(tmp))
            self.assertIsNone(gateway.read_private_key_file(str(link)))
            self.assertIsNone(gateway.read_private_key_file("relative/key"))
            self.assertIsNone(gateway.read_private_key_file(None))


class OllamaTransportTests(unittest.TestCase):
    """The Ollama adapter's urlopen failures (URLError, timeouts, dropped connections, bad replies)
    are normalized into RuntimeError, the type the server maps to 400 PROFILE_UNAVAILABLE."""

    def test_transport_failures_are_normalized_to_runtime_errors(self):
        embedder = OllamaEmbedder(base_url="http://127.0.0.1:11434", timeout_seconds=0.2)
        for error in (
            urllib.error.URLError("connection refused"),
            socket.timeout("timed out"),
            ConnectionResetError("reset by peer"),
            http.client.RemoteDisconnected("Remote end closed connection without response"),
            http.client.IncompleteRead(b""),
        ):
            with self.subTest(error=type(error).__name__), mock.patch("urllib.request.urlopen", side_effect=error):
                with self.assertRaisesRegex(RuntimeError, "OLLAMA_UNREACHABLE"):
                    embedder.embed(["a headline"])

    def test_an_error_status_and_an_invalid_reply_are_runtime_errors_too(self):
        embedder = OllamaEmbedder(base_url="http://127.0.0.1:11434", timeout_seconds=0.2)
        http_error = urllib.error.HTTPError("http://127.0.0.1:11434/api/tags", 500, "Server Error", {}, None)
        with mock.patch("urllib.request.urlopen", side_effect=http_error):
            with self.assertRaisesRegex(RuntimeError, "OLLAMA_HTTP_500"):
                embedder.embed(["a headline"])

        class GarbageReply:
            def __enter__(self):
                return self

            def __exit__(self, *_args):
                return False

            def read(self, *_args):
                return b"<html>not json</html>"

        with mock.patch("urllib.request.urlopen", return_value=GarbageReply()):
            with self.assertRaisesRegex(RuntimeError, "OLLAMA_RESPONSE_INVALID"):
                embedder.embed(["a headline"])


class LiteLLMEmbedderTests(unittest.TestCase):
    def embedder(self, fake, **kwargs):
        with tempfile.TemporaryDirectory() as tmp:
            key_file = private_key_file(tmp)
            embedder = LiteLLMEmbedder(base_url=BASE, model_alias="story-embed", api_key_file=key_file, **kwargs)
            embedder._client = GatewayClient(BASE, KEY, connection_factory=fake)
            return embedder

    def test_provenance_is_alias_and_verified_dimension(self):
        fake = FakeGateway()
        embedder = self.embedder(fake)
        self.assertFalse(embedder.verification_receipt()["embedding_verified"])
        vectors = embedder.embed(["one", "two", "three"])
        self.assertEqual(len(vectors), 3)
        receipt = embedder.verification_receipt()
        self.assertEqual(receipt["embedding_backend"], "litellm")
        self.assertEqual(receipt["embedding_model"], "story-embed")
        self.assertIsNone(receipt["embedding_digest"])
        self.assertFalse(receipt["embedding_digest_verified"])
        self.assertEqual(receipt["embedding_dimension"], 1024)
        self.assertTrue(receipt["embedding_verified"])

    def test_sends_titles_in_batches_within_the_gateway_limit(self):
        fake = FakeGateway()
        embedder = self.embedder(fake)
        titles = [f"title {index}" for index in range(200)]
        vectors = embedder.embed(titles)
        self.assertEqual(len(vectors), 200)
        sizes = [len(body["input"]) for method, path, _, body in fake.requests if path.endswith("/v1/embeddings")]
        self.assertEqual(sizes, [1, 32, 32, 32, 32, 32, 32, 8])  # model check, then the titles in order
        sent = [text for method, path, _, body in fake.requests[2:] for text in body["input"]]
        self.assertEqual(sent, titles)

    def test_batch_size_is_bounded_by_the_gateway_limit(self):
        for size in (0, 65):
            with self.subTest(size), self.assertRaises(ValueError):
                self.embedder(FakeGateway(), batch_size=size)
        fake = FakeGateway()
        self.embedder(fake, batch_size=64).embed([str(index) for index in range(100)])
        self.assertEqual([len(body["input"]) for _, path, _, body in fake.requests[2:]], [64, 36])

    def test_refuses_another_dimension_or_an_unlisted_alias(self):
        with self.assertRaisesRegex(RuntimeError, "1024"):
            self.embedder(FakeGateway(dimension=768)).verify_model()
        with self.assertRaisesRegex(RuntimeError, "alias"):
            self.embedder(FakeGateway(models=("other",))).verify_model()
        with self.assertRaisesRegex(RuntimeError, "GATEWAY_KEY_REJECTED"):
            self.embedder(FakeGateway(status=403)).verify_model()

    def test_repeated_titles_come_from_the_cache_and_cost_nothing(self):
        fake = FakeGateway()
        embedder = self.embedder(fake)
        first = embedder.embed(["one", "two"])
        sent_before = sum(len(body["input"]) for _, path, _, body in fake.requests if path.endswith("/v1/embeddings"))
        second = embedder.embed(["two", "three", "one"])
        sent = [body["input"] for _, path, _, body in fake.requests if path.endswith("/v1/embeddings")]
        self.assertEqual(sum(len(batch) for batch in sent) - sent_before, 1)
        self.assertEqual(sent[-1], ["three"])
        self.assertEqual(second[0], first[1])
        self.assertEqual(second[2], first[0])
        self.assertEqual(len(second[1]), 1024)

    def test_two_requests_at_once_compute_a_title_once(self):
        # The ranking and the title comparisons of one Home load arrive together, with the same titles.
        cache, computed = TitleVectorCache(10), []

        def compute(titles):
            computed.extend(titles)
            time.sleep(0.05)
            return [[1.0] for _ in titles]

        answers = []
        threads = [
            threading.Thread(target=lambda titles=titles: answers.append(cache.embed(titles, titles, compute)))
            for titles in (["one", "two"], ["two", "one"], ["one", "two"])
        ]
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join(5)
        self.assertEqual(answers, [[[1.0], [1.0]]] * 3)
        self.assertEqual(sorted(computed), ["one", "two"])
        with self.assertRaises(RuntimeError):
            cache.embed(["three"], ["three"], mock.Mock(side_effect=RuntimeError("down")))
        self.assertEqual(cache.embed(["three"], ["three"], compute), [[1.0]], "a failure does not block the next")

    def test_the_title_cache_is_bounded(self):
        embedder = self.embedder(FakeGateway(), cache_titles=3)
        embedder.embed([str(index) for index in range(5)])
        self.assertEqual(len(embedder._cache.vectors), 3)

    def test_the_cache_namespace_is_part_of_every_key_so_profiles_never_share_vectors(self):
        fake_a, fake_b = FakeGateway(), FakeGateway()
        alpha = self.embedder(fake_a, cache_namespace="alpha-local")
        beta = self.embedder(fake_b, cache_namespace="beta-hosted")
        alpha.embed(["same title"])
        beta.embed(["same title"])
        self.assertEqual(len(alpha._cache.vectors), 1)
        self.assertEqual(len(beta._cache.vectors), 1)
        self.assertNotEqual(next(iter(alpha._cache.vectors)), next(iter(beta._cache.vectors)))
        self.assertIn("alpha-local", next(iter(alpha._cache.vectors)))
        # The same title under two profiles is sent to the gateway twice (once per profile).
        sent = lambda fake: sum(len(body["input"]) for _, path, _, body in fake.requests if path.endswith("/v1/embeddings"))
        self.assertEqual(sent(fake_a) - 1, 1)  # minus the model check
        self.assertEqual(sent(fake_b) - 1, 1)
        # Without a namespace the key is the plain title (legacy behavior).
        plain = self.embedder(FakeGateway())
        plain.embed(["same title"])
        self.assertEqual(next(iter(plain._cache.vectors)), "same title")

    def test_transport_errors_escaping_the_client_become_runtime_errors_and_cool_down(self):
        # URLError, socket.timeout and friends are OSError/http.client errors; when one escapes the
        # gateway client (here a stand-in client raising them directly) the adapter must still raise
        # RuntimeError — the type the server maps to 400 PROFILE_UNAVAILABLE — and record the failure
        # in the FailureCooldown, so the next call is refused without any request.
        for error in (
            urllib.error.URLError("connection refused"),
            socket.timeout("timed out"),
            ConnectionResetError("reset by peer"),
            http.client.RemoteDisconnected("gone"),
        ):
            with self.subTest(error=type(error).__name__):
                now = [0.0]
                embedder = self.embedder(FakeGateway(), clock=lambda: now[0])

                class BrokenClient:
                    def list_models(self):
                        return ["story-embed"]

                    def embed(self, model, texts):
                        raise error

                embedder._client = BrokenClient()
                with self.assertRaisesRegex(RuntimeError, "GATEWAY_UNREACHABLE"):
                    embedder.embed(["a headline"])
                with self.assertRaisesRegex(RuntimeError, "COOLDOWN"):
                    embedder.embed(["another headline"])

    def test_after_a_failed_call_the_gateway_is_not_asked_during_the_cooldown(self):
        now = [0.0]
        fake = FakeGateway()
        embedder = self.embedder(fake, clock=lambda: now[0])
        embedder.embed(["warm"])
        fake.status = 500
        with self.assertRaisesRegex(RuntimeError, "GATEWAY_STATUS"):
            embedder.embed(["a"])
        asked = len(fake.requests)
        fake.status = 200
        now[0] = 9 * 60
        with self.assertRaisesRegex(RuntimeError, "COOLDOWN"):
            embedder.embed(["b"])
        self.assertEqual(len(fake.requests), asked)
        self.assertEqual(embedder.embed(["warm"])[0], [0.5] * 1024)  # cached titles still answer
        now[0] = 11 * 60
        self.assertEqual(len(embedder.embed(["b"])), 1)

    def concurrency_probe(self):
        """A gateway that holds each embeddings request briefly and records how many overlap."""
        fake = FakeGateway()
        state = {"now": 0, "max": 0}
        lock = threading.Lock()
        inner = fake.__call__

        def factory(host, port, peer, timeout):
            connection = inner(host, port, peer, timeout)
            original = connection.getresponse

            def getresponse():
                with lock:
                    state["now"] += 1
                    state["max"] = max(state["max"], state["now"])
                time.sleep(0.05)
                try:
                    return original()
                finally:
                    with lock:
                        state["now"] -= 1

            connection.getresponse = getresponse
            return connection

        return fake, factory, state

    def test_parallel_workers_overlap_batches_and_keep_the_order(self):
        fake, factory, state = self.concurrency_probe()
        embedder = self.embedder(factory, workers=4)
        embedder.verify_model()
        titles = [f"title {index}" for index in range(200)]
        vectors = embedder.embed(titles)
        self.assertEqual(len(vectors), 200)
        self.assertGreater(state["max"], 1)
        self.assertLessEqual(state["max"], 4)
        sent = sorted(text for _, path, _, body in fake.requests[2:] if path.endswith("/v1/embeddings") for text in body["input"])
        self.assertEqual(sent, sorted(titles))  # every title once, none twice

    def test_one_worker_by_default_for_gateways_that_serve_one_request_at_a_time(self):
        fake, factory, state = self.concurrency_probe()
        self.embedder(factory).embed([f"title {index}" for index in range(100)])
        self.assertEqual(state["max"], 1)

    def test_workers_come_from_the_environment_and_are_bounded(self):
        env = {"STORY_RANKER_LITELLM_BASE_URL": BASE, "STORY_RANKER_EMBEDDING_MODEL_ALIAS": "story-embed",
               "STORY_RANKER_LITELLM_API_KEY_FILE": "/run/secrets/key"}
        self.assertEqual(LiteLLMEmbedder.from_env(env).workers, 1)
        self.assertEqual(LiteLLMEmbedder.from_env({**env, "STORY_RANKER_LITELLM_EMBED_WORKERS": "4"}).workers, 4)
        for value in ("0", "9", "four", "1.5"):
            with self.subTest(value), self.assertRaises(ValueError):
                LiteLLMEmbedder.from_env({**env, "STORY_RANKER_LITELLM_EMBED_WORKERS": value})

    def test_missing_key_file_fails_closed(self):
        embedder = LiteLLMEmbedder(base_url=BASE, model_alias="story-embed", api_key_file="/nonexistent/key")
        with self.assertRaisesRegex(RuntimeError, "key file"):
            embedder.verify_model()

    def test_backend_selection(self):
        self.assertIsInstance(build_embedder({}), OllamaEmbedder)
        self.assertIsInstance(build_embedder({"STORY_RANKER_EMBEDDING_BACKEND": "ollama"}), OllamaEmbedder)
        litellm = build_embedder({
            "STORY_RANKER_EMBEDDING_BACKEND": "litellm",
            "STORY_RANKER_LITELLM_BASE_URL": BASE,
            "STORY_RANKER_EMBEDDING_MODEL_ALIAS": "story-embed",
            "STORY_RANKER_LITELLM_API_KEY_FILE": "/run/secrets/story-ranker-litellm-key",
            "STORY_RANKER_LITELLM_PRIVATE_DOCKER_PEER": "npm",
        })
        self.assertIsInstance(litellm, LiteLLMEmbedder)
        self.assertEqual(litellm.private_peer, "npm")
        for env in ({"STORY_RANKER_EMBEDDING_BACKEND": "openai"},
                    {"STORY_RANKER_EMBEDDING_BACKEND": "litellm", "STORY_RANKER_LITELLM_BASE_URL": "http://x"}):
            with self.subTest(env), self.assertRaises(ValueError):
                build_embedder(env)

    def test_contract_reports_the_backend_and_settles_once_verified(self):
        embedder = self.embedder(FakeGateway())
        contract = _model_contract(embedder=embedder)
        self.assertEqual(contract["embedding_backend"], "litellm")
        self.assertEqual(contract["candidate_generator"], "story-embed")
        self.assertIsNone(contract["embedding_digest"])
        self.assertEqual(contract["embedding_dimension"], 1024)
        ollama = _model_contract(embedder=OllamaEmbedder(base_url="http://127.0.0.1:11434"))
        self.assertEqual(ollama["embedding_backend"], "ollama")
        self.assertEqual(ollama["embedding_digest"], QWEN_EMBEDDING_DIGEST)

        class Reranker:
            device = "cpu"

            def verification_receipt(self):
                return {"reranker_model": "r", "reranker_revision": "v", "revision_verified": True,
                        "offline_snapshot_verified": True, "manifest_sha256": "0" * 64}

        holder = ModelContract(embedder=embedder, reranker=Reranker())
        self.assertFalse(holder.get()["runtime_provenance"]["embedding_verified"])
        embedder.verify_model()
        holder.settle()
        self.assertTrue(holder.get()["runtime_provenance"]["embedding_verified"])


class ProbeTests(unittest.TestCase):
    def env(self, tmp, **overrides):
        return {
            "STORY_RANKER_LITELLM_BASE_URL": BASE,
            "STORY_RANKER_LITELLM_PRIVATE_DOCKER_PEER": "npm",
            "STORY_RANKER_EMBEDDING_MODEL_ALIAS": "story-embed",
            "STORY_RANKER_LITELLM_API_KEY_FILE": private_key_file(tmp),
            **overrides,
        }

    def test_probe_passes(self):
        with tempfile.TemporaryDirectory() as tmp:
            fake = FakeGateway()
            lines = probe_litellm(self.env(tmp), connection_factory=fake)
        self.assertEqual(lines, ["LITELLM_REACHABLE=PASS", "LITELLM_MODEL_LISTED=story-embed",
                                 "LITELLM_EMBEDDING_DIMENSION=1024"])
        self.assertEqual(fake.connections[0][2], "npm")
        self.assertEqual(fake.requests[1][3]["input"], ["NewsFlux story ranker preflight"])

    def test_probe_accepts_reranker_only_gateways_and_comma_separated_alias_lists(self):
        models = ("story-embed", "other-embed", "homebrain-qwen-m4")

        def factory(host, port, peer, timeout):
            class Connection:
                def request(self, method, path, body=None, headers=None):
                    self._path = path
                    self._body = None if body is None else json.loads(body)

                def getresponse(self):
                    if self._path.endswith("/v1/models"):
                        return FakeResponse(200, {"data": [{"id": name} for name in models]})
                    if self._path.endswith("/v1/chat/completions"):
                        return FakeResponse(200, {"choices": [{"message": {"content": '{"p": [1]}'}}]})
                    return FakeResponse(200, {"data": [{"index": 0, "embedding": [0.5] * 1024}]})

                def close(self):
                    pass

            return Connection()

        # A gateway that serves only a reranker alias (homebrain-local: the embedding is local
        # Ollama): no embedding check, but the alias must be listed and answer a chat.
        with tempfile.TemporaryDirectory() as tmp:
            env = self.env(tmp, STORY_RANKER_EMBEDDING_MODEL_ALIAS="", STORY_RANKER_RERANKER_MODEL_ALIAS="homebrain-qwen-m4")
            lines = probe_litellm(env, connection_factory=factory)
        self.assertEqual(lines, ["LITELLM_REACHABLE=PASS", "LITELLM_RERANKER_LISTED=homebrain-qwen-m4", "LITELLM_RERANKER_CHAT=PASS"])
        # Comma-separated lists: every alias must be listed; the dimension is checked once.
        with tempfile.TemporaryDirectory() as tmp:
            env = self.env(tmp, STORY_RANKER_EMBEDDING_MODEL_ALIAS="story-embed,other-embed",
                           STORY_RANKER_RERANKER_MODEL_ALIAS="homebrain-qwen-m4")
            lines = probe_litellm(env, connection_factory=factory)
        self.assertEqual(lines, [
            "LITELLM_REACHABLE=PASS",
            "LITELLM_MODEL_LISTED=story-embed",
            "LITELLM_MODEL_LISTED=other-embed",
            "LITELLM_EMBEDDING_DIMENSION=1024",
            "LITELLM_RERANKER_LISTED=homebrain-qwen-m4",
            "LITELLM_RERANKER_CHAT=PASS",
        ])
        with tempfile.TemporaryDirectory() as tmp:
            env = self.env(tmp, STORY_RANKER_RERANKER_MODEL_ALIAS="homebrain-qwen-m4,unlisted")
            with self.assertRaises(GatewayError) as caught:
                probe_litellm(env, connection_factory=factory)
        self.assertEqual(caught.exception.code, "LITELLM_RERANKER_ALIAS_NOT_LISTED")

    def test_probe_blockers(self):
        cases = {
            "LITELLM_UNREACHABLE": ({}, FakeGateway(unreachable=True)),
            "LITELLM_KEY_REJECTED": ({}, FakeGateway(status=401)),
            "LITELLM_MODEL_ALIAS_NOT_LISTED": ({}, FakeGateway(models=("chat-model",))),
            "LITELLM_EMBEDDING_DIMENSION_768_NOT_1024": ({}, FakeGateway(dimension=768)),
            "LITELLM_BASE_URL_INVALID": ({"STORY_RANKER_LITELLM_BASE_URL": "http://gateway"}, FakeGateway()),
            "LITELLM_PEER_INVALID": ({"STORY_RANKER_LITELLM_BASE_URL": "http://litellm:4000"}, FakeGateway()),
            "LITELLM_MODEL_ALIAS_INVALID": ({"STORY_RANKER_EMBEDDING_MODEL_ALIAS": ""}, FakeGateway()),
            "LITELLM_KEY_FILE_UNREADABLE": ({"STORY_RANKER_LITELLM_API_KEY_FILE": "/nonexistent"}, FakeGateway()),
        }
        for code, (overrides, fake) in cases.items():
            with self.subTest(code), tempfile.TemporaryDirectory() as tmp:
                with self.assertRaises(GatewayError) as caught:
                    probe_litellm(self.env(tmp, **overrides), connection_factory=fake)
                self.assertEqual(caught.exception.code, code)

    def test_cli_prints_code_and_never_the_key(self):
        with tempfile.TemporaryDirectory() as tmp:
            env = {**os.environ, **self.env(tmp, STORY_RANKER_EMBEDDING_MODEL_ALIAS="bad alias")}
            # As deploy.sh runs it: the file piped to an isolated interpreter.
            result = subprocess.run([sys.executable, "-I", "-", "probe-litellm"], input=GATEWAY_FILE.read_text(),
                                    env=env, capture_output=True, text=True, timeout=30)
        self.assertEqual(result.returncode, 1)
        self.assertEqual(result.stdout, "CODE=LITELLM_MODEL_ALIAS_INVALID\n")
        self.assertNotIn(KEY, result.stdout + result.stderr)


class HeadroomTests(unittest.TestCase):
    def decide(self, **overrides):
        values = dict(mem_available_mb=12000, ranker_memory_mb=4096, load=(0.5, 0.6), host_cpus=8, ranker_cpus=2,
                      swap_activity_kb_s=0.0)
        values.update(overrides)
        return decide_backend(**values)

    def test_a_host_with_room_runs_the_embedding_locally(self):
        self.assertEqual(self.decide(), ("ollama", []))

    def test_each_shortage_recommends_litellm_with_a_reason(self):
        cases = {
            "MEMORY_AFTER_RANKER_AND_EMBEDDING_": {"mem_available_mb": 4096 + 1024 + 1023},
            "LOAD5_": {"load": (1.0, 6.0)},
            "LOAD1_": {"load": (9.0, 1.0)},
            "CPUS_4_BELOW_LOAD5_PLUS_RANKER_PLUS_EMBEDDING": {"host_cpus": 4, "load": (1.5, 1.5)},
            "SWAP_ACTIVE_": {"swap_activity_kb_s": 1025.0},
            "MEMORY_UNKNOWN": {"mem_available_mb": None},
            "LOAD_UNKNOWN": {"load": None},
            "SWAP_UNKNOWN": {"swap_activity_kb_s": None},
        }
        for reason, overrides in cases.items():
            with self.subTest(reason):
                backend, reasons = self.decide(**overrides)
                self.assertEqual(backend, "litellm")
                self.assertTrue(any(item.startswith(reason) for item in reasons), reasons)

    def test_boundaries(self):
        self.assertEqual(self.decide(mem_available_mb=4096 + 1024 + 1024)[0], "ollama")
        self.assertEqual(self.decide(swap_activity_kb_s=1024.0)[0], "ollama")
        self.assertEqual(self.decide(host_cpus=4, load=(1.0, 1.0))[0], "ollama")

    def test_parked_swap_is_not_paging(self):
        # The production host: 16.5 GB parked in swap, a few KiB/s read back. Only the rate counts.
        self.assertEqual(self.decide(mem_available_mb=10173, load=(3.75, 4.48), host_cpus=12,
                                     swap_activity_kb_s=24.0), ("ollama", []))

    def test_swap_activity_is_the_page_rate_over_the_sample(self):
        with tempfile.TemporaryDirectory() as tmp:
            vmstat = Path(tmp) / "vmstat"
            vmstat.write_text("nr_free_pages 1\npswpin 1000\npswpout 500\n")

            def paging(seconds):
                self.assertEqual(seconds, 5.0)
                vmstat.write_text("nr_free_pages 1\npswpin 3000\npswpout 2000\n")

            self.assertEqual(gateway.sample_swap_activity(str(vmstat), 5.0, sleep=paging), 3500 * 4 / 5.0)
            self.assertEqual(gateway.sample_swap_activity(str(vmstat), 5.0, sleep=lambda _: None), 0.0)
            vmstat.write_text("pswpin 1\n")
            self.assertIsNone(gateway.sample_swap_activity(str(vmstat), 0.0, sleep=lambda _: None))
            self.assertIsNone(gateway.sample_swap_activity(str(Path(tmp) / "missing"), 0.0, sleep=lambda _: None))

    def test_cli_reads_meminfo_and_loadavg(self):
        with tempfile.TemporaryDirectory() as tmp:
            meminfo = Path(tmp) / "meminfo"
            meminfo.write_text("MemTotal: 16000000 kB\nMemAvailable: 3000000 kB\nSwapTotal: 0 kB\nSwapFree: 0 kB\n")
            loadavg = Path(tmp) / "loadavg"
            loadavg.write_text("0.40 0.50 0.60 1/200 99\n")
            vmstat = Path(tmp) / "vmstat"
            vmstat.write_text("pswpin 10\npswpout 20\n")
            out = io.StringIO()
            with redirect_stdout(out):
                code = gateway.main(["headroom", "--meminfo", str(meminfo), "--loadavg", str(loadavg),
                                     "--host-cpus", "8", "--ranker-memory-mb", "4096", "--ranker-cpus", "2",
                                     "--vmstat", str(vmstat), "--swap-sample-seconds", "0"])
        self.assertEqual(code, 0)
        lines = out.getvalue().splitlines()
        self.assertIn("HOST_MEM_AFTER_RANKER_AND_EMBEDDING_MB=-2191", lines)
        self.assertIn("HOST_LOAD_1_5=0.40/0.50", lines)
        self.assertIn("HOST_SWAP_USED_MB=0", lines)
        self.assertIn("HOST_SWAP_ACTIVITY_KBPS=0", lines)
        self.assertIn("RECOMMENDED_BACKEND=litellm", lines)
        self.assertIn("RECOMMENDED_BACKEND_REASONS=MEMORY_AFTER_RANKER_AND_EMBEDDING_-2191MB_BELOW_1024MB", lines)


if __name__ == "__main__":
    unittest.main()
