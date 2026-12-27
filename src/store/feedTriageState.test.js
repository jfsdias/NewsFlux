import assert from "node:assert/strict"
import { existsSync } from "node:fs"
import { registerHooks } from "node:module"
import path from "node:path"
import { test } from "node:test"
import { fileURLToPath, pathToFileURL } from "node:url"

const sourceRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")

registerHooks({
  resolve(specifier, context, nextResolve) {
    let target = null
    if (specifier.startsWith("@/")) {
      target = path.resolve(sourceRoot, specifier.slice(2))
    } else if (
      (specifier.startsWith("./") || specifier.startsWith("../")) &&
      context.parentURL?.startsWith("file:") &&
      !path.extname(specifier)
    ) {
      target = path.resolve(path.dirname(fileURLToPath(context.parentURL)), specifier)
    }

    if (target) {
      if (!path.extname(target)) {
        target += ".js"
      }
      if (existsSync(target)) {
        return nextResolve(pathToFileURL(target).href, context)
      }
    }

    return nextResolve(specifier, context)
  },
})

const storage = new Map()
Object.defineProperty(globalThis, "localStorage", {
  configurable: true,
  value: {
    getItem: (key) => (storage.has(key) ? storage.get(key) : null),
    removeItem: (key) => storage.delete(key),
    setItem: (key, value) => storage.set(key, String(value)),
    get length() {
      return storage.size
    },
    key: (index) => [...storage.keys()][index] ?? null,
  },
})

const load = (file) => import(pathToFileURL(path.join(sourceRoot, file)).href)
const { resetContent, setArticleListSource, setEntries } = await load("store/contentState.js")
const { resetData } = await load("store/dataState.js")
const { updateSettings } = await load("store/settingsState.js")
const {
  feedTriageProjectionState,
  feedTriageResultState,
  feedTriageViewState,
  nearDupPairsState,
  startFeedTriageRuntime,
  toggleRepeatedGroup,
  triageReviewState,
} = await import("./feedTriageState.js") // eslint-disable-line import/extensions -- literal specifier: knip follows it, so the atoms the test reads stay counted as used

const entries = [
  { id: 1, title: "same", status: "unread" },
  { id: 2, title: "same", status: "unread" },
  { id: 3, title: "other", status: "unread" },
]
const projectedIds = () => feedTriageProjectionState.get().entries.map(({ id }) => id)

const start = () => {
  resetContent()
  resetData()
  updateSettings({ removeDuplicates: "none", feedTriage: true })
  setArticleListSource({ from: "feed", id: 7 })
  setEntries(entries)
  feedTriageResultState.set({ scope: null, largeView: false, groups: [] })
  feedTriageViewState.set({ scope: null, ids: new Set() })
}

test("passthrough returns the duplicate projection's entries array when no triage ran", () => {
  start()
  assert.deepEqual(projectedIds(), [1, 2, 3])
  assert.equal(feedTriageProjectionState.get().counts.size, 0)
})

test("repeated groups collapse under the representative and expand on toggle", () => {
  start()
  feedTriageResultState.set({
    scope: "s1",
    largeView: true,
    groups: [{ representativeId: 1, memberIds: [1, 2], repeatedCount: 1 }],
  })
  feedTriageViewState.set({ scope: "s1", ids: new Set() })
  assert.deepEqual(projectedIds(), [1, 3])
  assert.equal(feedTriageProjectionState.get().counts.get(1), 2)

  toggleRepeatedGroup(1)
  assert.deepEqual(projectedIds(), [1, 2, 3])

  // A view state from another scope starts collapsed again.
  feedTriageViewState.set({ scope: "other", ids: new Set([1]) })
  assert.deepEqual(projectedIds(), [1, 3])
})

test("a small view or the kill switch passes every entry through untouched", () => {
  start()
  feedTriageResultState.set({
    scope: "s1",
    largeView: false,
    groups: [{ representativeId: 1, memberIds: [1, 2], repeatedCount: 1 }],
  })
  feedTriageViewState.set({ scope: "s1", ids: new Set() })
  assert.deepEqual(projectedIds(), [1, 2, 3])

  updateSettings({ feedTriage: false })
  feedTriageResultState.set({
    scope: "s1",
    largeView: true,
    groups: [{ representativeId: 1, memberIds: [1, 2], repeatedCount: 1 }],
  })
  assert.deepEqual(projectedIds(), [1, 2, 3])
})

// --- runtime: L1 first, L2/review only upgrade (never gate) -------------------

const waitFor = async (predicate, timeoutMs = 3000) => {
  const startedAt = Date.now()
  while (Date.now() - startedAt < timeoutMs) {
    if (predicate()) {
      return true
    }
    await new Promise((resolve) => setTimeout(resolve, 20))
  }
  return predicate()
}

// A large view (>= 40 entries) with one L1 repeat pair.
const bigEntries = () => [
  ...Array.from({ length: 40 }, (_, index) => ({
    id: 100 + index,
    feed_id: 7,
    title: `Filler ${index}`,
    status: "unread",
    url: `https://portal.example.invalid/news/${100 + index}`,
    content: "<p>texto</p>",
  })),
  {
    id: 1,
    feed_id: 7,
    title: "Same story",
    status: "unread",
    url: "https://portal.example.invalid/news/1",
    content: "<p>texto</p>",
  },
  {
    id: 2,
    feed_id: 7,
    title: "Same story",
    status: "unread",
    url: "https://portal.example.invalid/news/2",
    content: "<p>texto</p>",
  },
]

test("a hung near-duplicates request never keeps the L1 groups from appearing", async () => {
  start()
  setEntries(bigEntries())
  let pairCalls = 0
  const dispose = startFeedTriageRuntime({
    getPairs: () => {
      pairCalls += 1
      return new Promise(() => {}) // the L2 request never answers
    },
    nearDuplicatesEnabled: () => true,
  })
  try {
    const published = await waitFor(
      () =>
        feedTriageResultState.get().largeView === true &&
        feedTriageResultState.get().groups.length > 0,
    )
    assert.equal(published, true, "L1 groups are published without waiting for L2")
    assert.ok(pairCalls >= 1, "the L2 request was attempted")
    const result = feedTriageResultState.get()
    assert.ok(
      result.groups.some((group) => group.memberIds.includes(1) && group.memberIds.includes(2)),
      "the L1 repeat pair is grouped",
    )
  } finally {
    dispose()
  }
})

test("switching the similarity profile recomputes the triage scope and the L2 request", async () => {
  start()
  setEntries(bigEntries())
  const pairProfiles = []
  const dispose = startFeedTriageRuntime({
    getPairs: async (_entries, { profile }) => {
      pairProfiles.push(profile)
      return { pairs: [], nearDupMinCosine: 0.92 }
    },
    nearDuplicatesEnabled: () => true,
  })
  try {
    await waitFor(() => feedTriageResultState.get().largeView === true)
    const scopeBefore = feedTriageResultState.get().scope
    assert.ok(!scopeBefore.includes("qwen-local"))
    updateSettings({ similarityProfile: "qwen-local" })
    const recomputed = await waitFor(
      () =>
        feedTriageResultState.get().scope !== scopeBefore &&
        feedTriageResultState.get().scope.includes("qwen-local"),
    )
    assert.equal(recomputed, true, "the profile id is part of the scope: switching recomputes")
    assert.deepEqual(pairProfiles, [null, "qwen-local"], "the L2 request carries the new profile")
    assert.equal(
      nearDupPairsState.get().requestKey,
      feedTriageResultState.get().scope,
      "the L2 state is scoped to the new profile too",
    )
  } finally {
    dispose()
    updateSettings({ similarityProfile: null })
  }
})

test("a BUSY/DAILY_CAP review answer is treated like unavailable and not retried per view", async () => {
  start()
  setEntries(bigEntries())
  let reviewCalls = 0
  const dispose = startFeedTriageRuntime({
    getPairs: async () => ({
      pairs: [{ entryAId: 100, entryBId: 101, cosine: 0.89 }],
      nearDupMinCosine: 0.92,
    }),
    nearDuplicatesEnabled: () => true,
    getReview: async () => {
      reviewCalls += 1
      return { available: false, verdicts: [], reasonCode: "BUSY" }
    },
    triageReviewEnabled: () => true,
  })
  try {
    await waitFor(() => reviewCalls >= 1 && triageReviewState.get().reasonCode === "BUSY")
    await waitFor(() => feedTriageResultState.get().largeView === true)
    assert.equal(triageReviewState.get().available, false)
    assert.equal(triageReviewState.get().reasonCode, "BUSY")
    assert.deepEqual(triageReviewState.get().verdicts, [])
    // Another refresh for the same view (toggling triage off and back on) must not re-ask.
    updateSettings({ feedTriage: false })
    await waitFor(() => feedTriageResultState.get().largeView === false)
    updateSettings({ feedTriage: true })
    await waitFor(() => feedTriageResultState.get().largeView === true)
    await new Promise((resolve) => setTimeout(resolve, 100))
    assert.equal(reviewCalls, 1, "no retry storm: at most one review call per view per session")
    // The groups stay exactly as L1 left them.
    assert.ok(feedTriageResultState.get().groups.length > 0)
  } finally {
    dispose()
  }
})

test("read status, clicks and display settings reuse triage until titles change", async () => {
  start()
  const { setActiveContent } = await load("store/contentState.js")
  const list = bigEntries()
  setEntries(list)
  let pairs = 0
  let reviews = 0
  const dispose = startFeedTriageRuntime({
    nearDuplicatesEnabled: () => true,
    triageReviewEnabled: () => true,
    getPairs: async () => {
      pairs += 1
      return {
        pairs: [{ entryAId: 100, entryBId: 101, cosine: 0.89 }],
        nearDupMinCosine: 0.92,
      }
    },
    getReview: async () => {
      reviews += 1
      return { available: true, verdicts: [] }
    },
  })
  try {
    await waitFor(() => reviews === 1)
    setActiveContent(list[0])
    setEntries(list.map((item) => ({ ...item, status: "read" })))
    updateSettings({ articleListLayout: "magazine" })
    await new Promise((resolve) => setTimeout(resolve, 0))
    assert.deepEqual([pairs, reviews], [1, 1])
    setEntries([{ ...list[0], title: "Updated headline" }, ...list.slice(1)])
    await waitFor(() => reviews === 2)
    assert.deepEqual([pairs, reviews], [2, 2])
  } finally {
    dispose()
    updateSettings({ articleListLayout: "editorial" })
  }
})

test("reader and relative read targets skip repeats", async () => {
  start()
  const { setActiveContent } = await load("store/contentState.js")
  const { visibleEntriesState, prevContentState, nextContentState } = await load(
    "store/feedTriageState.js",
  )
  const { getRelativeUnreadTargetIds } = await load("utils/relative-read-targets.js")
  const last = { id: 4, title: "Last", status: "unread" }
  setEntries([...entries, last])
  feedTriageResultState.set({
    scope: "visible",
    largeView: true,
    groups: [{ representativeId: 1, memberIds: [1, 2], repeatedCount: 1 }],
  })
  setActiveContent(entries[0])
  assert.equal(nextContentState.get()?.id, 3)
  setActiveContent(entries[2])
  assert.equal(prevContentState.get()?.id, 1)
  assert.deepEqual(getRelativeUnreadTargetIds(visibleEntriesState.get(), 4, "above"), [1, 3])
  assert.deepEqual(getRelativeUnreadTargetIds(visibleEntriesState.get(), 1, "below"), [3, 4])
})
