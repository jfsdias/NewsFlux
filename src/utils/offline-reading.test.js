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
  replayed: { sent: 1, conflicts: 0, answered: true },
  replayDelay: null,
  syncResult: { status: "synced", entryCount: 3 },
  syncError: null,
  readEntryList: async (url) => {
    calls.push(["read", url])
    return runtime.result
  },
  enqueueEntryUpdates: async (entryIds, updates, options) => {
    calls.push(["enqueue", entryIds, updates, ...(options ? [options] : [])])
    return runtime.queued
  },
  keepTakenChange: async (entryIds, updates) => {
    calls.push(["taken", entryIds, updates])
  },
  discardChanges: async (entryIds, updates) => {
    calls.push(["discard", entryIds, updates])
  },
  clear: async () => {
    calls.push(["clear"])
  },
  replay: async () => {
    calls.push(["replay"])
    await runtime.replayDelay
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
const localStore = new Map()
Object.defineProperty(globalThis, "localStorage", {
  configurable: true,
  value: {
    getItem: (key) => localStore.get(key) ?? null,
    setItem: (key, value) => localStore.set(key, value),
    removeItem: (key) => localStore.delete(key),
  },
})
const windowEvents = new EventTarget()
globalThis.addEventListener = windowEvents.addEventListener.bind(windowEvents)
globalThis.removeEventListener = windowEvents.removeEventListener.bind(windowEvents)
globalThis.document = Object.assign(new EventTarget(), { visibilityState: "visible" })

const {
  withOfflineFallback,
  withOfflineQueue,
  clearOfflineData,
  sendChangesBeforeOpening,
  startOfflineReading,
  syncOfflineCopy,
} = await import(new URL("offline-reading.js", import.meta.url))
const { offlineState, resetOfflineState, setPendingEntryChanges } = await import(
  new URL("../store/offlineState.js", import.meta.url)
)

const { mayHaveWaitingChanges, rememberWaitingChanges } = await import(
  new URL("offline/waiting-hint.js", import.meta.url)
)

const noConnection = () => Object.assign(new Error("Request failed"), { networkUnavailable: true })
const read = (offline) => offline.readEntryList("/v1/entries?status=unread")

beforeEach(() => {
  calls.length = 0
  runtime.result = undefined
  runtime.queued = true
  runtime.retired = { retired: false, answered: false }
  runtime.replayed = { sent: 1, conflicts: 0, answered: true }
  runtime.replayDelay = null
  localStore.clear()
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
  // It was sent, and nobody knows whether it arrived.
  assert.deepEqual(calls, [["enqueue", [1], { status: "read" }, { mayBeTaken: true }]])
  assert.equal(offlineState.get().unreachable, true)

  calls.length = 0
  offlineState.setKey("available", true)
  globalThis.navigator.onLine = false
  await withOfflineQueue(() => assert.fail("sent"), [1], { starred: true })
  assert.deepEqual(calls, [["enqueue", [1], { starred: true }]])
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
    ["discard", "send", "taken"],
  )
})

test("with offline reading off, a change the server took is not kept", async () => {
  globalThis.__offlineSettings.offlineArticleLimit = 0
  await withOfflineQueue(async () => ({ ok: true }), [1], { status: "read" })
  assert.deepEqual(calls, [])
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
      runtime.replayed = { sent: 0, conflicts: 0, stopped: true, answered: false }
      windowEvents.dispatchEvent(new Event("online"))
      await new Promise((resolve) => setTimeout(resolve, 20))
      assert.equal(refreshes, 0)
      assert.equal(offlineState.get().servedOffline, true)

      runtime.replayed = { sent: 1, conflicts: 0, answered: true }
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

test("on opening, nothing is loaded or awaited unless changes may be waiting", async () => {
  assert.equal(mayHaveWaitingChanges(), false)
  await sendChangesBeforeOpening()
  assert.deepEqual(calls, [])

  rememberWaitingChanges(true)
  globalThis.navigator.onLine = false
  await sendChangesBeforeOpening()
  assert.deepEqual(calls, [])

  globalThis.navigator.onLine = true
  await sendChangesBeforeOpening()
  assert.deepEqual(calls, [["replay"]])

  rememberWaitingChanges(false)
  await sendChangesBeforeOpening()
  assert.deepEqual(calls, [["replay"]])
})

test("without browser storage the app opens as if nothing waited", async () => {
  const { localStorage } = globalThis
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    get: () => {
      throw new Error("Denied")
    },
  })
  try {
    rememberWaitingChanges(true)
    assert.equal(mayHaveWaitingChanges(), false)
  } finally {
    Object.defineProperty(globalThis, "localStorage", { configurable: true, value: localStorage })
  }
})

// Opens the app's offline side with its first requests already answered.
const openReading = () => {
  const steps = []
  const { promise: synced, resolve: markSynced } = Promise.withResolvers()
  const { sync } = runtime
  runtime.sync = async () => {
    steps.push("sync")
    markSynced()
    return sync()
  }
  const stop = startOfflineReading({
    ready: Promise.resolve(),
    onReconnected: async () => {
      steps.push("refresh")
    },
  })
  return {
    steps,
    synced,
    stop: () => {
      stop()
      runtime.sync = sync
    },
  }
}

test("a change sent after the first lists refreshes the screen, then the copy", async () => {
  const opened = openReading()
  try {
    await opened.synced
    assert.deepEqual(opened.steps, ["refresh", "sync"])
  } finally {
    opened.stop()
  }
})

test("a change that lost to a newer one on the server refreshes the screen too", async () => {
  runtime.replayed = { sent: 0, conflicts: 1, answered: true }
  const opened = openReading()
  try {
    await opened.synced
    assert.deepEqual(opened.steps, ["refresh", "sync"])
  } finally {
    opened.stop()
  }
})

test("with nothing waiting, opening the app refreshes only the copy", async () => {
  runtime.replayed = { sent: 0, conflicts: 0, answered: false }
  const opened = openReading()
  try {
    await opened.synced
    await new Promise((resolve) => setTimeout(resolve, 20))
    assert.deepEqual(opened.steps, ["sync"])
  } finally {
    opened.stop()
  }
})

test("a server slow to take the changes does not hold the opening, and the screen catches up", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] })
  rememberWaitingChanges(true)
  const { promise: held, resolve: release } = Promise.withResolvers()
  runtime.replayDelay = held
  let isOpen = false
  const opening = sendChangesBeforeOpening().then(() => {
    isOpen = true
    return null
  })
  while (calls.length === 0) {
    await Promise.resolve()
  }
  t.mock.timers.tick(2999)
  await Promise.resolve()
  assert.equal(isOpen, false)
  t.mock.timers.tick(1)
  await opening
  t.mock.timers.reset()

  // The first replay takes the change late; the one made on opening finds nothing left.
  release()
  await new Promise((resolve) => setTimeout(resolve, 5))
  runtime.replayDelay = null
  runtime.replayed = { sent: 0, conflicts: 0, answered: false }
  const opened = openReading()
  try {
    await opened.synced
    assert.deepEqual(opened.steps, ["refresh", "sync"])
  } finally {
    opened.stop()
  }
})
