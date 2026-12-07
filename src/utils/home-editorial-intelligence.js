// Local, view-only calculations over the entries already loaded on Home.
/* eslint-disable import/extensions -- Native Node ESM tests import these utilities directly. */
import { duplicateKey } from "./duplicate-projection.js"
import { scoreHomeStory } from "./home-story-score.js"
import { HOME_STORY_MAX_SIZE, HOME_STORY_WINDOW_MS } from "./home-story-window.js"
/* eslint-enable import/extensions */

export const getEditorialTitle = (entry, fallback) =>
  typeof entry?.title === "string" && entry.title.trim() ? entry.title : fallback
const sourceId = (entry) => entry.feed_id ?? entry.feed?.id

// Conservative story grouping (NF-0402): precision over recall. Two entries are one story only
// with direct evidence: the same article under the user's duplicate setting, or, from different
// sources within the Home story window, one headline whose every content word appears in the other.
// Topic, actor or vocabulary overlap alone never groups, and contradicting or negating words keep
// headlines apart. Every member must match every other member (no chaining).
const MIN_HEADLINE_WORDS = 4
const MIN_HEADLINE_OVERLAP = 0.75
// Function words (English, Portuguese, Spanish) and time fillers carry no event identity.
const STOP_WORDS = new Set(
  (
    "a an and are as at be by for from has have in into is it its of on or that the this to was " +
    "were will with after amid over today now ao aos as com da das de do dos e em na nas o os " +
    "para pela pelas pelo pelos por que se sobre um uma hoje agora al del el en la las lo los " +
    "un una y con hoy ahora"
  ).split(" "),
)
// Extra words that negate or contradict the shorter headline mean a different claim, not a copy.
const CONTRADICTIONS = new Set(
  (
    "not no never nor without cannot don doesn didn isn aren wasn weren won hasn haven couldn " +
    "shouldn wouldn deny denies denied reject rejects rejected fail fails failed false fake hoax " +
    "nao nunca nem sem nega negou rejeita rejeitou falso falsa ni sin niega nego rechaza rechazo"
  ).split(" "),
)

const headlineWords = (title) =>
  new Set(
    (
      String(title ?? "")
        .toLocaleLowerCase("en-US")
        .normalize("NFKD")
        .replaceAll(/\p{M}/gu, "")
        .match(/[\p{L}\p{N}]+/gu) ?? []
    ).filter((word) => (word.length > 1 || /\d/u.test(word)) && !STOP_WORDS.has(word)),
  )

const sameHeadline = (left, right) => {
  const [short, long] = left.size <= right.size ? [left, right] : [right, left]
  if (short.size < MIN_HEADLINE_WORDS || short.size / long.size < MIN_HEADLINE_OVERLAP) {
    return false
  }
  for (const word of short) {
    if (!long.has(word)) {
      return false
    }
  }
  for (const word of long) {
    if (!short.has(word) && CONTRADICTIONS.has(word)) {
      return false
    }
  }
  return true
}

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
  return sameHeadline(left.words, right.words) ? "headline" : null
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
      words: headlineWords(entry.title),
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
