"""The golden-set check itself: its metrics, its data and its verdict. No network is used."""

from __future__ import annotations

import contextlib
import io
import json
import unittest
from unittest import mock

from services.story_ranker import eval_reranker
from services.story_ranker.eval_reranker import GOLDEN_PAIRS, evaluate
from services.story_ranker.tests.test_litellm_reranker import FakeChat, reranker


class EvaluateTests(unittest.TestCase):
    def test_precision_and_recall_from_hand_worked_cases(self):
        # labels: same, same, different, different; predicted: same, different, same, different
        result = evaluate([True, True, False, False], [3.0, -3.0, 3.0, -3.0])
        self.assertEqual((result["precision"], result["recall"], result["wrong"]), (0.5, 0.5, [1, 2]))
        self.assertFalse(result["passed"])
        self.assertTrue(evaluate([True, False], [3.0, -3.0])["passed"])

    def test_the_threshold_is_the_readers_and_is_strict(self):
        self.assertEqual(evaluate([True], [2.125])["recall"], 0.0)
        self.assertEqual(evaluate([True], [2.126])["recall"], 1.0)


class GoldenSetTests(unittest.TestCase):
    def test_sixty_distinct_pairs_with_both_answers_in_every_hard_category(self):
        self.assertEqual(len(GOLDEN_PAIRS), 60)
        self.assertEqual(len({(left, right) for left, right, _, _ in GOLDEN_PAIRS}), 60)
        self.assertEqual(sum(same for _, _, same, _ in GOLDEN_PAIRS), 24)
        categories = {category for _, _, _, category in GOLDEN_PAIRS}
        self.assertEqual(categories, {"common", "cross-language", "topic", "same-entity", "follow-up", "framing", "near-duplicate"})
        for left, right, _, _ in GOLDEN_PAIRS:
            self.assertTrue(left.strip() and right.strip() and left != right)


class MainTests(unittest.TestCase):
    def run_main(self, fake):
        out = io.StringIO()
        with mock.patch.object(eval_reranker, "build_reranker", lambda: reranker(fake)), contextlib.redirect_stdout(out):
            code = eval_reranker.main()
        return code, out.getvalue()

    def test_a_reranker_that_matches_the_labels_passes(self):
        truth = {f"A: {' '.join(a.split())} || B: {' '.join(b.split())}": same for a, b, same, _ in GOLDEN_PAIRS}
        truth.update({f"A: {' '.join(b.split())} || B: {' '.join(a.split())}": same for a, b, same, _ in GOLDEN_PAIRS})

        def oracle(lines):
            return json.dumps({"same": [n for n, line in enumerate(lines, 1) if truth[line.split(". ", 1)[1]]]})

        code, out = self.run_main(FakeChat(reply=oracle))
        self.assertEqual(code, 0, out)
        self.assertIn("EVAL=PASS", out)

    def test_a_reranker_that_calls_everything_the_same_fails(self):
        code, out = self.run_main(FakeChat(reply=lambda lines: json.dumps({"same": list(range(1, len(lines) + 1))})))
        self.assertEqual(code, 1)
        self.assertIn("EVAL=FAIL", out)
        self.assertIn("WRONG same-entity", out)


if __name__ == "__main__":
    unittest.main()
