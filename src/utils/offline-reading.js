import { isNative } from "@/platform/runtime"
// Offline reading entry points used by the API layer and the app shell. Everything that touches
// IndexedDB or Cache Storage lives in ./offline/browser-runtime.js, loaded only when it is first needed.
import {
  clearServedOffline,
  markServerReachable,
  markServerUnreachable,
  offlineState,
  resetOfflineState,
} from "@/store/offlineState"
import { getSettings } from "@/store/settingsState"
import scheduleWhenIdle from "@/utils/idle-callback"
import { isNetworkUnavailableError } from "@/utils/safe-request-error"

let runtimePromise = null

export const loadOfflineRuntime = () => {
  runtimePromise ??= import("./offline/browser-runtime")
    .then(({ default: runtime }) => runtime)
    .catch((error) => {
      runtimePromise = null
      throw error
    })
  return runtimePromise
}

export const isBrowserOffline = () => globalThis.navigator?.onLine === false

// The bundled shell can start offline without a controlling service worker.
export const canKeepOfflineCopy = () =>
  getSettings("offlineArticleLimit") > 0 &&
  Boolean(
    (isNative || globalThis.navigator?.serviceWorker?.controller) &&
    globalThis.indexedDB &&
    globalThis.caches &&
    globalThis.crypto?.subtle,
  )

// Runs `read` against the offline copy. Undefined when there is no copy for this account; an error
// that says the item is not saved offline is passed on.
const readOffline = async (read) => {
  try {
    return await read(await loadOfflineRuntime())
  } catch (error) {
    if (error?.category === "offline") {
      throw error
    }
    return
  }
}

const serveOffline = async (read, networkError) => {
  let result
  try {
    result = await readOffline(read)
  } catch (error) {
    markServerUnreachable()
    throw error
  }
  if (result === undefined) {
    throw networkError
  }
  markServerUnreachable({ servedOffline: true })
  return result
}

// A GET that falls back to the offline copy when the server cannot be reached.
export const withOfflineFallback = async (request, read) => {
  if (offlineState.get().available && isBrowserOffline()) {
    const result = await readOffline(read).catch(() => {})
    if (result !== undefined) {
      markServerUnreachable({ servedOffline: true })
      return result
    }
  }

  try {
    const result = await request()
    markServerReachable()
    return result
  } catch (error) {
    if (!isNetworkUnavailableError(error)) {
      throw error
    }
    return serveOffline(read, error)
  }
}

const queueOffline = async (entryIds, updates) => {
  const queued = await readOffline((runtime) => runtime.enqueueEntryUpdates(entryIds, updates))
  if (queued) {
    markServerUnreachable()
  }
  return Boolean(queued)
}

// A read, unread or star change. Without a connection it is saved and applied as if it succeeded;
// it is sent when the server is reachable again (see startOfflineReading).
export const withOfflineQueue = async (send, entryIds, updates) => {
  if (offlineState.get().pendingCount > 0) {
    // This change supersedes a saved one. Waiting for the runtime also lets a replay in progress
    // finish first, so the saved value can never reach the server after this one.
    await readOffline((runtime) => runtime.discardChanges(entryIds, updates))
  }
  if (
    offlineState.get().available &&
    isBrowserOffline() &&
    (await queueOffline(entryIds, updates))
  ) {
    return
  }

  try {
    const result = await send()
    markServerReachable()
    return result
  } catch (error) {
    if (isNetworkUnavailableError(error) && (await queueOffline(entryIds, updates))) {
      return
    }
    throw error
  }
}

// The saved server version lets the app start without a network for the account it belongs to.
export const resumeOfflineSession = async () => {
  if (getSettings("offlineArticleLimit") <= 0) {
    return null
  }
  const version = await readOffline((runtime) => runtime.getServerVersionForResume())
  if (version) {
    markServerUnreachable({ servedOffline: true })
  }
  return version ?? null
}

export const clearOfflineData = async () => {
  resetOfflineState()
  await readOffline((runtime) => runtime.clear())
}

// Offline reading is off. The copy may be from an earlier visit that nothing has read yet, so the
// device is asked, not the state. With changes still to send it stays, and the next opening,
// foregrounding or reconnection tries again. The runtime publishes what is left; the screen may
// still show stories of the copy, so `servedOffline` waits for the refresh.
const retireOfflineCopy = async () => {
  const result = await readOffline((runtime) => runtime.retire())
  if (result?.answered) {
    markServerReachable()
  }
}

let lastSyncAt = 0

/**
 * Refreshes the offline copy from the server (newest unread, starred, sources and images).
 *
 * @returns {Promise<"synced" | "skipped" | "failed">} "synced" when the copy was refreshed,
 *   "skipped" when there was nothing to do (offline, offline reading off, or a superseded run),
 *   "failed" when the sync itself errored.
 */
export const syncOfflineCopy = async () => {
  if (isBrowserOffline()) {
    return "skipped"
  }
  if (getSettings("offlineArticleLimit") <= 0) {
    lastSyncAt = Date.now()
    await retireOfflineCopy()
    return "skipped"
  }
  if (!canKeepOfflineCopy()) {
    return "skipped"
  }
  lastSyncAt = Date.now()
  try {
    const runtime = await loadOfflineRuntime()
    const { status } = await runtime.sync()
    if (status === "synced") {
      markServerReachable()
      return "synced"
    }
    return "skipped"
  } catch {
    // The copy stays as it was; the next opening, foregrounding or reconnection tries again.
    return "failed"
  }
}

const FOREGROUND_SYNC_INTERVAL_MS = 15 * 60 * 1000

// Keeps the offline copy fresh for the signed-in session and settles what happened offline.
// `ready` resolves once the app's own startup requests are done; `onReconnected` refreshes what
// the screen showed from the offline copy.
export const startOfflineReading = ({ ready, onReconnected }) => {
  let stopped = false
  let reconnecting = null
  let cancelIdle = null

  const reconnect = () => {
    reconnecting ??= (async () => {
      if (offlineState.get().pendingCount > 0) {
        const runtime = await loadOfflineRuntime()
        const { stopped } = await runtime.replay()
        if (!stopped) {
          markServerReachable()
        }
      }
      await syncOfflineCopy()
      const { available, servedOffline, unreachable } = offlineState.get()
      // With the copy gone nothing above asked the server: the refresh finds out, once.
      const canRefresh = !unreachable || (!available && !isBrowserOffline())
      if (!stopped && canRefresh && servedOffline) {
        clearServedOffline()
        onReconnected()
      }
    })()
      .catch(() => null)
      .finally(() => {
        reconnecting = null
      })
  }

  const handleOnline = () => reconnect()
  const handleOffline = () => {
    if (offlineState.get().available) {
      markServerUnreachable()
    }
  }
  const handleVisibilityChange = () => {
    if (globalThis.document.visibilityState !== "visible") {
      return
    }
    if (offlineState.get().unreachable) {
      reconnect()
    } else if (Date.now() - lastSyncAt > FOREGROUND_SYNC_INTERVAL_MS) {
      void syncOfflineCopy()
    }
  }
  // A request answered by the server after an outage (for example, a pull to refresh).
  const unsubscribe = offlineState.listen((state, previous) => {
    if (previous.unreachable && !state.unreachable && (state.servedOffline || state.pendingCount)) {
      reconnect()
    }
  })

  globalThis.addEventListener("online", handleOnline)
  globalThis.addEventListener("offline", handleOffline)
  globalThis.document.addEventListener("visibilitychange", handleVisibilityChange)
  void ready.then(() => {
    if (!stopped) {
      cancelIdle = scheduleWhenIdle(() =>
        offlineState.get().unreachable ? reconnect() : void syncOfflineCopy(),
      )
    }
    return null
  })

  return () => {
    stopped = true
    cancelIdle?.()
    unsubscribe()
    globalThis.removeEventListener("online", handleOnline)
    globalThis.removeEventListener("offline", handleOffline)
    globalThis.document.removeEventListener("visibilitychange", handleVisibilityChange)
  }
}
