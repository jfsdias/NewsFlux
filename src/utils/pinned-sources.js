// Pinned sources for the list title picker (DESIGN.md §6.2, item 3, F2.4).
// Pure helpers only: no I/O, no store imports. Native Node ESM tests import this directly.
/* eslint-disable import/extensions -- Native Node ESM tests import sibling helpers directly. */
import formatCategoryDisplayName from "./category-display-name.js"
/* eslint-enable import/extensions */

export const LIST_TITLE_PICKER_SEARCH_THRESHOLD = 12

const isPositiveFeedId = (value) => Number.isInteger(value) && value > 0

/**
 * The `pinnedSources` setting: unique positive feed ids in the order they were pinned.
 * A valid array keeps its identity so selectors only notify when the pick actually changes.
 */
export const sanitizePinnedSources = (value, fallback = []) => {
  if (!Array.isArray(value)) {
    return fallback
  }

  const seen = new Set()
  const valid = []
  let changed = false

  for (const item of value) {
    if (isPositiveFeedId(item) && !seen.has(item)) {
      seen.add(item)
      valid.push(item)
    } else {
      changed = true
    }
  }

  return changed ? valid : value
}

export const isSourcePinned = (pinnedSources, feedId) =>
  isPositiveFeedId(feedId) && Array.isArray(pinnedSources) && pinnedSources.includes(feedId)

export const pinSource = (pinnedSources, feedId) => {
  const list = Array.isArray(pinnedSources) ? pinnedSources : []
  if (!isPositiveFeedId(feedId) || list.includes(feedId)) {
    return list
  }
  return [...list, feedId]
}

export const unpinSource = (pinnedSources, feedId) => {
  const list = Array.isArray(pinnedSources) ? pinnedSources : []
  if (!isPositiveFeedId(feedId) || !list.includes(feedId)) {
    return list
  }
  return list.filter((id) => id !== feedId)
}

export const togglePinnedSource = (pinnedSources, feedId) =>
  isSourcePinned(pinnedSources, feedId)
    ? unpinSource(pinnedSources, feedId)
    : pinSource(pinnedSources, feedId)

/**
 * Moves a pinned feed up (-1) or down (+1) among the currently visible pinned feeds,
 * keeping any hidden or missing feed ids in their surrounding slots.
 */
export const movePinnedSource = (pinnedSources, feedId, direction, visibleFeedIds = null) => {
  if (!Array.isArray(pinnedSources) || ![-1, 1].includes(direction)) {
    return pinnedSources
  }

  const visibleSet = Array.isArray(visibleFeedIds) ? new Set(visibleFeedIds) : null

  const movableIndices = []
  for (const [index, id] of pinnedSources.entries()) {
    if (!visibleSet || visibleSet.has(id)) {
      movableIndices.push(index)
    }
  }

  const slot = movableIndices.findIndex((index) => pinnedSources[index] === feedId)
  const nextSlot = slot + direction
  if (slot < 0 || nextSlot < 0 || nextSlot >= movableIndices.length) {
    return pinnedSources
  }

  const next = [...pinnedSources]
  const fromIndex = movableIndices[slot]
  const toIndex = movableIndices[nextSlot]
  ;[next[fromIndex], next[toIndex]] = [next[toIndex], next[fromIndex]]
  return next
}

/**
 * Resolves pinned feed ids against currently visible feeds in pinned order.
 * Missing or hidden ids are skipped when showing and never removed from the setting.
 */
export const resolvePinnedFeeds = (pinnedSources, visibleFeeds) => {
  if (!Array.isArray(pinnedSources) || pinnedSources.length === 0 || !Array.isArray(visibleFeeds)) {
    return []
  }

  const feedsById = new Map()
  for (const feed of visibleFeeds) {
    if (feed && isPositiveFeedId(feed.id)) {
      feedsById.set(feed.id, feed)
    }
  }

  const resolved = []
  for (const id of pinnedSources) {
    const feed = feedsById.get(id)
    if (feed) {
      resolved.push(feed)
    }
  }
  return resolved
}

/**
 * Resolves the Pinned group inside an open picker: unpinned sources keep their slot until reopen,
 * while reordering moves still-pinned sources immediately.
 */
export const resolvePickerPinnedFeeds = ({ pinnedOnOpen, pinnedSources, visibleFeeds }) => {
  const snapshotIds = Array.isArray(pinnedOnOpen) ? pinnedOnOpen : []
  const liveSet = new Set(Array.isArray(pinnedSources) ? pinnedSources : [])
  const liveFeeds = resolvePinnedFeeds(pinnedSources, visibleFeeds)
  const feedsById = new Map()
  if (Array.isArray(visibleFeeds)) {
    for (const feed of visibleFeeds) {
      if (feed && isPositiveFeedId(feed.id)) {
        feedsById.set(feed.id, feed)
      }
    }
  }

  let liveCursor = 0
  const resolved = []
  const seen = new Set()

  for (const id of snapshotIds) {
    if (liveSet.has(id)) {
      const nextLive = liveFeeds[liveCursor]
      if (nextLive && !seen.has(nextLive.id)) {
        resolved.push(nextLive)
        seen.add(nextLive.id)
      }
      liveCursor += 1
      continue
    }
    const unpinnedFeed = feedsById.get(id)
    if (unpinnedFeed && !seen.has(unpinnedFeed.id)) {
      resolved.push(unpinnedFeed)
      seen.add(unpinnedFeed.id)
    }
  }

  while (liveCursor < liveFeeds.length) {
    const remaining = liveFeeds[liveCursor]
    if (remaining && !seen.has(remaining.id)) {
      resolved.push(remaining)
      seen.add(remaining.id)
    }
    liveCursor += 1
  }

  return resolved
}

export const shouldShowPickerSearch = (categories, visibleFeeds) =>
  (categories?.length ?? 0) + (visibleFeeds?.length ?? 0) > LIST_TITLE_PICKER_SEARCH_THRESHOLD

/** Fold accents and case so e.g. "politica" matches "Política". */
export const normalizeAccentFolded = (value) =>
  String(value ?? "")
    .normalize("NFD")
    .replaceAll(/\p{M}/gu, "")
    .toLowerCase()

export const includesIgnoreCaseAndAccents = (text, query) => {
  const normalizedQuery = normalizeAccentFolded(query).trim()
  if (!normalizedQuery) {
    return true
  }
  return normalizeAccentFolded(text).includes(normalizedQuery)
}

/**
 * Searches folders and visible sources for the list title picker.
 * Folders match by display name and come first; sources match by their own name only
 * (never their folder's) and come pinned first, then sorted by name.
 *
 * @param {{ categories?: any[], feeds?: any[], pinnedIds?: any[], query?: string,
 *   language?: string }} params
 */
export const searchPickerDestinations = ({
  categories = [],
  feeds = [],
  pinnedIds = [],
  query = "",
  language = "en-US",
}) => {
  const trimmedQuery = String(query ?? "").trim()
  if (!trimmedQuery) {
    return { categories: [], feeds: [] }
  }

  const matchingCategories = categories.filter((category) =>
    includesIgnoreCaseAndAccents(formatCategoryDisplayName(category), trimmedQuery),
  )

  const pinnedSet = new Set(Array.isArray(pinnedIds) ? pinnedIds : [])
  const matchingFeeds = feeds
    .filter((feed) => includesIgnoreCaseAndAccents(feed?.title, trimmedQuery))
    .toSorted((a, b) => {
      const aPinned = pinnedSet.has(a.id)
      const bPinned = pinnedSet.has(b.id)
      if (aPinned !== bPinned) {
        return aPinned ? -1 : 1
      }
      return String(a.title ?? "").localeCompare(String(b.title ?? ""), language, {
        numeric: true,
      })
    })

  return {
    categories: matchingCategories,
    feeds: matchingFeeds,
  }
}
