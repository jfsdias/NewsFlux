# Prominence score: which story gets a large card

Status: approach approved by the owner (2026-12-20): "aparelho primeiro e servidor como reforço".
Parent: `DESIGN.md` section 5.1.

## Intent

The feed should feel like an edited page, not like mail. Size carries meaning: a story is large
because it matters, never only because it has a photo. The owner reads mostly **one source at a
time**, so the rule must work inside `/feed/:id`, where everything that compares sources (source
preference, favourites, learned source affinity, rarity in `home-story-score.js`) is the same for
every item and cancels out. The prominence score therefore compares **a story with the other
stories of the same source**.

## Goals, non-goals, anti-goals

- Goals: one score per entry, in [0, 1] per component, readable and unit-tested; deterministic module
  sizes in the editorial layout; the same rules in Home and in a source's feed; an explanation on
  demand ("Why is this large?").
- Non-goals: reordering a source's feed (order stays the user's sort); replacing Home's ordering score
  (`home-story-score.js` still orders Home; prominence only sizes).
- Anti-goals (a failure even if it works): a clickbait headline made large; a layout that changes
  while the reader scrolls; a hosted-model cost the owner did not approve (USD 20/month cap); a
  large card that cannot say why.

## Approaches considered

1. **Device only** (like `home-story-score.js`): free, offline, testable; coverage limited to the
   entries the device can see, affinity by title keywords.
2. **Server only** (`story_ranker`): semantic coverage across all sources and embedding affinity;
   costs CPU on a loaded server and hosted Mistral calls.
3. **Device first, server as reinforcement** — chosen by the owner. Phase 1 ships approach 1, built
   so that phase 2 can feed better coverage and affinity from the server when it is available, and
   learn the weights from the owner's own reading.

## The score

```
prominence = 1.0·coverage + 0.8·substance + 0.6·freshness + 0.6·affinity + 0.3·image
           − 1.5·clickbait − 0.5·read − 0.7·readElsewhere
```

| Component       | Definition (each in [0, 1])                                                                                                         | Phase 1 source             |
| --------------- | ----------------------------------------------------------------------------------------------------------------------------------- | -------------------------- |
| `coverage`      | min(1, otherSources / 3): other sources reporting the same story                                                                    | Cross-feed window (below)  |
| `substance`     | clamp((words − median) / (2·MAD·1.4826), 0, 1) against the same source's last 100 entries; 0 when the source has fewer than 10      | Entry content length       |
| `freshness`     | 0.5^(age / halfLife), halfLife = max(2 h, 3 × the source's median gap between posts)                                                | `published_at` per source  |
| `affinity`      | Overlap of the title's significant terms with titles the owner read to the end or starred in the last 30 days, normalised to [0, 1] | Local reading history      |
| `image`         | 1 when the image class is `strong` (`editorial-layout.js`), else 0                                                                  | Existing classifier        |
| `clickbait`     | The on-device clickbait probability, after the per-feed threshold and the owner's marks                                             | `feed-triage/clickbait.js` |
| `read`          | 1 when already read                                                                                                                 | Entry status               |
| `readElsewhere` | 1 when the owner already read the same story in another source                                                                      | Cross-feed window          |

Weights live in one frozen object (`PROMINENCE_WEIGHTS`); changing them is an owner decision.

### Cross-feed window (phase 1)

Coverage needs stories from other sources. Phase 1 keeps, per session, a window of recent entries
across all feeds (titles, canonical URLs, feed ids, status; last 72 h; capped), reusing what Home
already loaded and otherwise fetching one page of recent entries across feeds from Miniflux (newest first, last 72 h, limit 100; Miniflux has no field projection, so the response is reduced at once to id, feed id, title, URL, status and date). Matching uses the existing
`canonical-url.js` and `simhash.js`. If the window is missing or stale, `coverage` and
`readElsewhere` are 0 and the layout still works: the score degrades, it never blocks.

## From score to card size

Applied inside the editorial fold (`docs/design/EDITORIAL_LIST_LAYOUT.md`). It **replaces both**
lead-producing branches of today's fold (the positional lead in the first 4 items and the periodic
feature every N items); `section`, `row` and `brief` stay as they are.

- **Page.** A page is one fetch response after filtering, de-duplication and (on Home) Home's
  ordering. It is scored and laid out when it arrives and is then sealed: appending a page never
  changes an earlier module. No look-ahead across pages.
- **Block.** Within a page, items are cut into blocks of 8 in display order; a day `section` header
  closes the current block and starts a new one. A short last block is final.
- **Clickbait is disqualifying.** An item whose clickbait verdict is true (the boolean from
  `isClickbait` from `scoreClickbait`, with the per-feed threshold), or that the owner marked clickbait/propaganda,
  is never a lead or a medium. An owner mark "not clickbait" overrides the model. The weighted
  `clickbait` term still lowers everything else.
- **Lead.** The highest-scoring unread, eligible item of the block becomes the lead when its score
  is ≥ the source's 70th percentile (definition below). Ties: the earlier item. At most one lead per
  block.
- **Medium.** The next 2 unread, eligible items by score become medium cards, whatever their
  position in the block. A medium with an image is a row with a large thumbnail (narrow) or a tile
  (wide); without an image it is a row with the headline one step larger and the source's excerpt
  setting. On wide screens two **adjacent** mediums render side by side as a pair; nothing else
  pairs. When no lead qualifies, mediums are still chosen.
- **Text lead.** A lead whose image class is `none` is a text lead: headline at lead size and 3
  excerpt lines, no image frame. (Changes the old rule "a text-only item is never promoted".)
- **Image failure.** A lead or medium whose image fails keeps its reserved frame, filled with the
  source-tint gradient used by the immersive hero fallback; geometry never changes after paint.
- **Frozen.** Module, score and components are stored with the decision for the scope (same scope
  rules as today). Marking read, starring, swiping or a late cross-feed window never resizes a sealed
  page; the explanation always shows the stored components.
- **Order** never changes in a source's feed; on Home it is Home's existing order.
- **Where it applies.** Every list shown in the editorial layout (`ArticleList`): a source, a
  folder, saved views. **Phase 1 leaves Home alone** [lead]: Home is a separate composition
  (`HomeEditorial`: Essentials, Highlights, categories, Recent) with its own lead logic; bringing its
  Recent section under these rules is a follow-up. Search results and history keep relevance or time order with `row`/`brief` only, no leads.
  Other layouts (`column`, `card`) are not scored.

### Reference population (percentile and source statistics)

Kept locally per source as rolling statistics, updated whenever entries of that source are loaded
(any status, including read; muted and filtered-out entries excluded): the last 100 scores, word
counts (median and MAD) and publication gaps. Stored with the other local reading state, capped,
included in no backup. Fallbacks:

- Fewer than 10 samples: the percentile gate is off (the block's best eligible item may lead) and
  `substance` is 0.
- MAD = 0: `substance` is 1 when words > median, else 0.
- `freshness`: future dates count as age 0; invalid dates give 0; with fewer than 3 valid gaps,
  halfLife = 6 h (Home's constant). Never above 1.
- Word count: plain text from the entry content (the existing HTML-to-text used by triage).
- Percentile: nearest-rank 70th on the stored scores, candidate excluded. Home pools all sources in
  the loaded window.

### Cross-feed matching (phase 1)

SimHash needs long text, so titles are matched instead: same canonical URL, or normalised-title
token Jaccard ≥ 0.6 on titles of at least 4 significant tokens (`normalize.js`, stop words for
pt-BR and en-US), within 72 h, different feed ids. `coverage` counts distinct other feeds. A window
that arrives after a page was sealed only affects later pages.

### Affinity and consent

Read-to-end history feeds `affinity` only while **learn from reading** is on (default off). Starred
entries always count, as in Home's favourites profile, because starring is an explicit act.
Read-to-end means the existing `read_to_end` reading signal (`src/utils/reading-signals.js`: about 85% progress and a minimum reading time), recorded where that signal is emitted. Overlap: share of the title's significant terms
seen in at least 2 history titles, capped at 1.

## Explanation

Long press → "Why is this large?" lists up to 3 positive contributions, largest first, in plain words; the raw count of other sources is stored with the components so it can be shown
("Reported by 4 other sources", "Longer than this source's usual story", "Close to what you read to
the end"). Same pattern as the learned-affinity reasons.

## Phase 2 (server as reinforcement)

- **2a — delivered (client-only).** `coverage` and `readElsewhere` use the union of the phase-1
  matches and the server's cross-feed title-embedding pairs from `story_ranker`
  `POST /api/story-candidates/v1/near-duplicates` (reused via `getNearDuplicates`, gated by the same
  `nearDuplicatesEndpoint` / `VITE_STORY_CANDIDATE_RANKING` flag; endpoint null → phase 1 only, no
  request). Payload: only `id, feed_id, published_at, title` (the existing privacy contract).
  Records: the phase-1 cross-feed window ∪ the entries being scored, deduped by id, 72 h, newest
  first, capped at the story-candidate request builder's own limit (`STORY_CANDIDATE_ENTRY_LIMIT`),
  so the cache key is built from exactly the ids that are sent. A pair counts only when the feed ids differ, cosine ≥
  `PROMINENCE_SERVER_MIN_COSINE` (0.85, next to `PROMINENCE_WEIGHTS`) and the existing
  headline-conflict vetoes (`headlineConflict`) do not fire for the two titles. Grouping is direct
  neighbours only (no transitive closure): `otherSources` counts the distinct feed ids among the
  phase-1 matches ∪ the server-pair partners, excluding the entry's own feed, so the server can only
  raise coverage, never lower it; `readElsewhere` is 1 when any neighbour is read. Deadline 1500 ms
  via AbortController; timeout, network error, 4xx/5xx or an invalid response silently keep the
  phase-1 values. At most one request in flight, per-session cache keyed by the sorted record-id
  set, no refresh of the same window within 10 minutes, no retries. A response arriving after a
  page was sealed only affects later pages. The "Reported by N other sources" reason uses the merged
  count. Implemented in `src/utils/prominence/server-pairs.js`, wired in `src/hooks/useProminence.js`.
- `affinity` from embedding similarity to read-to-end and starred stories — **2b, delivered**: when the
  story ranker answers in time, `affinity` = max(phase-1 affinity, server affinity); otherwise phase-1
  exactly as today. New `POST /api/story-candidates/v1/affinity` in `story_ranker` (mirrors
  `/v1/near-duplicates`: same Miniflux-API-key auth, Origin and trusted-proxy checks, same body-size
  limit, same PROFILE_UNAVAILABLE/`reason_code` failure shape, same embedder + LRU cache, no rerank,
  no LLM). Request `{candidates: [{id, title}], history: [{id?, title}]}` — titles only; candidates
  ≤ 200, history ≤ 100, title ≤ 300 chars, otherwise 400 + `reason_code`. `id` is required for
  candidates and optional for history: when the `id` KEY is present it must be a positive int and
  is used for the same-id exclusion — an explicit `"id": null` is rejected like any other
  non-integer (`"id" in item`, not `item.get`); only an ABSENT key means the row has no id (a
  read-to-end title, which has no entry id) and is never excluded. Response `{scores: [{id, max_cosine}]}`: for each candidate the max cosine to any
  history title; empty history → every max_cosine 0. Client
  (`src/utils/prominence/server-affinity.js`, wired in `src/hooks/useProminence.js`), gated exactly
  like 2a (`affinityEndpoint` / `VITE_STORY_CANDIDATE_RANKING`; endpoint null → phase 1 only, zero
  requests; marker header `x-newsflux-prominence-affinity: 1`). Every history row is internally
  tagged `source: "starred" | "read"` (never sent). history = starred titles (always, keeping their
  real entry id) ∪ read-to-end titles (no id key), last 30 days, newest first, cap 100, deduped by
  entry id when present else by normalized title; candidates = the entries being scored, newest
  first, cap 200; every title is truncated to 300 code points (not UTF-16 units) before the payload
  AND the cache key are built; cache key = sorted sent candidate ids + sorted sent history keys (id
  or `t:<normalized title>`). serverAffinity =
  clamp((max_cosine − `PROMINENCE_AFFINITY_MIN_COSINE` 0.55) / (`PROMINENCE_AFFINITY_FULL_COSINE` 0.80
  − 0.55), 0, 1), both constants frozen next to `PROMINENCE_WEIGHTS`. Empty history → no request,
  phase-1 values. 1500 ms deadline via AbortController, silent fallback, late responses only affect
  later pages, sealed pages never re-layout, ≤ 1 in flight + one queued latest window, 10-min
  per-session cache, expired-entry pruning — all as in 2a. One module-level store (not per scope)
  holds cache, in-flight, queue and a consent `generation` counter; there is NO dispose — scope
  changes and remounts (StrictMode included) cannot orphan or block it, components only ignore
  results themselves. Consent lives INSIDE the store: it reads the settings store (the same
  `learnFromReadingState` value the phase-1 consent check uses) immediately before EVERY network
  send (first or queued), filters out `source: "read"` rows when consent is off, drops the request
  when the filtered history is empty (also clearing the queue), and recomputes the cache key from
  what is actually sent. Subscribing to the settings store bumps the generation on every consent
  change: the queue is cleared and every cache entry whose sent history contained a `read` row is
  deleted; a response arriving with a stale generation is DISCARDED (not cached, not applied).
  Explanation: when the
  server term is strictly the larger one and among the top-3 positive contributions, the reason
  reads "Close to what you read to the end or starred" (en-US) / "Parecido com o que você leu até o
  fim ou favoritou" (pt-BR). The shared payload fixture `tests/aux/prominence-affinity-payload-v1.json`
  is asserted byte-for-byte by both the JS builder tests and the Python validation tests. E2E
  PROMINENCE-AFF-1..4, scenario contract v104.
- Weights learned from the owner's own opens and reads-to-end (logistic regression, stdlib, offline,
  versioned like `clickbait-model.json`), validated on a golden set before replacing the hand weights (2c, open).
- Any hosted call needs a cost estimate and the owner's yes first; the Qwen-local profile must respect
  the server-load preflight.

## Tests (phase 1)

- Unit: each component's bounds and edge cases (new source, no image, missing dates, zero MAD).
- Golden set: a fixed list where the expected leads are written down; a clickbait headline with a
  great image never becomes the lead.
- Layout: one lead at most per block, prefix stability across pages, no resize after mark-read,
  identical order before and after scoring in `/feed/:id`.
- Playwright at 430×932, 951×669, 884×1104 and 1280×800, en-US and pt-BR.
- The golden set fixes `now`, the reference statistics, the per-feed thresholds and the page
  boundaries, and writes down the expected lead and mediums per block.

## Left to the builder

The stop-word lists, the window's and statistics' caps and storage keys, the module names for
"medium" and "text lead" within the existing tokens, and the golden-set contents.
