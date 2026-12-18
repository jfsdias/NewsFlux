from __future__ import annotations

import json
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from services.story_ranker import profiles as profiles_module
from services.story_ranker.profiles import (
    REASON_LITELLM_NOT_CONFIGURED,
    REASON_OLLAMA_UNREACHABLE,
    ProfileRegistry,
    check_profile_availability,
    load_profiles,
    parse_profiles,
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
        self.assertEqual([profile.id for profile in profiles], ["mistral-hosted", "qwen-local"])
        for profile in profiles:
            self.assertEqual(set(profile.thresholds), set(profiles_module.THRESHOLD_FIELDS))
            self.assertIn(profile.locality, ("local", "hosted"))
            # near_dup_min_cosine stays in the profile, ready for the feed-triage PR to consume.
            self.assertEqual(profile.thresholds["near_dup_min_cosine"], 0.92)
        hosted, local = profiles
        self.assertEqual(hosted.locality, "hosted")
        self.assertEqual(hosted.calibration["status"], "provisional")
        self.assertEqual(local.locality, "local")
        self.assertEqual(local.calibration["status"], "calibrated")
        self.assertEqual(local.calibration["precision_at_10"], 0.9)
        self.assertEqual(local.calibration["precision_at_20"], 0.6)
        # No secrets: aliases are referenced by environment variable name only.
        raw = Path(profiles_module.PROFILES_PATH).read_text(encoding="utf-8")
        self.assertNotIn("API_KEY", raw)
        self.assertNotIn("password", raw.lower())

    def test_schema_violations_are_rejected(self):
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
        ]
        for document in bad_docs:
            with self.subTest(json.dumps(document)[:120]):
                with self.assertRaises(ValueError):
                    parse_profiles(document)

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

    def test_from_env_defaults_match_the_legacy_backends_so_behavior_is_unchanged(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "profiles.json"
            path.write_text(json.dumps(VALID_DOC), encoding="utf-8")
            # ollama + qwen (the deploy defaults) resolve to the local profile.
            registry = ProfileRegistry.from_env({"STORY_RANKER_PROFILES_FILE": str(path)})
            self.assertEqual(registry.default_id, "qwen-local")
            # litellm + litellm resolves to the hosted profile.
            registry = ProfileRegistry.from_env({
                "STORY_RANKER_PROFILES_FILE": str(path),
                "STORY_RANKER_EMBEDDING_BACKEND": "litellm",
                "STORY_RANKER_RERANKER_BACKEND": "litellm",
            })
            self.assertEqual(registry.default_id, "mistral-hosted")
            # An explicit default wins, but must be active.
            registry = ProfileRegistry.from_env({
                "STORY_RANKER_PROFILES_FILE": str(path),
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

    def test_active_filter_and_public_document(self):
        registry = ProfileRegistry(
            parse_profiles(VALID_DOC), ["mistral-hosted"], "mistral-hosted"
        )
        self.assertIsNone(registry.get("qwen-local"))
        document = registry.public_document({"mistral-hosted": (False, "motivo")})
        self.assertEqual(document["default"], "mistral-hosted")
        self.assertEqual(len(document["profiles"]), 1)
        entry = document["profiles"][0]
        self.assertEqual((entry["available"], entry["reason"]), (False, "motivo"))
        self.assertEqual(set(entry), {"id", "label", "locality", "available", "reason", "calibration", "thresholds"})
        document = registry.public_document({"mistral-hosted": (True, None)})
        self.assertNotIn("reason", document["profiles"][0])


class AvailabilityTests(unittest.TestCase):
    def setUp(self):
        self.local = parse_profiles(VALID_DOC)[0]
        self.hosted = parse_profiles(VALID_DOC)[1]

    def test_hosted_profile_without_litellm_env_is_unavailable_with_a_readable_reason(self):
        available, reason = check_profile_availability(self.hosted, {})
        self.assertEqual((available, reason), (False, REASON_LITELLM_NOT_CONFIGURED))
        available, reason = check_profile_availability(self.hosted, {
            "STORY_RANKER_LITELLM_BASE_URL": "https://llm.example.test",
            "STORY_RANKER_EMBEDDING_MODEL_ALIAS": "embed",
            "STORY_RANKER_RERANKER_MODEL_ALIAS": "rank",
            # key file still missing
        })
        self.assertEqual((available, reason), (False, REASON_LITELLM_NOT_CONFIGURED))
        available, reason = check_profile_availability(self.hosted, {
            "STORY_RANKER_LITELLM_BASE_URL": "https://llm.example.test",
            "STORY_RANKER_EMBEDDING_MODEL_ALIAS": "embed",
            "STORY_RANKER_RERANKER_MODEL_ALIAS": "rank",
            "STORY_RANKER_LITELLM_API_KEY_FILE": "/run/secrets/key",
        })
        self.assertEqual((available, reason), (True, None))

    def test_local_profile_probes_ollama_reachability(self):
        # Nothing listens on this port in the test environment.
        available, reason = check_profile_availability(self.local, {"OLLAMA_BASE_URL": "http://127.0.0.1:1"})
        self.assertEqual((available, reason), (False, REASON_OLLAMA_UNREACHABLE))

    def test_local_profile_checks_the_reranker_snapshot_presence(self):
        with mock.patch.object(profiles_module, "_ollama_reachable", lambda base_url: True), \
                mock.patch.object(profiles_module, "_local_reranker_snapshot_present", lambda: False):
            available, reason = check_profile_availability(self.local, {})
        self.assertEqual((available, reason), (False, profiles_module.REASON_LOCAL_RERANKER_MISSING))


if __name__ == "__main__":
    unittest.main()
