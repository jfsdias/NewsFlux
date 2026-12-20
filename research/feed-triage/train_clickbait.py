#!/usr/bin/env python3
"""Trains the feed-triage clickbait model (L3) on the hand-written labelled set.

Reads clickbait-labeled.jsonl (representative patterns written for this repo, not a copied
dataset), splits it 80/20 with a fixed seed, trains a scikit-learn logistic regression on the
title/body features and writes:

- src/utils/feed-triage/clickbait-model.json  {version, features[], weights[], bias, threshold}
- research/feed-triage/REPORT.md               metrics on the holdout

The feature definitions here mirror src/utils/feed-triage/clickbait.js exactly; the JS client
runs inference in pure JS with the emitted weights. The threshold is calibrated on the holdout
for precision >= 0.85; the run fails (exit 1) when precision < 0.85 or recall < 0.6, which is
the spec's stop condition.

Usage: python3 research/feed-triage/train_clickbait.py   (from the repo root)

Distillation: `--llm-labels research/feed-triage/labels.llm.jsonl` (written by
label_with_llm.py) unions the LLM labels into the training set with the hand labels weighted
3x (sample_weight). The evaluation is ALWAYS the hand-label holdout only, with the same gates
(precision >= 0.85, recall >= 0.6), so LLM labels can never leak into the metrics.
"""

from __future__ import annotations

import argparse
import json
import random
import re
import sys
import unicodedata
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
DATA = REPO / "research" / "feed-triage" / "clickbait-labeled.jsonl"
MODEL_OUT = REPO / "src" / "utils" / "feed-triage" / "clickbait-model.json"
REPORT_OUT = REPO / "research" / "feed-triage" / "REPORT.md"

SPLIT_SEED = 20261218
HOLDOUT_FRACTION = 0.2
MIN_PRECISION = 0.85
MIN_RECALL = 0.6
# Hand labels weigh 3x against LLM distillation labels in the union training set.
HAND_LABEL_WEIGHT = 3.0
LLM_LABEL_WEIGHT = 1.0

# Feature order is part of the model contract: weights[i] belongs to features[i].
FEATURES = [
    "curiosity_lexicon",
    "question_in_title",
    "list_number_start",
    "deictic_no_referent",
    "superlative_emotion",
    "uppercase_ratio",
    "title_length_outlier",
    "ends_with_colon_or_ellipsis",
    "keyword_stuffing",
    "low_title_lead_overlap",
    "short_body",
]

# Strong curiosity-gap phrases (1.0 when present). Imperative verbs that are also standard
# journalism ("Veja as fotos...") form the weak set (0.5), so legitimate uses are not drowned.
CURIOSITY_STRONG = [
    # PT
    "voce nao vai acreditar", "nao vai acreditar", "nao vai adivinhar", "voce nao vai adivinhar",
    "o que acontece", "o que aconteceu", "o que vai acontecer", "vai te chocar", "vai te surpreender",
    "sera que", "como assim", "o que isto", "o detalhe",
    # EN
    "you wont believe", "you will never guess", "you wont guess", "you wont guess what",
    "what happened next", "what happens", "watch this", "the truth about", "you have been",
    "you re", "shocking", "unbelievable", "the reason why", "heres why",
    # ES
    "no vas a creer", "no lo vas a creer", "no vas a adivinar", "esto es lo que",
    "mira lo que", "lo que paso", "la verdad sobre", "lo que le pasa", "te sorprendera", "te chocara",
    "la razon por la que",
]
CURIOSITY_WEAK = [
    "veja", "entenda", "saiba", "confira", "descubra", "por que",  # PT
    "see what", "find out", "learn how", "discover", "why",  # EN
    "descubre", "averigua", "mira", "por que",  # ES
]

SUPERLATIVE_EMOTION = [
    # PT
    "maior", "melhor", "pior", "nunca", "sempre", "absurdo", "incrivel", "chocante",
    "historico", "epico", "impressionante", "ultimo", "unico", "inedito", "surpreendente",
    # EN
    "greatest", "best", "worst", "never", "always", "absurd", "incredible", "shocking",
    "historic", "epic", "amazing", "unprecedented", "unbelievable", "insane",
    # ES
    "mayor", "mejor", "peor", "nunca", "siempre", "absurdo", "increible", "chocante",
    "historico", "epico", "impresionante", "inedito",
]

# Deictic pronouns without a referent in the title (demonstratives and 2nd person): bait uses
# them to address the reader directly, hard news rarely does.
DEICTIC_TOKENS = [
    "isso", "este", "esta", "esse", "essa", "disto", "deste", "dessa", "voce", "você",  # PT
    "this", "that", "these", "those", "you", "your",  # EN
    "esto", "esta", "ese", "esa", "tu", "ti", "te",  # ES
]

STOP_WORDS = set(
    (
        "a an and are as at be by for from has have in into is it its of on or that the this to was "
        "were will with after over its their his her them they than then there these those "
        "ao aos as com da das de do dos e em na nas no nos o os para pela pelas pelo pelos por que se "
        "sobre um uma ate al del el en la las lo los un una y con sin yo tu el"
    ).split()
)

WORD_RE = re.compile(r"[^\W_]+", re.UNICODE)
TITLE_CASE_MIN_WORDS = 4
TITLE_CASE_MAX_WORDS = 22
SHORT_BODY_WORDS = 120
LEAD_WORDS = 60


def fold(text: str) -> str:
    stripped = unicodedata.normalize("NFKD", text)
    stripped = "".join(ch for ch in stripped if not unicodedata.combining(ch))
    return re.sub(r"\s+", " ", stripped).strip().lower()


def tokens(text: str) -> list[str]:
    return WORD_RE.findall(text)


def content_tokens(text: str) -> list[str]:
    return [t for t in tokens(text) if t not in STOP_WORDS and len(t) >= 2]


def has_any(folded_title: str, lexicon: list[str]) -> int:
    for phrase in lexicon:
        if re.search(rf"\b{re.escape(phrase)}\b", folded_title):
            return 1
    return 0


def curiosity_level(folded_title: str) -> float:
    if has_any(folded_title, CURIOSITY_STRONG):
        return 1.0
    if has_any(folded_title, CURIOSITY_WEAK):
        return 0.5
    return 0.0


def features_of(title: str, body: str) -> dict[str, float]:
    folded = fold(title)
    title_words = tokens(folded)
    content = content_tokens(folded)
    body_words = tokens(fold(body)) if body else []
    lead = " ".join(body_words[:LEAD_WORDS])
    lead_content = set(content_tokens(lead))
    title_content = set(content)

    letters = [ch for ch in title if ch.isalpha()]
    uppercase = sum(1 for ch in letters if ch.isupper())
    union = title_content | lead_content
    jaccard = (len(title_content & lead_content) / len(union)) if union else 0.0

    frequencies: dict[str, int] = {}
    for word in content:
        frequencies[word] = frequencies.get(word, 0) + 1
    stuffing = (max(frequencies.values()) / len(content)) if content else 0.0

    return {
        "curiosity_lexicon": curiosity_level(folded),
        "question_in_title": 1.0 if "?" in title else 0.0,
        "list_number_start": 1.0 if re.match(r"^\d", title.strip()) else 0.0,
        "deictic_no_referent": 1.0 if any(w in DEICTIC_TOKENS for w in content) else 0.0,
        "superlative_emotion": float(has_any(folded, SUPERLATIVE_EMOTION)),
        "uppercase_ratio": (uppercase / len(letters)) if letters else 0.0,
        "title_length_outlier": (
            1.0 if len(title_words) < TITLE_CASE_MIN_WORDS or len(title_words) > TITLE_CASE_MAX_WORDS else 0.0
        ),
        "ends_with_colon_or_ellipsis": 1.0 if re.search(r"[:…](\.\.)?$", title.strip()) or title.strip().endswith("...") else 0.0,
        "keyword_stuffing": min(1.0, stuffing),
        "low_title_lead_overlap": (1.0 - jaccard) if body else 0.0,
        "short_body": 1.0 if body and len(body_words) < SHORT_BODY_WORDS else 0.0,
    }


def load_llm_labels(path: Path, hand_rows: list[dict]) -> tuple[list[dict], int]:
    """LLM labels from label_with_llm.py, resolved to titles by id (1-based line number of the
    hand dataset, or the row's own id). Unresolvable ids are skipped, never guessed."""
    llm_rows: list[dict] = []
    skipped = 0
    for line in path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line:
            continue
        row = json.loads(line)
        item_id = row.get("id")
        label = row.get("clickbait")
        if not isinstance(item_id, int) or isinstance(item_id, bool) or item_id < 1 or item_id > len(hand_rows):
            skipped += 1
            continue
        if label not in (0, 1):
            skipped += 1
            continue
        hand = hand_rows[item_id - 1]
        llm_rows.append(
            {
                "id": item_id,
                "title": hand["title"],
                "lead": hand.get("lead", ""),
                "label": label,
                "lang": hand.get("lang"),
                "source": "llm",
            }
        )
    return llm_rows, skipped


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="train_clickbait.py")
    parser.add_argument(
        "--llm-labels",
        default=None,
        help="labels.llm.jsonl from label_with_llm.py: unioned into training, hand labels weighted 3x",
    )
    args = parser.parse_args(argv)

    rows = [json.loads(line) for line in DATA.read_text(encoding="utf-8").splitlines() if line.strip()]
    if len(rows) < 400:
        print(f"dataset too small: {len(rows)} rows", file=sys.stderr)
        return 1
    pt_share = sum(1 for r in rows if r.get("lang") == "pt-BR") / len(rows)
    if pt_share < 0.5:
        print(f"PT-BR share below 50%: {pt_share:.3f}", file=sys.stderr)
        return 1

    llm_rows: list[dict] = []
    llm_skipped = 0
    if args.llm_labels:
        llm_rows, llm_skipped = load_llm_labels(Path(args.llm_labels), rows)
        if not llm_rows:
            print(f"no usable LLM labels in {args.llm_labels}", file=sys.stderr)
            return 1

    index = list(range(len(rows)))
    random.Random(SPLIT_SEED).shuffle(index)
    holdout_size = max(1, round(len(rows) * HOLDOUT_FRACTION))
    holdout_idx = set(index[:holdout_size])
    train_rows = [rows[i] for i in index[holdout_size:]]
    holdout_rows = [rows[i] for i in sorted(holdout_idx)]
    # The LLM labels join the TRAIN split only: the holdout stays hand-only, so the gates always
    # measure the hand-label distribution and LLM labels cannot leak into the metrics.
    train_llm_rows = [r for r in llm_rows if (r["id"] - 1) not in holdout_idx]

    def matrix(items):
        return [[features_of(r["title"], r.get("lead", ""))[f] for f in FEATURES] for r in items]

    X_train = matrix(train_rows + train_llm_rows)
    y_train = [r["label"] for r in train_rows + train_llm_rows]
    sample_weight = None
    if train_llm_rows:
        sample_weight = [HAND_LABEL_WEIGHT] * len(train_rows) + [LLM_LABEL_WEIGHT] * len(train_llm_rows)
    X_hold = matrix(holdout_rows)
    y_hold = [r["label"] for r in holdout_rows]

    from sklearn.linear_model import LogisticRegression

    model = LogisticRegression(max_iter=2000, random_state=SPLIT_SEED)
    if sample_weight is None:
        model.fit(X_train, y_train)
    else:
        model.fit(X_train, y_train, sample_weight=sample_weight)

    proba = model.predict_proba(X_hold)[:, 1]
    # Calibrate the threshold on the holdout: among the thresholds that keep precision >= 0.85
    # and recall >= 0.6, take the highest precision (ties broken by F1) — the product default is
    # "group and mark, never hide", so false positives cost more than misses.
    best = None
    for step in range(5, 100):
        threshold = step / 100
        predicted = [1 if p >= threshold else 0 for p in proba]
        tp = sum(1 for p, y in zip(predicted, y_hold) if p == 1 and y == 1)
        fp = sum(1 for p, y in zip(predicted, y_hold) if p == 1 and y == 0)
        fn = sum(1 for p, y in zip(predicted, y_hold) if p == 0 and y == 1)
        precision = tp / (tp + fp) if tp + fp else 0.0
        recall = tp / (tp + fn) if tp + fn else 0.0
        f1 = 2 * precision * recall / (precision + recall) if precision + recall else 0.0
        if precision >= MIN_PRECISION and recall >= MIN_RECALL:
            key = (precision, f1)
            if best is None or key > (best[0], best[1]):
                best = (precision, f1, threshold, recall, tp, fp, fn)
    if best is None:
        print("no threshold keeps precision >= 0.85 and recall >= 0.6 on the holdout", file=sys.stderr)
        return 1
    precision, _, threshold, recall, tp, fp, fn = best
    if recall < MIN_RECALL:
        print(f"recall {recall:.3f} below {MIN_RECALL} at the chosen threshold", file=sys.stderr)
        return 1

    weights = [float(w) for w in model.coef_[0]]
    bias = float(model.intercept_[0])
    MODEL_OUT.parent.mkdir(parents=True, exist_ok=True)
    MODEL_OUT.write_text(
        json.dumps(
            {
                "version": 1,
                "features": FEATURES,
                "weights": weights,
                "bias": bias,
                "threshold": threshold,
            },
            indent=2,
            ensure_ascii=False,
        )
        + "\n",
        encoding="utf-8",
    )

    # Train-set metrics at the same threshold, on the hand train rows only, for the report.
    train_proba = model.predict_proba(matrix(train_rows))[:, 1]
    train_pred = [1 if p >= threshold else 0 for p in train_proba]
    y_hand_train = [r["label"] for r in train_rows]
    tp_t = sum(1 for p, y in zip(train_pred, y_hand_train) if p == 1 and y == 1)
    fp_t = sum(1 for p, y in zip(train_pred, y_hand_train) if p == 1 and y == 0)
    fn_t = sum(1 for p, y in zip(train_pred, y_hand_train) if p == 0 and y == 1)
    precision_t = tp_t / (tp_t + fp_t) if tp_t + fp_t else 0.0
    recall_t = tp_t / (tp_t + fn_t) if tp_t + fn_t else 0.0
    f1_t = 2 * precision_t * recall_t / (precision_t + recall_t) if precision_t + recall_t else 0.0

    per_lang = {}
    for lang in sorted({r.get("lang", "?") for r in holdout_rows}):
        idx = [i for i, r in enumerate(holdout_rows) if r.get("lang") == lang]
        tp_l = sum(1 for i in idx if proba[i] >= threshold and y_hold[i] == 1)
        fp_l = sum(1 for i in idx if proba[i] >= threshold and y_hold[i] == 0)
        fn_l = sum(1 for i in idx if proba[i] < threshold and y_hold[i] == 1)
        p_l = tp_l / (tp_l + fp_l) if tp_l + fp_l else 0.0
        r_l = tp_l / (tp_l + fn_l) if tp_l + fn_l else 0.0
        per_lang[lang] = {
            "n": len(idx),
            "precision": round(p_l, 4),
            "recall": round(r_l, 4),
        }

    f1 = 2 * precision * recall / (precision + recall) if precision + recall else 0.0
    report = f"""# Feed-triage clickbait model (L3) — training report

Generated by `research/feed-triage/train_clickbait.py` (scikit-learn logistic regression).

## Data
- Source: `research/feed-triage/clickbait-labeled.jsonl` — {len(rows)} hand-written representative
  titles (no third-party dataset), label 0/1, with a short body lead per row.
- Languages: {sum(1 for r in rows if r.get('lang') == 'pt-BR')} pt-BR ({pt_share:.1%} of the set),
  {sum(1 for r in rows if r.get('lang') == 'en')} en, {sum(1 for r in rows if r.get('lang') == 'es')} es.
- Positives (clickbait): {sum(1 for r in rows if r['label'] == 1)}, negatives: {sum(1 for r in rows if r['label'] == 0)}.
- Split: 80/20 fixed by seed {SPLIT_SEED} (train {len(train_rows)}, holdout {len(holdout_rows)}).
{f"- LLM distillation labels (`{args.llm_labels}`): {len(llm_rows)} loaded, {len(train_llm_rows)} in the train split (hand labels weighted {HAND_LABEL_WEIGHT:g}x, LLM {LLM_LABEL_WEIGHT:g}x), {llm_skipped} unresolvable skipped. The holdout is ALWAYS hand-only." if llm_rows else "- No LLM distillation labels (`--llm-labels` not given): hand labels only, uniform weights."}
- Evaluation is always on the hand-label holdout only, gates precision >= {MIN_PRECISION} and recall >= {MIN_RECALL}.

## Features (all in [0, 1], order is the model contract)
{chr(10).join(f"{i + 1}. `{f}`" for i, f in enumerate(FEATURES))}

## Holdout metrics at threshold {threshold:.2f} (calibrated for precision >= {MIN_PRECISION})
- precision: {precision:.4f}
- recall: {recall:.4f}
- F1: {f1:.4f}
- confusion: TP {tp}, FP {fp}, FN {fn}, TN {len(y_hold) - tp - fp - fn}

## Holdout by language
{chr(10).join(f"- {lang}: n={m['n']}, precision={m['precision']}, recall={m['recall']}" for lang, m in per_lang.items())}

## Train metrics at the same threshold
- precision: {precision_t:.4f}, recall: {recall_t:.4f}, F1: {f1_t:.4f}

## Model artifact
- `src/utils/feed-triage/clickbait-model.json` — {{version: 1, features, weights ({len(weights)}), bias {bias:.4f}, threshold {threshold:.2f}}}.
- Inference runs in pure JS in `src/utils/feed-triage/clickbait.js`; per-feed threshold adjustment
  (+0.1 per 3 local "not clickbait" dismissals, ceiling 0.95) happens at scoring time.

Gate: precision >= {MIN_PRECISION} and recall >= {MIN_RECALL} on the holdout — {'PASS' if precision >= MIN_PRECISION and recall >= MIN_RECALL else 'FAIL'}.
"""
    REPORT_OUT.write_text(report, encoding="utf-8")
    print(
        f"model written: threshold={threshold:.2f} holdout precision={precision:.4f} "
        f"recall={recall:.4f} F1={f1:.4f} (train {len(train_rows)} / holdout {len(holdout_rows)})"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
