// Why the article list is empty, and what the empty state offers. Pure and node-testable.

const getEffectiveStatus = (source, selectedStatus) => {
  if (source === "history") {
    return "all"
  }

  if (["all", "today", "starred"].includes(source)) {
    return selectedStatus === "unread" ? "unread" : "all"
  }

  if (["feed", "category"].includes(source) && ["unread", "starred"].includes(selectedStatus)) {
    return selectedStatus
  }

  return "all"
}

// The actions the notice offers, by id (EmptyListNotice builds the buttons): "show-all" where the
// unread filter hid stories that exist; a search offers "search-all" unless it already searched
// all stories, then "clear-search"; an empty date with Unread offers "show-read-too".
const getEmptyActions = (reason, effectiveStatus, source, starredCount) => {
  if (reason === "no-unread-articles") {
    return source !== "starred" || starredCount > 0 ? ["show-all"] : []
  }
  if (reason === "no-search-results") {
    return effectiveStatus === "all" ? ["clear-search"] : ["search-all"]
  }
  if (reason === "no-filter-results" && effectiveStatus === "unread") {
    return ["show-read-too"]
  }
  return []
}

const resolveArticleListEmptyState = ({
  articleListError,
  catalogLoadState,
  entryCount,
  feedCount,
  filterDate,
  filterString,
  infoFrom: source,
  isArticleListReady,
  showStatus: listStatus,
  starredCount,
}) => {
  if (!isArticleListReady || articleListError || entryCount > 0) {
    return null
  }

  const hasCatalogSnapshot = Boolean(catalogLoadState?.hasSnapshot)
  if (!hasCatalogSnapshot && !catalogLoadState?.error) {
    return { phase: "waiting-for-catalog" }
  }

  const effectiveStatus = getEffectiveStatus(source, listStatus)
  const effectiveDate = source === "today" ? null : filterDate
  const filters = {
    date: effectiveDate,
    query: filterString,
    status: effectiveStatus,
  }

  let reason = "no-articles"
  if (hasCatalogSnapshot && feedCount === 0) {
    reason = "no-feeds"
  } else if (filterString) {
    reason = "no-search-results"
  } else if (effectiveDate) {
    reason = "no-filter-results"
  } else if (effectiveStatus === "unread") {
    reason = "no-unread-articles"
  } else if (effectiveStatus === "starred" || source === "starred") {
    reason = "no-starred-articles"
  }

  return {
    phase: "empty",
    reason,
    filters,
    actions: getEmptyActions(reason, effectiveStatus, source, starredCount),
  }
}

export default resolveArticleListEmptyState
