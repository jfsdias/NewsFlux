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

import { createServerAffinityStore } from "../utils/prominence/server-affinity.js"

import { createPageSession, createTitleWindow } from "./useProminence.js"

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

// A settings-store-like consent source (same shape as learnFromReadingState).
const createConsentStore = (initial) => {
  const listeners = []
  const store = {
    value: initial,
    get: () => store.value,
    subscribe: (listener) => {
      listeners.push(listener)
      return () => listeners.splice(listeners.indexOf(listener), 1)
    },
    set: (value) => {
      store.value = value
      for (const listener of listeners) {
        listener(value)
      }
    },
  }
  return store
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
    consentStore: consent,
    now: clock.now,
    timers: clock.timers,
  })
  return { store, calls, responses }
}

test("a page seals the verdict with the reader's marks and only new entries use later marks", () => {
  const session = createPageSession(true)
  const entries = [entry(1, "How to bake bread"), entry(2, "The harbour reopens")]
  const score = (items, marks) => session.score(items, "rev-marks", false, "feed", { marks })
  const first = score(entries)
  assert.equal(first.get(1).disqualified, true)
  assert.equal(first.get(2).disqualified, false)

  const news = { mark: "not-clickbait" }
  const other = { mark: "clickbait" }
  const marks = { 1: news, 2: other, 3: news, 4: other }
  assert.equal(score(entries, marks), first)
  const next = score(
    [...entries, entry(3, "How to bake bread"), entry(4, "The harbour reopens")],
    marks,
  )
  assert.equal(next.get(1), first.get(1))
  assert.equal(next.get(2), first.get(2))
  assert.equal(next.get(3).disqualified, false)
  assert.equal(next.get(4).disqualified, true)
})

test("session: consent is enforced by the store at send time — revoking while A is in flight discards A and the next send has no read-to-end titles", async () => {
  const clock = createFakeClock()
  const consent = createConsentStore(true)
  const { store, calls, responses } = createRecordingStore({ clock, consent })
  seedReadToEnd()
  const session = createPageSession(true, null, store)
  const entriesA = [
    entry(1, "story a", { minutes: 5 }),
    entry(9, STAR_TITLE, { starred: true, minutes: 30 }),
  ]
  const entriesB = [...entriesA, entry(2, "story b", { minutes: 4 })]

  session.score(entriesA, "rev-1", true, "feed")
  session.refreshAffinity() // window A in flight
  session.score(entriesB, "rev-1", true, "feed")
  session.refreshAffinity() // window B queued behind A
  assert.equal(calls.length, 1)
  assert.deepEqual(
    calls[0].history.map((row) => row.title),
    [READ_TITLE, STAR_TITLE],
    "with consent on, the read-to-end row (newest, no id) and the starred row (with id) are sent",
  )
  assert.ok(!("id" in calls[0].history[0]), "the read-to-end wire row has no id key")
  assert.deepEqual(calls[0].history[1], { id: 9, title: STAR_TITLE })

  // The user turns "learn from reading" off: the store's generation bumps (queue cleared, read
  // windows swept) and A's late response is discarded.
  consent.set(false)
  responses[0].resolve(new Map([[1, 0.9]]))
  await tick()
  await tick()
  assert.equal(calls.length, 1, "the queued window is skipped on revocation")
  assert.equal(store.cacheSize(), 0, "A's response was discarded: stale generation, not cached")

  // The next scope's refresh re-filters at its own send: no read-to-end titles.
  session.score(entriesB, "rev-2", false, "feed")
  session.refreshAffinity()
  assert.equal(calls.length, 2)
  assert.deepEqual(
    calls[1].history.map((row) => row.title),
    [STAR_TITLE],
    "B is sent with only the starred row: the read-to-end title never leaves with consent off",
  )
  responses[1].resolve(new Map([[1, 0.9]]))
  await tick()
  assert.equal(store.cacheSize(), 1, "the starred-only window is cached under the sent key")
})

test("session: consent off from the start — only starred titles are sent; sealed pages keep their scores, later pages read the cached starred-only window", async () => {
  const clock = createFakeClock()
  const consent = createConsentStore(false)
  const { store, calls, responses } = createRecordingStore({ clock, consent })
  seedReadToEnd()
  const session = createPageSession(true, null, store)
  const entries = [entry(1, "story a"), entry(9, STAR_TITLE, { starred: true, minutes: 30 })]
  session.score(entries, "rev-consent-off", false, "feed")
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
  )
  assert.equal(resealed.get(1).components.affinity, 0, "the sealed page keeps its phase-1 values")
  // A new scope (the re-seal) reads the cached starred-only window: cosine 0.95 -> affinity 1.
  const nextScope = createPageSession(true, null, store)
  const sealed = nextScope.score(entries, "rev-consent-off-2", false, "feed")
  assert.equal(
    sealed.get(1).components.affinity,
    1,
    "cosine 0.95 -> serverAffinity 1 on the later page",
  )
  assert.equal(sealed.get(1).affinityFromServer, true)
})

test("session: lifecycle — replacing a scope mid-flight neither blocks nor orphans the store; the response is cached for the next scope", async () => {
  const clock = createFakeClock()
  const consent = createConsentStore(true)
  const { store, calls, responses } = createRecordingStore({ clock, consent })
  seedReadToEnd()
  const entriesA = [entry(1, "story a"), entry(9, STAR_TITLE, { starred: true, minutes: 30 })]
  const sessionA = createPageSession(true, null, store)
  sessionA.score(entriesA, "rev-life", true, "feed")
  sessionA.refreshAffinity() // A in flight
  assert.equal(calls.length, 1)
  // "Unmount / replaced scope": session A is simply abandoned — there is no dispose; a remount
  // (StrictMode cleanup+setup included) creates a new session over the same module-level store.
  const sessionB = createPageSession(true, null, store)
  const entriesB = [...entriesA, entry(2, "story b", { minutes: 4 })]
  sessionB.score(entriesB, "rev-life-2", true, "feed")
  sessionB.refreshAffinity() // queued behind A
  assert.equal(calls.length, 1)
  responses[0].resolve(new Map([[1, 0.95]]))
  await tick()
  await tick()
  // A settled and was cached (generation unchanged) — the queued B got its one follow-up.
  assert.equal(calls.length, 2)
  assert.equal(store.cacheSize(), 1, "A's window is cached for every scope")
  // The next scope seals with the cached scores applied.
  const sessionC = createPageSession(true, null, store)
  const sealed = sessionC.score(entriesA, "rev-life-3", true, "feed")
  assert.equal(
    sealed.get(1).components.affinity,
    1,
    "cosine 0.95 -> serverAffinity 1 from the cache, without any new request",
  )
  assert.equal(calls.length, 2, "the remount reuses the cache: no extra request")
})

test("window: who asks while it loads waits for the same request and finds the rows", async () => {
  const answer = deferred()
  const window = createTitleWindow()
  const now = 1_000_000
  let calls = 0
  const fetchWindow = () => {
    calls += 1
    return answer.promise
  }
  void window.refresh(fetchWindow, now)
  // The list was drawn again before the answer: its effect asks a second time.
  let seen
  const second = window.refresh(fetchWindow, now + 50).then(() => {
    seen = window.read(now + 60)
    return null
  })
  await tick()
  assert.equal(seen, undefined, "the second caller does not go on without the window")
  answer.resolve({ entries: [{ id: 7, feed_id: 2, title: "a harbour reopens" }] })
  await second
  assert.equal(calls, 1)
  assert.deepEqual(
    seen.map(({ id }) => id),
    [7],
  )
})

test("window: a failed request leaves the coverage neutral for everyone who waited", async () => {
  const answer = deferred()
  const window = createTitleWindow()
  const first = window.refresh(() => answer.promise, 1000)
  const second = window.refresh(() => answer.promise, 1010)
  answer.reject(new Error("offline"))
  await Promise.all([first, second])
  assert.equal(window.read(1020), null)
})
