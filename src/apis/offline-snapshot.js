import apiClient from "./ofetch"

import { withOfflineFallback } from "@/utils/offline-reading"

// A small GET whose last answer the offline copy keeps (see OFFLINE_SNAPSHOT_PATHS).
const getWithOfflineSnapshot = (path, options) =>
  withOfflineFallback(
    () => apiClient.get(path, options),
    (offline) => offline.readSnapshot(path),
  )

export default getWithOfflineSnapshot
