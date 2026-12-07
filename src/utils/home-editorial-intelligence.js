// Local, view-only calculations over the entries already loaded on Home.
/* eslint-disable import/extensions -- Native Node ESM tests import these utilities directly. */
import { duplicateKey } from "./duplicate-projection.js"
import { scoreHomeStory } from "./home-story-score.js"
import { HOME_STORY_MAX_SIZE, HOME_STORY_WINDOW_MS } from "./home-story-window.js"
import { headlineSignature, headlineSimilarity } from "./story-headline-match.js"
/* eslint-enable import/extensions */

export const getEditorialTitle = (entry, fallback) =>
  typeof entry?.title === "string" && entry.title.trim() ? entry.title : fallback
const sourceId = (entry) => entry.feed_id ?? entry.feed?.id

// Conservative story grouping (NF-0402): precision over recall. Two entries are one story only
// with direct evidence: the same article under the user's duplicate setting, or, from different
// sources within the Home story window, headlines similar enough under the calibrated matcher in
// story-headline-match.js (same event words, names and numbers; never opposite outcomes,
// negations or template titles). Every member must match every other member (no chaining).
// Chosen on the tune split of fixtures/story-grouping-calibration-v1.json: the lowest threshold on
// the sweep at least 0.05 above the best-scoring false pair there, so precision keeps a margin
// (story-grouping-calibration.test.js checks the choice and the precision and recall).
export const HEADLINE_LINK_THRESHOLD = 0.4

// "duplicate", "headline" or null: the direct evidence that two entries report one story.
const storyLink = (left, right) => {
  if (left.duplicate !== null && left.duplicate === right.duplicate) {
    return "duplicate"
  }
  if (
    left.source === null ||
    right.source === null ||
    left.source === right.source ||
    !Number.isFinite(left.time) ||
    !Number.isFinite(right.time) ||
    Math.abs(left.time - right.time) > HOME_STORY_WINDOW_MS
  ) {
    return null
  }
  return headlineSimilarity(left.words, right.words) >= HEADLINE_LINK_THRESHOLD ? "headline" : null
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

/**
 * Groups loaded entries into stories. Returns only groups of two or more entries, each
 * `{ entries, reason }` with entries oldest first and `reason` "duplicate" when every member is the
 * same article, otherwise "headline". Pure: entries are never mutated.
 */
export const groupHomeStories = (entries, { duplicateOption = "none" } = {}) => {
  const seen = new Set()
  const candidates = []
  for (const entry of entries) {
    if (entry?.id == null || seen.has(entry.id)) {
      continue
    }
    seen.add(entry.id)
    const source = sourceId(entry)
    candidates.push({
      entry,
      duplicate: duplicateKey(entry, duplicateOption),
      source: source == null ? null : String(source),
      time: Date.parse(entry.published_at),
      words: headlineSignature(entry.title),
    })
  }
  const groups = []
  for (const candidate of candidates.toSorted(compareCanonical)) {
    let joined = false
    for (const group of groups) {
      if (group.members.length >= HOME_STORY_MAX_SIZE) {
        continue
      }
      const links = group.members.map((member) => storyLink(member, candidate))
      if (links.every(Boolean)) {
        group.members.push(candidate)
        group.headline ||= links.includes("headline")
        joined = true
        break
      }
    }
    if (!joined) {
      groups.push({ members: [candidate], headline: false })
    }
  }
  return groups
    .filter(({ members }) => members.length > 1)
    .map(({ members, headline }) => ({
      entries: members.map(({ entry }) => entry),
      reason: headline ? "headline" : "duplicate",
    }))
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
// at most one entry per story, preferring new categories first. One entry per source too, unless
// that leaves the list short (few sources, or Focus on one source): then a source may repeat.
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
  const sourceFrequency = new Map()
  for (const entry of recent) {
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
  const ranked = recent
    .map((entry, index) => {
      const sources = storySources[storyById.get(entry.id)]
      const { score } = scoreHomeStory(entry, {
        now,
        sourceFrequency,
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
    recentCount: recent.length,
    sourceCount: new Set(entries.map((entry) => sourceId(entry)).filter((id) => id != null)).size,
    unreadCount: entries.filter((entry) => entry.status === "unread").length,
  }
}

// The briefing is only displayed while the editorial tools are enabled, so skip the work otherwise.
export const selectBriefing = (enabled, entries, options, build = buildBriefing) =>
  enabled ? build(entries, options) : EMPTY_BRIEFING
