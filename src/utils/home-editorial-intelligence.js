// Local, view-only calculations over the entries already loaded on Home.
/* eslint-disable import/extensions -- Native Node ESM tests import these utilities directly. */
import { duplicateKey } from "./duplicate-projection.js"
import { isThinHeadline } from "./home-headline-substance.js"
import {
  buildSourceDiversityPolicy,
  countEligibleSourceStories,
  selectDiverseStories,
} from "./home-source-diversity.js"
import { scoreHomeStory } from "./home-story-score.js"
import { HOME_STORY_MAX_SIZE, HOME_STORY_WINDOW_MS } from "./home-story-window.js"
import { headlineSignature, headlineSimilarity } from "./story-headline-match.js"
/* eslint-enable import/extensions */

export const getEditorialTitle = (entry, fallback) =>
  typeof entry?.title === "string" && entry.title.trim() ? entry.title : fallback
const sourceId = (entry) => entry.feed_id ?? entry.feed?.id

// Conservative story grouping (NF-0402): precision over recall. Two entries are one story only
// with direct evidence: the same article under the user's duplicate setting, or, within the Home
// story window, headlines similar enough under the calibrated matcher in story-headline-match.js
// (same event words, names and figures; never opposite outcomes, negations or template titles).
// Every member must match every other member (no chaining).
// Chosen on real headlines (the owner's review and public feeds, not kept here): 0.45 joined wrong
// pairs and 0.55 lost a quarter of the right links. story-grouping-calibration.test.js checks it,
// with precision and recall, on the invented headlines of fixtures/story-grouping-calibration-v2.json.
export const HEADLINE_LINK_THRESHOLD = 0.5
// One source runs one story once, so two of its headlines are one story only when nearly identical
// (a republished or lightly edited headline), never on a looser rewrite.
const SAME_SOURCE_LINK_THRESHOLD = 0.85

// Signatures depend on the title only; Home regroups the same titles on every snapshot, load-more
// and mute, so they are computed once and kept for a bounded number of titles.
const SIGNATURE_CACHE_LIMIT = 5000
const signatureCache = new Map()
const signatureOf = (title) => {
  const key = typeof title === "string" ? title : ""
  let signature = signatureCache.get(key)
  if (signature === undefined) {
    if (signatureCache.size >= SIGNATURE_CACHE_LIMIT) {
      signatureCache.delete(signatureCache.keys().next().value)
    }
    signature = headlineSignature(key)
  } else {
    signatureCache.delete(key)
  }
  signatureCache.set(key, signature)
  return signature
}

// "duplicate", "headline" or null: the direct evidence that two entries report one story.
// Exported so home-coverage.js can reuse the exact decision instead of re-deriving it.
export const storyLink = (left, right, headlines) => {
  if (left.duplicate !== null && left.duplicate === right.duplicate) {
    return "duplicate"
  }
  if (
    !headlines ||
    left.source === null ||
    right.source === null ||
    !Number.isFinite(left.time) ||
    !Number.isFinite(right.time) ||
    Math.abs(left.time - right.time) > HOME_STORY_WINDOW_MS
  ) {
    return null
  }
  const threshold =
    left.source === right.source ? SAME_SOURCE_LINK_THRESHOLD : HEADLINE_LINK_THRESHOLD
  return headlineSimilarity(left.words, right.words) >= threshold ? "headline" : null
}

const compareIds = (left, right) => {
  const leftNumber = Number(left.id)
  const rightNumber = Number(right.id)
  if (Number.isFinite(leftNumber) && Number.isFinite(rightNumber) && leftNumber !== rightNumber) {
    return leftNumber - rightNumber
  }
  return String(left.id).localeCompare(String(right.id))
}

// Oldest first, undated last, then by id: the grouping depends on the entries, never on their
// input order, so every permutation of the same entries gives the same groups.
const compareCanonical = (left, right) => {
  const leftTime = Number.isFinite(left.time) ? left.time : Number.POSITIVE_INFINITY
  const rightTime = Number.isFinite(right.time) ? right.time : Number.POSITIVE_INFINITY
  return leftTime === rightTime ? compareIds(left.entry, right.entry) : leftTime - rightTime
}

const addToIndex = (index, key, groupIndex) => {
  const found = index.get(key)
  if (found) {
    found.add(groupIndex)
  } else {
    index.set(key, new Set([groupIndex]))
  }
}

// A headline link needs at least this many shared event words (see story-headline-match.js).
const MIN_SHARED_FOR_LINK = 2

// Each new entry joins the first group (in creation order) whose every member it links to, or
// starts its own. It must link to the group's first member, so only groups whose first member
// shares its duplicate key or two event words with it can qualify: an inverted index on those
// keeps this far from comparing every pair.
const placeCandidates = (index, entries) => {
  const candidates = []
  for (const entry of entries) {
    const id = entry?.id == null ? null : String(entry.id)
    if (id === null || index.ids.has(id)) {
      continue
    }
    index.ids.add(id)
    const source = sourceId(entry)
    candidates.push({
      entry,
      duplicate: duplicateKey(entry, index.duplicateOption),
      source: source == null ? null : String(source),
      time: Date.parse(entry.published_at),
      words: signatureOf(entry.title),
    })
  }
  for (const candidate of candidates.toSorted(compareCanonical)) {
    const keys = index.headlines
      ? [...candidate.words.tokens].filter(([, weight]) => weight > 0.25).map(([token]) => token)
      : []
    const options = new Set(
      candidate.duplicate === null ? [] : index.byDuplicate.get(candidate.duplicate),
    )
    // Two headlines with figures must share one, exact or rounded (headlineConflict). Look up
    // those anchors directly, bypassing even very frequent template words.
    // First members without figures remain eligible for either kind of headline.
    const { figureKeys } = candidate.words
    if (keys.length >= MIN_SHARED_FOR_LINK) {
      const sharedWords = new Map()
      const postings =
        figureKeys.length > 0 || index.withFigures.size === 0
          ? [index.byToken]
          : [index.byToken, index.withFigures]
      for (const posting of postings) {
        for (const key of keys) {
          for (const groupIndex of posting.get(key) ?? []) {
            const shared = (sharedWords.get(groupIndex) ?? 0) + 1
            sharedWords.set(groupIndex, shared)
            if (shared === MIN_SHARED_FOR_LINK) {
              options.add(groupIndex)
            }
          }
        }
      }
      for (const figure of figureKeys) {
        for (const groupIndex of index.withFigures.get(figure) ?? []) {
          options.add(groupIndex)
        }
      }
    }
    let target = -1
    for (const groupIndex of [...options].toSorted((left, right) => left - right)) {
      index.comparisons += 1
      const group = index.groups[groupIndex]
      if (
        group.members.length < HOME_STORY_MAX_SIZE &&
        group.members.every((member) => storyLink(member, candidate, index.headlines))
      ) {
        target = groupIndex
        break
      }
    }
    if (target === -1) {
      target = index.groups.length
      index.groups.push({ members: [candidate] })
      const posting = figureKeys.length > 0 ? index.withFigures : index.byToken
      for (const key of new Set([...keys, ...figureKeys])) {
        addToIndex(posting, key, target)
      }
      if (candidate.duplicate !== null) {
        addToIndex(index.byDuplicate, candidate.duplicate, target)
      }
    } else {
      index.groups[target].members.push(candidate)
    }
  }
  return index
}

/**
 * The story index of a set of entries: every entry in a group (most alone), plus the lookups that
 * let later entries join. `headlines: false` (the "Group stories" switch off) groups copies of
 * one article only. Read with `storyGroupsOf`; grow with `extendStoryIndex`.
 */
export const createStoryIndex = (entries, { duplicateOption = "none", headlines = true } = {}) =>
  placeCandidates(
    {
      duplicateOption,
      headlines,
      ids: new Set(),
      groups: [],
      comparisons: 0,
      withFigures: new Map(),
      byToken: new Map(),
      byDuplicate: new Map(),
    },
    entries,
  )

/**
 * A new index with `entries` added after the ones already indexed: earlier groups keep their
 * members, so entries loaded later (load-more, a story that arrived after the Essentials snapshot)
 * join the stories already shown instead of regrouping them. The given index is not changed.
 */
const extendStoryIndex = (index, entries) =>
  placeCandidates(
    {
      ...index,
      ids: new Set(index.ids),
      groups: index.groups.map((group) => ({ members: [...group.members] })),
      withFigures: new Map([...index.withFigures].map(([key, groups]) => [key, new Set(groups)])),
      byToken: new Map([...index.byToken].map(([key, groups]) => [key, new Set(groups)])),
      byDuplicate: new Map([...index.byDuplicate].map(([key, groups]) => [key, new Set(groups)])),
    },
    entries,
  )

/**
 * The index's groups of two or more entries, each `{ entries, reason }` with entries oldest first
 * and `reason` "duplicate" when every member is the same article, otherwise "headline". With
 * `isLive`, members it rejects (muted, hidden) are left out first.
 *
 * @param {Object} index
 * @param {(entry: Object) => boolean} [isLive]
 */
const storyGroupsOf = (index, isLive = () => true) => {
  const groups = []
  for (const group of index.groups) {
    const members = group.members.filter(({ entry }) => isLive(entry))
    if (members.length < 2) {
      continue
    }
    const [{ duplicate }] = members
    groups.push({
      entries: members.map(({ entry }) => entry),
      reason:
        duplicate !== null && members.every((member) => member.duplicate === duplicate)
          ? "duplicate"
          : "headline",
    })
  }
  return groups
}

/**
 * Groups loaded entries into stories (see `createStoryIndex` and `storyGroupsOf`). Pure: entries
 * are never mutated.
 */
export const groupHomeStories = (entries, options) =>
  storyGroupsOf(createStoryIndex(entries, options))

// Home asks again on every store update (reading on scroll included); the answer only changes
// when the set of loaded entries does, so it is kept per index and membership.
const projectionCache = new WeakMap()
const PROJECTION_CACHE_LIMIT = 4

/**
 * Story groups over `entries`, built on `index` (an Essentials snapshot's): entries the index lacks
 * join it as later entries, then members no longer in `entries` are left out. Returns the same
 * array while the ids of `entries` stay the same, so a read-status change never regroups (members
 * are the entry objects first seen: look up live ones by id).
 */
export const projectStoryGroups = (index, entries) => {
  const live = new Set()
  const later = []
  for (const entry of entries) {
    if (entry?.id == null) {
      continue
    }
    const id = String(entry.id)
    live.add(id)
    if (!index.ids.has(id)) {
      later.push(entry)
    }
  }
  // Groups never depend on input order, so neither does the key.
  const key = [...live].toSorted().join(",")
  let cache = projectionCache.get(index)
  if (!cache) {
    cache = new Map()
    projectionCache.set(index, cache)
  }
  const cached = cache.get(key)
  if (cached) {
    return cached
  }
  const extended = later.length === 0 ? index : extendStoryIndex(index, later)
  const groups = storyGroupsOf(extended, (entry) => live.has(String(entry.id)))
  if (cache.size >= PROJECTION_CACHE_LIMIT) {
    cache.delete(cache.keys().next().value)
  }
  cache.set(key, groups)
  return groups
}

export const projectFocus = (entries, feedId) =>
  feedId === "" ? entries : entries.filter((entry) => String(sourceId(entry)) === feedId)
// Feeds and servers disagree on the clock by a few minutes; an entry dated that little in the future
// is new (age 0), not excluded. Further ahead it waits until its time comes.
const FUTURE_TOLERANCE_MS = 15 * 60_000
const EMPTY_BRIEFING = Object.freeze({
  entries: Object.freeze([]),
  recentCount: 0,
  sourceCount: 0,
  unreadCount: 0,
})

// Picks up to five stories from the last story window by their Home score (home-story-score.js),
// leaving out headlines that name no event (home-headline-substance.js), at most one entry per story, preferring new categories first. One entry per source too, unless
// that leaves the list short (few sources, or Focus on one source): then a source may repeat.
/**
 * @typedef {Object} BriefingResult
 * @property {readonly Object[]} entries
 * @property {number} recentCount
 * @property {number} sourceCount
 * @property {number} unreadCount
 * @property {Map<string | number, string>} [reasons]
 * @property {Set<string | number>} [lifted]
 * @property {Object} [relaxedConstraints]
 */

/**
 * @param {Array<Object>} entries
 * @param {{ now?: number, preferences?: Object, categoryPreferences?: Object,
 *   groups?: Array<Object>, profile?: Object | null, learnedAffinity?: Map<string, number> | null,
 *   readEntryIds?: Set<string | number> | null, homeQuietSourceDiversity?: boolean,
 *   activeFeedId?: string | number }} [options]
 * @returns {BriefingResult}
 */
export const buildBriefing = (
  entries,
  {
    now = Date.now(),
    preferences = {},
    categoryPreferences = {},
    groups = [],
    profile = null,
    learnedAffinity = null,
    // Entries to rank as already read; by default each entry's own status. Home passes the status
    // each entry had when it first loaded, so reading an Essential does not reorder the list.
    readEntryIds = null,
    homeQuietSourceDiversity = false,
    activeFeedId = "",
  } = {},
) => {
  const recent = entries.filter((entry) => {
    const time = Date.parse(entry.published_at)
    return (
      Number.isFinite(time) &&
      time <= now + FUTURE_TOLERANCE_MS &&
      now - time <= HOME_STORY_WINDOW_MS
    )
  })
  const balance = homeQuietSourceDiversity && !activeFeedId
  const sourceFrequency = new Map()
  for (const entry of balance ? [] : recent) {
    const source = sourceId(entry)
    if (source != null) {
      sourceFrequency.set(String(source), (sourceFrequency.get(String(source)) ?? 0) + 1)
    }
  }
  const storyById = new Map(
    groups.flatMap((group, index) => group.entries.map((entry) => [entry.id, index])),
  )
  const storySources = groups.map(
    (group) =>
      new Set(
        group.entries
          .map((entry) => sourceId(entry))
          .filter((id) => id != null)
          .map(String),
      ),
  )
  // A headline that names no event (a digest, a newsletter, a live page) is not a story to rank.
  const eligible = recent.filter((entry) => !isThinHeadline(entry.title))
  const policy = balance
    ? buildSourceDiversityPolicy(countEligibleSourceStories(eligible, storyById), storyById)
    : null
  const ranked = eligible
    .map((entry, index) => {
      const sources = storySources[storyById.get(entry.id)]
      const { score } = scoreHomeStory(entry, {
        now,
        sourceFrequency: policy?.frequency ?? sourceFrequency,
        otherSources: sources ? sources.size - Number(sources.has(String(sourceId(entry)))) : 0,
        preferences,
        categoryPreferences,
        profile,
        learnedAffinity,
        read: readEntryIds ? readEntryIds.has(entry.id) : entry.status === "read",
      })
      return { entry, index, score }
    })
    .toSorted((a, b) => b.score - a.score || a.index - b.index)
  const summary = {
    recentCount: recent.length,
    sourceCount: new Set(entries.map((entry) => sourceId(entry)).filter((id) => id != null)).size,
    unreadCount: entries.filter((entry) => entry.status === "unread").length,
  }
  if (policy) {
    const { selected, reasons, relaxedConstraints } = selectDiverseStories(ranked, policy)
    return { entries: selected, reasons, relaxedConstraints, ...summary }
  }
  const chosen = []
  const usedSources = new Set()
  const usedCategories = new Set()
  const usedStories = new Set()
  const passes = [
    { requireNewCategory: true, oneSourceEach: true },
    { requireNewCategory: false, oneSourceEach: true },
    { requireNewCategory: false, oneSourceEach: false },
  ]
  for (const { requireNewCategory, oneSourceEach } of passes) {
    for (const item of ranked) {
      const source = sourceId(item.entry)
      const category = item.entry.feed?.category?.id
      const story = storyById.get(item.entry.id)
      if (
        chosen.includes(item.entry) ||
        (oneSourceEach && source != null && usedSources.has(source)) ||
        (story != null && usedStories.has(story)) ||
        (requireNewCategory && category != null && usedCategories.has(category))
      ) {
        continue
      }
      chosen.push(item.entry)
      if (source != null) {
        usedSources.add(source)
      }
      if (category != null) {
        usedCategories.add(category)
      }
      if (story != null) {
        usedStories.add(story)
      }
      if (chosen.length === 5) {
        break
      }
    }
    if (chosen.length === 5) {
      break
    }
  }
  return {
    entries: chosen,
    ...summary,
  }
}

// The briefing is only displayed while the editorial tools are enabled, so skip the work otherwise.
/**
 * @returns {BriefingResult}
 */
export const selectBriefing = (enabled, entries, options = {}, build = buildBriefing) => {
  if (!enabled) {
    return EMPTY_BRIEFING
  }
  const { learnedAffinity, now = Date.now() } = options
  const briefing = build(entries, { ...options, now })
  if (!learnedAffinity?.size || ![...learnedAffinity.values()].some((value) => value > 0)) {
    return briefing
  }
  // Keep every input (including the snapshot clock and balancing) fixed except learning.
  const baseline = build(entries, { ...options, now, learnedAffinity: null })
  const lifted = new Set()
  for (const [index, entry] of briefing.entries.entries()) {
    const previous = baseline.entries.findIndex((other) => other.id === entry.id)
    if (learnedAffinity.get(String(sourceId(entry))) > 0 && (previous === -1 || previous > index)) {
      lifted.add(entry.id)
    }
  }
  return { ...briefing, lifted }
}
