# Feed Triage — deduplicação, repetidas e caça-cliques de SEO

Design doc for the owner-facing summary of the Feed Triage feature (spec v1, 2026-12-18). The
frozen spec lives with the research scratchpad; this file is the repo copy of what ships and the
thresholds it uses.

## What it does

In "large" views (the current feed/category/All/Today list with **40+ loaded entries**, or one
feed with **30+ entries published in the last 24 h**), NewsFlux now:

1. **Groups repeated articles** (the same story republished with tracking URLs, AMP variants,
   "ATUALIZADO" prefixes or site-name suffixes) under one entry, with an expandable "+N repeats"
   line. The representative is the entry with the most body words, then the oldest, then the
   smallest id.
2. **Marks likely SEO clickbait** with a discreet badge in the row's meta line; the tooltip lists
   the 2–3 strongest signals. "Not clickbait" per item is local feedback (per feed, 3 dismissals
   raise that feed's threshold by +0.1, ceiling 0.95).

Default product behavior: **group and mark, never hide without an explicit action**. Nothing is
marked as read; everything is reversible. Kill switch: `feedTriage` (default **on**) in
Settings › Reading. "Hide clickbait" (`hideClickbait`, default **off**) hides badged entries from
the list and can be turned off to show them again.

## Layers (cheapest first, each useful alone, all fail-open)

- **L1 (client, worker)** — canonical URL (strips `utm_*`, `fbclid`, `gclid`, `ref`, `amp`,
  `outputType=amp`, fragment, `www.`, trailing slash, `/amp/` segments; lowercase host),
  normalized title (casefold, accents out, editorial prefixes/suffixes out), 64-bit SimHash of the
  plain-text body (≥ 80 words, Hamming ≤ 3) — under the SimHash content guards below: both bodies
  need ≥ 40 distinct tokens, the titles must agree (Dice ≥ 0.5) or the canonical URLs must match,
  and one SimHash-only group above 25 items or 20 % of a large view is a false positive and is not
  collapsed (boilerplate-heavy content hashes alike; logged once, dev only).
- **L2 (server, story_ranker)** — `POST /v1/near-duplicates`: cosine of title embeddings,
  **same-feed pairs included**, 72 h window, top-K 400 pairs, no rerank. Threshold
  `NEAR_DUP_MIN_COSINE` 0.92, env `STORY_RANKER_NEAR_DUP_MIN_COSINE` (closed range 0.80–0.99).
  `/v1/rank` is untouched. Gated by the same build flag `VITE_STORY_CANDIDATE_RANKING`.
- **L3 (client)** — logistic regression over explainable title/body features; weights versioned
  in `src/utils/feed-triage/clickbait-model.json`, trained offline by
  `research/feed-triage/train_clickbait.py` on a hand-written labelled set
  (`research/feed-triage/clickbait-labeled.jsonl`, 455 titles, 51% PT-BR). Holdout: precision
  1.000, recall 0.609 at threshold 0.57 (see `research/feed-triage/REPORT.md`).

## Duplicate decision (deterministic), pair (a, b) is a "repeat" when ANY

- canonical URL equal;
- normalized title equal;
- Hamming(SimHash) ≤ 3 **and** the SimHash content guards hold (both bodies ≥ 40 distinct tokens,
  title Dice ≥ 0.5 or canonical URLs equal, and the pair is not inside an oversized SimHash-only
  group — > 25 items or > 20 % of a large view);
- (cosine ≥ 0.92 **and same feed**) OR Dice(normalized title tokens) ≥ 0.6 — unless the
  headline-conflict vetoes fire (different numbers, negations, opposite outcomes, swapped
  roles…), which beat L2.

Cross-feed pairs with cosine between the existing story grouper's threshold and 0.92 are **not**
"repeats": they stay with the existing "same story" grouping.

## Privacy

Nothing new leaves the device: the server receives only `id, feed_id, published_at, title` — the
same contract as `/v1/rank`. Content/excerpts never leave; SimHash and the title×body feature are
computed locally in the worker. "Not clickbait" feedback is stored locally per feed.

The prominence score's affinity (phase 2b) calls `POST /api/story-candidates/v1/affinity` on the
same own story-ranker sidecar: the request carries `id` + `title` only — the candidates (the
entries being scored; `id` always present) and the history (the owner's starred titles with their
entry `id`, plus read-to-end titles with NO `id` key — an explicit `"id": null` is rejected by the
server — sent only while "learn from reading" is on, enforced inside the client store at send
time; titles truncated to 300 code points) — and the answer is the per-candidate max cosine,
nothing else. Titles only, own server; no content, no URLs, no persistence server-side.

## Files

- Server: `services/story_ranker/{server.py,core.py}`, tests
  `services/story_ranker/tests/test_near_duplicates.py`, Caddy routes
  `/api/story-candidates/v1/near-duplicates`.
- Client: `src/utils/feed-triage/` (`normalize`, `canonical-url`, `simhash`, `clickbait`,
  `clickbait-model.json`, `triage`, `api`, `strings`), `src/workers/feed-triage.worker.js`,
  `src/store/feedTriageState.js`.
- UI: `+N repeats` line and badge in the article list, toggles in `Settings/Reading.jsx`,
  settings `feedTriage` / `hideClickbait`, copy in PT-BR/EN/ES (`strings.js`).
- E2E: `e2e/feed-triage.spec.js` (FEED-TRIAGE-1..15; 11–13 run in both the flagged and the
  unflagged build, 14 is the low-vocabulary SimHash mass-collapse regression).

## Out of scope

No server-side persistence of vectors/state, no dedupe beyond 72 h, no content sent to the
server, no change to `/v1/rank`, the existing grouper thresholds or the summary, no deploy/merge.
