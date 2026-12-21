# Prominence score, phase 1 (device) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or
> superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`)
> syntax for tracking.

**Goal:** In the editorial layout, the prominence score (not position) decides which story of each
block of 8 is the lead and which 2 are medium cards, on Home, a source, a folder and saved views;
`editorial` becomes the default layout.

**Architecture:** A pure scoring package (`src/utils/prominence/`) computes components from the
entry, per-source rolling statistics kept in localStorage, a cross-feed title window and the
owner's history. `assignEditorialLayout` stops choosing leads by position: it cuts each run of
not-yet-decided entries (a "page") into blocks and asks a selector which items are lead and medium.
Decisions, scores and components are frozen per scope exactly like today's decisions.

**Tech Stack:** React 19 + Arco, nanostores settings, `node --test` unit tests, Playwright e2e.

**Spec:** `docs/superpowers/specs/2026-12-20-prominence-score-design.md` (read it first; it wins
over this plan). Parent: `DESIGN.md` section 5.

## Global Constraints

- Weights, frozen in `PROMINENCE_WEIGHTS`: coverage 1.0, substance 0.8, freshness 0.6, affinity 0.6,
  image 0.3, clickbait −1.5, read −0.5, readElsewhere −0.7. Changing them is an owner decision.
- Block size 8; lead gate = nearest-rank 70th percentile of the source's stored scores, candidate
  excluded, off under 10 samples; 2 mediums per block; at most 1 lead per block.
- Clickbait (`scoreClickbait(...).isClickbait` with the per-feed threshold) or an owner mark
  "clickbait" disqualifies from lead and medium; an owner mark "not clickbait" overrides the model.
- Order never changes. Search results and history get no leads or mediums. `column` and `card`
  layouts are not scored.
- No network call is added except one Miniflux page of recent entries (limit 100, reduced at once to the fields used) for the cross-feed window, at most
  once per 10 minutes per session, and only when Home's loaded entries are older than that.
- Affinity reads read-to-end history only while `learnFromReading` is true; starred titles always.
- Every new string in `src/locales/en-US.json` and `src/locales/pt-BR.json`, time-neutral, never
  ellipsized; checked at 430 px in pt-BR.
- No new dependency. Commits with `LEFTHOOK=0`, author `jfsdias <133046491+jfsdias@users.noreply.github.com>`.

## Review Focus

1. A page appended while scrolling must not resize any card above it (prefix stability per page).
2. A source with fewer than 10 known entries, or all-equal scores, must still show at most one lead
   per block and never crash (percentile gate off, ties to the earlier item).
3. A clickbait headline with a strong image must never be lead or medium, even as the block's top
   score.
4. Marking the lead read, starring or swiping, or the cross-feed window arriving late, must not
   change any module in a sealed page.
5. Entries with missing, invalid or future dates, empty content or no image must score finite
   values in [−2.7, 3.3] (the weighted bounds).

---

### Task 1: Rolling source statistics

**Files:**

- Create: `src/utils/prominence/source-stats.js`
- Test: `src/utils/prominence/source-stats.test.js`

**Interfaces:**

- Produces:
  - `plainWordCount(html: string): number` (reuse triage's HTML-to-text helper; do not write a new one)
  - `updateSourceStats(stats: SourceStats|undefined, entries: object[]): SourceStats` where
    `SourceStats = { words: number[], publishedAt: number[], scores: number[], seen: string[] }`,
    each array capped at 100 (newest kept), `seen` the entry ids already counted (no double count)
  - `wordStats(stats): { median: number, mad: number, samples: number }`
  - `medianGapHours(stats): number|null` (null under 3 valid gaps)
  - `percentile70(stats, excludeScore?: number): number|null` (null under 10 samples; nearest rank)
  - `loadSourceStats(): Map<string, SourceStats>` / `saveSourceStats(map)`; localStorage key
    `nf-prominence-stats-v1`, at most 300 sources (least recently updated dropped); never in backups.

- [ ] **Step 1: Failing tests** — `updateSourceStats` caps at 100 and ignores an id already in
      `seen`; `wordStats` of [100,100,100,400] gives median 100, mad 0; `medianGapHours` returns null
      with 2 dates and 1 for hourly posts; `percentile70` returns null with 9 scores and, for scores
      1..10 excluding 10, returns 7; corrupted localStorage JSON loads as an empty Map.
- [ ] **Step 2:** `node --test src/utils/prominence/source-stats.test.js` → FAIL (module missing).
- [ ] **Step 3:** Implement. Muted and filtered-out entries are excluded by the caller, not here.
- [ ] **Step 4:** Same command → PASS.
- [ ] **Step 5:** Commit `feat(prominence): rolling per-source statistics`.

### Task 2: Cross-feed title matching

**Files:**

- Create: `src/utils/prominence/title-match.js`
- Test: `src/utils/prominence/title-match.test.js`

**Interfaces:**

- Consumes: `canonical-url.js` and `normalize.js` from `src/utils/feed-triage/`.
- Produces:
  - `titleTokens(title: string, locale?: string): string[]` (significant tokens, pt-BR + en-US stop words)
  - `buildCrossFeedIndex(windowEntries: object[]): CrossFeedIndex` (entries with
    `{id, feed_id, title, url, status, published_at}`; keeps the last 72 h)
  - `crossFeedFacts(entry, index): { otherSources: number, readElsewhere: boolean }` —
    same canonical URL, or token Jaccard ≥ 0.6 with both titles ≥ 4 significant tokens; only other
    `feed_id`s; `otherSources` counts distinct feeds.

- [ ] **Step 1: Failing tests** — two feeds with "Câmara aprova reforma tributária em segundo turno"
      and "Reforma tributária é aprovada em segundo turno pela Câmara" count 1 other source; the same
      title in the same feed counts 0; a 3-token title never matches by Jaccard; a matching read entry
      in another feed gives `readElsewhere: true`; an entry 80 h older is ignored.
- [ ] **Step 2–4:** run `node --test src/utils/prominence/title-match.test.js`, FAIL then PASS.
- [ ] **Step 5:** Commit `feat(prominence): cross-feed title matching`.

### Task 3: Affinity history and score

**Files:**

- Create: `src/utils/prominence/affinity.js`, `src/utils/prominence/score.js`
- Modify: `src/hooks/useReadingSignalReader.js` (record a read-to-end title, only while
  `learnFromReading` is true)
- Test: `src/utils/prominence/affinity.test.js`, `src/utils/prominence/score.test.js`

**Interfaces:**

- Consumes: Task 1 (`wordStats`, `medianGapHours`, `plainWordCount`), Task 2 (`titleTokens`),
  `scoreClickbait` and the editorial image class (`getEditorialImageClass`).
- Produces:
  - `recordReadToEnd(title: string): void` → localStorage `nf-prominence-read-v1`, last 300 titles, 30 days
  - `affinityScore(title, { readTitles: string[], starredTitles: string[] }): number` in [0, 1]:
    share of the title's significant terms seen in ≥ 2 history titles
  - `PROMINENCE_WEIGHTS` (Global Constraints values)
  - `scoreProminence(entry, ctx): { score: number, components: object, otherSources: number, disqualified: boolean }`
    with `ctx = { now, stats, crossFeed: {otherSources, readElsewhere}|null, affinity: number,
clickbait: {score, isClickbait}, ownerMark: "clickbait"|"not-clickbait"|null, imageClass }`.
    Component formulas, fallbacks and halfLife exactly as the spec's "The score" and "Reference
    population" sections; `crossFeed` null → coverage 0, readElsewhere 0.

- [ ] **Step 1: Failing tests** — every component in [0, 1] for: invalid date, future date, empty
      content, MAD 0, no stats, no image; `disqualified` true when `isClickbait` or ownerMark
      "clickbait", false when ownerMark "not-clickbait" even if `isClickbait`; a 4-source story beats the
      same story with 0 sources by exactly 1.0; affinity is 0 with empty history; `recordReadToEnd` is a
      no-op when learning is off (test the hook's guard through its exported helper).
- [ ] **Step 2–4:** `node --test src/utils/prominence/*.test.js`, FAIL then PASS.
- [ ] **Step 5:** Commit `feat(prominence): score and affinity`.

### Task 4: Block selection in the editorial fold

**Files:**

- Modify: `src/utils/editorial-layout.js`, `docs/design/EDITORIAL_LIST_LAYOUT.md` (assignment rules
  section rewritten to match; keep the rest)
- Test: `src/utils/editorial-layout.test.js` (update tests that pin the old positional and periodic
  rules; add the new ones)

**Interfaces:**

- Consumes: nothing from Tasks 1–3 directly (scores are passed in).
- Produces:
  - `EDITORIAL_MODULES.MEDIUM = "medium"`; `EDITORIAL_RULES.blockSize = 8`, `mediumPerBlock = 2`;
    `featureInterval` and `leadMaxPosition` removed.
  - `assignEditorialLayout(entries, { width, dateField, previous, rules, prominence })` where
    `prominence: Map<entryId, { score, disqualified, gate: number|null, components, otherSources }>`;
    missing entries in the map score `-Infinity` (never lead or medium).
  - Decisions keep `{ decision, image }` and add `prominence` (the frozen record).
- Algorithm (the part the tests do not determine):
  - The "page" is the run of entries with no `previous` decision, in display order. Decided entries
    are replayed unchanged.
  - Within the page, blocks of `blockSize` in display order; a day change closes the block.
  - Per block, candidates = unread and not disqualified. Lead = highest score if `gate === null`
    or score ≥ gate; ties → earlier. Mediums = next `mediumPerBlock` candidates by score (ties →
    earlier), chosen whether or not a lead exists. Others: `row` if unread, `brief` if read.
  - Wide width: two **adjacent** mediums render as one `pair` row; nothing else pairs.
  - A lead with image class `none` stays `lead` (the renderer shows a text lead).

- [ ] **Step 1: Failing tests** — one block of 8 with scores [1,5,2,9,3,4,0,6] gives lead at index 3,
      mediums at 1 and 7, order unchanged; appending 8 more entries leaves the first 8 decisions equal
      (prefix stability per page); a disqualified top score is never lead/medium; gate 10 with all
      scores < 10 gives no lead but 2 mediums; all-equal scores give the lead to the first unread item;
      a day change after 3 items starts a new block; marking the lead read in a re-run keeps it lead;
      wide width with adjacent mediums produces one `pair` row; non-adjacent mediums stay separate.
- [ ] **Step 2–4:** `node --test src/utils/editorial-layout.test.js`, FAIL then PASS; then
      `npm run -s test:src` → all pass.
- [ ] **Step 5:** Commit `feat(editorial): prominence picks the lead and medium cards`.

### Task 5: Wiring in the list hook

**Files:**

- Create: `src/hooks/useProminence.js`
- Modify: `src/hooks/useArticleListLayout.js`
- Test: `src/hooks/useProminence.test.js` (pure helpers exported from the hook module)

**Interfaces:**

- Consumes: Tasks 1–4.
- Produces: `useProminence(entries, { scopeKey, routeKind, enabled }): Map` (the `prominence` map
  for Task 4). `routeKind` in `home | feed | category | view | search | history`; `search` and
  `history` return an empty map. Cross-feed window: Home's loaded entries when fresh (≤ 10 min),
  else one Miniflux request for recent entries across feeds (titles only fields used, `limit` 200,
  last 72 h), cached per session. Stats are updated from each newly scored page, then saved.
  Gate = `percentile70(stats of the entry's feed)`; on Home, one pooled stats object for the window.

- [ ] **Step 1: Failing tests** — `prominenceForPage(entries, deps)` returns an empty map for
      `search`; returns finite scores for a feed page with no window (`crossFeed` null); never re-scores
      entry ids already in the frozen scope.
- [ ] **Step 2–4:** `node --test src/hooks/useProminence.test.js`, FAIL then PASS.
- [ ] **Step 5:** Commit `feat(prominence): score pages in the list hook`.

### Task 6: Rendering, explanation and default layout

**Files:**

- Modify: `src/components/Article/EditorialListRow.jsx` (+ its CSS), the entry action menu
  component that lists secondary actions, `src/utils/settings-schema.js`,
  `src/locales/en-US.json`, `src/locales/pt-BR.json`
- Test: `src/utils/settings-schema.test.js` (or the existing settings test), e2e
  `e2e/prominence-editorial.spec.js`

**Interfaces:**

- Consumes: Task 4 modules and frozen `prominence` record.
- Produces:
  - `medium` module: row with a large thumbnail (narrow) or tile (wide); text-only medium = row with
    headline one type step larger and the source's excerpt lines.
  - Text lead: lead headline size, 3 excerpt lines, no image frame.
  - Image failure on lead/medium: frame kept, filled with the immersive hero's source-tint gradient.
  - Menu item "Why is this large?" / "Por que em destaque?" on lead and medium only, showing up to 3
    positive contributions, largest first: "Reported by {n} other sources" / "Noticiada por mais {n}
    fontes"; "Longer than this source's usual story" / "Mais longa que o normal desta fonte";
    "Close to what you read to the end" / "Parecida com o que você lê até o fim"; "New for this
    source" / "Recente para o ritmo desta fonte"; "Has a strong photo" / "Tem uma boa foto".
  - Default layout: `articleListLayout` default `editorial`, plus `articleListLayoutChosen:
booleanSetting(false)` set to true by the layout selector; an unchosen stored `column` becomes
    `editorial` once on decode (same pattern as `followDeviceLanguageUnlessChosen`); settings import
    marks an imported layout as chosen.

- [ ] **Step 1: Failing tests** — decode of `{articleListLayout:"column"}` gives `editorial`;
      `{articleListLayout:"card", articleListLayoutChosen:true}` stays `card`; e2e at 430×932,
      951×669, 884×1104 and 1280×800 in en-US and pt-BR: a seeded feed shows exactly one lead per block,
      the explanation sheet lists the stored reasons, no element crosses x 467–483 at 951×669, no
      navigation title has `text-overflow: ellipsis`.
- [ ] **Step 2–4:** unit FAIL then PASS; `npm run -s test:src`, `npm run -s lint`, knip and the
      new e2e spec pass.
- [ ] **Step 5:** Commit `feat(editorial): medium cards, text lead, explanation, editorial default`.

## Golden set (inside Task 4's or Task 3's tests)

`src/utils/fixtures/prominence-golden-v1.json`: fixed `now`, stats, thresholds, window and page
boundaries; 3 blocks with written expected lead and mediums, including a clickbait item with a strong
image that must not be promoted and a text-only item that becomes a text lead.
