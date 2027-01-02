// The status of the list now, and how a search's own status appears and goes away. Pure and
// node-testable.

/**
 * The status the list is in right now. While a search is in force the list has a status of its
 * own (`searchStatus`, "all" for every new search); without a search it is the saved setting.
 *
 * @param {{ filterString?: string, searchStatus?: string | null }} content
 * @param {string} savedStatus The saved `showStatus` setting.
 */
export const resolveArticleListStatus = ({ filterString, searchStatus } = {}, savedStatus) =>
  filterString ? (searchStatus ?? "all") : savedStatus

/**
 * The `searchStatus` after the query changes: a new search starts at "all", a running one keeps its
 * status, and a cleared search forgets it (the list returns to the saved setting).
 *
 * @param {{ filterString?: string, searchStatus?: string | null }} current
 * @param {string} nextFilterString
 */
export const nextSearchStatus = (current, nextFilterString) => {
  if (!nextFilterString) {
    return null
  }
  return current.filterString ? (current.searchStatus ?? "all") : "all"
}
