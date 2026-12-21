from __future__ import annotations

import math
import os
from datetime import datetime
from itertools import combinations
from typing import Callable, Mapping, Protocol, Sequence

CANDIDATE_K = 250
# Aligned with the Home story window (src/utils/home-story-window.js): pairs further apart can never
# be one Home story, so they are not candidates either.
PAIR_WINDOW_HOURS = 24

# Near-duplicate detection (feed triage, L2): cosine of title embeddings, same feed included.
NEAR_DUP_MIN_COSINE = 0.92
NEAR_DUP_MIN_COSINE_RANGE = (0.80, 0.99)
NEAR_DUP_MIN_COSINE_ENV = "STORY_RANKER_NEAR_DUP_MIN_COSINE"
NEAR_DUP_WINDOW_HOURS = 72
NEAR_DUP_TOP_K = 400
# The endpoint reports raw pairs down to this floor; the client groups only at the active
# profile's near_dup_min_cosine and sends the [floor, threshold) band to the triage LLM review.
NEAR_DUP_REVIEW_FLOOR = 0.85


def near_duplicate_min_cosine(environ: Mapping[str, str] | None = None) -> float:
    """The cosine floor for near-duplicate pairs, from STORY_RANKER_NEAR_DUP_MIN_COSINE (default 0.92).

    Only the closed range 0.80-0.99 is accepted; anything else fails fast at startup instead of
    silently running with an unreviewed threshold.
    """
    values = os.environ if environ is None else environ
    raw = values.get(NEAR_DUP_MIN_COSINE_ENV)
    if raw is None or not raw.strip():
        return NEAR_DUP_MIN_COSINE
    try:
        value = float(raw)
    except ValueError:
        raise ValueError(
            f"{NEAR_DUP_MIN_COSINE_ENV} must be a number in {NEAR_DUP_MIN_COSINE_RANGE}"
        ) from None
    low, high = NEAR_DUP_MIN_COSINE_RANGE
    if not low <= value <= high or not math.isfinite(value):
        raise ValueError(f"{NEAR_DUP_MIN_COSINE_ENV} must be within {NEAR_DUP_MIN_COSINE_RANGE}")
    return value


class Embedder(Protocol):
    def embed(self, titles: Sequence[str]) -> Sequence[Sequence[float]]: ...


class Reranker(Protocol):
    def score(self, pairs: Sequence[tuple[str, str]]) -> Sequence[float]: ...


def _positive_int(value, field: str) -> int:
    if isinstance(value, bool):
        raise ValueError(f"{field} must be a positive integer")
    try:
        numeric = int(value)
    except (TypeError, ValueError) as exc:
        raise ValueError(f"{field} must be a positive integer") from exc
    if numeric <= 0 or str(numeric) != str(value).strip():
        if not isinstance(value, int):
            raise ValueError(f"{field} must be a positive integer")
    return numeric


def _timestamp(value: object) -> float:
    if not isinstance(value, str) or not value:
        raise ValueError("published_at must be an ISO-8601 string")
    try:
        parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError as exc:
        raise ValueError("published_at must be an ISO-8601 string") from exc
    if parsed.tzinfo is None:
        raise ValueError("published_at must include a timezone")
    return parsed.timestamp()


def normalize_entries(entries: Sequence[dict]) -> list[dict]:
    normalized: list[dict] = []
    seen_ids: set[int] = set()
    for entry in entries:
        if not isinstance(entry, dict):
            raise ValueError("entries must contain objects")
        entry_id = _positive_int(entry.get("id"), "id")
        feed_id = _positive_int(entry.get("feed_id"), "feed_id")
        title = entry.get("title")
        if not isinstance(title, str) or not title.strip():
            raise ValueError("title must be a non-empty string")
        published_at = entry.get("published_at")
        published_ts = _timestamp(published_at)
        if entry_id in seen_ids:
            raise ValueError("entry ids must be unique")
        seen_ids.add(entry_id)
        normalized.append(
            {
                "id": entry_id,
                "feed_id": feed_id,
                "published_at": published_at,
                "published_ts": published_ts,
                "title": title.strip(),
            }
        )
    return normalized


def _validate_vectors(vectors: Sequence[Sequence[float]], expected_count: int) -> list[list[float]]:
    if len(vectors) != expected_count:
        raise ValueError("embedding vector count does not match entries")
    normalized: list[list[float]] = []
    dimension: int | None = None
    for vector in vectors:
        values = [float(value) for value in vector]
        if not values or not all(math.isfinite(value) for value in values):
            raise ValueError("embedding vectors must contain finite values")
        if dimension is None:
            dimension = len(values)
        elif len(values) != dimension:
            raise ValueError("embedding vectors must use one dimension")
        if math.sqrt(sum(value * value for value in values)) <= 0:
            raise ValueError("embedding vectors must have non-zero norm")
        normalized.append(values)
    return normalized


def _norm(vector: Sequence[float]) -> float:
    return math.sqrt(sum(value * value for value in vector))


def _cosine(left: Sequence[float], right: Sequence[float], left_norm: float, right_norm: float) -> float:
    # Norms are computed once per entry by the caller (same arithmetic, so the same float result);
    # recomputing them for every pair tripled the cost of the O(n^2) pair loop.
    dot = sum(a * b for a, b in zip(left, right, strict=True))
    return max(-1.0, min(1.0, dot / (left_norm * right_norm)))


def _finite_scores(scores: Sequence[float], expected_count: int) -> list[float]:
    if len(scores) != expected_count:
        raise ValueError("reranker score count does not match candidates")
    values = [float(score) for score in scores]
    if not all(math.isfinite(value) for value in values):
        raise ValueError("reranker scores must be finite")
    return values


class RankingStopped(Exception):
    """Cooperative stop requested by the caller."""


def rank_story_candidates(
    entries: Sequence[dict],
    *,
    embedder: Embedder,
    reranker: Reranker,
    should_stop: Callable[[], bool] | None = None,
    candidate_k: int = CANDIDATE_K,
    window_hours: int = PAIR_WINDOW_HOURS,
) -> list[dict]:
    if candidate_k <= 0:
        raise ValueError("candidate_k must be positive")
    if window_hours <= 0:
        raise ValueError("window_hours must be positive")

    records = normalize_entries(entries)
    if len(records) < 2:
        return []

    vectors = _validate_vectors(embedder.embed([record["title"] for record in records]), len(records))
    norms = [_norm(vector) for vector in vectors]
    window_seconds = window_hours * 60 * 60
    candidates: list[dict] = []

    for left_index, right_index in combinations(range(len(records)), 2):
        left = records[left_index]
        right = records[right_index]
        if left["feed_id"] == right["feed_id"]:
            continue
        if abs(left["published_ts"] - right["published_ts"]) > window_seconds:
            continue

        if left["id"] <= right["id"]:
            entry_a, entry_b = left, right
            index_a, index_b = left_index, right_index
        else:
            entry_a, entry_b = right, left
            index_a, index_b = right_index, left_index

        pair_key = f'{entry_a["id"]}:{entry_b["id"]}'
        candidates.append(
            {
                "pair_key": pair_key,
                "entry_a_id": entry_a["id"],
                "entry_b_id": entry_b["id"],
                "title_a": entry_a["title"],
                "title_b": entry_b["title"],
                "qwen_score": _cosine(vectors[index_a], vectors[index_b], norms[index_a], norms[index_b]),
            }
        )

    candidates.sort(
        key=lambda candidate: (
            -candidate["qwen_score"],
            candidate["pair_key"],
        )
    )
    candidates = candidates[:candidate_k]
    if not candidates:
        return []

    for qwen_rank, candidate in enumerate(candidates, start=1):
        candidate["qwen_rank"] = qwen_rank

    ab_pairs = [(candidate["title_a"], candidate["title_b"]) for candidate in candidates]
    ba_pairs = [(right, left) for left, right in ab_pairs]

    def score_direction(pairs):
        if should_stop and should_stop():
            raise RankingStopped
        interruptible = getattr(reranker, "score_interruptible", None)
        scores = interruptible(pairs, should_stop) if should_stop and interruptible else reranker.score(pairs)
        return _finite_scores(scores, len(candidates))

    scores_ab = score_direction(ab_pairs)
    scores_ba = score_direction(ba_pairs)
    for candidate, score_ab, score_ba in zip(candidates, scores_ab, scores_ba, strict=True):
        candidate["reranker_score"] = (score_ab + score_ba) / 2.0

    candidates.sort(
        key=lambda candidate: (
            -candidate["reranker_score"],
            candidate["qwen_rank"],
            candidate["pair_key"],
        )
    )

    return [
        {
            "entry_a_id": candidate["entry_a_id"],
            "entry_b_id": candidate["entry_b_id"],
            "rank": rank,
            "qwen_score": candidate["qwen_score"],
            "reranker_score": candidate["reranker_score"],
        }
        for rank, candidate in enumerate(candidates, start=1)
    ]


def find_near_duplicates(
    entries: Sequence[dict],
    *,
    embedder: Embedder,
    min_cosine: float = NEAR_DUP_MIN_COSINE,
    window_hours: int = NEAR_DUP_WINDOW_HOURS,
    top_k: int = NEAR_DUP_TOP_K,
) -> list[dict]:
    """Pairs of entries whose titles are near-identical by embedding cosine (feed triage, L2).

    Unlike `rank_story_candidates` this includes same-feed pairs, uses a 72 h window and never
    reranks: the answer is the raw cosine. Only `id, feed_id, published_at, title` are read, the
    same privacy contract as /v1/rank. The result is deterministic: sorted by cosine desc, then
    pair key, capped at `top_k` pairs, each reported as entry_a_id < entry_b_id.
    """
    if not math.isfinite(min_cosine):
        raise ValueError("min_cosine must be finite")
    if window_hours <= 0:
        raise ValueError("window_hours must be positive")
    if top_k <= 0:
        raise ValueError("top_k must be positive")

    records = normalize_entries(entries)
    if len(records) < 2:
        return []

    vectors = _validate_vectors(embedder.embed([record["title"] for record in records]), len(records))
    norms = [_norm(vector) for vector in vectors]
    window_seconds = window_hours * 60 * 60
    pairs: list[dict] = []

    for left_index, right_index in combinations(range(len(records)), 2):
        left = records[left_index]
        right = records[right_index]
        if abs(left["published_ts"] - right["published_ts"]) > window_seconds:
            continue

        if left["id"] <= right["id"]:
            entry_a, entry_b = left, right
            index_a, index_b = left_index, right_index
        else:
            entry_a, entry_b = right, left
            index_a, index_b = right_index, left_index

        cosine = _cosine(vectors[index_a], vectors[index_b], norms[index_a], norms[index_b])
        if cosine < min_cosine:
            continue
        pairs.append(
            {
                "pair_key": f'{entry_a["id"]}:{entry_b["id"]}',
                "entry_a_id": entry_a["id"],
                "entry_b_id": entry_b["id"],
                "cosine": cosine,
            }
        )

    pairs.sort(key=lambda pair: (-pair["cosine"], pair["pair_key"]))
    return [
        {
            "entry_a_id": pair["entry_a_id"],
            "entry_b_id": pair["entry_b_id"],
            "cosine": pair["cosine"],
        }
        for pair in pairs[:top_k]
    ]
