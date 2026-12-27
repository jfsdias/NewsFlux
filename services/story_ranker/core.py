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

# Affinity (prominence phase 2b): for each candidate, the max cosine of its title embedding to
# any history title (the caller's starred / read-to-end titles). Titles only, no rerank, no LLM.
AFFINITY_CANDIDATE_LIMIT = 200
AFFINITY_HISTORY_LIMIT = 100
AFFINITY_TITLE_MAX_CHARS = 300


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
    return math.sqrt(math.sumprod(vector, vector))


def _cosine(left: Sequence[float], right: Sequence[float], left_norm: float, right_norm: float) -> float:
    # Norms are computed once per entry by the caller (same arithmetic, so the same float result);
    # recomputing them for every pair tripled the cost of the O(n^2) pair loop.
    return max(-1.0, min(1.0, math.sumprod(left, right) / (left_norm * right_norm)))


def _finite_scores(scores: Sequence[float], expected_count: int) -> list[float]:
    if len(scores) != expected_count:
        raise ValueError("reranker score count does not match candidates")
    values = [float(score) for score in scores]
    if not all(math.isfinite(value) for value in values):
        raise ValueError("reranker scores must be finite")
    return values


class RankingStopped(Exception):
    """Cooperative stop requested by the caller. `scores` has one item per requested pair, None where not scored."""

    def __init__(self, scores: Sequence[float | None] = ()) -> None:
        super().__init__()
        self.scores = list(scores)


class AffinityValidationError(ValueError):
    """A /v1/affinity request-shape violation carrying a machine-readable reason_code."""

    def __init__(self, reason_code: str, detail: str) -> None:
        super().__init__(detail)
        self.reason_code = reason_code


def _affinity_id(value: object, field: str) -> int:
    # Stricter than _positive_int (which passes any int through): affinity ids key the same-id
    # exclusion, so only a real positive JSON integer is accepted.
    if isinstance(value, bool) or not isinstance(value, int) or value <= 0:
        raise AffinityValidationError("ID_INVALID", f"{field} id must be a positive integer")
    return value


def normalize_title_items(
    items: object, *, field: str, max_items: int, id_required: bool = True
) -> list[dict]:
    """Validate one /v1/affinity list (`candidates` or `history`).

    Each item is an object with a non-empty `title` of at most AFFINITY_TITLE_MAX_CHARS characters
    (code points). `id` is required for candidates and optional for history: when the key is
    present it must be a positive, unique integer (used for the same-id exclusion) — an explicit
    `"id": null` is rejected like any other non-integer; when the key is absent the row simply has
    no id and no exclusion applies to it.
    """
    label = field.upper()
    if not isinstance(items, list):
        raise AffinityValidationError(f"{label}_INVALID", f"{field} must be a list")
    if len(items) > max_items:
        raise AffinityValidationError(
            f"{label}_TOO_MANY", f"{field} must contain at most {max_items} items"
        )
    normalized: list[dict] = []
    seen_ids: set[int] = set()
    for item in items:
        if not isinstance(item, dict):
            raise AffinityValidationError(f"{label}_INVALID", f"{field} must contain objects")
        if "id" in item:
            item_id = _affinity_id(item["id"], f"{field} id")
        elif id_required:
            raise AffinityValidationError("ID_INVALID", f"{field} id must be a positive integer")
        else:
            item_id = None
        title = item.get("title")
        if not isinstance(title, str) or not title.strip():
            raise AffinityValidationError("TITLE_INVALID", f"{field} title must be a non-empty string")
        if len(title) > AFFINITY_TITLE_MAX_CHARS:
            raise AffinityValidationError(
                "TITLE_TOO_LONG",
                f"{field} title must be at most {AFFINITY_TITLE_MAX_CHARS} characters",
            )
        if item_id is not None:
            if item_id in seen_ids:
                raise AffinityValidationError("ID_NOT_UNIQUE", f"{field} ids must be unique")
            seen_ids.add(item_id)
        normalized.append({"id": item_id, "title": title.strip()})
    return normalized


def affinity_scores(
    candidates: object,
    history: object,
    *,
    embedder: Embedder,
) -> list[dict]:
    """For each candidate, the max cosine of its title embedding to any history title.

    Titles only — the same privacy contract as /v1/rank and /v1/near-duplicates. History rows carry
    an `id` only when it is a real entry id; a row with the same id as the candidate is excluded
    from that candidate's max, a row without an id never is. Empty history answers every
    max_cosine as 0 without calling the embedder. No rerank, no LLM. The response keeps the
    candidates' request order; each row is {"id", "max_cosine"}.
    """
    candidate_records = normalize_title_items(
        candidates, field="candidates", max_items=AFFINITY_CANDIDATE_LIMIT
    )
    history_records = normalize_title_items(
        history, field="history", max_items=AFFINITY_HISTORY_LIMIT, id_required=False
    )
    if not candidate_records:
        return []
    if not history_records:
        return [{"id": record["id"], "max_cosine": 0.0} for record in candidate_records]

    # One embed call over the distinct titles (the embedder's LRU cache is keyed per title, so
    # shared titles between candidates and history are embedded once either way).
    titles = list(
        dict.fromkeys(
            [record["title"] for record in candidate_records]
            + [record["title"] for record in history_records]
        )
    )
    vectors = _validate_vectors(embedder.embed(titles), len(titles))
    norms = [_norm(vector) for vector in vectors]
    title_index = {title: index for index, title in enumerate(titles)}

    scores: list[dict] = []
    for record in candidate_records:
        candidate_index = title_index[record["title"]]
        best: float | None = None
        for history_record in history_records:
            if history_record["id"] is not None and history_record["id"] == record["id"]:
                continue
            history_index = title_index[history_record["title"]]
            cosine = _cosine(
                vectors[candidate_index],
                vectors[history_index],
                norms[candidate_index],
                norms[history_index],
            )
            best = cosine if best is None else max(best, cosine)
        # No eligible history row (empty history, or every row shares the candidate's id): 0.
        scores.append({"id": record["id"], "max_cosine": 0.0 if best is None else best})
    return scores


def score_both(candidates, pairs, interruptible, should_stop):
    """Keep both directions side by side, retaining only whole pairs after a cooperative stop."""
    both = [pair for a, b in pairs for pair in ((a, b), (b, a))]
    try:
        scores = interruptible(both, lambda ready: should_stop(ready // 2))
    except RankingStopped as stopped:
        scores = stopped.scores
        scored = [None not in scores[index:index + 2] for index in range(0, len(scores), 2)]
        if not any(scored):
            raise
        candidates = [candidate for candidate, done in zip(candidates, scored, strict=True) if done]
        scores = [score for index, score in enumerate(scores) if scored[index // 2]]
    scores = _finite_scores(scores, 2 * len(candidates))
    return candidates, [(a + b) / 2.0 for a, b in zip(scores[::2], scores[1::2], strict=True)]


def rank_story_candidates(
    entries: Sequence[dict],
    *,
    embedder: Embedder,
    reranker: Reranker,
    should_stop: Callable[[int], bool] | None = None,
    candidate_k: int = CANDIDATE_K,
    window_hours: int = PAIR_WINDOW_HOURS,
) -> list[dict]:
    """The closest cross-feed pairs, best reranker score first.

    `should_stop` is asked before each step, with the number of pairs that have their scores.
    When `should_stop` ends an interruptible reranker early, the answer ranks the pairs that were scored in both
    directions; the closest pairs go first, so those are the ones it has. With none, RankingStopped is raised.
    """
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

    def score_direction(pairs):
        if should_stop and should_stop(0):
            raise RankingStopped
        return _finite_scores(reranker.score(pairs), len(candidates))

    interruptible = getattr(reranker, "score_interruptible", None) if should_stop else None
    if interruptible:
        candidates, means = score_both(candidates, ab_pairs, interruptible, should_stop)
    else:
        scores_ab = score_direction(ab_pairs)
        scores_ba = score_direction([(b, a) for a, b in ab_pairs])
        means = [(a + b) / 2.0 for a, b in zip(scores_ab, scores_ba, strict=True)]
    for candidate, mean in zip(candidates, means, strict=True):
        candidate["reranker_score"] = mean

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
