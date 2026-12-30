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
const { commitArticleListSnapshot, resetContent, setArticleListSource, setEntries } =
  await load("store/contentState.js")
const { resetData } = await load("store/dataState.js")
const { updateSettings } = await load("store/settingsState.js")
const {
  feedTriageProjectionState,
  feedTriageResultState,
  nearDupPairsState,
  startFeedTriageRuntime,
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
}

test("passthrough returns the duplicate projection's entries array when no triage ran", () => {
  start()
  assert.deepEqual(projectedIds(), [1, 2, 3])
  assert.equal(feedTriageProjectionState.get().membersByRep.size, 0)
})

test("repeated groups collapse under the representative with all member ids", () => {
  start()
  feedTriageResultState.set({
    scope: "s1",
    largeView: true,
    groups: [{ representativeId: 1, memberIds: [1, 2], repeatedCount: 1 }],
  })
  assert.deepEqual(projectedIds(), [1, 3])
  assert.deepEqual(feedTriageProjectionState.get().membersByRep.get(1), [1, 2])
})

test("a small view or the kill switch passes every entry through untouched", () => {
  start()
  feedTriageResultState.set({
    scope: "s1",
    largeView: false,
    groups: [{ representativeId: 1, memberIds: [1, 2], repeatedCount: 1 }],
  })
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

const isFolded = () =>
  [101, 103].every((id) =>
    feedTriageResultState
      .get()
      .groups.some(
        ({ memberIds, representativeId }) => memberIds.includes(id) && representativeId !== id,
      ),
  )

test("more stories never bring back the repeated ones already folded", async () => {
  start()
  const titles = [
    "Council approves the riverside park",
    "Green light for gardens by the water",
    "Library opens on Sundays",
    "Readers get one more day among the shelves",
  ]
  // The second of each pair is the longer one: chosen first, it would stay.
  const list = bigEntries().map((entry, index) => ({
    ...entry,
    content: `<p>${"texto ".repeat(index % 2 === 0 ? 1 : 30)}</p>`,
    title: titles[index] ?? entry.title,
  }))
  setEntries(list)
  const pairs = [
    { entryAId: 100, entryBId: 101, cosine: 0.95 },
    { entryAId: 102, entryBId: 103, cosine: 0.89 },
  ]
  const answers = [pairs, new Error("the server is away"), []]
  let reviews = 0
  const dispose = startFeedTriageRuntime({
    nearDuplicatesEnabled: () => true,
    triageReviewEnabled: () => true,
    getPairs: async () => {
      const answer = answers.shift()
      if (answer instanceof Error) {
        throw answer
      }
      return { pairs: answer, nearDupMinCosine: 0.92 }
    },
    getReview: async (items) => {
      reviews += 1
      return reviews > 1
        ? { available: false, reasonCode: "BUSY", verdicts: [] }
        : {
            available: true,
            verdicts: items.map(({ id, kind }) => ({ id, kind, verdict: "confirm" })),
          }
    },
  })
  let unlisten
  try {
    assert.equal(await waitFor(isFolded), true, "by the server's word, and by the review's")
    const published = []
    unlisten = feedTriageResultState.listen(() => published.push(isFolded()))
    const more = Array.from({ length: 10 }, (_, index) => ({
      ...list[0],
      id: 200 + index,
      title: `Later ${index}`,
      url: `https://portal.example.invalid/news/${200 + index}`,
    }))
    setEntries([...list, ...more.slice(0, 5)])
    await waitFor(() => reviews > 1)
    // The server sends only the closest pairs of a list: a longer one may leave out these.
    setEntries([...list, ...more])
    await waitFor(() => reviews > 2)
    assert.ok(published.length > 2)
    assert.ok(published.every(Boolean), "not before the server answers, nor when it does not")

    // Another list starts from nothing.
    setArticleListSource({ from: "feed", id: 8 })
    setEntries([...list, ...more])
    await waitFor(() => !isFolded())
    assert.equal(isFolded(), false)
  } finally {
    unlisten?.()
    dispose()
  }
})

const getGroup = (id) =>
  feedTriageResultState.get().groups.find(({ memberIds }) => memberIds.includes(id))

test("a story in the list stays there when a longer version of it loads later", async () => {
  start()
  const list = bigEntries()
  setEntries(list)
  const dispose = startFeedTriageRuntime({ nearDuplicatesEnabled: () => false })
  try {
    await waitFor(() => getGroup(1))
    const later = { ...list[0], id: 300, content: `<p>${"texto ".repeat(90)}</p>` }
    const url = (id) => `https://portal.example.invalid/news/${id}`
    setEntries([
      ...list,
      { ...later, title: "Same story", url: url(300) },
      { ...later, id: 301, title: "Filler twenty", url: url(301) },
      { ...later, id: 302, title: "Filler twenty", content: "<p>texto</p>", url: url(302) },
    ])
    await waitFor(() => getGroup(300))
    assert.deepEqual(getGroup(300).memberIds, [1, 2, 300])
    assert.equal(getGroup(300).representativeId, 1)
    assert.equal(getGroup(302).representativeId, 301, "between new ones, the longest")
    // Another list: nothing in it was there before, though the stories of this one stay in the state
    // until those of the other come.
    setEntries(list)
    setArticleListSource({ from: "feed", id: 9 })
    await waitFor(() => feedTriageResultState.get().scope.includes(":feed:9:"))
    commitArticleListSnapshot({
      entries: [...list, { ...later, title: "Same story", url: url(300) }],
      loadMoreVisible: false,
      snapshotIdentity: "feed-9",
      temporalPaginationState: null,
      total: 50,
    })
    await waitFor(() => getGroup(300)?.representativeId === 300)
    assert.equal(getGroup(300).representativeId, 300)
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
