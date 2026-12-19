from __future__ import annotations

import json
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from services.story_ranker import profiles as profiles_module
from services.story_ranker.profiles import (
    LEGACY_THRESHOLDS,
    REASON_GATEWAY_UNREACHABLE,
    REASON_LITELLM_KEY_MISSING,
    REASON_LITELLM_NOT_CONFIGURED,
    REASON_LOCAL_RERANKER_MISSING,
    REASON_OLLAMA_UNREACHABLE,
    SERVER_DEFAULT_PROFILE_ID,
    ProfileRegistry,
    check_profile_availability,
    load_profiles,
    parse_profiles,
    synthesize_server_default_profile,
)

VALID_DOC = {
    "version": 1,
    "profiles": [
        {
            "id": "qwen-local",
            "label": "Qwen (local)",
            "locality": "local",
            "embedding": {"backend": "ollama", "model": "qwen3-embedding:0.6b", "digest": "abc123"},
            "reranker": {"backend": "qwen", "model": "Qwen/Qwen3-Reranker-0.6B", "revision": "def456"},
            "thresholds": {"min_score": 2.125, "max_rank": 10, "min_local_similarity": 0.2, "near_dup_min_cosine": 0.92},
            "calibration": {"status": "calibrated", "dataset": "R3C holdout", "date": "2026-10-24",
                            "precision_at_10": 0.9, "precision_at_20": 0.6},
        },
        {
            "id": "mistral-hosted",
            "label": "Mistral (hosted)",
            "locality": "hosted",
            "embedding": {"backend": "litellm", "model_alias_env": "STORY_RANKER_EMBEDDING_MODEL_ALIAS"},
            "reranker": {"backend": "litellm", "model_alias_env": "STORY_RANKER_RERANKER_MODEL_ALIAS"},
            "thresholds": {"min_score": 2.125, "max_rank": 10, "min_local_similarity": 0.2, "near_dup_min_cosine": 0.92},
            "calibration": {"status": "provisional", "dataset": "R3C holdout", "date": "2026-12-18",
                            "precision_at_10": None, "precision_at_20": None},
        },
    ],
}


def doc_with(**overrides):
    document = json.loads(json.dumps(VALID_DOC))
    document.update(overrides)
    return document


class ParseProfilesTests(unittest.TestCase):
    def test_the_versioned_profiles_file_is_valid(self):
        profiles = load_profiles()
        self.assertEqual([profile.id for profile in profiles], ["mistral-hosted", "qwen-local", "homebrain-local"])
        for profile in profiles:
            self.assertEqual(set(profile.thresholds), set(profiles_module.THRESHOLD_FIELDS))
            self.assertIn(profile.locality, ("local", "hosted"))
            # near_dup_min_cosine stays in the profile, ready for the feed-triage PR to consume.
            self.assertEqual(profile.thresholds["near_dup_min_cosine"], 0.92)
        hosted, local, homebrain = profiles
        self.assertEqual(hosted.locality, "hosted")
        self.assertEqual(hosted.calibration["status"], "provisional")
        self.assertEqual(local.locality, "local")
        self.assertEqual(local.calibration["status"], "calibrated")
        self.assertEqual(local.calibration["precision_at_10"], 0.9)
        self.assertEqual(local.calibration["precision_at_20"], 0.6)
        # homebrain-local: local Ollama embedding + a chat model on the home gateway, provisional
        # calibration, and the qwen-local thresholds.
        self.assertEqual(homebrain.label, "Local (HomeBrain)")
        self.assertEqual(homebrain.locality, "local")
        self.assertEqual(homebrain.embedding, local.embedding)
        self.assertEqual(homebrain.reranker["backend"], "litellm")
        self.assertEqual(homebrain.reranker["model_alias"], "homebrain-qwen-m4")
        self.assertEqual(homebrain.reranker["api_key_file_env"], "STORY_RANKER_HOMEBRAIN_API_KEY_FILE")
        self.assertGreaterEqual(homebrain.reranker["timeout_seconds"], 30)
        self.assertEqual(homebrain.reranker["workers"], 1)
        self.assertEqual(homebrain.calibration["status"], "provisional")
        self.assertEqual(homebrain.thresholds, local.thresholds)
        # No secrets: aliases are literal or referenced by environment variable name only, and no key
        # path or key material is ever in the file.
        raw = Path(profiles_module.PROFILES_PATH).read_text(encoding="utf-8")
        self.assertNotIn("/run/secrets", raw)
        self.assertNotIn("sk-", raw)
        self.assertNotIn("password", raw.lower())

    def test_schema_violations_are_rejected(self):
        litellm_reranker = {"backend": "litellm", "model_alias": "homebrain-qwen-m4",
                            "api_key_file_env": "STORY_RANKER_HOMEBRAIN_API_KEY_FILE"}
        bad_docs = [
            doc_with(profiles=[]),
            doc_with(profiles=[{**VALID_DOC["profiles"][0], "id": "Bad Id"}]),
            doc_with(profiles=[VALID_DOC["profiles"][0], {**VALID_DOC["profiles"][0], "id": "qwen-local"}]),
            doc_with(profiles=[{**VALID_DOC["profiles"][0], "locality": "cloud"}]),
            doc_with(profiles=[{**VALID_DOC["profiles"][0], "embedding": {"backend": "openai"}}]),
            doc_with(profiles=[{**VALID_DOC["profiles"][1], "embedding": {"backend": "litellm"}}]),
            doc_with(profiles=[{**VALID_DOC["profiles"][0], "thresholds": {"min_score": 0, "max_rank": 10, "min_local_similarity": 0.2, "near_dup_min_cosine": 0.92}}]),
            doc_with(profiles=[{**VALID_DOC["profiles"][0], "thresholds": {"min_score": 2.0, "max_rank": 10, "min_local_similarity": 1.5, "near_dup_min_cosine": 0.92}}]),
            doc_with(profiles=[{k: v for k, v in VALID_DOC["profiles"][0].items() if k != "calibration"}]),
            doc_with(profiles=[{**VALID_DOC["profiles"][0], "calibration": {"status": "guessed", "dataset": "x", "date": "y"}}]),
            doc_with(profiles=[{**VALID_DOC["profiles"][0], "calibration": {"status": "calibrated", "dataset": "x", "date": "y", "precision_at_10": 1.5}}]),
            # litellm spec: exactly one of model_alias / model_alias_env.
            doc_with(profiles=[{**VALID_DOC["profiles"][0], "reranker": {"backend": "litellm"}}]),
            doc_with(profiles=[{**VALID_DOC["profiles"][0], "reranker": {"backend": "litellm", "model_alias": "a", "model_alias_env": "STORY_RANKER_X"}}]),
            doc_with(profiles=[{**VALID_DOC["profiles"][0], "reranker": {"backend": "litellm", "model_alias": "bad alias!"}}]),
            doc_with(profiles=[{**VALID_DOC["profiles"][0], "reranker": {"backend": "litellm", "model_alias_env": "not-an-env"}}]),
            # api_key_file_env must let deploy.sh derive the host variable and container path.
            doc_with(profiles=[{**VALID_DOC["profiles"][0], "reranker": {**litellm_reranker, "api_key_file_env": "/run/secrets/key"}}]),
            doc_with(profiles=[{**VALID_DOC["profiles"][0], "reranker": {**litellm_reranker, "api_key_file_env": "lowercase_key_file"}}]),
            # timeout_seconds / workers bounds.
            doc_with(profiles=[{**VALID_DOC["profiles"][0], "reranker": {**litellm_reranker, "timeout_seconds": 0}}]),
            doc_with(profiles=[{**VALID_DOC["profiles"][0], "reranker": {**litellm_reranker, "timeout_seconds": True}}]),
            doc_with(profiles=[{**VALID_DOC["profiles"][0], "reranker": {**litellm_reranker, "workers": 0}}]),
            doc_with(profiles=[{**VALID_DOC["profiles"][0], "reranker": {**litellm_reranker, "workers": 9}}]),
            doc_with(profiles=[{**VALID_DOC["profiles"][0], "reranker": {**litellm_reranker, "workers": True}}]),
        ]
        for document in bad_docs:
            with self.subTest(json.dumps(document)[:120]):
                with self.assertRaises(ValueError):
                    parse_profiles(document)

    def test_a_litellm_spec_with_literal_alias_and_custom_key_file_validates(self):
        document = doc_with(profiles=[{
            **VALID_DOC["profiles"][0],
            "id": "homebrain-like",
            "reranker": {
                "backend": "litellm",
                "model_alias": "homebrain-qwen-m4",
                "api_key_file_env": "STORY_RANKER_HOMEBRAIN_API_KEY_FILE",
                "timeout_seconds": 30,
                "workers": 1,
            },
        }])
        (profile,) = parse_profiles(document)
        self.assertEqual(profile.reranker["model_alias"], "homebrain-qwen-m4")
        self.assertEqual(profile.reranker["timeout_seconds"], 30)
        self.assertEqual(profile.reranker["workers"], 1)

    def test_load_profiles_reads_a_given_path(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "profiles.json"
            path.write_text(json.dumps(VALID_DOC), encoding="utf-8")
            self.assertEqual([p.id for p in load_profiles(path)], ["qwen-local", "mistral-hosted"])


class RegistryTests(unittest.TestCase):
    def test_registry_exposes_active_profiles_and_default(self):
        registry = ProfileRegistry(
            parse_profiles(VALID_DOC), ["qwen-local", "mistral-hosted"], "qwen-local"
        )
        self.assertEqual(registry.default_id, "qwen-local")
        self.assertEqual([profile.id for profile in registry.active], ["qwen-local", "mistral-hosted"])

    def test_without_story_ranker_profiles_one_server_default_profile_is_synthesized_from_the_env(self):
        # The ids in profiles.json are inert when STORY_RANKER_PROFILES is unset: exactly one profile,
        # built from the legacy backend variables, with the pre-profile thresholds and provisional status.
        combos = [
            ({}, "ollama", "qwen", "local"),
            ({"STORY_RANKER_EMBEDDING_BACKEND": "litellm", "STORY_RANKER_RERANKER_BACKEND": "qwen"}, "litellm", "qwen", "hosted"),
            ({"STORY_RANKER_EMBEDDING_BACKEND": "litellm", "STORY_RANKER_RERANKER_BACKEND": "litellm"}, "litellm", "litellm", "hosted"),
            ({"STORY_RANKER_EMBEDDING_BACKEND": "ollama", "STORY_RANKER_RERANKER_BACKEND": "qwen"}, "ollama", "qwen", "local"),
        ]
        for values, embedding_backend, reranker_backend, locality in combos:
            with self.subTest(values=values):
                registry = ProfileRegistry.from_env(values)
                self.assertEqual([profile.id for profile in registry.active], [SERVER_DEFAULT_PROFILE_ID])
                self.assertEqual(registry.default_id, SERVER_DEFAULT_PROFILE_ID)
                profile = registry.active[0]
                self.assertEqual(profile.label, "Server default")
                self.assertEqual((profile.embedding_backend, profile.reranker_backend), (embedding_backend, reranker_backend))
                self.assertEqual(profile.locality, locality)
                self.assertEqual(profile.thresholds, dict(LEGACY_THRESHOLDS))
                self.assertEqual(profile.calibration["status"], "provisional")
                # The synthesized profile builds exactly the adapters the legacy env path built.
                self.assertEqual(
                    profile.embedding,
                    {"backend": embedding_backend, **({"model_alias_env": "STORY_RANKER_EMBEDDING_MODEL_ALIAS"} if embedding_backend == "litellm" else {})},
                )
                self.assertEqual(
                    profile.reranker,
                    {"backend": reranker_backend, **({"model_alias_env": "STORY_RANKER_RERANKER_MODEL_ALIAS"} if reranker_backend == "litellm" else {})},
                )
                # A default naming anything but the only active profile is refused.
                with self.assertRaises(ValueError):
                    ProfileRegistry.from_env({**values, "STORY_RANKER_DEFAULT_PROFILE": "qwen-local"})
                registry = ProfileRegistry.from_env({**values, "STORY_RANKER_DEFAULT_PROFILE": SERVER_DEFAULT_PROFILE_ID})
                self.assertEqual(registry.default_id, SERVER_DEFAULT_PROFILE_ID)

    def test_the_synthesized_profile_builds_the_same_adapters_as_the_legacy_env_builders(self):
        from services.story_ranker.adapters import (
            build_embedder,
            build_embedder_for_spec,
            build_reranker,
            build_reranker_for_spec,
        )

        litellm_env = {
            "STORY_RANKER_LITELLM_BASE_URL": "https://llm.example.test",
            "STORY_RANKER_EMBEDDING_MODEL_ALIAS": "story-embed",
            "STORY_RANKER_RERANKER_MODEL_ALIAS": "story-rerank",
            "STORY_RANKER_LITELLM_API_KEY_FILE": "/run/secrets/story-ranker-litellm-key",
        }
        for values in [
            {},
            {"STORY_RANKER_EMBEDDING_BACKEND": "ollama", "STORY_RANKER_RERANKER_BACKEND": "qwen"},
            {"STORY_RANKER_EMBEDDING_BACKEND": "litellm", "STORY_RANKER_RERANKER_BACKEND": "qwen", **litellm_env},
            {"STORY_RANKER_EMBEDDING_BACKEND": "litellm", "STORY_RANKER_RERANKER_BACKEND": "litellm", **litellm_env},
        ]:
            with self.subTest(values=sorted(values)):
                profile = ProfileRegistry.from_env(values).active[0]
                legacy_embedder = build_embedder(values)
                legacy_reranker = build_reranker(values)
                spec_embedder = build_embedder_for_spec(profile.embedding, values, cache_namespace=profile.id)
                spec_reranker = build_reranker_for_spec(profile.reranker, values, cache_namespace=profile.id)
                self.assertEqual(type(spec_embedder), type(legacy_embedder))
                self.assertEqual(type(spec_reranker), type(legacy_reranker))
                for attribute in ("base_url", "model_alias", "api_key_file", "private_peer"):
                    if hasattr(legacy_embedder, attribute):
                        self.assertEqual(getattr(spec_embedder, attribute), getattr(legacy_embedder, attribute), attribute)
                if hasattr(legacy_reranker, "model_alias"):
                    self.assertEqual(spec_reranker.model_alias, legacy_reranker.model_alias)
                    self.assertEqual(spec_reranker.base_url, legacy_reranker.base_url)
                    self.assertEqual(spec_reranker.api_key_file, legacy_reranker.api_key_file)

    def test_with_story_ranker_profiles_only_the_listed_file_profiles_are_active(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "profiles.json"
            path.write_text(json.dumps(VALID_DOC), encoding="utf-8")
            # ollama + qwen (the deploy defaults) resolve to the local profile.
            registry = ProfileRegistry.from_env({"STORY_RANKER_PROFILES_FILE": str(path), "STORY_RANKER_PROFILES": "qwen-local,mistral-hosted"})
            self.assertEqual(registry.default_id, "qwen-local")
            self.assertEqual([p.id for p in registry.active], ["qwen-local", "mistral-hosted"])
            # litellm + litellm resolves to the hosted profile.
            registry = ProfileRegistry.from_env({
                "STORY_RANKER_PROFILES_FILE": str(path),
                "STORY_RANKER_PROFILES": "qwen-local,mistral-hosted",
                "STORY_RANKER_EMBEDDING_BACKEND": "litellm",
                "STORY_RANKER_RERANKER_BACKEND": "litellm",
            })
            self.assertEqual(registry.default_id, "mistral-hosted")
            # An explicit default wins, but must be active.
            registry = ProfileRegistry.from_env({
                "STORY_RANKER_PROFILES_FILE": str(path),
                "STORY_RANKER_PROFILES": "qwen-local,mistral-hosted",
                "STORY_RANKER_DEFAULT_PROFILE": "mistral-hosted",
            })
            self.assertEqual(registry.default_id, "mistral-hosted")
            with self.assertRaises(ValueError):
                ProfileRegistry.from_env({
                    "STORY_RANKER_PROFILES_FILE": str(path),
                    "STORY_RANKER_PROFILES": "qwen-local",
                    "STORY_RANKER_DEFAULT_PROFILE": "mistral-hosted",
                })
            with self.assertRaises(ValueError):
                ProfileRegistry.from_env({
                    "STORY_RANKER_PROFILES_FILE": str(path),
                    "STORY_RANKER_PROFILES": "qwen-local,unknown",
                })
            # Duplicate ids in the list are rejected, as duplicate ids in the file are.
            with self.assertRaises(ValueError):
                ProfileRegistry.from_env({
                    "STORY_RANKER_PROFILES_FILE": str(path),
                    "STORY_RANKER_PROFILES": "qwen-local,qwen-local",
                })
            document = json.loads(json.dumps(VALID_DOC))
            document["profiles"].append(dict(document["profiles"][0]))
            path.write_text(json.dumps(document), encoding="utf-8")
            with self.assertRaises(ValueError):
                ProfileRegistry.from_env({"STORY_RANKER_PROFILES_FILE": str(path), "STORY_RANKER_PROFILES": "qwen-local"})

    def test_homebrain_local_is_active_only_when_listed_in_story_ranker_profiles(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "profiles.json"
            document = json.loads(json.dumps(VALID_DOC))
            document["profiles"].append(HOMEBRAIN_DOC["profiles"][0])
            path.write_text(json.dumps(document), encoding="utf-8")
            # Not listed: inert — the synthesized server-default stays the only active profile.
            registry = ProfileRegistry.from_env({"STORY_RANKER_PROFILES_FILE": str(path)})
            self.assertEqual([p.id for p in registry.active], [SERVER_DEFAULT_PROFILE_ID])
            self.assertIsNone(registry.get("homebrain-local"))
            # Listed: active, and the default falls back to it when no legacy backend combo matches.
            registry = ProfileRegistry.from_env({
                "STORY_RANKER_PROFILES_FILE": str(path),
                "STORY_RANKER_PROFILES": "qwen-local,homebrain-local",
            })
            self.assertEqual([p.id for p in registry.active], ["qwen-local", "homebrain-local"])
            self.assertEqual(registry.default_id, "qwen-local")
            registry = ProfileRegistry.from_env({
                "STORY_RANKER_PROFILES_FILE": str(path),
                "STORY_RANKER_PROFILES": "homebrain-local",
                "STORY_RANKER_DEFAULT_PROFILE": "homebrain-local",
            })
            self.assertEqual([p.id for p in registry.active], ["homebrain-local"])
            self.assertEqual(registry.default_id, "homebrain-local")

    def test_active_filter_and_public_document(self):
        registry = ProfileRegistry(
            parse_profiles(VALID_DOC), ["mistral-hosted"], "mistral-hosted"
        )
        self.assertIsNone(registry.get("qwen-local"))
        document = registry.public_document({"mistral-hosted": (False, "LITELLM_KEY_MISSING")})
        self.assertEqual(document["default"], "mistral-hosted")
        self.assertEqual(len(document["profiles"]), 1)
        entry = document["profiles"][0]
        self.assertEqual((entry["available"], entry["reason_code"]), (False, "LITELLM_KEY_MISSING"))
        self.assertEqual(set(entry), {"id", "label", "locality", "available", "reason_code", "calibration", "thresholds"})
        self.assertNotIn("reason", entry)
        document = registry.public_document({"mistral-hosted": (True, None)})
        self.assertNotIn("reason_code", document["profiles"][0])
        # No reason text is ever synthesized: an unavailable profile without a code gets the generic one.
        document = registry.public_document({})
        self.assertEqual(document["profiles"][0]["reason_code"], profiles_module.REASON_UNAVAILABLE)


class FakeGatewayProbe:
    """Stands in for GatewayProbe: records the probes and returns a fixed reason code (None = healthy)."""

    def __init__(self, result: str | None) -> None:
        self.result = result
        self.calls: list[dict] = []

    def probe(self, **kwargs) -> str | None:
        self.calls.append(kwargs)
        return self.result


def make_key_file(directory: Path) -> Path:
    key_file = directory / "litellm.key"
    key_file.write_text("sk-test-not-a-secret\n", encoding="ascii")
    key_file.chmod(0o600)
    return key_file


LITELLM_ENV = {
    "STORY_RANKER_LITELLM_BASE_URL": "https://llm.example.test",
    "STORY_RANKER_EMBEDDING_MODEL_ALIAS": "story-embed",
    "STORY_RANKER_RERANKER_MODEL_ALIAS": "story-rerank",
}

# The homebrain-local shape: local Ollama embedding plus a chat model on the home gateway, with its own
# key file env (different from the mistral profile's), a literal alias and spec-level tuning.
HOMEBRAIN_DOC = {
    "version": 1,
    "profiles": [
        {
            "id": "homebrain-local",
            "label": "Local (HomeBrain)",
            "locality": "local",
            "embedding": {"backend": "ollama", "model": "qwen3-embedding:0.6b", "digest": "abc123"},
            "reranker": {
                "backend": "litellm",
                "model_alias": "homebrain-qwen-m4",
                "api_key_file_env": "STORY_RANKER_HOMEBRAIN_API_KEY_FILE",
                "timeout_seconds": 30,
                "workers": 1,
            },
            "thresholds": {"min_score": 2.125, "max_rank": 10, "min_local_similarity": 0.2, "near_dup_min_cosine": 0.92},
            "calibration": {"status": "provisional", "dataset": "test", "date": "2026-12-18",
                            "precision_at_10": None, "precision_at_20": None},
        },
    ],
}

HOMEBRAIN_ENV = {
    "STORY_RANKER_LITELLM_BASE_URL": "https://llm.example.test",
}


class AvailabilityTests(unittest.TestCase):
    def setUp(self):
        self.local = parse_profiles(VALID_DOC)[0]
        self.hosted = parse_profiles(VALID_DOC)[1]

    def test_hosted_profile_without_litellm_env_is_unavailable_with_a_reason_code(self):
        available, code = check_profile_availability(self.hosted, {})
        self.assertEqual((available, code), (False, REASON_LITELLM_NOT_CONFIGURED))
        available, code = check_profile_availability(self.hosted, {
            "STORY_RANKER_EMBEDDING_MODEL_ALIAS": "story-embed",
            "STORY_RANKER_RERANKER_MODEL_ALIAS": "story-rerank",
            # no base URL, no key file
        })
        self.assertEqual((available, code), (False, REASON_LITELLM_NOT_CONFIGURED))
        # An invalid base URL is not configured either.
        available, code = check_profile_availability(self.hosted, {
            **LITELLM_ENV,
            "STORY_RANKER_LITELLM_BASE_URL": "http://llm.example.test",  # not a container name
        })
        self.assertEqual((available, code), (False, REASON_LITELLM_NOT_CONFIGURED))

    def test_hosted_profile_with_a_missing_or_unreadable_key_file_reports_the_key_code(self):
        with tempfile.TemporaryDirectory() as tmp:
            missing = str(Path(tmp) / "absent.key")
            for key_file in (missing,):
                available, code = check_profile_availability(
                    self.hosted, {**LITELLM_ENV, "STORY_RANKER_LITELLM_API_KEY_FILE": key_file},
                    gateway_probe=FakeGatewayProbe(None),
                )
                self.assertEqual((available, code), (False, REASON_LITELLM_KEY_MISSING))
            # Present but too open: not readable as a private key file.
            open_key = Path(tmp) / "open.key"
            open_key.write_text("sk-test-not-a-secret\n", encoding="ascii")
            open_key.chmod(0o644)
            available, code = check_profile_availability(
                self.hosted, {**LITELLM_ENV, "STORY_RANKER_LITELLM_API_KEY_FILE": str(open_key)},
                gateway_probe=FakeGatewayProbe(None),
            )
            self.assertEqual((available, code), (False, REASON_LITELLM_KEY_MISSING))

    def test_hosted_profile_probes_the_gateway_and_the_probe_decides_availability(self):
        with tempfile.TemporaryDirectory() as tmp:
            key_file = make_key_file(Path(tmp))
            env = {**LITELLM_ENV, "STORY_RANKER_LITELLM_API_KEY_FILE": str(key_file)}
            # Gateway unreachable: declared unavailable, not available.
            probe = FakeGatewayProbe(profiles_module.REASON_GATEWAY_UNREACHABLE)
            available, code = check_profile_availability(self.hosted, env, gateway_probe=probe)
            self.assertEqual((available, code), (False, REASON_GATEWAY_UNREACHABLE))
            self.assertEqual(len(probe.calls), 1)
            self.assertEqual(probe.calls[0]["aliases"], ["story-embed", "story-rerank"])
            # Gateway healthy and listing both aliases: available.
            probe = FakeGatewayProbe(None)
            available, code = check_profile_availability(self.hosted, env, gateway_probe=probe)
            self.assertEqual((available, code), (True, None))

    def test_local_profile_probes_ollama_reachability(self):
        # Nothing listens on this port in the test environment.
        available, code = check_profile_availability(self.local, {"OLLAMA_BASE_URL": "http://127.0.0.1:1"})
        self.assertEqual((available, code), (False, REASON_OLLAMA_UNREACHABLE))

    def test_local_profile_checks_the_reranker_snapshot_presence(self):
        with mock.patch.object(profiles_module, "_ollama_reachable", lambda base_url: True), \
                mock.patch.object(profiles_module, "_local_reranker_snapshot_present", lambda: False):
            available, code = check_profile_availability(self.local, {})
        self.assertEqual((available, code), (False, REASON_LOCAL_RERANKER_MISSING))


class HomebrainProfileTests(unittest.TestCase):
    """homebrain-local: local Ollama embedding + the home gateway's chat model under its own key."""

    def setUp(self):
        self.homebrain = parse_profiles(HOMEBRAIN_DOC)[0]

    def test_it_builds_a_litellm_reranker_with_the_literal_alias_its_key_and_its_tuning(self):
        from services.story_ranker.adapters import (
            LiteLLMReranker,
            OllamaEmbedder,
            build_embedder_for_spec,
            build_reranker_for_spec,
        )

        env = {
            **HOMEBRAIN_ENV,
            "OLLAMA_BASE_URL": "http://ollama.example.test:11434",
            "STORY_RANKER_HOMEBRAIN_API_KEY_FILE": "/run/secrets/story-ranker-homebrain-key",
        }
        reranker = build_reranker_for_spec(self.homebrain.reranker, env, cache_namespace=self.homebrain.id)
        self.assertIsInstance(reranker, LiteLLMReranker)
        self.assertEqual(reranker.model_alias, "homebrain-qwen-m4")
        self.assertEqual(reranker.api_key_file, "/run/secrets/story-ranker-homebrain-key")
        self.assertGreaterEqual(reranker.timeout_seconds, 30)
        self.assertEqual(reranker.workers, 1)
        self.assertEqual(reranker.cache_namespace, "homebrain-local")
        embedder = build_embedder_for_spec(self.homebrain.embedding, env, cache_namespace=self.homebrain.id)
        self.assertIsInstance(embedder, OllamaEmbedder)

    def test_it_is_unavailable_without_its_own_key_file_even_when_the_shared_key_exists(self):
        with tempfile.TemporaryDirectory() as tmp:
            shared_key = make_key_file(Path(tmp))
            env = {**HOMEBRAIN_ENV, "STORY_RANKER_LITELLM_API_KEY_FILE": str(shared_key)}
            with mock.patch.object(profiles_module, "_ollama_reachable", lambda base_url: True):
                available, code = check_profile_availability(
                    self.homebrain, env, gateway_probe=FakeGatewayProbe(None)
                )
            self.assertEqual((available, code), (False, REASON_LITELLM_KEY_MISSING))

    def test_it_is_unavailable_when_ollama_is_down_and_available_only_when_key_and_probe_pass(self):
        # Ollama down: the local embedding side fails first.
        available, code = check_profile_availability(self.homebrain, {**HOMEBRAIN_ENV, "OLLAMA_BASE_URL": "http://127.0.0.1:1"})
        self.assertEqual((available, code), (False, REASON_OLLAMA_UNREACHABLE))
        with tempfile.TemporaryDirectory() as tmp:
            key_file = Path(tmp) / "homebrain.key"
            key_file.write_text("sk-test-not-a-secret\n", encoding="ascii")
            key_file.chmod(0o600)
            env = {**HOMEBRAIN_ENV, "STORY_RANKER_HOMEBRAIN_API_KEY_FILE": str(key_file)}
            with mock.patch.object(profiles_module, "_ollama_reachable", lambda base_url: True):
                # Gateway unreachable: not available.
                probe = FakeGatewayProbe(REASON_GATEWAY_UNREACHABLE)
                available, code = check_profile_availability(self.homebrain, env, gateway_probe=probe)
                self.assertEqual((available, code), (False, REASON_GATEWAY_UNREACHABLE))
                self.assertEqual(probe.calls[0]["aliases"], ["homebrain-qwen-m4"])
                # Gateway healthy and listing the alias for this key: available.
                probe = FakeGatewayProbe(None)
                available, code = check_profile_availability(self.homebrain, env, gateway_probe=probe)
                self.assertEqual((available, code), (True, None))
                self.assertEqual(probe.calls[0]["aliases"], ["homebrain-qwen-m4"])

    def test_two_keys_on_one_gateway_do_not_share_a_failure_cooldown(self):
        clock = FakeClock()
        probe = profiles_module.GatewayProbe(clock=clock)

        def factory(_host, _port, _peer, _timeout):
            return FakeConnection(FakeResponse(200, {"data": [{"id": "homebrain-qwen-m4"}]}))

        self.assertIsNone(probe.probe(
            base_url="https://llm.example.test", api_key="sk-homebrain", private_peer=None,
            aliases=["homebrain-qwen-m4"], connection_factory=factory,
        ))

        def failing(_host, _port, _peer, _timeout):
            raise OSError("connection refused")

        # A different key on the same gateway has its own cooldown: it is still asked.
        self.assertEqual(probe.probe(
            base_url="https://llm.example.test", api_key="sk-mistral", private_peer=None,
            aliases=["story-embed"], connection_factory=failing,
        ), REASON_GATEWAY_UNREACHABLE)
        # ...and now that key is cooling down, while the homebrain key is not.
        self.assertEqual(probe.probe(
            base_url="https://llm.example.test", api_key="sk-mistral", private_peer=None,
            aliases=["story-embed"], connection_factory=factory,
        ), REASON_GATEWAY_UNREACHABLE)
        self.assertIsNone(probe.probe(
            base_url="https://llm.example.test", api_key="sk-homebrain", private_peer=None,
            aliases=["homebrain-qwen-m4"], connection_factory=factory,
        ))


class FakeClock:
    def __init__(self) -> None:
        self.now = 0.0

    def __call__(self) -> float:
        return self.now

    def advance(self, seconds: float) -> None:
        self.now += seconds


class FakeResponse:
    def __init__(self, status: int, payload: dict) -> None:
        self.status = status
        self._body = json.dumps(payload).encode("utf-8")

    def read(self, _size: int) -> bytes:
        return self._body


class FakeConnection:
    def __init__(self, response: FakeResponse) -> None:
        self._response = response
        self.requests: list[tuple] = []

    def request(self, method, path, body=None, headers=None) -> None:
        self.requests.append((method, path))

    def getresponse(self) -> FakeResponse:
        return self._response

    def close(self) -> None:
        pass


class GatewayProbeTests(unittest.TestCase):
    def test_a_healthy_gateway_lists_the_aliases_and_a_failure_cools_down(self):
        clock = FakeClock()
        probe = profiles_module.GatewayProbe(clock=clock)
        connections: list[FakeConnection] = []

        def factory(_host, _port, _peer, _timeout):
            connection = FakeConnection(FakeResponse(200, {"data": [{"id": "story-embed"}, {"id": "story-rerank"}]}))
            connections.append(connection)
            return connection

        self.assertIsNone(probe.probe(
            base_url="https://llm.example.test", api_key="sk-x", private_peer=None,
            aliases=["story-embed"], connection_factory=factory,
        ))
        self.assertEqual(connections[0].requests, [("GET", "/v1/models")])

        def failing_factory(_host, _port, _peer, _timeout):
            connections.append(FakeConnection(FakeResponse(200, {"data": []})))
            raise OSError("connection refused")

        self.assertEqual(probe.probe(
            base_url="https://llm.example.test", api_key="sk-x", private_peer=None,
            aliases=["story-embed"], connection_factory=failing_factory,
        ), REASON_GATEWAY_UNREACHABLE)
        calls_after_failure = len(connections)
        # While the FailureCooldown runs the gateway is not asked again.
        self.assertEqual(probe.probe(
            base_url="https://llm.example.test", api_key="sk-x", private_peer=None,
            aliases=["story-embed"], connection_factory=failing_factory,
        ), REASON_GATEWAY_UNREACHABLE)
        self.assertEqual(len(connections), calls_after_failure)
        clock.advance(601)  # past the first cooldown (600 s)
        probe.probe(
            base_url="https://llm.example.test", api_key="sk-x", private_peer=None,
            aliases=["story-embed"], connection_factory=failing_factory,
        )
        self.assertEqual(len(connections), calls_after_failure + 1)

    def test_a_rejected_key_and_an_unlisted_alias_have_their_own_codes(self):
        rejected = profiles_module.GatewayProbe(clock=FakeClock())
        self.assertEqual(rejected.probe(
            base_url="https://llm.example.test", api_key="sk-x", private_peer=None,
            aliases=["story-embed"],
            connection_factory=lambda *_: FakeConnection(FakeResponse(401, {})),
        ), profiles_module.REASON_GATEWAY_KEY_REJECTED)
        unlisted = profiles_module.GatewayProbe(clock=FakeClock())
        self.assertEqual(unlisted.probe(
            base_url="https://llm.example.test", api_key="sk-x", private_peer=None,
            aliases=["other-alias"],
            connection_factory=lambda *_: FakeConnection(FakeResponse(200, {"data": [{"id": "story-embed"}]})),
        ), REASON_LITELLM_NOT_CONFIGURED)


if __name__ == "__main__":
    unittest.main()
