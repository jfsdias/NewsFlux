// Loaded on demand (see src/utils/offline-reading.js): the offline runtime wired to the browser.
import { openIndexedDbStore } from "./database"
import { createOfflineImageCache } from "./image-cache"
import { createOfflineRuntime } from "./runtime"
import { rememberWaitingChanges } from "./waiting-hint"

import apiClient from "@/apis/ofetch"
import { takeRecentSnapshot } from "@/apis/offline-snapshot"
import { callNative } from "@/platform/bridge"
import { authState } from "@/store/authState"
import { dataState } from "@/store/dataState"
import {
  setOfflineAvailable,
  setOfflineSyncing,
  setPendingEntryChanges,
} from "@/store/offlineState"
import { settingsState } from "@/store/settingsState"
import isValidAuth, { getAuthSessionKey } from "@/utils/auth"
import { continuityFingerprint } from "@/utils/continuity-fingerprint"

const storageManager = globalThis.navigator?.storage

const isInstalledApp = () =>
  globalThis.navigator?.standalone === true ||
  Boolean(globalThis.matchMedia?.("(display-mode: standalone)").matches)

const offlineRuntime = createOfflineRuntime({
  openStore: () => openIndexedDbStore(globalThis.indexedDB),
  imageCache: createOfflineImageCache({
    cacheStorage: globalThis.caches,
    fetchImpl: globalThis.fetch.bind(globalThis),
  }),
  api: {
    get: (path, options) => apiClient.get(path, options),
    put: (path, body) => apiClient.put(path, body),
  },
  getSessionKey: () => {
    const auth = authState.get()
    return isValidAuth(auth) ? getAuthSessionKey(auth) : ""
  },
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
})

export default offlineRuntime
