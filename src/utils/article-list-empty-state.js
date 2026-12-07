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

const resolveArticleListEmptyState = ({
  articleListError,
  catalogLoadState,
  entryCount,
  feedCount,
  filterDate,
  filterString,
  infoFrom: source,
  isArticleListReady,
  showStatus: selectedStatus,
  starredCount,
}) => {
  if (!isArticleListReady || articleListError || entryCount > 0) {
    return null
  }

  const hasCatalogSnapshot = Boolean(catalogLoadState?.hasSnapshot)
  if (!hasCatalogSnapshot && !catalogLoadState?.error) {
    return { phase: "waiting-for-catalog" }
  }

  const effectiveStatus = getEffectiveStatus(source, selectedStatus)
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

  // "Show all" where the unread filter hides articles that exist. Starred knows its size; other
  // views offer it whenever they show unread only.
  const showAll = reason === "no-unread-articles" && (source !== "starred" || starredCount > 0)

  return { phase: "empty", reason, filters, showAll }
}

export default resolveArticleListEmptyState
