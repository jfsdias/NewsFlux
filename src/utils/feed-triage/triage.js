// Feed triage (spec §1): combines L1 local heuristics, L2 server cosine pairs and L3 clickbait
// into one deterministic, pure, testable decision. Nothing here touches the network or storage;
// the worker and the stores call it.
//
// A pair (a, b) is a "repetida" (same article republished) when ANY of:
//   - canonical URL equal (utm_*/fbclid/gclid/ref/amp/outputType=amp/fragment/www/trailing slash
//     and /amp/ removed, host lowercased);
//   - normalized title equal (casefold, NFKD accents out, editorial prefixes and site suffixes out);
//   - Hamming(SimHash(plain text, >= 80 words)) <= 3;
//   - (cosine(L2) >= 0.92 AND same feed) OR Dice(normalized title tokens) >= 0.6 — unless the
//     headline-conflict vetoes (different numbers, negations, opposites) fire, which beat L2.
// Cross-feed pairs with cosine between the existing grouper's threshold and 0.92 are NOT
// "repetidas": they stay with the existing "same story" grouping.
//
// Group representative: most body words, then oldest, then smallest id.

// eslint-disable-next-line import/no-relative-parent-imports -- the veto matcher lives one level up in utils
import { headlineConflict, headlineSignature } from "../story-headline-match.js" // eslint-disable-line import/extensions

import { canonicalUrl } from "./canonical-url.js" // eslint-disable-line import/extensions
import { CLICKBAIT_MODEL, feedClickbaitThreshold, scoreClickbait } from "./clickbait.js" // eslint-disable-line import/extensions
import {
  normalizeTitleKey,
  plainText,
  stripEditorialAffixes,
  titleTokens,
  tokenDice,
  wordCount,
} from "./normalize.js" // eslint-disable-line import/extensions
import { simhash64, simhashNear } from "./simhash.js" // eslint-disable-line import/extensions

// "Feed grande" (derived, no manual config): the current view with >= 40 loaded entries, or one
// feed with >= 30 entries published in the last 24 h. Only such views run the triage.
export const TRIAGE_MIN_ENTRIES = 40
export const TRIAGE_FEED_DAILY_MIN = 30
export const TRIAGE_FEED_WINDOW_MS = 24 * 60 * 60 * 1000

// Decision thresholds (frozen by the spec).
export const NEAR_DUP_COSINE_MIN = 0.92
export const TITLE_DICE_MIN = 0.6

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
  const perFeed = new Map()
  for (const entry of entries) {
    const feedId = Number(entry?.feed_id ?? entry?.feed?.id)
    const publishedAtMs = Date.parse(entry?.published_at)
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
    words: wordCount(bodyText),
    signature: headlineSignature(bareTitle),
  }
}

const pairKeyOf = (a, b) => (a < b ? `${a}:${b}` : `${b}:${a}`)

/**
 * The "repetida" groups of a prepared view. `nearDupPairs` is the server L2 answer
 * ([{ entryAId, entryBId, cosine }], optional — fail-open means L1+L3 still work without it).
 * Deterministic: union-find over pairs in id order, representative = most words, then oldest,
 * then smallest id.
 */
export const findRepeatedGroups = (
  prepared,
  { nearDupPairs = [], minCosine = NEAR_DUP_COSINE_MIN } = {},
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
  const union = (a, b) => {
    const rootA = find(a)
    const rootB = find(b)
    if (rootA !== rootB) {
      parent.set(rootB, rootA)
    }
  }

  const isRepeated = (a, b) => {
    // L1 identity: canonical URL, normalized title, SimHash.
    if (a.canonical && a.canonical === b.canonical) {
      return true
    }
    if (a.titleKey && a.titleKey === b.titleKey) {
      return true
    }
    if (simhashNear(a.simhash, b.simhash)) {
      return true
    }
    // L2 semantic clause; the headline-conflict vetoes beat it.
    const vetoed = headlineConflict(a.signature, b.signature)
    if (vetoed) {
      return false
    }
    const sameFeed = a.feedId === b.feedId
    const cosine = cosineOf.get(pairKeyOf(a.id, b.id))
    if (sameFeed && cosine !== undefined && cosine >= minCosine) {
      return true
    }
    if (tokenDice(a.tokens, b.tokens) >= TITLE_DICE_MIN) {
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
 * Clickbait (L3) for every entry of a large view. `dismissCounts` maps feedId -> local "not
 * clickbait" dismissals; each 3 raise that feed's threshold by +0.1 (ceiling 0.95).
 */
export const scoreViewClickbait = (
  prepared,
  entries,
  { dismissCounts = {}, model = CLICKBAIT_MODEL } = {},
) => {
  const byId = new Map(entries.map((entry) => [Number(entry?.id), entry]))
  const clickbait = {}
  for (const item of prepared) {
    const entry = byId.get(item.id)
    const bodyText = plainText(entry?.content ?? "")
    const threshold = feedClickbaitThreshold(model.threshold, dismissCounts[item.feedId] ?? 0)
    const result = scoreClickbait(item.title, bodyText, { model, threshold })
    clickbait[item.id] = {
      score: result.score,
      isClickbait: result.isClickbait,
      signals: result.signals,
      threshold: result.threshold,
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
  { nearDupPairs = [], dismissCounts = {}, nowMs = Date.now(), model } = {},
) => {
  const list = Array.isArray(entries) ? entries : []
  if (!isLargeView(list, nowMs)) {
    return { largeView: false, groups: [], clickbait: {} }
  }
  const prepared = list
    .map((entry) => ({ entry, prepared: prepareEntry(entry) }))
    .filter(({ prepared }) => Number.isFinite(prepared.id))
    .map(({ entry, prepared }) => ({ entry, prepared }))
  const groups = findRepeatedGroups(
    prepared.map(({ prepared: item }) => item),
    { nearDupPairs },
  )
  const clickbait = scoreViewClickbait(
    prepared.map(({ prepared: item }) => item),
    list,
    { dismissCounts, model },
  )
  return { largeView: true, groups, clickbait }
}

export { DAY_MS }
