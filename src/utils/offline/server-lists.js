// What a sync asks the server for, and which of its answers the copy keeps.
import { validateMinifluxEntryList } from "@/utils/miniflux-response-validation"

export const COUNTERS_PATH = "/v1/feeds/counters"
// Small server responses kept so the app can start and show sources offline.
export const OFFLINE_SNAPSHOT_PATHS = [
  "/v1/feeds",
  "/v1/categories",
  COUNTERS_PATH,
  "/v1/me",
  "/v1/integrations/status",
]
const MAX_ENTRY_CONTENT_LENGTH = 1024 * 1024

export const isKeepable = (entry) => (entry.content?.length ?? 0) <= MAX_ENTRY_CONTENT_LENGTH

// Null when `signal` ended the requests.
export const requestLists = async (
  { api, showHidden, recentSnapshot, takenChanges },
  { limit, sent, signal },
) => {
  // The app has just loaded these on startup; when the replay sent nothing they are still the
  // server's answer, so they are kept instead of being requested a second time. The counters
  // also move with what was read here since.
  const getSnapshot = (path) => {
    const isCurrent = sent === 0 && !(path === COUNTERS_PATH && takenChanges.hasAny())
    return (isCurrent ? recentSnapshot(path) : undefined) ?? api.get(path, { signal })
  }
  const fetchEntries = async (filter) => {
    const response = await api.get(
      `/v1/entries?${filter}&limit=${limit}&globally_visible=${!showHidden}`,
      { signal },
    )
    return validateMinifluxEntryList(response).entries.filter((entry) => isKeepable(entry))
  }
  try {
    const [snapshots, unread, starred] = await Promise.all([
      Promise.all(OFFLINE_SNAPSHOT_PATHS.map((path) => getSnapshot(path))),
      fetchEntries("status=unread&order=published_at&direction=desc"),
      fetchEntries("starred=true&order=changed_at&direction=desc"),
    ])
    return { snapshots, unread, starred }
  } catch (error) {
    if (signal.aborted) {
      return null
    }
    throw error
  }
}
