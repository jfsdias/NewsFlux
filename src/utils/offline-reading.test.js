import assert from "node:assert/strict"
import { existsSync } from "node:fs"
import { registerHooks } from "node:module"
import path from "node:path"
import { beforeEach, test } from "node:test"
import { fileURLToPath, pathToFileURL } from "node:url"

const sourceRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const moduleMocks = {
  "./offline/browser-runtime":
    "export default (getWaitingChanges) => Object.assign(globalThis.__offlineRuntime, { getWaitingChanges })",
  "@/store/settingsState": "export const getSettings = (key) => globalThis.__offlineSettings[key]",
  "@/utils/miniflux-compatibility":
    "export const checkMinifluxCompatibility = (...args) => globalThis.__signOfLife(...args)",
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
  replayed: { sent: 1, conflicts: 0, refused: 0, answered: true },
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
  keepOutsideChange: async (entryIds, updates) => {
    calls.push(["outside", entryIds, updates])
  },
  discardChanges: async (entryIds, updates) => {
    calls.push(["discard", entryIds, updates])
  },
  clear: async () => {
    calls.push(["clear"])
  },
  getServerVersionForResume: async () => {
    calls.push(["resume"])
    return runtime.serverVersion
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

// What the server says when it is asked for a sign of life.
let signOfLife = async () => ({ status: "supported" })
let signsAsked = 0
globalThis.__signOfLife = (...args) => {
  signsAsked += 1
  return signOfLife(...args)
}

const {
  withOfflineFallback,
  withOfflineQueue,
  checkServerOrOpenOffline,
  clearOfflineData,
  keepOutsideChange,
  sendChangesBeforeOpening,
  startOfflineReading,
  syncOfflineCopy,
} = await import(new URL("offline-reading.js", import.meta.url))
const { beginOpening } = await import(new URL("offline/opening.js", import.meta.url))
const { requestWhileAnswering } = await import(
  new URL("offline/server-silence.js", import.meta.url)
)
const { offlineState, resetOfflineState, setPendingEntryChanges } = await import(
  new URL("../store/offlineState.js", import.meta.url)
)

const { connectBridge } = await import(new URL("../platform/bridge.js", import.meta.url))
const { mayHaveWaitingChanges, rememberWaitingChanges } = await import(
  new URL("offline/waiting-hint.js", import.meta.url)
)

const unanswered = () => new Promise(() => {})
const noSign = () => Promise.reject(new Error("Compatibility request failed"))

const noConnection = () => Object.assign(new Error("Request failed"), { networkUnavailable: true })
const read = (offline) => offline.readEntryList("/v1/entries?status=unread")

beforeEach(() => {
  calls.length = 0
  runtime.result = undefined
  runtime.queued = true
  runtime.retired = { retired: false, answered: false }
  runtime.replayed = { sent: 1, conflicts: 0, refused: 0, answered: true }
  runtime.replayDelay = null
  runtime.serverVersion = "2.3.2"
  signOfLife = async () => ({ status: "supported" })
  signsAsked = 0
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
  assert.deepEqual(calls, [["enqueue", [1], { starred: true }, { mayBeTaken: false }]])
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

test("while others wait, a change is on the device before it is sent, until it is answered", async () => {
  offlineState.setKey("available", true)
  setPendingEntryChanges(new Map([[1, { status: "read" }]]))
  const { promise: held, resolve: answer } = Promise.withResolvers()
  const send = () => {
    calls.push(["send"])
    return held
  }
  const change = follow(withOfflineQueue(send, [2], { starred: true }))
  await breathe()
  const saved = ["enqueue", [2], { starred: true }, { mayBeTaken: true }]
  assert.deepEqual(calls, [saved, ["send"]])

  answer("done")
  await breathe()
  assert.equal(change.value, "done")
  assert.deepEqual(calls, [saved, ["send"], ["taken", [2], { starred: true }]])

  // The reader is told of a refusal, and sees the story as it was: it is not tried again later.
  calls.length = 0
  const refused = Object.assign(new Error("Request failed"), { status: 500 })
  await assert.rejects(
    withOfflineQueue(() => Promise.reject(refused), [2], { starred: false }),
    (error) => error === refused,
  )
  await breathe()
  assert.deepEqual(calls, [
    ["enqueue", [2], { starred: false }, { mayBeTaken: true }],
    ["discard", [2], { starred: false }],
  ])
})

test("what waited while a change was sent goes right after its answer", async () => {
  const stop = startOfflineReading({ ready: unanswered(), onReconnected: () => {} })
  try {
    offlineState.setKey("available", true)
    setPendingEntryChanges(new Map([[1, { status: "read" }]]))
    await withOfflineQueue(async () => "done", [2], { status: "read" })
    await breathe()
    assert.deepEqual(
      calls.map(([name]) => name),
      ["enqueue", "taken", "replay", "sync"],
    )

    // With nothing waiting there is nothing to follow it.
    calls.length = 0
    await withOfflineQueue(async () => "done", [3], { status: "read" })
    await breathe()
    assert.deepEqual(calls, [["taken", [3], { status: "read" }]])
  } finally {
    stop()
  }
})

test("with offline reading off, a change the server took is not kept", async () => {
  globalThis.__offlineSettings.offlineArticleLimit = 0
  await withOfflineQueue(async () => ({ ok: true }), [1], { status: "read" })
  assert.deepEqual(calls, [])
})

test("the phone hears of a change before it is sent, or saved for later", async () => {
  connectBridge({
    overruleChanges: async (choice) => {
      calls.push(["overrule", choice])
    },
  })
  try {
    const send = async () => {
      calls.push(["send"])
      return "done"
    }
    await withOfflineQueue(send, [1, 2], { status: "unread" })
    await breathe()
    assert.deepEqual(calls, [
      ["overrule", { ids: [1, 2], read: false }],
      ["send"],
      ["taken", [1, 2], { status: "unread" }],
    ])

    calls.length = 0
    offlineState.setKey("available", true)
    globalThis.navigator.onLine = false
    await withOfflineQueue(() => assert.fail("sent"), [3], { starred: false })
    assert.deepEqual(calls, [
      ["overrule", { ids: [3], starred: false }],
      ["enqueue", [3], { starred: false }, { mayBeTaken: false }],
    ])
  } finally {
    connectBridge(null)
  }
})

test("without a connection, what the phone also holds may reach the server from there", async () => {
  const answers = []
  connectBridge({
    overruleChanges: () => {
      const { promise, resolve } = Promise.withResolvers()
      answers.push(resolve)
      return promise
    },
  })
  try {
    offlineState.setKey("available", true)
    globalThis.navigator.onLine = false
    const older = withOfflineQueue(() => assert.fail("sent"), [1, 2, 3], { status: "unread" })
    const newer = withOfflineQueue(() => assert.fail("sent"), [3], { status: "read" })
    await breathe()
    // On the device at once, however long the phone takes.
    assert.deepEqual(calls, [
      ["enqueue", [1, 2, 3], { status: "unread" }, { mayBeTaken: false }],
      ["enqueue", [3], { status: "read" }, { mayBeTaken: false }],
    ])

    // Whatever the phone answers first, the older change does not follow the newer one.
    calls.length = 0
    answers[1]({ ids: [3] })
    await newer
    answers[0]({ ids: [1, 3] })
    await older
    assert.deepEqual(calls, [
      ["enqueue", [3], { status: "read" }, { mayBeTaken: true }],
      ["enqueue", [1], { status: "unread" }, { mayBeTaken: true }],
    ])
  } finally {
    connectBridge(null)
  }
})

test("a refused change gives the phone back the choice that it had replaced there", async () => {
  connectBridge({
    // Only the first of these stories waits on the phone, with the opposite value.
    overruleChanges: async (choice) => {
      calls.push(["overrule", choice])
      return { ids: [1] }
    },
  })
  try {
    const refused = Object.assign(new Error("Request failed"), { status: 500 })
    for (const [updates, sent, back] of [
      [{ status: "unread" }, { read: false }, { read: true }],
      [{ starred: true }, { starred: true }, { starred: false }],
    ]) {
      calls.length = 0
      await assert.rejects(
        withOfflineQueue(() => Promise.reject(refused), [1, 2], updates),
        (error) => error === refused,
      )
      await breathe()
      assert.deepEqual(calls, [
        ["overrule", { ids: [1, 2], ...sent }],
        ["overrule", { ids: [1], ...back }],
      ])
    }

    // One that waits for the connection was not refused.
    calls.length = 0
    await withOfflineQueue(() => Promise.reject(noConnection()), [1], { status: "unread" })
    await breathe()
    assert.deepEqual(
      calls.map(([name]) => name),
      ["overrule", "enqueue"],
    )
  } finally {
    connectBridge(null)
  }
})

test("a refused change leaves alone what was chosen before the phone answered", async () => {
  const refused = Object.assign(new Error("Request failed"), { status: 500 })
  const refuse = () => Promise.reject(refused)
  const newerChoices = {
    "the same choice again, taken by the server": () =>
      withOfflineQueue(async () => "taken", [1], { starred: true }),
    "a choice in a widget": () => keepOutsideChange([1], { starred: true }),
  }
  for (const [name, chooseAgain] of Object.entries(newerChoices)) {
    const answers = []
    connectBridge({
      overruleChanges: (choice) => {
        calls.push(["overrule", choice])
        return new Promise((resolve) => {
          answers.push(resolve)
        })
      },
    })
    try {
      calls.length = 0
      await assert.rejects(withOfflineQueue(refuse, [1, 2], { starred: true }))
      await chooseAgain()
      for (const answer of answers) {
        answer({ ids: [1, 2] })
      }
      await breathe()
      assert.deepEqual(
        calls.filter(([call, choice]) => call === "overrule" && choice.starred === false),
        [["overrule", { ids: [2], starred: false }]],
        name,
      )
    } finally {
      connectBridge(null)
    }
  }
})

test("with offline reading off, a choice from outside matters only to one that may still wait", async () => {
  globalThis.__offlineSettings.offlineArticleLimit = 0
  await keepOutsideChange([1], { starred: true })
  assert.deepEqual(calls, [])

  // Known before anything opened the copy.
  rememberWaitingChanges(true)
  await keepOutsideChange([1], { starred: true })
  assert.deepEqual(calls, [["outside", [1], { starred: true }]])
})

test("what a choice from outside held up goes right after it", async () => {
  const stop = startOfflineReading({ ready: unanswered(), onReconnected: () => {} })
  try {
    offlineState.setKey("available", true)
    setPendingEntryChanges(new Map([[2, { status: "read" }]]))
    await keepOutsideChange([1], { status: "read" })
    await breathe()
    assert.deepEqual(
      calls.map(([name]) => name),
      ["outside", "replay", "sync"],
    )
  } finally {
    stop()
  }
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

const askForWaitingChanges = (t) => {
  t.mock.method(runtime, "sync", async () => {
    calls.push(["waiting", await runtime.getWaitingChanges()])
    return runtime.syncResult
  })
}

test("sync can ask the phone for its waiting changes", async (t) => {
  const changes = [{ id: 1, read: false, starred: true }]
  t.after(() => connectBridge(null))
  connectBridge({ getWaitingChanges: async () => ({ changes }) })
  askForWaitingChanges(t)
  assert.equal(await syncOfflineCopy(), "synced")
  assert.deepEqual(calls, [["waiting", changes]])
})

test("sync continues when the phone throws while listing waiting changes", async (t) => {
  t.after(() => connectBridge(null))
  connectBridge({
    getWaitingChanges() {
      calls.push(["asked"])
      throw new Error("Unavailable")
    },
  })
  askForWaitingChanges(t)
  assert.equal(await syncOfflineCopy(), "synced")
  assert.deepEqual(calls, [["asked"], ["waiting", []]])
})

test("sync waits at most two seconds for the phone to list waiting changes", async (t) => {
  stopClock(t)
  t.after(() => connectBridge(null))
  connectBridge({ getWaitingChanges: unanswered })
  askForWaitingChanges(t)
  const sync = follow(syncOfflineCopy())
  await pass(t, 1999)
  assert.equal(sync.state, "waiting")
  await pass(t, 1)
  assert.deepEqual(sync, { state: "answered", value: "synced" })
  assert.deepEqual(calls, [["waiting", []]])
})

test("syncOfflineCopy reports skipped when the runtime had nothing to sync", async () => {
  runtime.syncResult = { status: "skipped" }

  assert.equal(await syncOfflineCopy(), "skipped")
  assert.deepEqual(calls, [["sync"]])
})

test("syncOfflineCopy reports failed when the sync itself throws", async () => {
  runtime.syncError = new Error("indexeddb exploded")

  assert.equal(await syncOfflineCopy(), "failed")
})

test("syncOfflineCopy reports failed, without a sync, while the server gives no sign of life", async () => {
  offlineState.setKey("unreachable", true)
  signOfLife = noSign

  assert.equal(await syncOfflineCopy(), "failed")
  assert.deepEqual(calls, [])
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
      signOfLife = noSign
      runtime.replayed = { sent: 0, conflicts: 0, refused: 0, stopped: true, answered: false }
      windowEvents.dispatchEvent(new Event("online"))
      await new Promise((resolve) => setTimeout(resolve, 20))
      assert.equal(refreshes, 0)
      assert.equal(offlineState.get().servedOffline, true)

      signOfLife = async () => ({ status: "supported" })
      runtime.replayed = { sent: 1, conflicts: 0, refused: 0, answered: true }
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
  runtime.replayed = { sent: 0, conflicts: 1, refused: 0, answered: true }
  const opened = openReading()
  try {
    await opened.synced
    assert.deepEqual(opened.steps, ["refresh", "sync"])
  } finally {
    opened.stop()
  }
})

test("with nothing waiting, opening the app refreshes only the copy", async () => {
  runtime.replayed = { sent: 0, conflicts: 0, refused: 0, answered: false }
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
  runtime.replayed = { sent: 0, conflicts: 0, refused: 0, answered: false }
  const opened = openReading()
  try {
    await opened.synced
    assert.deepEqual(opened.steps, ["refresh", "sync"])
  } finally {
    opened.stop()
  }
})

// Each test starts a day later, so that nothing timed in the one before still counts.
let clockStart = Date.now()
const stopClock = (t) => {
  clockStart += 24 * 60 * 60 * 1000
  t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: clockStart })
}

// Lets everything that waits only for promises go on, with the clock standing still.
const breathe = async () => {
  for (let turn = 0; turn < 50; turn += 1) {
    await Promise.resolve()
  }
}

const pass = async (t, milliseconds) => {
  await breathe()
  t.mock.timers.tick(milliseconds)
  await breathe()
}

// Follows a promise without waiting for it.
const follow = (promise) => {
  const followed = { state: "waiting" }
  void promise.then(
    (value) => Object.assign(followed, { state: "answered", value }),
    (error) => Object.assign(followed, { state: "failed", error }),
  )
  return followed
}

test("a server that gives no sign of life hands over to the copy in seconds", async (t) => {
  stopClock(t)
  runtime.result = { total: 2, entries: [], offline: true }
  signOfLife = noSign

  const first = follow(withOfflineFallback(unanswered, read))
  await pass(t, 3999)
  assert.equal(signsAsked, 0)
  assert.equal(first.state, "waiting")
  await pass(t, 1)
  assert.equal(signsAsked, 1)
  assert.equal(first.state, "answered")
  assert.equal(first.value.offline, true)
  assert.equal(offlineState.get().unreachable, true)
  assert.equal(offlineState.get().servedOffline, true)

  // Known to be away, it is not waited for that long again.
  const next = follow(withOfflineFallback(unanswered, read))
  await pass(t, 1000)
  assert.equal(next.state, "answered")
  assert.equal(signsAsked, 1)
})

test("a server that is only slow is waited for, however long it takes", async (t) => {
  stopClock(t)
  const { promise: held, resolve: answer } = Promise.withResolvers()
  const list = follow(withOfflineFallback(() => held, read))
  for (let turn = 0; turn < 10; turn += 1) {
    await pass(t, 4000)
  }
  assert.equal(list.state, "waiting")
  assert.equal(signsAsked, 10)
  // A refusal is a sign of life too.
  signOfLife = () => Promise.reject(Object.assign(new Error("Refused"), { status: 503 }))
  await pass(t, 4000)
  assert.equal(list.state, "waiting")

  answer({ total: 1 })
  await breathe()
  assert.deepEqual(list.value, { total: 1 })
  assert.deepEqual(calls, [])
  assert.equal(offlineState.get().unreachable, false)
})

test("requests left unanswered together ask the server once", async (t) => {
  stopClock(t)
  runtime.result = { offline: true }
  // Nobody answers this question either: it ends with its time.
  signOfLife = (auth, { signal }) => {
    const { promise, reject } = Promise.withResolvers()
    signal.addEventListener("abort", () => reject(new Error("Compatibility request failed")))
    return promise
  }
  const lists = [1, 2, 3].map(() => follow(withOfflineFallback(unanswered, read)))
  const getStates = () => lists.map(({ state }) => state)
  await pass(t, 4000)
  await pass(t, 2999)
  assert.equal(signsAsked, 1)
  assert.deepEqual(getStates(), ["waiting", "waiting", "waiting"])
  await pass(t, 1)
  assert.equal(signsAsked, 1)
  assert.deepEqual(getStates(), ["answered", "answered", "answered"])
})

test("an answer that comes after the copy was shown brings the server back", async (t) => {
  stopClock(t)
  runtime.result = { offline: true }
  signOfLife = noSign
  const { promise: held, resolve: answer } = Promise.withResolvers()
  const list = follow(withOfflineFallback(() => held, read))
  await pass(t, 4000)
  assert.equal(list.state, "answered")

  answer({ total: 1 })
  await breathe()
  assert.equal(offlineState.get().unreachable, false)
  // What is on the screen still came from the copy, until it is refreshed.
  assert.equal(offlineState.get().servedOffline, true)

  // The connection is slow, not gone: the app gives it more time from now on.
  signsAsked = 0
  const next = follow(withOfflineFallback(unanswered, read))
  await pass(t, 7999)
  assert.equal(signsAsked, 0)
  await pass(t, 1)
  assert.equal(signsAsked, 1)
  assert.equal(next.state, "answered")
  // Not for ever.
  offlineState.setKey("unreachable", false)
  await pass(t, 10 * 60 * 1000)
  follow(withOfflineFallback(unanswered, read))
  await pass(t, 4000)
  assert.equal(signsAsked, 2)
})

test("without a copy, or with offline reading off, an unanswered request is waited for", async (t) => {
  stopClock(t)
  signOfLife = noSign
  const list = follow(withOfflineFallback(unanswered, read))
  await pass(t, 60_000)
  assert.equal(list.state, "waiting")
  assert.equal(offlineState.get().unreachable, false)

  globalThis.__offlineSettings.offlineArticleLimit = 0
  runtime.result = { offline: true }
  signsAsked = 0
  const other = follow(withOfflineFallback(unanswered, read))
  await pass(t, 60_000)
  assert.equal(other.state, "waiting")
  assert.equal(signsAsked, 0)
})

test("a story missing from the copy waits for a server that may be back", async (t) => {
  stopClock(t)
  const notSaved = Object.assign(new Error("Not available offline"), { category: "offline" })
  const readMissing = () => Promise.reject(notSaved)
  offlineState.setKey("unreachable", true)

  const { promise: held, resolve: answer } = Promise.withResolvers()
  const story = follow(withOfflineFallback(() => held, readMissing))
  await pass(t, 1000)
  await pass(t, 4000)
  assert.equal(story.state, "waiting")
  answer({ id: 1 })
  await breathe()
  assert.deepEqual(story.value, { id: 1 })

  signOfLife = noSign
  const other = follow(withOfflineFallback(unanswered, readMissing))
  await pass(t, 4000)
  assert.equal(other.error, notSaved)
  assert.equal(offlineState.get().unreachable, true)
})

test("a change left unanswered goes to the device and its request ends", async (t) => {
  stopClock(t)
  signOfLife = noSign
  let signal = null
  const send = (ending) => {
    signal = ending
    return unanswered()
  }
  const change = follow(withOfflineQueue(send, [7], { status: "read" }))
  await pass(t, 4000)
  assert.equal(change.state, "answered")
  assert.deepEqual(calls, [["enqueue", [7], { status: "read" }, { mayBeTaken: true }]])
  assert.equal(signal.aborted, true)
  assert.equal(offlineState.get().unreachable, true)

  // With no copy to hold it, the request goes on.
  runtime.queued = false
  const other = follow(withOfflineQueue(send, [8], { status: "read" }))
  await pass(t, 60_000)
  assert.equal(other.state, "waiting")
  assert.equal(signal.aborted, false)
})

test("the app opens on its copy when the check on opening is left unanswered", async (t) => {
  stopClock(t)
  const opening = follow(checkServerOrOpenOffline(unanswered))
  await pass(t, 2499)
  assert.equal(opening.state, "waiting")
  assert.deepEqual(calls, [])
  await pass(t, 1)
  assert.deepEqual(opening.value, { status: "offline", version: "2.3.2" })
  assert.equal(offlineState.get().unreachable, true)
  assert.equal(offlineState.get().servedOffline, true)
})

test("the check on opening is waited for without a copy, and its answer is the one used", async (t) => {
  stopClock(t)
  runtime.serverVersion = null
  const { promise: held, resolve: answer } = Promise.withResolvers()
  const opening = follow(checkServerOrOpenOffline(() => held))
  await pass(t, 30_000)
  assert.equal(opening.state, "waiting")
  answer({ status: "supported", version: "2.3.3" })
  await breathe()
  assert.deepEqual(opening.value, { status: "supported", version: "2.3.3" })
  assert.equal(offlineState.get().unreachable, false)
})

test("the check on opening that fails without a connection opens the copy; a refusal does not", async () => {
  assert.deepEqual(await checkServerOrOpenOffline(() => Promise.reject(noConnection())), {
    status: "offline",
    version: "2.3.2",
  })

  calls.length = 0
  const refusal = Object.assign(new Error("Refused"), { status: 401 })
  await assert.rejects(
    checkServerOrOpenOffline(() => Promise.reject(refusal)),
    (error) => error === refusal,
  )
  assert.deepEqual(calls, [])

  runtime.serverVersion = null
  const networkError = noConnection()
  await assert.rejects(
    checkServerOrOpenOffline(() => Promise.reject(networkError)),
    (error) => error === networkError,
  )
})

test("while something waits for a server that went away, the app asks again by itself", async (t) => {
  stopClock(t)
  let refreshes = 0
  const stop = startOfflineReading({
    ready: unanswered(),
    onReconnected: () => {
      refreshes += 1
    },
  })
  try {
    signOfLife = noSign
    offlineState.set({
      ...offlineState.get(),
      available: true,
      servedOffline: true,
      unreachable: true,
    })
    await pass(t, 20_000)
    assert.equal(signsAsked, 1)
    // Less and less often.
    await pass(t, 39_999)
    assert.equal(signsAsked, 1)
    await pass(t, 1)
    assert.equal(signsAsked, 2)

    // Not while nobody is looking.
    globalThis.document.visibilityState = "hidden"
    await pass(t, 10 * 60 * 1000)
    assert.equal(signsAsked, 2)
    assert.equal(refreshes, 0)

    signOfLife = async () => ({ status: "supported" })
    globalThis.document.visibilityState = "visible"
    globalThis.document.dispatchEvent(new Event("visibilitychange"))
    await breathe()
    assert.equal(signsAsked, 3)
    assert.equal(refreshes, 1)
    assert.equal(offlineState.get().unreachable, false)
    assert.equal(offlineState.get().servedOffline, false)

    // Settled: nobody asks any more.
    await pass(t, 10 * 60 * 1000)
    assert.equal(signsAsked, 3)
    assert.equal(refreshes, 1)
  } finally {
    globalThis.document.visibilityState = "visible"
    stop()
  }
})

test("back with the server, the screen is refreshed before the copy", async () => {
  const opened = openReading()
  try {
    await opened.synced
    await breathe()
    opened.steps.length = 0
    offlineState.set({ ...offlineState.get(), servedOffline: true, unreachable: true })
    windowEvents.dispatchEvent(new Event("online"))
    await new Promise((resolve) => setTimeout(resolve, 20))
    assert.deepEqual(opened.steps, ["refresh", "sync"])
  } finally {
    opened.stop()
  }
})

test("a server that went away during the sync stays away after it", async () => {
  const { sync } = runtime
  runtime.sync = async () => {
    offlineState.setKey("unreachable", true)
    return sync()
  }
  try {
    assert.equal(await syncOfflineCopy(), "synced")
    assert.equal(offlineState.get().unreachable, true)
  } finally {
    runtime.sync = sync
  }
})

test("a request of the copy ends when the server gives no sign of life, or when it is told to", async (t) => {
  stopClock(t)
  let ending = null
  const send = (signal) => {
    ending = signal
    return unanswered()
  }
  const slow = follow(requestWhileAnswering(send))
  await pass(t, 8000)
  assert.equal(slow.state, "waiting")
  signOfLife = noSign
  await pass(t, 4000)
  assert.equal(slow.error.networkUnavailable, true)
  assert.equal(ending.aborted, true)

  const caller = new AbortController()
  void follow(requestWhileAnswering(send, caller.signal))
  assert.equal(ending.aborted, false)
  caller.abort()
  assert.equal(ending.aborted, true)

  assert.equal(await requestWhileAnswering(async () => "answer"), "answer")
})

test("a connection that returns while the server was being asked is not missed", async () => {
  const { promise: held, reject: fail } = Promise.withResolvers()
  signOfLife = () => held
  const { promise: refreshed, resolve: markRefreshed } = Promise.withResolvers()
  const stop = startOfflineReading({ ready: unanswered(), onReconnected: markRefreshed })
  try {
    offlineState.set({ ...offlineState.get(), servedOffline: true, unreachable: true })
    globalThis.document.dispatchEvent(new Event("visibilitychange"))
    assert.equal(signsAsked, 1)
    windowEvents.dispatchEvent(new Event("online"))
    signOfLife = async () => ({ status: "supported" })
    fail(new Error("Compatibility request failed"))
    await refreshed
    assert.equal(signsAsked, 2)
  } finally {
    stop()
  }
})

test("changes the server does not take now do not keep the copy on the screen", async (t) => {
  stopClock(t)
  let refreshes = 0
  const stop = startOfflineReading({
    ready: unanswered(),
    onReconnected: () => {
      refreshes += 1
    },
  })
  try {
    runtime.replayed = { sent: 0, conflicts: 0, refused: 0, stopped: true, answered: false }
    setPendingEntryChanges(new Map([[1, { status: "read" }]]))
    offlineState.set({
      ...offlineState.get(),
      available: true,
      servedOffline: true,
      unreachable: true,
    })
    await pass(t, 20_000)
    assert.equal(refreshes, 1)
    assert.equal(offlineState.get().servedOffline, false)
    assert.equal(offlineState.get().pendingCount, 1)

    // They are tried again, now and then; the screen stays as it is.
    calls.length = 0
    await pass(t, 40_000)
    assert.deepEqual(calls, [["replay"]])
    assert.equal(refreshes, 1)
  } finally {
    stop()
  }
})

test("with the server away, a change goes straight to the device and the server is looked for", async () => {
  const stop = startOfflineReading({ ready: unanswered(), onReconnected: () => {} })
  try {
    offlineState.set({ ...offlineState.get(), available: true, unreachable: true })
    setPendingEntryChanges(new Map([[7, { status: "read" }]]))
    await withOfflineQueue(() => assert.fail("sent"), [7], { status: "unread" })
    // The saved change is replaced where it is: at no moment is there neither.
    assert.deepEqual(calls, [["enqueue", [7], { status: "unread" }, { mayBeTaken: false }]])
    await breathe()
    assert.equal(signsAsked, 1)
    assert.equal(offlineState.get().unreachable, false)
    assert.deepEqual(calls.at(1), ["replay"])
  } finally {
    stop()
  }
})

test("a choice made outside the reader replaces an earlier one that is on its way", async (t) => {
  stopClock(t)
  signOfLife = noSign
  const older = follow(withOfflineQueue(unanswered, [1, 2], { status: "unread" }))
  await pass(t, 3000)
  const taken = keepOutsideChange([1], { status: "read" })
  await breathe()
  await taken
  assert.deepEqual(calls, [["outside", [1], { status: "read" }]])

  calls.length = 0
  await pass(t, 1000)
  assert.equal(older.state, "answered")
  assert.deepEqual(calls, [["enqueue", [2], { status: "unread" }, { mayBeTaken: true }]])
})

test("a change left unanswered does not replace a later one on the device", async (t) => {
  stopClock(t)
  signOfLife = noSign
  const older = follow(withOfflineQueue(unanswered, [1, 2, 3], { status: "read" }))
  await pass(t, 3000)
  offlineState.set({ ...offlineState.get(), available: true, unreachable: true })
  await withOfflineQueue(() => assert.fail("sent"), [2], { status: "unread" })
  // Another field of a story is another matter.
  await withOfflineQueue(() => assert.fail("sent"), [3], { starred: true })
  await pass(t, 1000)
  assert.equal(older.state, "answered")
  assert.deepEqual(calls, [
    ["enqueue", [2], { status: "unread" }, { mayBeTaken: false }],
    ["enqueue", [3], { starred: true }, { mayBeTaken: false }],
    ["enqueue", [1, 3], { status: "read" }, { mayBeTaken: true }],
  ])
})

test("a change on its way is on the device when the app leaves the screen, until it is answered", async (t) => {
  stopClock(t)
  const { promise: held, resolve: answer } = Promise.withResolvers()
  const change = follow(withOfflineQueue(() => held, [7], { status: "read" }))
  await breathe()
  assert.deepEqual(calls, [])
  globalThis.document.visibilityState = "hidden"
  try {
    globalThis.document.dispatchEvent(new Event("visibilitychange"))
    await breathe()
    assert.deepEqual(calls, [["enqueue", [7], { status: "read" }, { mayBeTaken: true }]])
    // The server may be there all the same: nothing says otherwise.
    assert.equal(offlineState.get().unreachable, false)
    assert.equal(change.state, "waiting")

    answer("done")
    await breathe()
    assert.equal(change.value, "done")
    assert.deepEqual(calls.at(-1), ["taken", [7], { status: "read" }])

    // Made with the app already leaving, and then refused.
    calls.length = 0
    const { promise: other, reject: refuse } = Promise.withResolvers()
    const refused = follow(withOfflineQueue(() => other, [8], { status: "read" }))
    await breathe()
    assert.deepEqual(calls, [["enqueue", [8], { status: "read" }, { mayBeTaken: true }]])
    refuse(Object.assign(new Error("Request failed"), { status: 403 }))
    await breathe()
    assert.equal(refused.error.status, 403)
    assert.deepEqual(calls.at(-1), ["discard", [8], { status: "read" }])
  } finally {
    globalThis.document.visibilityState = "visible"
  }
})

test("while the app opens on a silent server, what it asked for comes from the copy sooner", async (t) => {
  stopClock(t)
  runtime.result = { total: 2, entries: [], offline: true }
  beginOpening(unanswered())
  const list = follow(withOfflineFallback(unanswered, read))
  await pass(t, 999)
  assert.equal(offlineState.get().connecting, false)
  await pass(t, 1)
  assert.equal(offlineState.get().connecting, true)
  await pass(t, 1499)
  assert.equal(list.state, "waiting")
  await pass(t, 1)
  assert.equal(list.value.offline, true)
  assert.equal(offlineState.get().servedOffline, true)
  assert.equal(signsAsked, 0)
})

test("any answer ends the opening: what is slow is waited for as usual", async (t) => {
  stopClock(t)
  runtime.result = { total: 2, entries: [], offline: true }
  for (const answerOne of [
    () => withOfflineFallback(async () => ({ total: 1 }), read),
    () => withOfflineFallback(() => Promise.reject(new Error("Refused")), read).catch(() => null),
  ]) {
    beginOpening(unanswered())
    await pass(t, 1200)
    assert.equal(offlineState.get().connecting, true)
    const { promise: held, resolve: answer } = Promise.withResolvers()
    const list = follow(withOfflineFallback(() => held, read))
    await answerOne()
    assert.equal(offlineState.get().connecting, false)
    await pass(t, 3900)
    assert.equal(list.state, "waiting")
    answer({ total: 5 })
    await breathe()
    assert.deepEqual(list.value, { total: 5 })
    assert.equal(offlineState.get().servedOffline, false)
  }
})

test("a check lost on the way does not keep the copy on the screen once the server is back", async (t) => {
  stopClock(t)
  runtime.result = { total: 2, entries: [], offline: true }
  beginOpening(unanswered())
  const { promise: held, resolve: answer } = Promise.withResolvers()
  const list = follow(withOfflineFallback(() => held, read))
  await pass(t, 2500)
  assert.equal(list.value.offline, true)

  // Asked later, and answered: it is the server's, whatever became of the check.
  const later = follow(
    withOfflineFallback(async () => {
      await new Promise((resolve) => setTimeout(resolve, 100))
      return { total: 3 }
    }, read),
  )
  await pass(t, 50)
  assert.equal(later.state, "waiting")
  await pass(t, 50)
  assert.deepEqual(later.value, { total: 3 })
  assert.equal(offlineState.get().connecting, false)
  assert.equal(offlineState.get().unreachable, false)

  // The first answer comes at last and takes nothing back.
  answer({ total: 1 })
  await breathe()
  await pass(t, 5000)
  assert.equal(offlineState.get().connecting, false)
  assert.equal(offlineState.get().unreachable, false)
})

test("a late answer to what the copy stood in for ends the opening too", async (t) => {
  stopClock(t)
  runtime.result = { total: 2, entries: [], offline: true }
  for (const answerLate of [
    ({ resolve }) => resolve({ total: 1 }),
    ({ reject }) => reject(Object.assign(new Error("Refused"), { status: 500 })),
  ]) {
    beginOpening(unanswered())
    const held = Promise.withResolvers()
    const list = follow(withOfflineFallback(() => held.promise, read))
    await pass(t, 2500)
    assert.equal(list.value.offline, true)
    assert.equal(offlineState.get().connecting, true)
    answerLate(held)
    await breathe()
    assert.equal(offlineState.get().connecting, false)
    resetOfflineState()
  }
})

test("a sign of life ends the opening: the app does not say again that it is connecting", async (t) => {
  stopClock(t)
  runtime.result = { total: 2, entries: [], offline: true }
  signOfLife = noSign
  // The refresh is on its way and nothing of it has answered yet.
  const stop = startOfflineReading({ ready: unanswered(), onReconnected: unanswered })
  try {
    beginOpening(unanswered())
    const list = follow(withOfflineFallback(unanswered, read))
    await pass(t, 2500)
    assert.equal(list.value.offline, true)
    assert.equal(offlineState.get().unreachable, true)
    signOfLife = async () => ({ status: "supported" })
    windowEvents.dispatchEvent(new Event("online"))
    await breathe()
    assert.equal(offlineState.get().unreachable, false)
    assert.equal(offlineState.get().connecting, false)
  } finally {
    stop()
  }
})

test("a story that is not on the device is waited for past the opening", async (t) => {
  stopClock(t)
  beginOpening(unanswered())
  const { promise: held, resolve: answer } = Promise.withResolvers()
  const story = follow(
    withOfflineFallback(
      () => held,
      () => {
        throw Object.assign(new Error("Not available offline"), { category: "offline" })
      },
    ),
  )
  await pass(t, 3000)
  assert.equal(story.state, "waiting")
  answer({ id: 7 })
  await breathe()
  assert.deepEqual(story.value, { id: 7 })
  assert.equal(offlineState.get().unreachable, false)
})

test("an opening that the server answers, or cannot be asked, leaves nothing behind", async (t) => {
  stopClock(t)
  for (const check of [Promise.resolve({ status: "supported" }), Promise.reject(noConnection())]) {
    beginOpening(check)
    await breathe()
    await pass(t, 10_000)
    assert.equal(offlineState.get().connecting, false)
    assert.equal(offlineState.get().unreachable, false)
  }
})
