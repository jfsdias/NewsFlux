from __future__ import annotations

import hashlib
import json
import math
import tempfile
import unittest
from pathlib import Path

from services.story_ranker import calibrate_profile
from services.story_ranker.calibrate_profile import (
    calibration_block,
    load_labeled_pairs,
    main,
    precision_at_k,
    score_labeled_pairs,
    suggest_thresholds,
    write_calibration,
)
from services.story_ranker.profiles import load_profiles


def fake_vector(text: str) -> list[float]:
    """Deterministic, non-degenerate vectors: identical titles get identical vectors, different
    titles get nearly orthogonal ones (hash bits as coordinates)."""
    digest = hashlib.sha256(text.encode("utf-8")).digest()
    bits = [(byte >> shift) & 1 for byte in digest for shift in range(8)]
    return [float(bit) * 2 - 1 for bit in bits[:64]]


class FakeEmbedder:
    def embed(self, titles):
        return [fake_vector(title) for title in titles]


class FakeReranker:
    """Scores like a perfect oracle: 4.0 when the labels say same, -4.0 otherwise (the labels are
    passed in), so the ranking is exactly the labeled ordering."""

    def __init__(self, pairs):
        self._truth = {self._key(a, b): 4.0 if same else -4.0 for a, b, same in pairs}

    @staticmethod
    def _key(left, right):
        return (left, right) if left <= right else (right, left)

    def score(self, pairs):
        return [self._truth[self._key(left, right)] for left, right in pairs]


# 12 same pairs first (by oracle score), then 8 different ones.
LABELED = [(f"Same headline {index}", f"Same story reworded {index}", True) for index in range(12)] + [
    (f"Different event {index}", f"Other event {index}", False) for index in range(8)
]


class LabeledPairsTests(unittest.TestCase):
    def test_the_default_labeled_set_is_the_golden_set(self):
        pairs = load_labeled_pairs()
        self.assertEqual(len(pairs), 60)
        self.assertTrue(all(isinstance(same, bool) for _, _, same in pairs))

    def test_a_labels_file_is_read(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "labels.json"
            path.write_text(json.dumps({"pairs": [{"a": "A", "b": "B", "same": True}]}), encoding="utf-8")
            self.assertEqual(load_labeled_pairs(str(path)), [("A", "B", True)])
            path.write_text(json.dumps({"pairs": [["A", "B", False]]}), encoding="utf-8")
            self.assertEqual(load_labeled_pairs(str(path)), [("A", "B", False)])
            path.write_text(json.dumps({"pairs": [{"a": "A", "b": "B", "same": "yes"}]}), encoding="utf-8")
            with self.assertRaises(ValueError):
                load_labeled_pairs(str(path))


class ScoringTests(unittest.TestCase):
    def test_score_labeled_pairs_ranks_by_mean_reranker_score(self):
        scored = score_labeled_pairs(LABELED, embedder=FakeEmbedder(), reranker=FakeReranker(LABELED))
        self.assertEqual([item["rank"] for item in scored], list(range(1, 21)))
        self.assertTrue(all(item["score"] == 4.0 for item in scored[:12]))
        self.assertTrue(all(item["score"] == -4.0 for item in scored[12:]))
        self.assertTrue(all(item["same"] for item in scored[:12]))
        precision = precision_at_k(scored, (10, 20))
        self.assertEqual(precision[10], 1.0)
        self.assertEqual(precision[20], 0.6)

    def test_precision_at_k_counts_only_the_top_k(self):
        scored = [
            {"same": True, "score": 3.0},
            {"same": False, "score": 2.0},
            {"same": True, "score": 1.0},
        ]
        self.assertEqual(precision_at_k(scored, (1, 2, 3)), {1: 1.0, 2: 0.5, 3: 2 / 3})

    def test_suggest_thresholds_picks_the_deepest_top_band_reaching_the_target(self):
        scored = score_labeled_pairs(LABELED, embedder=FakeEmbedder(), reranker=FakeReranker(LABELED))
        profile = load_profiles()[1]  # qwen-local
        suggestion = suggest_thresholds(scored, profile, ks=(10, 20, 50))
        self.assertTrue(suggestion["reached_target"])
        self.assertEqual(suggestion["max_rank"], 10.0)
        self.assertEqual(suggestion["min_score"], 4.0)
        # A set where only the top 3 are precise suggests nothing and keeps the profile's values.
        mixed = LABELED[:3] + [(f"Different {i}", f"Other {i}", False) for i in range(17)]
        scored = score_labeled_pairs(mixed, embedder=FakeEmbedder(), reranker=FakeReranker(mixed))
        suggestion = suggest_thresholds(scored, profile, ks=(10, 20))
        self.assertFalse(suggestion["reached_target"])
        self.assertEqual(suggestion["min_score"], profile.thresholds["min_score"])
        self.assertEqual(suggestion["max_rank"], profile.thresholds["max_rank"])

    def test_calibration_block_reports_p_at_10_and_p_at_20(self):
        scored = score_labeled_pairs(LABELED, embedder=FakeEmbedder(), reranker=FakeReranker(LABELED))
        block = calibration_block(scored, dataset="test set", today="2026-12-18")
        self.assertEqual(
            block,
            {"status": "calibrated", "dataset": "test set", "date": "2026-12-18",
             "precision_at_10": 1.0, "precision_at_20": 0.6},
        )


class WriteCalibrationTests(unittest.TestCase):
    def test_write_calibration_updates_only_the_named_profile(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "profiles.json"
            path.write_text(json.dumps({"version": 1, "profiles": [
                {"id": "a", "calibration": {"status": "provisional"}},
                {"id": "b", "calibration": {"status": "calibrated"}, "thresholds": {"min_score": 1.0}},
            ]}), encoding="utf-8")
            write_calibration(path, "b", {"status": "calibrated", "dataset": "R3C", "date": "2026-12-18",
                                           "precision_at_10": 0.9, "precision_at_20": 0.6})
            document = json.loads(path.read_text(encoding="utf-8"))
            self.assertEqual(document["profiles"][0]["calibration"], {"status": "provisional"})
            self.assertEqual(document["profiles"][1]["calibration"]["precision_at_10"], 0.9)
            self.assertEqual(document["profiles"][1]["thresholds"], {"min_score": 1.0})
            with self.assertRaises(ValueError):
                write_calibration(path, "missing", {})


class MainTests(unittest.TestCase):
    def test_main_with_fakes_prints_p_at_k_and_suggestions_without_touching_the_file(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "profiles.json"
            path.write_text(json.dumps({"version": 1, "profiles": [{
                "id": "fake",
                "label": "Fake",
                "locality": "local",
                "embedding": {"backend": "ollama"},
                "reranker": {"backend": "qwen"},
                "thresholds": {"min_score": 2.125, "max_rank": 10, "min_local_similarity": 0.2, "near_dup_min_cosine": 0.92},
                "calibration": {"status": "provisional", "dataset": "x", "date": "2026-12-18",
                                "precision_at_10": None, "precision_at_20": None},
            }]}), encoding="utf-8")

            def fake_factory(profile, environ, *, cache_namespace):
                class Runtime:
                    embedder = FakeEmbedder()
                    reranker = FakeReranker(LABELED)
                return Runtime()

            labels_path = Path(tmp) / "labels.json"
            labels_path.write_text(json.dumps({"pairs": [
                {"a": a, "b": b, "same": same} for a, b, same in LABELED
            ]}), encoding="utf-8")

            before = path.read_text(encoding="utf-8")
            code = main(
                ["--profile", "fake", "--labels", str(labels_path), "--profiles-file", str(path), "--write"],
                environ={},
                runtime_factory=fake_factory,
            )
            self.assertEqual(code, 0)
            after = json.loads(path.read_text(encoding="utf-8"))
            self.assertEqual(after["profiles"][0]["calibration"]["status"], "calibrated")
            self.assertEqual(after["profiles"][0]["calibration"]["precision_at_10"], 1.0)
            # Without --write the file is untouched.
            path.write_text(before, encoding="utf-8")
            code = main(["--profile", "fake", "--labels", str(labels_path), "--profiles-file", str(path)],
                        environ={}, runtime_factory=fake_factory)
            self.assertEqual(code, 0)
            self.assertEqual(path.read_text(encoding="utf-8"), before)
            # Unknown profile exits 2.
            self.assertEqual(main(["--profile", "nope", "--profiles-file", str(path)],
                                  environ={}, runtime_factory=fake_factory), 2)


if __name__ == "__main__":
    unittest.main()
