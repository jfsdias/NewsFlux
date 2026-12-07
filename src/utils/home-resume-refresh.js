// When Home reloads itself on coming back (focus, a visible tab again, or the connection back).
// Pure, so the timing rules are tested without a browser.

// Focus and visibility events arrive in bursts; one refresh answers a burst.
export const HOME_RESUME_COALESCE_MS = 250
// A second burst this soon after a refresh is the same return.
export const HOME_RESUME_DUPLICATE_WINDOW_MS = 1200
// Coming back to a Home loaded less than a minute ago (a sheet, a password prompt, a quick app
// switch, a tab opened in the background) keeps it: reloading the list, sources and counts then
// only repeats the requests the app just made.
export const HOME_RESUME_MIN_AGE_MS = 60_000

/**
 * Whether a return to Home should reload it. `lastRefreshAt` is the last resume refresh and
 * `loadedAt` when the current Home list arrived (both in ms). A reconnection (`online`) refreshes
 * whatever the list's age, since the list may have been served from the offline copy.
 */
export const shouldRefreshHomeOnResume = ({ now, lastRefreshAt, loadedAt, online = false }) =>
  now - lastRefreshAt >= HOME_RESUME_DUPLICATE_WINDOW_MS &&
  (online || now - loadedAt >= HOME_RESUME_MIN_AGE_MS)
