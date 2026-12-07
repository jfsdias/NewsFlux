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
}
globalThis.__offlineRuntime = runtime
globalThis.__offlineSettings = { offlineArticleLimit: 200 }

const { withOfflineFallback, withOfflineQueue, clearOfflineData } = await import(
  new URL("offline-reading.js", import.meta.url)
)
const { offlineState, resetOfflineState, setPendingEntryChanges } = await import(
  new URL("../store/offlineState.js", import.meta.url)
)

const noConnection = () => Object.assign(new Error("Request failed"), { networkUnavailable: true })
const read = (offline) => offline.readEntryList("/v1/entries?status=unread")

beforeEach(() => {
  calls.length = 0
  runtime.result = undefined
  runtime.queued = true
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
