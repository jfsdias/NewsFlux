import assert from "node:assert/strict"
import test, { after, afterEach, beforeEach } from "node:test"
import { setTimeout as delay } from "node:timers/promises"

/* eslint-disable import/extensions, import/no-relative-parent-imports -- Node ESM test support lives outside src. */
import { createChoicesServer } from "#e2e/support/choices-server.js"
import { createDomHarness } from "#scripts/support/dom-harness.js"
/* eslint-enable import/extensions, import/no-relative-parent-imports */

// What the storage, the requests and the switch add to the rules of `utils/choices-sync.js`: who an
// answer belongs to when the reader went on to something else meanwhile.

const SYNC = "/v1/choices/sync"
const RESET = "/v1/choices/reset"
const RECORD = "choices-sync-v1"
const NOTED_MS = 350
const TINT = "tint|42"

const dom = await createDomHarness()
const { resetAuth, setAuth } = await dom.load("/src/store/authState.js")
const { commitIdentityData } = await dom.load("/src/store/dataState.js")
const { muteState, replaceMutes } = await dom.load("/src/store/muteState.js")
const { sourceTintsState, updateSettings } = await dom.load("/src/store/settingsState.js")
const {
  choicesSyncState,
  eraseChoicesOnServer,
  startChoicesSync,
  turnOffChoicesSync,
  turnOnChoicesSync,
} = await dom.load("/src/store/choicesSyncState.js")
const { createChoicesRecord } = await dom.load("/src/utils/choices-record.js")

let server
/** Answers the next request its own way; see `hold`. */
let intercept
let stop

globalThis.fetch = async (url, { body, signal }) => {
  const request = {
    path: url.endsWith("/reset") ? RESET : SYNC,
    body: JSON.parse(body),
    signal,
    answer: () => {
      const { answer, status } = server.answer(request.path, request.body)
      return Response.json(answer, { status })
    },
  }
  return intercept ? intercept(request) : request.answer()
}

/**
 * Holds the next request to `path`. `isHeard`: the server hears it at once, and only its answer
 * waits; otherwise the request itself does.
 */
const hold = (path, { isHeard = true } = {}) => {
  const arrived = Promise.withResolvers()
  const released = Promise.withResolvers()
  intercept = async (request) => {
    if (request.path !== path) {
      return request.answer()
    }
    intercept = undefined
    arrived.resolve(request)
    const heard = isHeard ? request.answer() : undefined
    await released.promise
    request.signal.throwIfAborted()
    return heard ?? request.answer()
  }
  return { arrived: arrived.promise, release: released.resolve }
}

const login = (id) => {
  setAuth({ server: "https://miniflux.example", token: `test-key-${id}`, apiKeyId: id })
  commitIdentityData({ id, username: `reader${id}` })
}
const getTint = () => sourceTintsState.get()[42]
const setTint = (value) => updateSettings({ sourceTints: value ? { 42: value } : {} })
const readRecord = () => JSON.parse(localStorage.getItem(RECORD))
/** Another device of the reader chose it. */
const chooseElsewhere = (kind, key, value) => {
  const copy = server.copy()
  return server.answer(SYNC, {
    schema: 1,
    epoch: copy?.epoch ?? null,
    since: 0,
    joined: Boolean(copy),
    changes: [
      { kind, key, value, base: copy?.items.get(`${kind}|${key}`)?.rev ?? 0, at: Date.now() },
    ],
  })
}
const comeBack = () => globalThis.dispatchEvent(new Event("online"))
const until = async (condition, what) => {
  for (let turn = 0; turn < 200 && !condition(); turn += 1) {
    await delay(10)
  }
  assert.ok(condition(), what)
}
const settled = () => until(() => choicesSyncState.get().status !== "waiting", "an exchange ended")

beforeEach(() => {
  server = createChoicesServer()
  intercept = undefined
  login(1)
  setTint()
  replaceMutes([])
  stop = startChoicesSync()
})
afterEach(() => {
  turnOffChoicesSync()
  stop()
  resetAuth()
})
after(() => dom.close())

test("erasing while this device joins leaves nothing on the server", async () => {
  setTint("blue")
  const joinRequest = hold(SYNC, { isHeard: false })
  const joining = turnOnChoicesSync()
  await joinRequest.arrived
  const erasing = eraseChoicesOnServer()
  joinRequest.release()
  assert.equal(await joining, "cancelled")
  await erasing
  assert.equal(choicesSyncState.get().isOn, false)
  assert.equal(readRecord(), null)
  assert.deepEqual(server.values, {})
  assert.equal(getTint(), "blue", "it stays here")
})

test("an erasure that fails leaves the sharing on, and it goes on", async () => {
  await turnOnChoicesSync()
  intercept = async (request) => {
    intercept = undefined
    assert.equal(request.path, RESET)
    throw new TypeError("offline")
  }
  await assert.rejects(eraseChoicesOnServer(), TypeError)
  assert.equal(choicesSyncState.get().isOn, true)
  setTint("blue")
  comeBack()
  await until(() => server.values[TINT] === "blue", "what changed since passes")
})

test("an old answer does not end the sharing turned on after it", async () => {
  setTint("blue")
  await turnOnChoicesSync()
  server.answer(RESET, {}) // erased from another device
  const old = hold(SYNC)
  comeBack()
  const { signal } = await old.arrived
  turnOffChoicesSync()
  assert.equal(signal.aborted, true)
  assert.equal(await turnOnChoicesSync(), "on")
  old.release()
  await delay(20)
  assert.equal(choicesSyncState.get().isOn, true)
  assert.equal(choicesSyncState.get().isErased, false)
  assert.equal(server.values[TINT], "blue")
})

test("signing out while joining says nothing about the next account", async () => {
  const first = hold(SYNC)
  const joining = turnOnChoicesSync()
  await first.arrived
  stop()
  resetAuth()
  login(2)
  stop = startChoicesSync()
  assert.equal(await turnOnChoicesSync(), "on")
  first.release()
  assert.equal(await joining, "cancelled")
  assert.equal(choicesSyncState.get().isOn, true)
  assert.equal(readRecord().account, '["https://miniflux.example",2]')
})

test("while the first exchange is under way nobody takes the sharing for on", async () => {
  const first = hold(SYNC)
  const joining = turnOnChoicesSync()
  await first.arrived
  assert.equal(readRecord(), null, "another tab, or the app opened again, sees it off")
  assert.equal(choicesSyncState.get().isOn, false)
  first.release()
  assert.equal(await joining, "on")
  assert.equal(readRecord().joined, true)
})

test("another tab turned it on meanwhile: this one follows", async () => {
  const first = hold(SYNC)
  const joining = turnOnChoicesSync()
  await first.arrived
  const record = {
    ...createChoicesRecord('["https://miniflux.example",1]'),
    epoch: server.copy().epoch,
    joined: true,
  }
  localStorage.setItem(RECORD, JSON.stringify(record))
  globalThis.dispatchEvent(new StorageEvent("storage", { key: RECORD }))
  first.release()
  assert.equal(await joining, "cancelled")
  assert.equal(choicesSyncState.get().isOn, true)
  assert.deepEqual(readRecord(), record)
})

test("what the reader changes while this device joins stays", async () => {
  chooseElsewhere("tint", "42", "red")
  const first = hold(SYNC)
  const joining = turnOnChoicesSync()
  await first.arrived
  setTint("blue")
  await delay(NOTED_MS)
  first.release()
  assert.equal(await joining, "on")
  assert.equal(getTint(), "blue")
  assert.equal(server.values[TINT], "blue")
})

test("a change made while the server answers has its own time, and gives way to a later one", async () => {
  chooseElsewhere("tint", "42", "red")
  await turnOnChoicesSync()
  const answer = hold(SYNC)
  comeBack()
  await answer.arrived
  setTint("blue")
  await delay(NOTED_MS)
  chooseElsewhere("tint", "42", "green")
  await delay(5)
  answer.release()
  await until(() => getTint() === "green", "the later one came")
  assert.equal(server.values[TINT], "green")
})

test("turning it off drops the request on its way", async () => {
  await turnOnChoicesSync()
  const pending = hold(SYNC, { isHeard: false })
  setTint("blue")
  comeBack()
  const { body, signal } = await pending.arrived
  assert.equal(body.changes.length, 1)
  turnOffChoicesSync()
  assert.equal(signal.aborted, true)
  pending.release()
  await delay(20)
  assert.deepEqual(server.values, {})
  assert.equal(readRecord(), null)
  assert.equal(choicesSyncState.get().status, "waiting", "no failure is shown either")
})

test("a damaged list is asked for again, and nothing is deleted for it", async () => {
  chooseElsewhere("tint", "42", "red")
  await turnOnChoicesSync()
  for (const damaged of ["null", "[]", "{"]) {
    const oldValue = localStorage.getItem("settings")
    localStorage.setItem("settings", damaged)
    globalThis.dispatchEvent(
      new StorageEvent("storage", { key: "settings", oldValue, newValue: damaged }),
    )
    assert.equal(getTint(), undefined)
    comeBack()
    await until(() => getTint() === "red", `it came back after ${damaged}`)
    assert.equal(server.values[TINT], "red")
  }
})

test("mutes that do not fit are said not to fit", async () => {
  const words = Array.from({ length: 200 }, (_, index) => ({
    id: `m${index}`,
    kind: "word",
    term: `term${index}`,
    createdAt: 1,
    expiresAt: null,
  }))
  replaceMutes(words)
  await turnOnChoicesSync()
  await settled()
  chooseElsewhere("mute", "word:new", { ...words[0], id: "new", term: "new" })
  comeBack()
  await until(() => choicesSyncState.get().status === "short", "the screen says so")
  assert.deepEqual(muteState.get(), words)
})
