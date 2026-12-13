// Decides whether an empty Unread answer for "All" may zero the per-feed unread counters.
//
// The counters cover every visible feed. An empty answer only proves they are stale when the
// request was the plain, complete Unread list of those feeds: anything that can hide an unread
// entry from the answer while the counters still count it (a search, a date filter, a page past
// the first, feeds hidden from the request, an answer for another view) must leave them alone.
// When a guard cannot be established, the answer is "no".

export const getHiddenFeedSignature = (hiddenFeedIds) =>
  [...(hiddenFeedIds ?? [])].toSorted((a, b) => Number(a) - Number(b)).join(",")

/**
 * @param {object} input
 * @param {string} input.source List source; only "all" covers every visible feed.
 * @param {string} input.showStatus The list's status filter; only "unread" is the Unread list.
 * @param {unknown} input.total `total` of the response.
 * @param {boolean} [input.offline] The answer came from saved articles, not the server.
 * @param {string} [input.filterString] Search text of the request.
 * @param {unknown} [input.filterDate] Date filter of the request.
 * @param {number} [input.offset] Page offset of the request (0 or missing for the first page).
 * @param {boolean} input.isCurrent The answer belongs to the view and session still shown.
 * @param {boolean} input.showHiddenFeeds Hidden feeds were part of the request.
 * @param {boolean} input.catalogReady The feed catalog (and so the hidden set) is loaded.
 * @param {string} input.hiddenFeedSignatureAtRequest Hidden feeds when the request started.
 * @param {string} input.hiddenFeedSignatureNow Hidden feeds now.
 */
export const shouldReconcileEmptyUnreadAll = ({
  source,
  showStatus,
  total,
  offline = false,
  filterString = "",
  filterDate = null,
  offset = 0,
  isCurrent,
  showHiddenFeeds,
  catalogReady,
  hiddenFeedSignatureAtRequest,
  hiddenFeedSignatureNow,
}) => {
  if (source !== "all" || showStatus !== "unread") {
    return false
  }
  if (total !== 0 || offline === true || isCurrent !== true) {
    return false
  }
  if (filterString || filterDate || Number(offset) > 0) {
    return false
  }
  if (showHiddenFeeds !== true) {
    // The request excluded hidden feeds: the answer says nothing about them, so the hidden set
    // must be known, and unchanged since the request, for "visible feeds" to match it.
    return (
      catalogReady === true &&
      typeof hiddenFeedSignatureAtRequest === "string" &&
      hiddenFeedSignatureAtRequest === hiddenFeedSignatureNow
    )
  }
  return true
}
