// Loaded on demand (see src/utils/offline-reading.js): the offline runtime wired to the browser.
import { batch } from "nanostores"

import { openIndexedDbStore } from "./database"
import { createOfflineImageCache } from "./image-cache"
import createOfflineRuntime from "./runtime"
import { requestWhileAnswering } from "./server-silence"
import { rememberWaitingChanges } from "./waiting-hint"

import apiClient from "@/apis/ofetch"
import { takeRecentSnapshot } from "@/apis/offline-snapshot"
import { callNative, nativeBridge } from "@/platform/bridge"
import phonePicture from "@/platform/pictures"
import { authState } from "@/store/authState"
import { contentState, setActiveContent, setEntries } from "@/store/contentState"
import { dataState } from "@/store/dataState"
import {
  offlineState,
  setOfflineAvailable,
  setOfflineSyncing,
  setPendingEntryChanges,
} from "@/store/offlineState"
import { settingsState } from "@/store/settingsState"
import isValidAuth, { getAuthSessionKey } from "@/utils/auth"
import { continuityFingerprint } from "@/utils/continuity-fingerprint"
import { patchEntries } from "@/utils/fetched-content"
import { createSafeRequestError } from "@/utils/safe-request-error"

const storageManager = globalThis.navigator?.storage

const isInstalledApp = () =>
  globalThis.navigator?.standalone === true ||
  Boolean(globalThis.matchMedia?.("(display-mode: standalone)").matches)

const correctEntries = (fieldsById) => {
  // Replace just the corrected fields, leaving an open reader's content and position alone.
  batch(() => {
    setActiveContent((entry) => {
      const fields = fieldsById.get(entry?.id)
      return fields ? { ...entry, ...fields } : entry
    })
    setEntries((entries) => patchEntries(entries, fieldsById))
  })
}

const refreshVisibleOfflineEntries = async (loadEntries) => {
  if (!offlineState.get().servedOffline) {
    return
  }
  const stored = await loadEntries()
  if (!offlineState.get().servedOffline) {
    return
  }

  const { activeContent, entries } = contentState.get()
  const changed = new Map()
  for (const story of [...entries, activeContent]) {
    const entry = stored.get(story?.id)
    // entry is only set for a story with an id, so story is not null when entry is.
    const current = /** @type {Object} */ (story)
    if (entry && (current.status !== entry.status || current.starred !== entry.starred)) {
      changed.set(entry.id, { status: entry.status, starred: entry.starred })
    }
  }
  if (changed.size > 0) {
    correctEntries(changed)
  }
}

const browser = {
  openStore: () => openIndexedDbStore(globalThis.indexedDB),
  imageCache: createOfflineImageCache({
    cacheStorage: globalThis.caches,
    fetchImpl: async (url, options) => {
      // With the server away there is most likely no connection: these wait for the next sync.
      if (offlineState.get().unreachable) {
        throw createSafeRequestError({ networkUnavailable: true })
      }
      return nativeBridge() ? phonePicture(url, options) : globalThis.fetch(url, options)
    },
  }),
  // Sending what waits holds the copy: with a server that is not there, it ends in seconds.
  api: {
    /**
     * @param {string} path
     * @param {{ signal?: AbortSignal }} [options]
     */
    get: (path, { signal } = {}) =>
      requestWhileAnswering((ending) => apiClient.get(path, { signal: ending }), signal),
    /**
     * @param {string} path
     * @param {Object} body
     * @param {{ signal?: AbortSignal }} [options]
     */
    put: (path, body, { signal } = {}) =>
      requestWhileAnswering((ending) => apiClient.put(path, body, { signal: ending }), signal),
  },
  getSessionKey: () => {
    const auth = authState.get()
    return isValidAuth(auth) ? getAuthSessionKey(auth) : ""
  },
  getServer: () => authState.get().server,
  digest: (value) => continuityFingerprint(`offline:${value}`),
  getSettings: () => settingsState.get(),
  getServerVersion: () => dataState.get().version,
  storage: {
    estimate: async () => storageManager?.estimate?.() ?? null,
    persisted: async () => (await storageManager?.persisted?.()) ?? false,
    persist: async () => (await storageManager?.persist?.()) ?? false,
    // Asking outside an installed app can show a permission prompt in some browsers. An installed
    // app is where offline reading matters, and where browsers grant it without asking.
    shouldPersist: isInstalledApp,
  },
  publish: {
    correctEntries,
    refreshVisibleOfflineEntries,
    setAvailable: setOfflineAvailable,
    setPending: (changesByEntryId) => {
      rememberWaitingChanges(changesByEntryId.size > 0)
      setPendingEntryChanges(changesByEntryId)
    },
    setSyncing: setOfflineSyncing,
  },
  recentSnapshot: (path) => takeRecentSnapshot(path),
  takeArrivals: async () => {
    const kept = await callNative("takeArticles")
    return kept?.body
      ? { receivedAt: Date.parse(kept.receivedAt), response: JSON.parse(kept.body) }
      : null
  },
}

const createBrowserRuntime = (getWaitingChanges) => {
  const changeChannel =
    globalThis.indexedDB && typeof BroadcastChannel === "function"
      ? new BroadcastChannel("newsflux-offline-copy")
      : null
  // createOfflineRuntime infers takeArrivals' type from its own `async () => null` default
  // (Promise<null>), narrower than the real contract addArrivals reads ({ receivedAt, response } or
  // null). The argument satisfies the runtime contract; the cast only bridges that inference gap.
  const runtime = createOfflineRuntime(
    /** @type {NonNullable<Parameters<typeof createOfflineRuntime>[0]>} */ (
      /** @type {unknown} */ ({ ...browser, changeChannel, getWaitingChanges })
    ),
  )
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") {
      void runtime.checkCopyRevision().catch(() => null)
    }
  })
  return runtime
}

export default createBrowserRuntime
