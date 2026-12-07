// Starred is a collection: it opens showing all its articles, even when other views show unread
// only. Pure and node-testable; settingsState applies the result in memory only.

/**
 * The next Starred status session for the list's source, or null when nothing changes.
 * Entering Starred with "unread" shows All and keeps the user's own status as the baseline;
 * leaving Starred brings that status back. A Smart View owns the status while it is open.
 *
 * @param {{ source: string, showStatus: string, baseline: { showStatus: string } | null, smartView: boolean }} params
 * @returns {{ baseline: { showStatus: string } | null, showStatus: string } | null}
 */
const nextStarredStatusSession = ({ baseline, showStatus, smartView, source }) => {
  if (source === "starred") {
    if (baseline || smartView || showStatus !== "unread") {
      return null
    }
    return { baseline: { showStatus }, showStatus: "all" }
  }
  return baseline ? { baseline: null, showStatus: baseline.showStatus } : null
}

export default nextStarredStatusSession
