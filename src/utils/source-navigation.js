const normalizeSourceQuery = (query) => query.trim().toLocaleLowerCase()

export const getNextUnreadSources = (source, categories, feeds) => {
  const isCategory = source?.type === "category" || source?.from === "category"
  const items = isCategory
    ? categories
    : categories.flatMap((category) => feeds.filter((feed) => feed.category.id === category.id))
  const currentIndex = items.findIndex((item) => String(item.id) === String(source.id))
  if (currentIndex === -1 || items.length < 2) {
    return []
  }
  const ordered = []
  for (let offset = 1; offset < items.length; offset += 1) {
    const item = items[(currentIndex + offset) % items.length]
    if (item.unreadCount > 0) {
      ordered.push({
        type: isCategory ? "category" : "feed",
        id: item.id,
        title: item.title,
        unreadCount: item.unreadCount,
      })
    }
  }
  return ordered
}

export const getNextUnreadSource = (source, categories, feeds = []) =>
  getNextUnreadSources(source, categories, feeds)[0] ?? null

export const getSourcePath = ({ type, id }) => `/${type}/${id}`

/**
 * Where to go once a Mark all as read is done, or null to stay. A tap that named its place wins over
 * the setting "Jump to next unread", so nothing is skipped.
 */
export const getPathAfterMarkAll = ({ goTo, jumpToNext, source, categories, feeds }) => {
  if (goTo) {
    return goTo
  }
  const next =
    jumpToNext && ["feed", "category"].includes(source.type)
      ? getNextUnreadSource(source, categories, feeds)
      : null
  return next ? getSourcePath(next) : null
}

export const getVisibleFeedSearchMatches = (feeds, query = "") => {
  const normalizedQuery = normalizeSourceQuery(query)
  if (!normalizedQuery) {
    return feeds
  }

  return feeds.filter((feed) => feed.title.toLocaleLowerCase().includes(normalizedQuery))
}

export const getUnreadNavigationFeeds = (visibleFeeds, query = "") =>
  getVisibleFeedSearchMatches(visibleFeeds, query).filter((feed) => feed.unreadCount > 0)

export const getGroupedUnreadNavigationFeeds = (categories = [], visibleFeeds = [], query = "") => {
  if (!Array.isArray(categories) || categories.length === 0) {
    return []
  }

  const unreadFeeds = getUnreadNavigationFeeds(visibleFeeds, query)
  if (unreadFeeds.length === 0) {
    return []
  }

  const feedsByCategoryId = new Map()
  for (const feed of unreadFeeds) {
    const categoryId = feed?.category?.id ?? feed?.categoryId
    if (categoryId === undefined || categoryId === null) {
      continue
    }
    const key = String(categoryId)
    if (!feedsByCategoryId.has(key)) {
      feedsByCategoryId.set(key, [])
    }
    feedsByCategoryId.get(key).push(feed)
  }

  const groups = []
  for (const category of categories) {
    if (!category || category.id === undefined || category.id === null) {
      continue
    }
    const matchingFeeds = feedsByCategoryId.get(String(category.id))
    if (matchingFeeds && matchingFeeds.length > 0) {
      groups.push({
        category,
        feeds: matchingFeeds,
      })
    }
  }

  return groups
}

export const getMatchingCategories = (categories, feedsGroupedById, query = "") => {
  const normalizedQuery = normalizeSourceQuery(query)
  if (!normalizedQuery) {
    return categories
  }

  return categories.filter(
    (category) =>
      getVisibleFeedSearchMatches(feedsGroupedById[category.id] || [], normalizedQuery).length > 0,
  )
}

export const getSearchExpandedCategoryKeys = (expandedKeys, matchingCategoryKeys, query = "") => {
  if (!normalizeSourceQuery(query)) {
    return expandedKeys
  }

  return [...new Set([...expandedKeys, ...matchingCategoryKeys])]
}

export const getCurrentZeroUnreadSource = (
  visibleFeeds,
  currentFeedId,
  isUnreadMode,
  retainedCurrentFeedId,
) => {
  if (
    !isUnreadMode ||
    currentFeedId === null ||
    currentFeedId === undefined ||
    retainedCurrentFeedId === null ||
    retainedCurrentFeedId === undefined ||
    String(currentFeedId) !== String(retainedCurrentFeedId)
  ) {
    return null
  }

  return (
    visibleFeeds.find(
      (feed) => String(feed.id) === String(currentFeedId) && feed.unreadCount === 0,
    ) ?? null
  )
}

// One visual rule for every unread badge: the exact number up to a cap, then "<cap>+". Every bar and
// the sidebar cap at 99, so a badge stays compact and inside its own tab/rail even on phone widths.
// The Sources page is where sources are compared, and its rows have the room: there the cap is 999.
// With numbers enabled the accessible name carries the exact count.
const NAVIGATION_BADGE_MAX = 99
export const RAIL_NAVIGATION_BADGE_MAX = 99
export const SOURCES_BADGE_MAX = 999

export const formatNavigationBadge = (count, { max = NAVIGATION_BADGE_MAX } = {}) => {
  const numericCount = Math.trunc(Number(count))
  if (!Number.isFinite(numericCount) || numericCount <= 0) {
    return null
  }
  return numericCount > max ? `${max}+` : String(numericCount)
}

// Only the bar and rail replace a hidden count, and only for unread destinations.
export const navigationIndicator = (count, countType, showCounts, max = NAVIGATION_BADGE_MAX) => {
  const badge = formatNavigationBadge(count, { max })
  return {
    badge: showCounts ? badge : null,
    dot: !showCounts && countType === "unread" && badge !== null,
  }
}

/**
 * @param {string} label
 * @param {number} count
 * @param {{ countType?: string, dot?: boolean, polyglot?: import("@/app-types").Polyglot, showZero?: boolean }} [options]
 */
export const formatNavigationCountLabel = (
  label,
  count,
  { countType = "unread", dot = false, polyglot, showZero = false } = {},
) => {
  const safeLabel = typeof label === "string" ? label : ""
  if (dot) {
    return (
      polyglot?.t("sidebar.unread_dot_aria", { label: safeLabel }) ?? `${safeLabel}, unread stories`
    )
  }
  const numericCount = Number(count)
  const hasVisibleCount =
    Number.isFinite(numericCount) && (numericCount > 0 || (showZero && numericCount === 0))

  if (!hasVisibleCount) {
    return safeLabel
  }

  const normalizedCount = Math.max(0, Math.trunc(numericCount))
  if (polyglot && typeof polyglot.t === "function") {
    const phraseKey =
      countType === "items" ? "sidebar.items_count_aria" : "sidebar.unread_count_aria"
    return polyglot.t(phraseKey, {
      label: safeLabel,
      count: normalizedCount,
      smart_count: normalizedCount,
    })
  }

  if (countType === "items") {
    const unit = normalizedCount === 1 ? "story" : "stories"
    return `${safeLabel}, ${normalizedCount} ${unit}`
  }

  return `${safeLabel}, ${normalizedCount} unread`
}
