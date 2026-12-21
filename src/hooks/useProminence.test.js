/* eslint-disable import/extensions, import/no-relative-parent-imports -- Direct Node ESM tests require relative paths with extensions. */
import assert from "node:assert/strict"
import test from "node:test"

// useProminence reads the read-to-end store through globalThis.localStorage at call time; Node has
// no localStorage without a file, so the tests install a minimal in-memory one.
const storageData = {}
globalThis.localStorage = {
  getItem: (key) => storageData[key] ?? null,
  setItem: (key, value) => {
    storageData[key] = String(value)
  },
  removeItem: (key) => {
    delete storageData[key]
  },
}

import {
  createServerAffinityStore,
  serverAffinityKey,
} from "../utils/prominence/server-affinity.js"

import { createPageSession } from "./useProminence.js"

const createFakeClock = () => {
  let now = 0
  let nextId = 1
  const pending = new Map()
  return {
    now: () => now,
    advance: (ms) => {
      now += ms
      for (const [id, timer] of pending) {
        if (timer.at <= now) {
          pending.delete(id)
          timer.fn()
        }
      }
    },
    timers: {
      setTimeout: (fn, ms) => {
        const id = nextId++
        pending.set(id, { at: now + ms, fn })
        return id
      },
      clearTimeout: (id) => pending.delete(id),
    },
  }
}

const deferred = () => {
  let resolvePromise
  let rejectPromise
  const promise = new Promise((resolve, reject) => {
    resolvePromise = resolve
    rejectPromise = reject
  })
  return { promise, resolve: resolvePromise, reject: rejectPromise }
}

const tick = async () => {
  for (let i = 0; i < 8; i += 1) {
    await Promise.resolve()
  }
}

const minutesAgo = (minutes) => new Date(Date.now() - minutes * 60_000).toISOString()
const entry = (id, title, { starred = false, minutes = 5 } = {}) => ({
  id,
  feed_id: 1,
  published_at: minutesAgo(minutes),
  title,
  status: "unread",
  content: "<p>word word word</p>",
  enclosures: [],
  starred,
})

const READ_TITLE = "session read-to-end title about the harbour"
const STAR_TITLE = "session starred title about the museum"

const seedReadToEnd = () => {
  storageData["nf-prominence-read-v1"] = JSON.stringify([{ title: READ_TITLE, at: Date.now() }])
}

// A store whose requests stay pending until the test settles them, recording every payload.
const createRecordingStore = ({ clock, consent }) => {
  const calls = []
  const responses = []
  const store = createServerAffinityStore({
    getAffinity: async (payload, { signal }) => {
      calls.push(payload)
      const response = deferred()
      responses.push(response)
      signal.addEventListener("abort", () => response.reject(new Error("aborted")))
      return response.promise
    },
    endpoint: () => "/api/story-candidates/v1/affinity",
    getConsent: () => consent.value,
    now: clock.now,
    timers: clock.timers,
  })
  return { store, calls, responses }
}

test("session: a queued affinity window is rebuilt without read-to-end titles when consent is revoked", async () => {
  const clock = createFakeClock()
  const consent = { value: true }
  const { store, calls, responses } = createRecordingStore({ clock, consent })
  seedReadToEnd()
  let revision = 0
  const session = createPageSession(true, null, store)
  const entriesA = [
    entry(1, "story a", { minutes: 5 }),
    entry(9, STAR_TITLE, { starred: true, minutes: 30 }),
  ]
  const entriesB = [...entriesA, entry(2, "story b", { minutes: 4 })]

  session.score(entriesA, `rev-${++revision}`, true, "feed", new Map(), {})
  session.refreshAffinity() // window A in flight
  session.score(entriesB, `rev-${revision}`, true, "feed", new Map(), {})
  session.refreshAffinity() // window B queued behind A
  assert.equal(calls.length, 1)
  assert.ok(
    calls[0].history.some((row) => row.title === READ_TITLE && row.id === undefined),
    "with consent on, the read-to-end title (no id) is sent",
  )
  assert.ok(calls[0].history.some((row) => row.id === 9 && row.title === STAR_TITLE))

  // The user turns "learn from reading" off: score re-runs with learning=false (the hook's effect
  // also depends on it), and consent is re-read at the send itself.
  consent.value = false
  session.score(entriesB, `rev-${revision}`, false, "feed", new Map(), {})
  responses[0].resolve(new Map([[1, 0.9]]))
  await tick()
  await tick()
  assert.equal(calls.length, 2, "the queued window still gets its one follow-up request")
  assert.deepEqual(
    calls[1].history.map((row) => row.title),
    [STAR_TITLE],
    "B is sent with the history rebuilt at send time: the read-to-end title is gone, the star stays",
  )
  assert.ok(calls[1].history.every((row) => row.id !== undefined))
  // The window cached with read-to-end titles was swept on revocation.
  assert.equal(
    store.read(
      serverAffinityKey(calls[0].candidates, [{ title: READ_TITLE }, { id: 9, title: STAR_TITLE }]),
    ),
    null,
  )
  session.dispose()
})

test("session: after dispose (unmount / replaced scope) nothing is sent", async () => {
  const clock = createFakeClock()
  const consent = { value: true }
  const { store, calls, responses } = createRecordingStore({ clock, consent })
  seedReadToEnd()
  const session = createPageSession(true, null, store)
  const entriesA = [entry(1, "story a"), entry(9, STAR_TITLE, { starred: true, minutes: 30 })]
  const entriesB = [...entriesA, entry(2, "story b", { minutes: 4 })]
  session.score(entriesA, "rev-dispose-1", true, "feed", new Map(), {})
  session.refreshAffinity() // A in flight
  session.score(entriesB, "rev-dispose-1", true, "feed", new Map(), {})
  session.refreshAffinity() // B queued
  assert.equal(calls.length, 1)
  session.dispose() // unmount: the provider now resolves to an empty history
  assert.equal(session.isDisposed(), true)
  responses[0].resolve(new Map())
  await tick()
  await tick()
  assert.equal(calls.length, 1, "the queued follow-up is dropped: nothing is sent after unmount")
  // And refreshAffinity itself is a no-op once disposed.
  session.refreshAffinity()
  await tick()
  assert.equal(calls.length, 1)
})

test("session: consent off with stars still sends the starred-only history; sealed pages keep their scores", async () => {
  const clock = createFakeClock()
  const consent = { value: false }
  const { store, calls, responses } = createRecordingStore({ clock, consent })
  seedReadToEnd()
  const session = createPageSession(true, null, store)
  const entries = [entry(1, "story a"), entry(9, STAR_TITLE, { starred: true, minutes: 30 })]
  session.score(entries, "rev-consent-off", false, "feed", new Map(), {})
  session.refreshAffinity()
  assert.equal(calls.length, 1)
  assert.deepEqual(
    calls[0].history.map((row) => row.title),
    [STAR_TITLE],
    "consent off from the start: only the starred title is sent, never the read-to-end one",
  )
  responses[0].resolve(new Map([[1, 0.95]]))
  await tick()
  // Within the same scope the sealed page never re-lays out: entry 1 keeps its phase-1 record.
  const resealed = session.score(
    [...entries, entry(2, "story b", { minutes: 4 })],
    "rev-consent-off",
    false,
    "feed",
    new Map(),
    {},
  )
  assert.equal(resealed.get(1).components.affinity, 0, "the sealed page keeps its phase-1 values")
  // A new scope (the re-seal) reads the cached starred-only window: cosine 0.95 -> affinity 1.
  const nextScope = createPageSession(true, null, store)
  const sealed = nextScope.score(entries, "rev-consent-off-2", false, "feed", new Map(), {})
  assert.equal(
    sealed.get(1).components.affinity,
    1,
    "cosine 0.95 -> serverAffinity 1 on the later page",
  )
  assert.equal(sealed.get(1).affinityFromServer, true)
  session.dispose()
  nextScope.dispose()
})
