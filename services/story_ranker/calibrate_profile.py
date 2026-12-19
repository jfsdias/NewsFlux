"""Calibrate a story-ranker similarity profile against the existing labeled set (R3C).

Given a profile id from profiles.json and the labeled headline pairs, this tool embeds and re-ranks the
pairs with the profile's own backends, computes precision at k, suggests thresholds (min_score at the
deepest top band that still reaches the R3C precision target, max_rank that band) and, with --write,
stores the calibration block in profiles.json.

    python -m services.story_ranker.calibrate_profile --profile qwen-local
    python -m services.story_ranker.calibrate_profile --profile mistral-hosted --labels r3c_pairs.json --write

The default labeled set is the golden set in eval_reranker.py (60 invented pairs, none from a real
feed); --labels reads an R3C-style export: {"pairs": [{"a": ..., "b": ..., "same": true}, ...]}.

WARNING: run against a hosted provider (litellm) only deliberately — every pair is a paid call. That
is an operator action, never part of a PR or a test; the unit tests use fakes.
"""

from __future__ import annotations

import argparse
import json
import math
import os
import sys
from datetime import date
from pathlib import Path
from typing import Mapping, Sequence

from services.story_ranker.eval_reranker import GOLDEN_PAIRS
from services.story_ranker.profiles import PROFILES_PATH, Profile, load_profiles

DEFAULT_KS = (10, 20, 50)
# The R3C holdout reached P@10 = 90 %: only the top band is trusted for pairs without local evidence.
MIN_PRECISION_TOP_BAND = 0.9
DATASET_LABEL_DEFAULT = "R3C labeled pairs (eval_reranker golden set)"


def load_labeled_pairs(path: str | None = None) -> list[tuple[str, str, bool]]:
    """The labeled pairs: an R3C-style JSON file, or the golden set that ships with the service."""
    if path is None:
        return [(left, right, same) for left, right, same, _ in GOLDEN_PAIRS]
    document = json.loads(Path(path).read_text(encoding="utf-8"))
    raw_pairs = document.get("pairs") if isinstance(document, dict) else document
    if not isinstance(raw_pairs, list) or not raw_pairs:
        raise ValueError("the labels file must contain a non-empty pairs list")
    pairs: list[tuple[str, str, bool]] = []
    for raw in raw_pairs:
        if isinstance(raw, dict):
            left, right, same = raw.get("a"), raw.get("b"), raw.get("same")
        elif isinstance(raw, (list, tuple)) and len(raw) == 3:
            left, right, same = raw
        else:
            raise ValueError("every labeled pair must be {a, b, same} or [a, b, same]")
        if not isinstance(left, str) or not isinstance(right, str) or not isinstance(same, bool):
            raise ValueError("every labeled pair must be {a: str, b: str, same: bool}")
        pairs.append((left, right, same))
    return pairs


def _cosine(left: Sequence[float], right: Sequence[float]) -> float:
    dot = sum(a * b for a, b in zip(left, right, strict=True))
    norm_left = math.sqrt(sum(a * a for a in left))
    norm_right = math.sqrt(sum(b * b for b in right))
    if norm_left <= 0 or norm_right <= 0:
        raise ValueError("embedding vectors must have non-zero norm")
    return dot / (norm_left * norm_right)


def score_labeled_pairs(
    pairs: Sequence[tuple[str, str, bool]],
    *,
    embedder,
    reranker,
) -> list[dict]:
    """Rank the labeled pairs with the profile's embedder + reranker (mean of both directions)."""
    titles: list[str] = []
    seen: set[str] = set()
    for left, right, _ in pairs:
        for title in (left, right):
            if title not in seen:
                seen.add(title)
                titles.append(title)
    vectors = {title: vector for title, vector in zip(titles, embedder.embed(titles), strict=True)}

    scored: list[dict] = []
    ab = [(left, right) for left, right, _ in pairs]
    ba = [(right, left) for left, right in ab]
    scores_ab = reranker.score(ab)
    scores_ba = reranker.score(ba)
    for (left, right, same), score_ab, score_ba in zip(pairs, scores_ab, scores_ba, strict=True):
        scored.append(
            {
                "a": left,
                "b": right,
                "same": same,
                "cosine": _cosine(vectors[left], vectors[right]),
                "score": (float(score_ab) + float(score_ba)) / 2.0,
            }
        )
    scored.sort(key=lambda item: (-item["score"], item["a"], item["b"]))
    for rank, item in enumerate(scored, start=1):
        item["rank"] = rank
    return scored


def precision_at_k(scored: Sequence[Mapping], ks: Sequence[int]) -> dict[int, float]:
    """Precision of the top k ranked pairs against the labels, for each k."""
    total = len(scored)
    result: dict[int, float] = {}
    for k in ks:
        if k <= 0:
            raise ValueError("k must be positive")
        top = list(scored)[: min(k, total)]
        hits = sum(1 for item in top if item["same"])
        result[k] = hits / len(top) if top else 1.0
    return result


def suggest_thresholds(
    scored: Sequence[Mapping],
    profile: Profile,
    *,
    ks: Sequence[int] = DEFAULT_KS,
    min_precision: float = MIN_PRECISION_TOP_BAND,
) -> dict:
    """Suggest min_score / max_rank from the ranked labeled pairs.

    max_rank is the largest evaluated k whose precision still reaches the target; min_score is that
    band's lowest score (the boundary). min_local_similarity and near_dup_min_cosine are not derivable
    from pair labels alone, so the profile's current values are kept.
    """
    precision = precision_at_k(scored, ks)
    qualifying = [k for k in ks if precision[k] >= min_precision and k <= len(scored)]
    suggestion = {
        "precision_at_k": precision,
        "max_rank": profile.thresholds["max_rank"],
        "min_score": profile.thresholds["min_score"],
        "reached_target": bool(qualifying),
    }
    if qualifying:
        best_k = max(qualifying)
        suggestion["max_rank"] = float(best_k)
        suggestion["min_score"] = float(scored[best_k - 1]["score"])
    return suggestion


def calibration_block(scored: Sequence[Mapping], *, dataset: str, today: str | None = None) -> dict:
    precision = precision_at_k(scored, DEFAULT_KS)
    return {
        "status": "calibrated",
        "dataset": dataset,
        "date": today or date.today().isoformat(),
        "precision_at_10": round(precision.get(10, 1.0), 4),
        "precision_at_20": round(precision.get(20, 1.0), 4),
    }


def write_calibration(profiles_path: str | Path, profile_id: str, block: Mapping) -> None:
    """Write the calibration block into the versioned profiles.json, preserving everything else."""
    path = Path(profiles_path)
    document = json.loads(path.read_text(encoding="utf-8"))
    for profile in document.get("profiles", []):
        if profile.get("id") == profile_id:
            profile["calibration"] = dict(block)
            break
    else:
        raise ValueError(f"profile {profile_id!r} not found in {path}")
    path.write_text(json.dumps(document, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")


def main(
    argv: Sequence[str] | None = None,
    *,
    environ: Mapping[str, str] | None = None,
    runtime_factory=None,
) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--profile", required=True, help="profile id in profiles.json")
    parser.add_argument("--labels", help="R3C-style labeled pairs JSON (default: the golden set)")
    parser.add_argument("--profiles-file", default=None, help="profiles.json path (default: the versioned file)")
    parser.add_argument("--write", action="store_true", help="write the calibration block into profiles.json")
    parser.add_argument("--ks", default=",".join(str(k) for k in DEFAULT_KS), help="comma-separated k values")
    args = parser.parse_args(argv)

    values = os.environ if environ is None else environ
    profiles_path = args.profiles_file or values.get("STORY_RANKER_PROFILES_FILE") or PROFILES_PATH
    profile = next((item for item in load_profiles(profiles_path) if item.id == args.profile), None)
    if profile is None:
        print(f"PROFILE_UNKNOWN={args.profile}")
        return 2
    ks = tuple(int(part) for part in args.ks.split(",") if part.strip())

    pairs = load_labeled_pairs(args.labels)
    if runtime_factory is None:
        from services.story_ranker.server import build_profile_runtime

        runtime_factory = build_profile_runtime
    runtime = runtime_factory(profile, dict(values), cache_namespace=profile.id)
    scored = score_labeled_pairs(pairs, embedder=runtime.embedder, reranker=runtime.reranker)
    suggestion = suggest_thresholds(scored, profile, ks=ks)
    precision = suggestion["precision_at_k"]

    dataset = DATASET_LABEL_DEFAULT if args.labels is None else str(args.labels)
    block = calibration_block(scored, dataset=dataset)
    print(f"PROFILE={profile.id} PAIRS={len(scored)} SAME={sum(1 for item in scored if item['same'])}")
    for k in ks:
        print(f"P@{k}={precision.get(k, 1.0):.4f}")
    print(f"SUGGESTED_MIN_SCORE={suggestion['min_score']:.4f} SUGGESTED_MAX_RANK={suggestion['max_rank']:.0f}")
    print(
        "THRESHOLDS="
        + json.dumps(
            {
                "min_score": suggestion["min_score"],
                "max_rank": suggestion["max_rank"],
                "min_local_similarity": profile.thresholds["min_local_similarity"],
                "near_dup_min_cosine": profile.thresholds["near_dup_min_cosine"],
            }
        )
    )
    if args.write:
        write_calibration(profiles_path, profile.id, block)
        print(f"WROTE_CALIBRATION={profiles_path} STATUS={block['status']}")
    print("CALIBRATION=PASS" if suggestion["reached_target"] else "CALIBRATION=INFO")
    return 0


if __name__ == "__main__":
    sys.exit(main())
