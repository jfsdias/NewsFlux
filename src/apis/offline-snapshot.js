import apiClient from "./ofetch"

import { authState } from "@/store/authState"
import { withOfflineFallback } from "@/utils/offline-reading"

// How long an answer counts as current for the offline copy's own sync, which runs right after the
// app's startup requests (see takeRecentSnapshot).
const RECENT_SNAPSHOT_MS = 60_000
const recentAnswers = new Map()

// A small GET whose last answer the offline copy keeps (see OFFLINE_SNAPSHOT_PATHS).
const getWithOfflineSnapshot = (path, options) =>
  withOfflineFallback(
    async () => {
      const auth = authState.get()
      const value = await apiClient.get(path, options)
      recentAnswers.set(path, { auth, at: Date.now(), value })
      return value
    },
    (offline) => offline.readSnapshot(path),
  )

/**
 * The server's answer for `path` that the app received in the last minute under the current
 * sign-in, or undefined. The offline sync keeps it instead of asking the server again on startup.
 */
export const takeRecentSnapshot = (path, now = Date.now()) => {
  const answer = recentAnswers.get(path)
  return answer && answer.auth === authState.get() && now - answer.at <= RECENT_SNAPSHOT_MS
    ? answer.value
    : undefined
}

export default getWithOfflineSnapshot
