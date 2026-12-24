import math
import random
import unittest

from services.story_ranker.core import rank_story_candidates


class FakeEmbedder:
    def __init__(self, vectors_by_title):
        self.vectors_by_title = vectors_by_title
        self.calls = []

    def embed(self, titles):
        self.calls.append(list(titles))
        return [self.vectors_by_title[title] for title in titles]


class FakeReranker:
    def __init__(self, scores):
        self.scores = iter(scores)
        self.calls = []

    def score(self, pairs):
        pairs = list(pairs)
        self.calls.append(pairs)
        return [next(self.scores) for _ in pairs]


class StoryRankerCoreTests(unittest.TestCase):
    def test_filters_same_feed_and_pairs_outside_24_hours(self):
        entries = [
            {"id": 1, "feed_id": 10, "published_at": "2026-10-20T00:00:00Z", "title": "A"},
            {"id": 2, "feed_id": 10, "published_at": "2026-10-28T00:00:00Z", "title": "B"},
            {"id": 3, "feed_id": 20, "published_at": "2026-10-20T02:00:00Z", "title": "C"},
            {"id": 4, "feed_id": 10, "published_at": "2026-10-28T01:00:01Z", "title": "D"},
            # One second beyond 24 hours from C (and 26 hours from A): never a candidate.
            {"id": 5, "feed_id": 30, "published_at": "2026-10-21T02:00:01Z", "title": "E"},
        ]
        embedder = FakeEmbedder(
            {
                "A": [1.0, 0.0],
                "B": [1.0, 0.0],
                "C": [1.0, 0.0],
                "D": [1.0, 0.0],
                "E": [1.0, 0.0],
            }
        )
        reranker = FakeReranker([2.0, 4.0])

        result = rank_story_candidates(entries, embedder=embedder, reranker=reranker)

        self.assertEqual(len(result), 1)
        self.assertEqual((result[0]["entry_a_id"], result[0]["entry_b_id"]), (1, 3))

    def test_uses_embedding_similarity_for_top_k_then_symmetric_reranking(self):
        entries = [
            {"id": 1, "feed_id": 10, "published_at": "2026-10-20T00:00:00Z", "title": "A"},
            {"id": 2, "feed_id": 20, "published_at": "2026-10-20T01:00:00Z", "title": "B"},
            {"id": 3, "feed_id": 30, "published_at": "2026-10-20T02:00:00Z", "title": "C"},
        ]
        embedder = FakeEmbedder(
            {
                "A": [1.0, 0.0],
                "B": [0.9, 0.1],
                "C": [0.0, 1.0],
            }
        )
        # For candidate_k=2 the core scores two AB pairs, then the same two BA pairs.
        reranker = FakeReranker([2.0, 8.0, 6.0, 4.0])

        result = rank_story_candidates(
            entries,
            embedder=embedder,
            reranker=reranker,
            candidate_k=2,
        )

        self.assertEqual(len(result), 2)
        self.assertEqual(len(reranker.calls), 2)
        self.assertEqual(reranker.calls[1], [(b, a) for a, b in reranker.calls[0]])
        # Means are 4.0 and 6.0, so the second embedding candidate must become rank 1.
        self.assertEqual(result[0]["reranker_score"], 6.0)
        self.assertEqual(result[0]["rank"], 1)
        self.assertEqual(result[1]["reranker_score"], 4.0)
        self.assertEqual(result[1]["rank"], 2)

    def test_reproduces_r3c_string_pair_key_tie_breaking(self):
        entries = [
            {"id": 2, "feed_id": 10, "published_at": "2026-10-20T00:00:00Z", "title": "A"},
            {"id": 10, "feed_id": 20, "published_at": "2026-10-20T01:00:00Z", "title": "B"},
            {"id": 11, "feed_id": 30, "published_at": "2026-10-20T02:00:00Z", "title": "C"},
        ]
        embedder = FakeEmbedder({"A": [1.0, 0.0], "B": [1.0, 0.0], "C": [1.0, 0.0]})
        reranker = FakeReranker([1.0, 1.0, 1.0, 1.0])

        result = rank_story_candidates(
            entries,
            embedder=embedder,
            reranker=reranker,
            candidate_k=2,
        )

        self.assertEqual(
            [(row["entry_a_id"], row["entry_b_id"]) for row in result],
            [(10, 11), (2, 10)],
        )

    def test_output_contains_ranking_only_not_story_identity_decisions(self):
        entries = [
            {"id": 1, "feed_id": 10, "published_at": "2026-10-20T00:00:00Z", "title": "A"},
            {"id": 2, "feed_id": 20, "published_at": "2026-10-20T01:00:00Z", "title": "B"},
        ]
        embedder = FakeEmbedder({"A": [1.0, 0.0], "B": [1.0, 0.0]})
        reranker = FakeReranker([3.0, 5.0])

        [candidate] = rank_story_candidates(entries, embedder=embedder, reranker=reranker)

        self.assertEqual(
            set(candidate),
            {"entry_a_id", "entry_b_id", "rank", "qwen_score", "reranker_score"},
        )
        self.assertNotIn("same_story", candidate)
        self.assertNotIn("merge", candidate)
        self.assertNotIn("label", candidate)


if __name__ == "__main__":
    unittest.main()


def legacy_cosine(left, right):
    """The pair similarity as computed before norms were cached per entry."""
    dot = sum(a * b for a, b in zip(left, right, strict=True))
    left_norm = math.sqrt(sum(value * value for value in left))
    right_norm = math.sqrt(sum(value * value for value in right))
    return dot / (left_norm * right_norm)


class CachedNormTests(unittest.TestCase):
    def test_cached_norms_and_sumprod_give_the_same_scores_and_ranking(self):
        generator = random.Random(20261207)
        titles = [f"title {index}" for index in range(40)]
        vectors = {title: [generator.gauss(0, 1) for _ in range(64)] for title in titles}
        entries = [
            {
                "id": index + 1,
                "feed_id": 1 + index % 7,
                "published_at": f"2026-10-20T{index % 24:02d}:00:00Z",
                "title": title,
            }
            for index, title in enumerate(titles)
        ]
        candidate_k = 50
        ranked = rank_story_candidates(
            entries,
            embedder=FakeEmbedder(vectors),
            reranker=FakeReranker([0.0] * (2 * candidate_k)),
            candidate_k=candidate_k,
        )

        by_id = {entry["id"]: entry for entry in entries}
        expected = sorted(
            (
                (-legacy_cosine(vectors[a["title"]], vectors[b["title"]]), f"{a['id']}:{b['id']}")
                for a in entries
                for b in entries
                if a["id"] < b["id"] and a["feed_id"] != b["feed_id"]
            )
        )[:candidate_k]
        self.assertEqual(len(ranked), candidate_k)
        # Equal reranker scores keep the embedding order, so the ranks follow the legacy cosine.
        self.assertEqual(
            [f"{item['entry_a_id']}:{item['entry_b_id']}" for item in ranked],
            [pair_key for _, pair_key in expected],
        )
        for item in ranked:
            left = by_id[item["entry_a_id"]]["title"]
            right = by_id[item["entry_b_id"]]["title"]
            # Only the last digit may differ: math.sumprod rounds once, at the end.
            self.assertAlmostEqual(item["qwen_score"], legacy_cosine(vectors[left], vectors[right]), places=14)
