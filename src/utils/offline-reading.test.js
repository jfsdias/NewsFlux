import assert from "node:assert/strict"
import { existsSync } from "node:fs"
import { registerHooks } from "node:module"
import path from "node:path"
import { beforeEach, test } from "node:test"
import { fileURLToPath, pathToFileURL } from "node:url"

const sourceRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const moduleMocks = {
  "./offline/browser-runtime": "export default globalThis.__offlineRuntime",
  "@/store/settingsState": "export const getSettings = (key) => globalThis.__offlineSettings[key]",
}

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (moduleMocks[specifier]) {
      return {
        shortCircuit: true,
        url: `data:text/javascript,${encodeURIComponent(moduleMocks[specifier])}`,
      }
    }
    if (specifier.startsWith("@/")) {
      const target = path.resolve(sourceRoot, `${specifier.slice(2)}.js`)
      if (existsSync(target)) {
        return nextResolve(pathToFileURL(target).href, context)
      }
    }
    return nextResolve(specifier, context)
  },
})

const calls = []
const runtime = {
  result: undefined,
  queued: true,
  retired: { retired: false, answered: false },
  replayed: { sent: 1, conflicts: 0 },
  syncResult: { status: "synced", entryCount: 3 },
  syncError: null,
  readEntryList: async (url) => {
    calls.push(["read", url])
    return runtime.result
  },
  enqueueEntryUpdates: async (entryIds, updates) => {
    calls.push(["enqueue", entryIds, updates])
    return runtime.queued
  },
  discardChanges: async (entryIds, updates) => {
    calls.push(["discard", entryIds, updates])
  },
  clear: async () => {
    calls.push(["clear"])
  },
  replay: async () => {
    calls.push(["replay"])
    if (!runtime.replayed.stopped) {
      setPendingEntryChanges(new Map())
    }
    return runtime.replayed
  },
  retire: async () => {
    calls.push(["retire"])
    return runtime.retired
  },
  sync: async () => {
    calls.push(["sync"])
    if (runtime.syncError) {
      throw runtime.syncError
    }
    return runtime.syncResult
  },
}
globalThis.__offlineRuntime = runtime
globalThis.__offlineSettings = { offlineArticleLimit: 200 }

// canKeepOfflineCopy() needs the browser storage surface; node has crypto.subtle already.
Object.defineProperty(globalThis, "navigator", {
  configurable: true,
  value: { onLine: true, serviceWorker: { controller: {} } },
})
Object.defineProperty(globalThis, "indexedDB", { configurable: true, value: {} })
Object.defineProperty(globalThis, "caches", { configurable: true, value: {} })
const windowEvents = new EventTarget()
globalThis.addEventListener = windowEvents.addEventListener.bind(windowEvents)
globalThis.removeEventListener = windowEvents.removeEventListener.bind(windowEvents)
globalThis.document = Object.assign(new EventTarget(), { visibilityState: "visible" })

const {
  withOfflineFallback,
  withOfflineQueue,
  clearOfflineData,
  startOfflineReading,
  syncOfflineCopy,
} = await import(new URL("offline-reading.js", import.meta.url))
const { offlineState, resetOfflineState, setPendingEntryChanges } = await import(
  new URL("../store/offlineState.js", import.meta.url)
)

const noConnection = () => Object.assign(new Error("Request failed"), { networkUnavailable: true })
const read = (offline) => offline.readEntryList("/v1/entries?status=unread")

beforeEach(() => {
  calls.length = 0
  runtime.result = undefined
  runtime.queued = true
  runtime.retired = { retired: false, answered: false }
  runtime.replayed = { sent: 1, conflicts: 0 }
  runtime.syncResult = { status: "synced", entryCount: 3 }
  runtime.syncError = null
  globalThis.navigator.onLine = true
  globalThis.__offlineSettings.offlineArticleLimit = 200
  resetOfflineState()
})

test("an answered request is used as is and never touches the offline copy", async () => {
  offlineState.setKey("unreachable", true)

  assert.deepEqual(await withOfflineFallback(async () => ({ total: 1 }), read), { total: 1 })
  assert.deepEqual(calls, [])
  assert.equal(offlineState.get().unreachable, false)
})

test("without a connection the offline copy answers and the state says so", async () => {
  runtime.result = { total: 2, entries: [], offline: true }

  const result = await withOfflineFallback(async () => {
    throw noConnection()
  }, read)

  assert.equal(result.offline, true)
  assert.equal(offlineState.get().unreachable, true)
  assert.equal(offlineState.get().servedOffline, true)
})

test("without a copy, or for other failures, the original error is passed on", async () => {
  const networkError = noConnection()
  await assert.rejects(
    withOfflineFallback(async () => {
      throw networkError
    }, read),
    (error) => error === networkError,
  )

  const serverError = Object.assign(new Error("Request failed"), { status: 500 })
  calls.length = 0
  await assert.rejects(
    withOfflineFallback(async () => {
      throw serverError
    }, read),
    (error) => error === serverError,
  )
  assert.deepEqual(calls, [])
})

test("a change made without a connection is saved and reported as done", async () => {
  const result = await withOfflineQueue(
    async () => {
      throw noConnection()
    },
    [1],
    { status: "read" },
  )

  assert.equal(result, undefined)
  assert.deepEqual(calls, [["enqueue", [1], { status: "read" }]])
  assert.equal(offlineState.get().unreachable, true)
})

test("a change that cannot be saved fails as before", async () => {
  runtime.queued = false
  const networkError = noConnection()

  await assert.rejects(
    withOfflineQueue(
      async () => {
        throw networkError
      },
      [1],
      { status: "read" },
    ),
    (error) => error === networkError,
  )
})

test("an online change first discards saved changes of the same entries", async () => {
  setPendingEntryChanges(new Map([[1, { status: "read" }]]))

  await withOfflineQueue(
    async () => {
      calls.push(["send"])
      return { ok: true }
    },
    [1],
    { status: "unread" },
  )

  assert.deepEqual(
    calls.map(([name]) => name),
    ["discard", "send"],
  )
})

test("clearing resets the visible state and the stored copy", async () => {
  offlineState.setKey("available", true)
  setPendingEntryChanges(new Map([[1, { status: "read" }]]))

  await clearOfflineData()

  assert.equal(offlineState.get().available, false)
  assert.equal(offlineState.get().pendingCount, 0)
  assert.deepEqual(calls, [["clear"]])
})

test("syncOfflineCopy reports synced and marks the server reachable when the copy was refreshed", async () => {
  offlineState.setKey("unreachable", true)
  runtime.syncResult = { status: "synced", entryCount: 12 }

  assert.equal(await syncOfflineCopy(), "synced")
  assert.deepEqual(calls, [["sync"]])
  assert.equal(offlineState.get().unreachable, false)
})

test("syncOfflineCopy reports skipped when the runtime had nothing to sync", async () => {
  runtime.syncResult = { status: "skipped" }

  assert.equal(await syncOfflineCopy(), "skipped")
  assert.deepEqual(calls, [["sync"]])
})

test("syncOfflineCopy reports failed when the sync itself throws", async () => {
  offlineState.setKey("unreachable", true)
  runtime.syncError = new Error("indexeddb exploded")

  assert.equal(await syncOfflineCopy(), "failed")
  assert.equal(offlineState.get().unreachable, true)
})

test("syncOfflineCopy reports skipped without a connection", async () => {
  globalThis.navigator.onLine = false
  assert.equal(await syncOfflineCopy(), "skipped")
  assert.deepEqual(calls, [])
})

test("with offline reading off, a copy left from before goes even if nothing read it yet", async () => {
  globalThis.__offlineSettings.offlineArticleLimit = 0
  runtime.retired = { retired: true, answered: true }
  offlineState.setKey("unreachable", true)

  assert.equal(await syncOfflineCopy(), "skipped")
  assert.deepEqual(calls, [["retire"]])
  assert.equal(offlineState.get().unreachable, false)
})

test("with offline reading off, a copy that went without the server proves nothing about it", async () => {
  globalThis.__offlineSettings.offlineArticleLimit = 0
  runtime.retired = { retired: true, answered: false }
  offlineState.set({ ...offlineState.get(), unreachable: true, servedOffline: true })

  assert.equal(await syncOfflineCopy(), "skipped")
  assert.equal(offlineState.get().unreachable, true)
  assert.equal(offlineState.get().servedOffline, true)
})

test(
  "back online with offline reading off, stories shown from the copy are refreshed once",
  {
    timeout: 5000,
  },
  async () => {
    globalThis.__offlineSettings.offlineArticleLimit = 0
    let refreshes = 0
    const { promise: refreshed, resolve: markRefreshed } = Promise.withResolvers()
    const stop = startOfflineReading({
      ready: new Promise(() => {}),
      onReconnected: () => {
        refreshes += 1
        markRefreshed()
      },
    })
    try {
      offlineState.set({
        ...offlineState.get(),
        available: true,
        servedOffline: true,
        unreachable: true,
      })
      setPendingEntryChanges(new Map([[1, { status: "read" }]]))

      // Still no server: the change waits and the screen stays as it is.
      runtime.replayed = { sent: 0, conflicts: 0, stopped: true }
      windowEvents.dispatchEvent(new Event("online"))
      await new Promise((resolve) => setTimeout(resolve, 20))
      assert.equal(refreshes, 0)
      assert.equal(offlineState.get().servedOffline, true)

      runtime.replayed = { sent: 1, conflicts: 0 }
      runtime.retired = { retired: true, answered: false }
      windowEvents.dispatchEvent(new Event("online"))
      await refreshed
      assert.equal(refreshes, 1)
      assert.equal(offlineState.get().servedOffline, false)
      assert.equal(offlineState.get().unreachable, false)
    } finally {
      stop()
    }
  },
)

test("with offline reading off, changes that could not be sent stay in sight", async () => {
  globalThis.__offlineSettings.offlineArticleLimit = 0
  offlineState.setKey("available", true)
  setPendingEntryChanges(new Map([[1, { status: "read" }]]))

  assert.equal(await syncOfflineCopy(), "skipped")
  assert.deepEqual(calls, [["retire"]])
  assert.equal(offlineState.get().pendingCount, 1)
  assert.equal(offlineState.get().available, true)
})

test("with the copy gone and nothing to send, the return of the connection refreshes the screen once", async () => {
  globalThis.__offlineSettings.offlineArticleLimit = 0
  runtime.retired = { retired: true, answered: false }
  let refreshes = 0
  const stop = startOfflineReading({
    ready: new Promise(() => {}),
    onReconnected: () => {
      refreshes += 1
    },
  })
  const settle = () => new Promise((resolve) => setTimeout(resolve, 20))
  try {
    offlineState.set({ ...offlineState.get(), servedOffline: true, unreachable: true })
    globalThis.navigator.onLine = false
    globalThis.document.dispatchEvent(new Event("visibilitychange"))
    await settle()
    assert.equal(refreshes, 0)

    globalThis.navigator.onLine = true
    windowEvents.dispatchEvent(new Event("online"))
    await settle()
    assert.equal(refreshes, 1)
    // The refresh failed: the next return does not repeat it by itself.
    globalThis.document.dispatchEvent(new Event("visibilitychange"))
    await settle()
    assert.equal(refreshes, 1)
  } finally {
    stop()
  }
})
