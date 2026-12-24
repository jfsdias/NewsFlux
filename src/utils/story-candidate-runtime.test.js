import assert from "node:assert/strict"
import test from "node:test"
import { setImmediate } from "node:timers"

// Node's direct test runner requires the extension; Vite resolves the same module.
const { default: startHomeStoryCandidateRuntime } = await import(
  // eslint-disable-next-line import/extensions
  "./story-candidate-runtime.js"
)

const makeEntry = (id) => ({
  id,
  title: `Headline ${id}`,
  published_at: new Date(Date.UTC(2026, 9, 24, 0, id)).toISOString(),
  feed: { id: (id % 3) + 1 },
})

const makeStore = (initial) => {
  let value = initial
  const listeners = new Set()
  return {
    get: () => value,
    listen: (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    set: (next) => {
      value = next
      for (const listener of listeners) {
        listener(next)
      }
    },
  }
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0))

// Home pages go back in time: each loaded page appends older entries.
const olderPages = (count) => Array.from({ length: count }, (_, index) => makeEntry(1000 - index))

test("waits for a complete Home snapshot and runs once for its normalized request", async () => {
  const store = makeStore({
    infoFrom: "home",
    isArticleListReady: true,
    articleListError: null,
    total: 3,
    entries: [makeEntry(1), makeEntry(2)],
  })
  const calls = []
  const transitions = []
  const runtime = startHomeStoryCandidateRuntime({
    contentStore: store,
    identityKey: "https://miniflux.example|user:7",
    sessionRevision: 12,
    getCandidates: async (entries) => {
      calls.push(entries)
      return { candidates: Object.freeze([]), model: Object.freeze({ candidateK: 250 }) }
    },
    onPending: (value) => transitions.push(["pending", value]),
    onReady: (value) => transitions.push(["ready", value]),
    onFailed: (value) => transitions.push(["failed", value]),
  })

  await flush()
  assert.equal(calls.length, 0)

  store.set({
    ...store.get(),
    entries: [makeEntry(1), makeEntry(2), makeEntry(3)],
  })
  await flush()
  assert.equal(calls.length, 1)
  assert.equal(calls[0].length, 3)
  assert.deepEqual(
    transitions.map(([kind]) => kind),
    ["pending", "ready"],
  )

  store.set({ ...store.get() })
  await flush()
  assert.equal(calls.length, 1)

  runtime.dispose()
})

test("caps activation at 200 loaded entries when Home has more than 200", async () => {
  const store = makeStore({
    infoFrom: "home",
    isArticleListReady: true,
    articleListError: null,
    total: 500,
    entries: Array.from({ length: 199 }, (_, index) => makeEntry(index + 1)),
  })
  let requestedCount = 0
  const runtime = startHomeStoryCandidateRuntime({
    contentStore: store,
    identityKey: "identity",
    sessionRevision: 1,
    getCandidates: async (entries) => {
      requestedCount = entries.length
      return { candidates: Object.freeze([]), model: Object.freeze({ candidateK: 250 }) }
    },
    onPending: () => {},
    onReady: () => {},
    onFailed: () => {},
  })

  await flush()
  assert.equal(requestedCount, 0)
  store.set({
    ...store.get(),
    entries: Array.from({ length: 200 }, (_, index) => makeEntry(index + 1)),
  })
  await flush()
  assert.equal(requestedCount, 200)
  runtime.dispose()
})

test("ranks the first Home page and widens only on complete pages", async () => {
  const store = makeStore({
    infoFrom: "home",
    isArticleListReady: true,
    articleListError: null,
    total: 1232,
    entries: olderPages(100),
  })
  const requested = []
  const runtime = startHomeStoryCandidateRuntime({
    contentStore: store,
    identityKey: "identity",
    sessionRevision: 1,
    pageSize: 100,
    getCandidates: async (window) => {
      requested.push(window.map((entry) => entry.id))
      return { candidates: Object.freeze([]), model: Object.freeze({ candidateK: 250 }) }
    },
    onPending: () => {},
    onReady: () => {},
    onFailed: () => {},
  })

  await flush()
  assert.equal(requested.length, 1)
  assert.equal(requested[0].length, 100)

  store.set({ ...store.get(), entries: olderPages(150) })
  await flush()
  assert.equal(requested.length, 1, "a partly loaded page changes nothing")

  store.set({ ...store.get(), entries: olderPages(300) })
  await flush()
  assert.equal(requested.length, 2)
  assert.equal(requested[1].length, 200, "the window stops at the cap")
  assert.equal(Math.min(...requested[1]), 801)
  assert.deepEqual(
    requested[1].toSorted((left, right) => right - left).slice(0, 3),
    [1000, 999, 998],
    "the newest entries are sent",
  )
  runtime.dispose()
})

test("fails open and ignores late results after disposal", async () => {
  let resolveRequest
  const store = makeStore({
    infoFrom: "home",
    isArticleListReady: true,
    articleListError: null,
    total: 2,
    entries: [makeEntry(1), makeEntry(2)],
  })
  const transitions = []
  const runtime = startHomeStoryCandidateRuntime({
    contentStore: store,
    identityKey: "identity",
    sessionRevision: 1,
    getCandidates: () =>
      new Promise((resolve) => {
        resolveRequest = resolve
      }),
    onPending: () => transitions.push("pending"),
    onReady: () => transitions.push("ready"),
    onFailed: () => transitions.push("failed"),
  })

  await flush()
  assert.deepEqual(transitions, ["pending"])
  runtime.dispose()
  resolveRequest({
    candidates: Object.freeze([]),
    model: Object.freeze({ candidateK: 250 }),
  })
  await flush()
  assert.deepEqual(transitions, ["pending"])

  const failingStore = makeStore({
    infoFrom: "home",
    isArticleListReady: true,
    articleListError: null,
    total: 2,
    entries: [makeEntry(1), makeEntry(2)],
  })
  const failingTransitions = []
  const failingRuntime = startHomeStoryCandidateRuntime({
    contentStore: failingStore,
    identityKey: "identity",
    sessionRevision: 2,
    getCandidates: async () => {
      throw new Error("service unavailable")
    },
    onPending: () => failingTransitions.push("pending"),
    onReady: () => failingTransitions.push("ready"),
    onFailed: () => failingTransitions.push("failed"),
  })

  await flush()
  assert.deepEqual(failingTransitions, ["pending", "failed"])
  failingRuntime.dispose()
})

test("passes the similarity profile to the rank call and reports it with the thresholds on ready", async () => {
  const store = makeStore({
    infoFrom: "home",
    isArticleListReady: true,
    articleListError: null,
    total: 2,
    entries: [makeEntry(1), makeEntry(2)],
  })
  const calls = []
  const transitions = []
  const runtime = startHomeStoryCandidateRuntime({
    contentStore: store,
    identityKey: "https://miniflux.example|user:7",
    sessionRevision: 12,
    profile: "mistral-hosted",
    getCandidates: async (entries, options) => {
      calls.push(options)
      return {
        candidates: Object.freeze([]),
        model: Object.freeze({ candidateK: 250 }),
        profile: "mistral-hosted",
        thresholds: Object.freeze({
          minScore: 2.5,
          maxRank: 8,
          minLocalSimilarity: 0.3,
          nearDupMinCosine: 0.9,
        }),
      }
    },
    onPending: (value) => transitions.push(["pending", value]),
    onReady: (value) => transitions.push(["ready", value]),
  })

  await flush()
  assert.equal(calls.length, 1)
  assert.equal(calls[0].profile, "mistral-hosted")
  const ready = transitions.find(([kind]) => kind === "ready")
  assert.equal(ready[1].profile, "mistral-hosted")
  assert.equal(ready[1].responseProfile, "mistral-hosted")
  assert.deepEqual(ready[1].thresholds, {
    minScore: 2.5,
    maxRank: 8,
    minLocalSimilarity: 0.3,
    nearDupMinCosine: 0.9,
  })
  assert.match(ready[1].requestKey, /^story-candidates:mistral-hosted:/)
  runtime.dispose()
})

const twoEntryHomeContent = () => ({
  infoFrom: "home",
  isArticleListReady: true,
  articleListError: null,
  total: 2,
  entries: [makeEntry(1), makeEntry(2)],
})

test("a different profile produces a different request key, so candidates are re-ranked, not reused", async () => {
  const content = twoEntryHomeContent
  const seen = []
  const makeRuntime = (profile) => {
    const store = makeStore(content())
    const runtime = startHomeStoryCandidateRuntime({
      contentStore: store,
      identityKey: "id",
      sessionRevision: 1,
      profile,
      getCandidates: async (entries, options) => {
        seen.push(options?.profile ?? null)
        return { candidates: Object.freeze([]), model: Object.freeze({ candidateK: 250 }) }
      },
    })
    return runtime
  }
  // Two runtimes over the same snapshot, as Home does when the setting changes: each asks the
  // sidecar with its own profile (the request keys differ, so no cached answer is reused).
  const first = makeRuntime("qwen-local")
  await flush()
  first.dispose()
  const second = makeRuntime(null)
  await flush()
  second.dispose()
  assert.deepEqual(seen, ["qwen-local", null])
})

// setImmediate stays real while a test controls setTimeout.
const settle = () => new Promise((resolve) => setImmediate(resolve))

const startRetryRuntime = (t, answers) => {
  t.mock.timers.enable({ apis: ["setTimeout"] })
  const store = makeStore({
    infoFrom: "home",
    isArticleListReady: true,
    articleListError: null,
    total: 2,
    entries: [makeEntry(1), makeEntry(2)],
  })
  const calls = []
  const transitions = []
  let returnToHome = null
  const runtime = startHomeStoryCandidateRuntime({
    contentStore: store,
    identityKey: "identity",
    sessionRevision: 1,
    getCandidates: async (entries) => {
      calls.push(entries.map((entry) => entry.id))
      const answer = answers[calls.length - 1] ?? "fail"
      if (answer === "fail") {
        throw new TypeError("Load failed")
      }
      if (answer === "aborted") {
        throw new DOMException("Fetch is aborted", "AbortError")
      }
      if (typeof answer === "number") {
        throw Object.assign(new Error(`HTTP ${answer}`), { status: answer })
      }
      return { candidates: Object.freeze([]), model: Object.freeze({ candidateK: 250 }) }
    },
    onPending: () => transitions.push("pending"),
    onReady: () => transitions.push("ready"),
    onFailed: () => transitions.push("failed"),
    onReturn: (listener) => {
      returnToHome = listener
      return () => {
        returnToHome = null
      }
    },
  })
  const wait = async (ms) => {
    t.mock.timers.tick(ms)
    await settle()
  }
  return { store, calls, transitions, runtime, wait, goBackToHome: () => returnToHome?.() }
}

test("a request without an answer is made again for the same list, twice at most", async (t) => {
  const { store, calls, runtime, wait } = startRetryRuntime(t, [])
  await settle()
  assert.equal(calls.length, 1)

  // The same list loaded again does not hurry the retry.
  store.set({ ...store.get(), entries: [makeEntry(1), makeEntry(2)] })
  await wait(4999)
  assert.equal(calls.length, 1)
  await wait(1)
  assert.equal(calls.length, 2)

  await wait(59_999)
  assert.equal(calls.length, 2)
  await wait(1)
  assert.equal(calls.length, 3)

  await wait(86_400_000)
  store.set({ ...store.get() })
  await settle()
  assert.equal(calls.length, 3)
  runtime.dispose()
})

test("an answer ends the retries", async (t) => {
  const { store, calls, transitions, runtime, wait, goBackToHome } = startRetryRuntime(t, [
    "fail",
    "ok",
  ])
  await settle()
  await wait(5000)
  assert.deepEqual(transitions, ["pending", "failed", "pending", "ready"])

  goBackToHome()
  await wait(86_400_000)
  store.set({ ...store.get() })
  await settle()
  assert.equal(calls.length, 2)
  runtime.dispose()
})

test("a request the browser aborted counts as one without an answer", async (t) => {
  const { calls, transitions, runtime, wait } = startRetryRuntime(t, ["aborted", "ok"])
  await settle()
  await wait(5000)
  assert.equal(calls.length, 2)
  assert.deepEqual(transitions, ["pending", "failed", "pending", "ready"])
  runtime.dispose()
})

for (const status of [429, 502, 504]) {
  test(`HTTP ${status} is not the ranker's answer, so the request is made again`, async (t) => {
    const { calls, transitions, runtime, wait } = startRetryRuntime(t, [status, "ok"])
    await settle()
    await wait(5000)
    assert.equal(calls.length, 2)
    assert.equal(transitions.at(-1), "ready")
    runtime.dispose()
  })
}

for (const status of [400, 401, 403, 500, 503]) {
  test(`HTTP ${status} stands until the list changes`, async (t) => {
    const { store, calls, runtime, wait, goBackToHome } = startRetryRuntime(t, [status, "ok"])
    await settle()
    goBackToHome()
    await wait(86_400_000)
    store.set({ ...store.get() })
    await settle()
    assert.equal(calls.length, 1)

    store.set({ ...store.get(), entries: [makeEntry(8), makeEntry(9)] })
    await settle()
    assert.equal(calls.length, 2)
    runtime.dispose()
  })
}

test("coming back to the app asks again after the retries ran out", async (t) => {
  const { calls, transitions, runtime, wait, goBackToHome } = startRetryRuntime(t, [
    "fail",
    "fail",
    "fail",
    "ok",
  ])
  await settle()
  await wait(5000)
  await wait(60_000)
  assert.equal(calls.length, 3)

  // Events of one return arrive in bursts; they make one request.
  goBackToHome()
  goBackToHome()
  await wait(5000)
  assert.equal(calls.length, 4)
  assert.equal(transitions.at(-1), "ready")
  runtime.dispose()
})

test("coming back does not wait for the longer delay", async (t) => {
  const { calls, runtime, wait, goBackToHome } = startRetryRuntime(t, ["fail", "fail", "ok"])
  await settle()
  await wait(5000)
  assert.equal(calls.length, 2)

  goBackToHome()
  await wait(5000)
  assert.equal(calls.length, 3)
  await wait(60_000)
  assert.equal(calls.length, 3)
  runtime.dispose()
})

test("a retry waits for a list that is loading", async (t) => {
  const { store, calls, runtime, wait } = startRetryRuntime(t, ["fail", "ok"])
  await settle()
  store.set({ ...store.get(), isArticleListReady: false })
  await wait(5000)
  assert.equal(calls.length, 1)

  store.set({ ...store.get(), isArticleListReady: true })
  await settle()
  assert.equal(calls.length, 2)
  runtime.dispose()
})

test("a new list replaces the retry of the old one and has its own retries", async (t) => {
  const { store, calls, runtime, wait } = startRetryRuntime(t, ["fail", "fail"])
  await settle()
  await wait(5000)
  store.set({ ...store.get(), entries: [makeEntry(8), makeEntry(9)] })
  await settle()
  const first = [1, 2]
  const second = [8, 9]
  assert.deepEqual(calls, [first, first, second])

  await wait(5000)
  assert.deepEqual(calls, [first, first, second, second])
  await wait(60_000)
  assert.deepEqual(calls, [first, first, second, second, second])
  runtime.dispose()
})

test("closing Home cancels the retry and stops listening for returns", async (t) => {
  const { calls, runtime, wait, goBackToHome } = startRetryRuntime(t, [])
  await settle()
  runtime.dispose()
  goBackToHome()
  await wait(86_400_000)
  assert.equal(calls.length, 1)
})
