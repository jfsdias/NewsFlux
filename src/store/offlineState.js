import { atom, map } from "nanostores"

// Transient view of offline reading for this page. The saved articles themselves live in
// IndexedDB and are only read by the lazily loaded offline runtime (src/utils/offline/runtime.js).
const createDefaultValue = () => ({
  // An offline copy for the signed-in account exists on this browser.
  available: false,
  // The last request to the server failed without an answer, or the browser reports no network.
  unreachable: false,
  // Something on screen came from the offline copy instead of the server.
  servedOffline: false,
  // Read, unread and star changes saved on this device and not yet confirmed by the server.
  pendingCount: 0,
  syncing: false,
  // The app has just opened and the server takes its time to answer anything.
  connecting: false,
})

export const offlineState = map(createDefaultValue())

// True while OfflineStatus has shrunk to its cloud-only mark on the window's bar, so reader bars
// and rails reserve space for it without overlapping their buttons.
export const offlineMarkShownState = atom(false)

// Pending changes by entry ID ({ status?, starred? }), mirrored here so that a server response that
// arrives before the queue is replayed does not briefly undo what the reader already did.
let pendingChangesByEntryId = new Map()

export const setPendingEntryChanges = (changesByEntryId) => {
  pendingChangesByEntryId = changesByEntryId
  offlineState.setKey("pendingCount", changesByEntryId.size)
}

export const applyPendingEntryChanges = (entry) => {
  const change = pendingChangesByEntryId.get(entry?.id)
  return change ? { ...entry, ...change } : entry
}

export const setOfflineAvailable = (available) => offlineState.setKey("available", available)

export const setConnecting = (connecting) => offlineState.setKey("connecting", connecting)

export const setOfflineSyncing = (syncing) => offlineState.setKey("syncing", syncing)

// `servedOffline` stays set until the screen is refreshed from the server (see startOfflineReading).
export const markServerReachable = () => {
  if (offlineState.get().unreachable) {
    offlineState.setKey("unreachable", false)
  }
}

export const clearServedOffline = () => offlineState.setKey("servedOffline", false)

export const markServerUnreachable = ({ servedOffline = false } = {}) => {
  const current = offlineState.get()
  if (!current.unreachable || (servedOffline && !current.servedOffline)) {
    offlineState.set({
      ...current,
      unreachable: true,
      servedOffline: current.servedOffline || servedOffline,
    })
  }
}

export const resetOfflineState = () => {
  pendingChangesByEntryId = new Map()
  offlineState.set(createDefaultValue())
}
