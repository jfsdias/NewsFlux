// Feed triage (spec §1): combines L1 local heuristics, L2 server cosine pairs and L3 clickbait
// into one deterministic, pure, testable decision. Nothing here touches the network or storage;
// the worker and the stores call it.
//
// A pair (a, b) is a "repetida" (same article republished) when ANY of:
//   - canonical URL equal (utm_*/fbclid/gclid/ref/amp/outputType=amp/fragment/www/trailing slash
//     and /amp/ removed, host lowercased);
//   - normalized title equal (casefold, NFKD accents out, editorial prefixes and site suffixes out);
//   - Hamming(SimHash(plain text)) <= 3, but only under the SimHash content guards below: both
//     bodies must have >= 80 words AND >= SIMHASH_MIN_DISTINCT_TOKENS distinct tokens, the titles
//     must agree (Dice >= SIMHASH_TITLE_DICE_MIN) or the canonical URLs must match, and one
//     SimHash-only group may not span more than SIMHASH_GROUP_MAX_ITEMS items or
//     SIMHASH_GROUP_MAX_VIEW_SHARE of a large view (a bigger one is a false positive —
//     boilerplate-heavy content hashes alike — and is not collapsed);
//   - Same feed AND (cosine(L2) >= 0.92 OR Dice >= 0.6 within the pair window) — unless the
//     headline-conflict vetoes (different numbers, negations, opposites) fire, which beat L2.
// Cross-feed pairs with cosine between the existing grouper's threshold and 0.92 are NOT
// "repetidas": they stay with the existing "same story" grouping.
//
// Group representative: most body words, then oldest, then smallest id.

// eslint-disable-next-line import/no-relative-parent-imports -- shared ranker pair window
import { HOME_STORY_WINDOW_MS } from "../home-story-window.js" // eslint-disable-line import/extensions
// eslint-disable-next-line import/no-relative-parent-imports -- the veto matcher lives one level up in utils
import { headlineConflict, headlineSignature } from "../story-headline-match.js" // eslint-disable-line import/extensions

import { canonicalUrl } from "./canonical-url.js" // eslint-disable-line import/extensions
import { CLICKBAIT_MODEL, deriveFeedThreshold, scoreClickbait } from "./clickbait.js" // eslint-disable-line import/extensions
import {
  distinctContentTokens,
  normalizeTitleKey,
  plainText,
  stripEditorialAffixes,
  titleTokens,
  tokenDice,
  wordCount,
} from "./normalize.js" // eslint-disable-line import/extensions
import { simhash64, SIMHASH_MIN_DISTINCT_TOKENS, simhashNear } from "./simhash.js" // eslint-disable-line import/extensions

// "Feed grande" (derived, no manual config): the current view with >= 40 loaded entries, or one
// feed with >= 30 entries published in the last 24 h. Only such views run the triage.
export const TRIAGE_MIN_ENTRIES = 40
export const TRIAGE_FEED_DAILY_MIN = 30
const TRIAGE_FEED_WINDOW_MS = 24 * 60 * 60 * 1000

// One feed with >= TRIAGE_FEED_DAILY_MIN entries published inside the window ending at nowMs.
// Works on prepared items ({ feedId, publishedAtMs }) as well as raw entries.
const feedDailyLarge = (items, nowMs) => {
  const perFeed = new Map()
  for (const item of items) {
    const feedId = Number(item?.feedId ?? item?.feed_id ?? item?.feed?.id)
    const publishedAtMs = Number.isFinite(item?.publishedAtMs)
      ? item.publishedAtMs
      : Date.parse(item?.published_at)
    if (!Number.isFinite(feedId) || !Number.isFinite(publishedAtMs)) {
      continue
    }
    if (nowMs - publishedAtMs > TRIAGE_FEED_WINDOW_MS) {
      continue
    }
    perFeed.set(feedId, (perFeed.get(feedId) ?? 0) + 1)
    if (perFeed.get(feedId) >= TRIAGE_FEED_DAILY_MIN) {
      return true
    }
  }
  return false
}

// Decision thresholds (frozen by the spec).
const NEAR_DUP_COSINE_MIN = 0.92
const TITLE_DICE_MIN = 0.6

// SimHash content-rule guards (mass-collapse regression: 150 distinct entries whose bodies share
// a small vocabulary used to collapse into one group, because their SimHashes all sat within
// Hamming 3). The content rule now requires enough distinct tokens, title agreement, and a
// sane group size.
//
// Why these constants (dataset: research/feed-triage/clickbait-labeled.jsonl, 455 hand-written
// titles, plus the low-vocabulary regression fixture):
// - SIMHASH_MIN_DISTINCT_TOKENS = 40 (simhash.js): the old mock boilerplate body is 223 words but
//   only 15 distinct tokens, while a real 146-word article body has 95 — 40 sits between
//   boilerplate and any real >= 80-word article, whose type-token ratio keeps it above the floor.
// - SIMHASH_TITLE_DICE_MIN = 0.5: across the 455-title dataset, pairwise title Dice of DISTINCT
//   stories has p99 = 0.235 (max 0.545), so 0.5 is above chance overlap of unrelated headlines
//   yet below the plain title clause (0.6), letting the SimHash rule catch republication variants
//   the 0.6 clause would miss.
// - SIMHASH_GROUP_MAX_ITEMS = 25 and SIMHASH_GROUP_MAX_VIEW_SHARE = 0.2: a republished story
//   appears in a handful of outlets (the triage dataset's largest legitimate cluster is 3), so a
//   SimHash-only "group" above 25 items — or above 20% of the view — is the view itself
//   (boilerplate hashing alike), not a repeat. The share rule is what protects the smaller
//   feed-daily views (30-39 entries) where the >= 40 entry count alone does not fire.
// Titles must agree at least this much (token Dice) for the SimHash rule to group, unless the
// canonical URLs already match.
export const SIMHASH_TITLE_DICE_MIN = 0.5
// One SimHash-only group above this many items, or above this share of a large view, is treated
// as a false positive and not collapsed.
export const SIMHASH_GROUP_MAX_ITEMS = 25
const SIMHASH_GROUP_MAX_VIEW_SHARE = 0.2

let simhashGuardLogged = false
const logSimhashGuardOnce = (groupSize, viewSize) => {
  if (simhashGuardLogged) {
    return
  }
  simhashGuardLogged = true
  // Dev builds only: never in production bundles' behavior, and logged once per session.
  if (import.meta.env?.DEV) {
    console.warn(
      `[feed-triage] SimHash group of ${groupSize} of ${viewSize} entries exceeds the sanity cap; treated as a false positive and not collapsed`,
    )
  }
}

// LLM review (POST /v1/triage-review): only the uncertain band is ever sent — clickbait scores in
// [0.35, 0.70) and near-dup pairs with cosine in [0.85, near_dup_min_cosine). At most 40 items
// per view. The LLM may only confirm or clear marks inside that band.
export const TRIAGE_REVIEW_MAX_ITEMS = 40
const UNCERTAIN_CLICKBAIT_MIN = 0.35
const UNCERTAIN_CLICKBAIT_MAX = 0.7
const UNCERTAIN_DUP_COSINE_MIN = 0.85
// Signal appended to a confirmed badge so the tooltip shows "LLM" as a source.
const LLM_SIGNAL = "llm"

const DAY_MS = 24 * 60 * 60 * 1000

/**
 * True when the view is "large": >= TRIAGE_MIN_ENTRIES loaded entries, or any feed with >=
 * TRIAGE_FEED_DAILY_MIN entries published within the last 24 h (relative to nowMs).
 */
export const isLargeView = (entries, nowMs = Date.now()) => {
  if (!Array.isArray(entries)) {
    return false
  }
  if (entries.length >= TRIAGE_MIN_ENTRIES) {
    return true
  }
  return feedDailyLarge(entries, nowMs)
}

/**
 * Per-entry L1 identity, computed once: canonical URL, normalized title key, title tokens,
 * SimHash of the plain-text body (null below 80 words), body word count and the headline
 * signature used by the vetoes.
 */
export const prepareEntry = (entry) => {
  const feedTitle = typeof entry?.feed?.title === "string" ? entry.feed.title : ""
  let siteHost = ""
  try {
    siteHost = new URL(entry?.url ?? "").hostname
  } catch {
    siteHost = ""
  }
  const title = typeof entry?.title === "string" ? entry.title : ""
  const siteNames = [feedTitle, siteHost]
  const titleKey = normalizeTitleKey(title, siteNames)
  // The vetoes see the title without editorial afixes, so every republished variant of one
  // story is vetoed (or not) identically.
  const bareTitle = stripEditorialAffixes(title, siteNames)
  const bodyText = plainText(entry?.content ?? "")
  return {
    id: Number(entry?.id),
    feedId: Number(entry?.feed_id ?? entry?.feed?.id),
    title,
    publishedAtMs: Date.parse(entry?.published_at),
    canonical: canonicalUrl(entry?.url),
    titleKey,
    tokens: titleTokens(titleKey),
    simhash: simhash64(bodyText),
    // Vocabulary size of the body: below SIMHASH_MIN_DISTINCT_TOKENS the SimHash content rule
    // does not apply (boilerplate-heavy content, not an article body).
    simhashDistinct: distinctContentTokens(bodyText),
    words: wordCount(bodyText),
    signature: headlineSignature(bareTitle),
  }
}

const pairKeyOf = (a, b) => (a < b ? `${a}:${b}` : `${b}:${a}`)

// The SimHash content clause, under its guards: both bodies must be eligible (enough distinct
// tokens — boilerplate-heavy content is excluded), the pair must not be in an oversized
// SimHash-only group (false positive), and the titles must agree (Dice >= floor) or the
// canonical URLs must match.
const simhashGroups = (a, b, bannedPairs) => {
  if (!simhashNear(a.simhash, b.simhash)) {
    return false
  }
  if ((a.simhashDistinct ?? 0) < SIMHASH_MIN_DISTINCT_TOKENS) {
    return false
  }
  if ((b.simhashDistinct ?? 0) < SIMHASH_MIN_DISTINCT_TOKENS) {
    return false
  }
  if (bannedPairs?.has(pairKeyOf(a.id, b.id))) {
    return false
  }
  if (a.canonical && b.canonical && a.canonical === b.canonical) {
    return true
  }
  return tokenDice(a.tokens, b.tokens) >= SIMHASH_TITLE_DICE_MIN
}

/**
 * The review id of a near-dup pair: `pair:<minId>:<maxId>`, so one entry in two pairs yields two
 * distinct items (the server rejects a batch with two items of the same kind+id as
 * `duplicate_item`). Stable under swapping a/b, and deduped before sending (see
 * `uncertainReviewItems`).
 */
const dupPairReviewId = (a, b) => `pair:${Math.min(a, b)}:${Math.max(a, b)}`

export const isDupPairReviewId = (value) => {
  if (typeof value !== "string") {
    return false
  }
  const match = /^pair:(\d+):(\d+)$/.exec(value)
  return match !== null && Number(match[1]) !== Number(match[2])
}

/**
 * The "repetida" groups of a prepared view. `nearDupPairs` is the server L2 answer
 * ([{ entryAId, entryBId, cosine }], optional — fail-open means L1+L3 still work without it).
 * Deterministic: union-find over pairs in id order, representative = most words, then oldest,
 * then smallest id.
 */
export const findRepeatedGroups = (
  prepared,
  {
    nearDupPairs = [],
    minCosine = NEAR_DUP_COSINE_MIN,
    confirmedPairs = new Set(),
    nowMs = Date.now(),
  } = {},
) => {
  const byId = new Map(prepared.map((item) => [item.id, item]))
  const cosineOf = new Map()
  for (const pair of nearDupPairs) {
    const a = Number(pair?.entryAId ?? pair?.entry_a_id)
    const b = Number(pair?.entryBId ?? pair?.entry_b_id)
    const cosine = Number(pair?.cosine)
    if (Number.isFinite(a) && Number.isFinite(b) && a !== b && Number.isFinite(cosine)) {
      cosineOf.set(pairKeyOf(a, b), cosine)
    }
  }

  const parent = new Map(prepared.map((item) => [item.id, item.id]))
  const find = (id) => {
    let root = id
    while (parent.get(root) !== root) {
      root = parent.get(root)
    }
    let current = id
    while (parent.get(current) !== root) {
      const next = parent.get(current)
      parent.set(current, root)
      current = next
    }
    return root
  }
  const components = new Map(prepared.map((item) => [item.id, [item]]))
  const union = (a, b) => {
    const rootA = find(a)
    const rootB = find(b)
    if (rootA !== rootB) {
      // Check every cross-component pair before joining, including indirect links.
      const left = components.get(rootA)
      const right = components.get(rootB)
      if (left.some((x) => right.some((y) => headlineConflict(x.signature, y.signature)))) {
        return
      }
      left.push(...right)
      components.delete(rootB)
      parent.set(rootB, rootA)
    }
  }

  // Group-size sanity guard, computed before the pair loop: union only the pairs the SimHash
  // clause would group, and if one such group is above the cap (more than
  // SIMHASH_GROUP_MAX_ITEMS items, or more than SIMHASH_GROUP_MAX_VIEW_SHARE of the view),
  // every SimHash edge inside it is banned — a boilerplate mass-collapse is a false positive,
  // not a repeat. The guard runs on EVERY view where triage runs, i.e. every large view by
  // either definition (>= TRIAGE_MIN_ENTRIES entries, or one feed with >= TRIAGE_FEED_DAILY_MIN
  // entries in the last 24 h) — guarding only the >= 40 count let 30-39-entry feed-daily views
  // collapse en masse.
  const simhashBannedPairs = new Set()
  const sortedForGuard = [...prepared].toSorted((left, right) => left.id - right.id)
  const guardedView = prepared.length >= TRIAGE_MIN_ENTRIES || feedDailyLarge(prepared, nowMs)
  if (guardedView) {
    const guardParent = new Map(prepared.map((item) => [item.id, item.id]))
    const guardFind = (id) => {
      let root = id
      while (guardParent.get(root) !== root) {
        root = guardParent.get(root)
      }
      return root
    }
    for (let i = 0; i < sortedForGuard.length; i += 1) {
      for (let j = i + 1; j < sortedForGuard.length; j += 1) {
        if (simhashGroups(sortedForGuard[i], sortedForGuard[j], null)) {
          const rootA = guardFind(sortedForGuard[i].id)
          const rootB = guardFind(sortedForGuard[j].id)
          if (rootA !== rootB) {
            guardParent.set(rootB, rootA)
          }
        }
      }
    }
    const guardMembers = new Map()
    for (const item of sortedForGuard) {
      const root = guardFind(item.id)
      if (!guardMembers.has(root)) {
        guardMembers.set(root, [])
      }
      guardMembers.get(root).push(item)
    }
    for (const members of guardMembers.values()) {
      if (
        members.length > SIMHASH_GROUP_MAX_ITEMS ||
        members.length > SIMHASH_GROUP_MAX_VIEW_SHARE * prepared.length
      ) {
        logSimhashGuardOnce(members.length, prepared.length)
        for (let i = 0; i < members.length; i += 1) {
          for (let j = i + 1; j < members.length; j += 1) {
            simhashBannedPairs.add(pairKeyOf(members[i].id, members[j].id))
          }
        }
      }
    }
  }

  const isRepeated = (a, b) => {
    // L1 identity: canonical URL, normalized title, SimHash (guarded, see simhashGroups).
    if (a.canonical && a.canonical === b.canonical) {
      return true
    }
    if (a.titleKey && a.titleKey === b.titleKey) {
      return true
    }
    if (simhashGroups(a, b, simhashBannedPairs)) {
      return true
    }
    // L2 semantic clause; the headline-conflict vetoes beat it, and beat an LLM-confirmed pair too.
    const vetoed = headlineConflict(a.signature, b.signature)
    if (vetoed) {
      return false
    }
    // An LLM-confirmed pair from the uncertain band groups — but only after the vetoes, so a
    // number/negation conflict is never overridden.
    if (a.feedId !== b.feedId) {
      return false
    }
    if (confirmedPairs.has(pairKeyOf(a.id, b.id))) {
      return true
    }
    const cosine = cosineOf.get(pairKeyOf(a.id, b.id))
    if (cosine !== undefined && cosine >= minCosine) {
      return true
    }
    if (
      Math.abs(a.publishedAtMs - b.publishedAtMs) <= HOME_STORY_WINDOW_MS &&
      tokenDice(a.tokens, b.tokens) >= TITLE_DICE_MIN
    ) {
      return true
    }
    return false
  }

  const sorted = [...prepared].toSorted((left, right) => left.id - right.id)
  for (let i = 0; i < sorted.length; i += 1) {
    for (let j = i + 1; j < sorted.length; j += 1) {
      if (isRepeated(sorted[i], sorted[j])) {
        union(sorted[i].id, sorted[j].id)
      }
    }
  }

  const membersOf = new Map()
  for (const item of sorted) {
    const root = find(item.id)
    if (!membersOf.has(root)) {
      membersOf.set(root, [])
    }
    membersOf.get(root).push(item)
  }

  const groups = []
  for (const members of membersOf.values()) {
    if (members.length < 2) {
      continue
    }
    // Representative: most body words, then oldest, then smallest id.
    const representative = [...members].toSorted(
      (left, right) =>
        right.words - left.words ||
        (left.publishedAtMs || 0) - (right.publishedAtMs || 0) ||
        left.id - right.id,
    )[0]
    groups.push({
      representativeId: representative.id,
      memberIds: members.map((item) => item.id).toSorted((left, right) => left - right),
      repeatedCount: members.length - 1,
    })
  }
  return groups.toSorted((left, right) => left.representativeId - right.representativeId)
}

/**
 * View-only projection of the repeated groups, like duplicate-projection: collapsed by default,
 * every member except the representative is hidden until the group is expanded. Canonical entry
 * order is untouched and nothing is marked read.
 */
export const projectRepeatedGroups = (entries, groups, expandedIds = new Set()) => {
  const hidden = new Set()
  const counts = new Map()
  const membersByRep = new Map()
  for (const group of groups) {
    counts.set(group.representativeId, group.memberIds.length)
    membersByRep.set(group.representativeId, group.memberIds)
    if (!expandedIds.has(group.representativeId)) {
      for (const id of group.memberIds) {
        if (id !== group.representativeId) {
          hidden.add(id)
        }
      }
    }
  }
  return {
    entries: entries.filter((entry) => !hidden.has(Number(entry?.id))),
    counts,
    membersByRep,
  }
}

/**
 * Clickbait (L3) for every entry of a large view. `markCounts` maps feedId -> the feed's current
 * owner-mark counts { clickbait, notClickbait }; the per-feed threshold is derived from them
 * (+0.1 per 3 "not clickbait", -0.05 per 3 "clickbait", see clickbait.js). `ownerMarks` maps
 * entryId -> the owner's mark: it wins over the model here (baked into the result as
 * `ownerMark`, so a later projection can tell a baked mark from an in-place one).
 */
const scoreViewClickbait = (
  prepared,
  entries,
  { markCounts = {}, ownerMarks = {}, model = CLICKBAIT_MODEL } = {},
) => {
  const byId = new Map(entries.map((entry) => [Number(entry?.id), entry]))
  const clickbait = {}
  for (const item of prepared) {
    const entry = byId.get(item.id)
    const bodyText = plainText(entry?.content ?? "")
    const threshold = deriveFeedThreshold(model.threshold, markCounts[item.feedId] ?? {})
    const result = scoreClickbait(item.title, bodyText, { model, threshold })
    const mark = ownerMarks[item.id] ?? ownerMarks[String(item.id)] ?? null
    const isOwnerMark = mark === "clickbait" || mark === "not-clickbait"
    const signals = isOwnerMark ? ["owner"] : result.signals
    clickbait[item.id] = {
      score: result.score,
      isClickbait: isOwnerMark ? mark === "clickbait" : result.isClickbait,
      signals,
      threshold: result.threshold,
      ...(isOwnerMark ? { ownerMark: mark } : {}),
    }
  }
  return clickbait
}

/**
 * The whole triage of one view: large-view gate, repeated groups and clickbait. Pure.
 * `entries` are the loaded entries of the current view (feed/category/All/Today).
 */
export const triageView = (
  entries,
  {
    nearDupPairs = [],
    nearDupMinCosine = null,
    markCounts = {},
    ownerMarks = {},
    nowMs = Date.now(),
    model,
  } = {},
) => {
  const list = Array.isArray(entries) ? entries : []
  if (!isLargeView(list, nowMs)) {
    return { largeView: false, groups: [], clickbait: {} }
  }
  const prepared = list
    .map((entry) => ({ entry, prepared: prepareEntry(entry) }))
    .filter(({ prepared }) => Number.isFinite(prepared.id))
    .map(({ entry, prepared }) => ({ entry, prepared }))
  // The L2 cosine floor comes from the active similarity profile (the server echoes it in the
  // near-duplicates response); the frozen constant is the fallback for an older sidecar.
  const minCosine =
    Number.isFinite(nearDupMinCosine) && nearDupMinCosine >= 0 && nearDupMinCosine <= 1
      ? nearDupMinCosine
      : NEAR_DUP_COSINE_MIN
  const groups = findRepeatedGroups(
    prepared.map(({ prepared: item }) => item),
    { nearDupPairs, minCosine, nowMs },
  )
  const clickbait = scoreViewClickbait(
    prepared.map(({ prepared: item }) => item),
    list,
    { markCounts, ownerMarks, model },
  )
  return { largeView: true, groups, clickbait }
}

const reviewThreshold = (nearDupMinCosine) =>
  Number.isFinite(nearDupMinCosine) && nearDupMinCosine >= 0 && nearDupMinCosine <= 1
    ? nearDupMinCosine
    : NEAR_DUP_COSINE_MIN

const entryFeedId = (entry) => Number(entry?.feed_id ?? entry?.feed?.id)

/**
 * The uncertain band of one triage result, as review items (titles only) for
 * POST /v1/triage-review: clickbait scores in [0.35, 0.70) and near-dup pairs with cosine in
 * [0.85, near_dup_min_cosine). At most TRIAGE_REVIEW_MAX_ITEMS items. Returns the items plus
 * `pairById`, which maps a dup_pair item id back to its [a, b] entry ids.
 */
export const uncertainReviewItems = (
  entries,
  { clickbait = {}, nearDupPairs = [], nearDupMinCosine = null } = {},
) => {
  const threshold = reviewThreshold(nearDupMinCosine)
  const list = Array.isArray(entries) ? entries : []
  const byId = new Map(list.map((entry) => [Number(entry?.id), entry]))

  const clickbaitItems = []
  for (const [idKey, value] of Object.entries(clickbait ?? {})) {
    const score = Number(value?.score)
    if (!(score >= UNCERTAIN_CLICKBAIT_MIN && score < UNCERTAIN_CLICKBAIT_MAX)) {
      continue
    }
    const entry = byId.get(Number(idKey))
    const feedId = entryFeedId(entry)
    const title = typeof entry?.title === "string" ? entry.title : ""
    if (!entry || !Number.isFinite(feedId) || !title) {
      continue
    }
    clickbaitItems.push({ id: Number(idKey), feed_id: feedId, kind: "clickbait", title })
  }

  const dupItems = []
  const pairById = new Map()
  const seenPairs = new Set()
  for (const pair of nearDupPairs ?? []) {
    const a = Number(pair?.entryAId ?? pair?.entry_a_id)
    const b = Number(pair?.entryBId ?? pair?.entry_b_id)
    const cosine = Number(pair?.cosine)
    if (!Number.isFinite(a) || !Number.isFinite(b) || a === b || !Number.isFinite(cosine)) {
      continue
    }
    if (!(cosine >= UNCERTAIN_DUP_COSINE_MIN && cosine < threshold)) {
      continue
    }
    // Stable ordering + dedupe: the same pair (in either direction) is sent once, and each pair
    // gets its own deterministic review id, so one entry in two pairs cannot collide.
    const minId = Math.min(a, b)
    const maxId = Math.max(a, b)
    const pairId = dupPairReviewId(minId, maxId)
    if (seenPairs.has(pairId)) {
      continue
    }
    seenPairs.add(pairId)
    const entryA = byId.get(minId)
    const entryB = byId.get(maxId)
    const titleA = typeof entryA?.title === "string" ? entryA.title : ""
    const titleB = typeof entryB?.title === "string" ? entryB.title : ""
    const feedId = entryFeedId(entryA)
    if (
      !entryA ||
      !entryB ||
      !titleA ||
      !titleB ||
      feedId !== entryFeedId(entryB) ||
      !Number.isFinite(feedId)
    ) {
      continue
    }
    dupItems.push({
      id: pairId,
      feed_id: feedId,
      kind: "dup_pair",
      title: titleA,
      pair_title: titleB,
    })
    pairById.set(pairId, [minId, maxId])
  }

  const items = [...clickbaitItems, ...dupItems].slice(0, TRIAGE_REVIEW_MAX_ITEMS)
  const keptIds = new Set(items.map((item) => `${item.kind}:${item.id}`))
  const keptPairById = new Map()
  for (const [id, pair] of pairById) {
    if (keptIds.has(`dup_pair:${id}`)) {
      keptPairById.set(id, pair)
    }
  }
  return { items, pairById: keptPairById }
}

/**
 * Merge LLM verdicts into a triage result. The LLM may only confirm or clear marks inside the
 * uncertain band; it never overrides a heuristic hit (same canonical URL / identical normalized
 * title — those already group) or the number/negation vetoes (applied in findRepeatedGroups
 * before any confirmed pair). Hide/dismiss decisions use the OPEN-TIME marks snapshot
 * (`ownerMarks`, entryId -> mark taken when the list was opened), never the live marks
 * (`liveOwnerMarks`): precedence is snapshot owner mark > LLM verdict > model threshold, so a
 * `clear` never overrides a snapshot "clickbait" mark, and a `confirm` never applies to an
 * entry whose snapshot mark is "not-clickbait" or that was marked after opening. Live marks only
 * affect the badge overlay in the projection.
 */
export const applyReviewVerdicts = (
  result,
  entries,
  verdicts,
  {
    pairById = new Map(),
    nearDupPairs = [],
    nearDupMinCosine = null,
    ownerMarks = {},
    liveOwnerMarks = null,
    nowMs = Date.now(),
  } = {},
) => {
  if (!result?.largeView || !Array.isArray(verdicts) || verdicts.length === 0) {
    return result
  }
  const threshold = reviewThreshold(nearDupMinCosine)
  const list = Array.isArray(entries) ? entries : []
  const prepared = list
    .map((entry) => prepareEntry(entry))
    .filter((item) => Number.isFinite(item.id))

  const band = new Set()
  for (const [idKey, value] of Object.entries(result.clickbait ?? {})) {
    const score = Number(value?.score)
    if (score >= UNCERTAIN_CLICKBAIT_MIN && score < UNCERTAIN_CLICKBAIT_MAX) {
      band.add(Number(idKey))
    }
  }

  const confirmedPairs = new Set()
  const clickbait = { ...result.clickbait }
  for (const verdict of verdicts) {
    if (verdict?.kind === "clickbait") {
      const id = Number(verdict?.id)
      if (!Number.isFinite(id)) {
        continue
      }
      if (!band.has(id)) {
        continue
      }
      const current = clickbait[id]
      if (!current) {
        continue
      }
      const snapshotMark = ownerMarks[id] ?? ownerMarks[String(id)] ?? null
      const liveMark = liveOwnerMarks?.get(id) ?? null
      const changedAfterOpen = liveMark !== (snapshotMark ?? null)
      if (verdict?.verdict === "confirm") {
        // The snapshot owner mark wins over a confirm; an entry marked after opening is left
        // to its live mark (badge only) — the verdict must not hide it.
        if (snapshotMark === "not-clickbait" || snapshotMark === "clickbait" || changedAfterOpen) {
          continue
        }
        const signals = [...(current.signals ?? [])]
        if (!signals.includes(LLM_SIGNAL)) {
          signals.push(LLM_SIGNAL)
        }
        clickbait[id] = {
          ...current,
          isClickbait: true,
          signals: signals.slice(0, 4),
          llmVerdict: "confirm",
        }
      } else if (verdict?.verdict === "clear") {
        // A clear never overrides a snapshot "clickbait" owner mark.
        if (snapshotMark === "clickbait") {
          continue
        }
        // The verdict is stored (not just the flag) so a later reprojection against a moved
        // per-feed threshold does not bring the badge back.
        clickbait[id] = { ...current, isClickbait: false, llmVerdict: "clear" }
      }
    } else if (verdict?.kind === "dup_pair" && verdict?.verdict === "confirm") {
      // The pair item id is the deterministic `pair:<min>:<max>` string (older callers may still
      // key the map by the numeric entry id).
      const rawId = verdict?.id
      const pair = pairById.get(rawId) ?? pairById.get(Number(rawId))
      if (!pair) {
        continue
      }
      const [a, b] = pair
      if (!prepared.some((item) => item.id === a) || !prepared.some((item) => item.id === b)) {
        continue
      }
      confirmedPairs.add(pairKeyOf(a, b))
    }
  }

  const groups = findRepeatedGroups(prepared, {
    nearDupPairs,
    minCosine: threshold,
    confirmedPairs,
    nowMs,
  })
  return { ...result, groups, clickbait }
}
