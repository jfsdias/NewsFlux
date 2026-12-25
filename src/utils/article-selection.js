const SELECTABLE_SOURCES = new Set(["all", "today", "starred", "feed", "category", "history"])
const ID_SCOPED_SOURCES = new Set(["feed", "category"])

const normalizeDate = (value) => {
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value.toISOString()
  }
  return value ?? null
}

export const isArticleSelectionAvailable = ({ from, homeMode = false }) =>
  !homeMode && SELECTABLE_SOURCES.has(from)

export const createArticleSelectionScopeKey = ({
  from,
  id,
  showStatus,
  filterString,
  filterDate,
  showHiddenFeeds,
  removeDuplicates,
  sessionRevision,
}) =>
  JSON.stringify({
    source: from ?? "all",
    sourceId: ID_SCOPED_SOURCES.has(from) ? String(id ?? "") : "",
    showStatus: showStatus ?? "all",
    search: filterString ?? "",
    date: normalizeDate(filterDate),
    showHiddenFeeds: Boolean(showHiddenFeeds),
    removeDuplicates: removeDuplicates ?? "none",
    sessionRevision: sessionRevision ?? 0,
  })

export const getSelectableArticleIds = (entries = []) =>
  new Set(entries.map((entry) => entry?.id).filter((id) => id !== undefined && id !== null))

/** The selected stories, in the order of the list. */
export const getSelectedArticles = (selectedIds, entries = []) =>
  entries.filter((entry) => selectedIds.has(entry?.id))

export const getSelectedUnreadIds = (selectedIds, entries) =>
  getSelectedArticles(selectedIds, entries)
    .filter((entry) => entry.status === "unread")
    .map((entry) => entry.id)

export const reconcileArticleSelection = (selectedIds, loadedFilteredEntries) => {
  const selectableIds = getSelectableArticleIds(loadedFilteredEntries)
  return new Set([...selectedIds].filter((entryId) => selectableIds.has(entryId)))
}

export const toggleArticleSelection = (selectedIds, entryId, selectableIds) => {
  if (!selectableIds.has(entryId)) {
    return new Set(selectedIds)
  }

  const nextSelectedIds = new Set(selectedIds)
  if (nextSelectedIds.has(entryId)) {
    nextSelectedIds.delete(entryId)
  } else {
    nextSelectedIds.add(entryId)
  }
  return nextSelectedIds
}

/**
 * While selecting, a click on a story selects it instead of opening it. With a modifier it still
 * opens in a new tab.
 *
 * @returns {boolean} True when the click was taken for the selection.
 */
export const claimSelectionClick = (event) => {
  if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) {
    return false
  }
  event.preventDefault()
  return true
}
