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
  dismissClickbaitEntry,
  feedTriageProjectionState,
  feedTriageResultState,
  feedTriageViewState,
  nearDupPairsState,
  startFeedTriageRuntime,
  toggleRepeatedGroup,
  triageReviewState,
} = await import("./feedTriageState.js") // eslint-disable-line import/extensions -- literal specifier: knip follows it, so the atoms the test reads stay counted as used
const { clearOwnerMark, setOwnerMark } = await import("./ownerMarksState.js") // eslint-disable-line import/extensions

const entries = [
  { id: 1, title: "same", status: "unread" },
  { id: 2, title: "same", status: "unread" },
  { id: 3, title: "other", status: "unread" },
]
const projectedIds = () => feedTriageProjectionState.get().entries.map(({ id }) => id)

const start = () => {
  resetContent()
  resetData()
  updateSettings({ removeDuplicates: "none", feedTriage: true, hideClickbait: false })
  setArticleListSource({ from: "feed", id: 7 })
  setEntries(entries)
  feedTriageResultState.set({ scope: null, largeView: false, groups: [], clickbait: {} })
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
    clickbait: {},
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

test("hideClickbait hides only badged entries, and a local dismissal clears the badge", () => {
  start()
  feedTriageResultState.set({
    scope: "s1",
    largeView: true,
    groups: [],
    clickbait: { 2: { score: 0.9, isClickbait: true, signals: ["curiosity_lexicon"] } },
  })
  feedTriageViewState.set({ scope: "s1", ids: new Set() })

  // Default: badges are shown, nothing is hidden.
  assert.deepEqual(projectedIds(), [1, 2, 3])
  assert.equal(feedTriageProjectionState.get().clickbaitById[2].isClickbait, true)

  updateSettings({ hideClickbait: true })
  assert.deepEqual(projectedIds(), [1, 3])
  assert.equal(feedTriageProjectionState.get().hiddenClickbait, true)

  dismissClickbaitEntry(2, 7)
  const afterDismiss = feedTriageProjectionState.get()
  assert.equal(afterDismiss.clickbaitById[2].isClickbait, false, "the badge clears at once")
  // Hiding follows the open-time snapshot only: the in-place dismissal does not un-hide the
  // entry on the page already on screen (it follows on the next list load).
  assert.deepEqual(projectedIds(), [1, 3])
  updateSettings({ hideClickbait: false })
  assert.deepEqual(projectedIds(), [1, 2, 3])
})

test("a small view or the kill switch passes every entry through untouched", () => {
  start()
  feedTriageResultState.set({
    scope: "s1",
    largeView: false,
    groups: [{ representativeId: 1, memberIds: [1, 2], repeatedCount: 1 }],
    clickbait: { 2: { score: 0.9, isClickbait: true, signals: [] } },
  })
  feedTriageViewState.set({ scope: "s1", ids: new Set() })
  assert.deepEqual(projectedIds(), [1, 2, 3])

  updateSettings({ feedTriage: false })
  feedTriageResultState.set({
    scope: "s1",
    largeView: true,
    groups: [{ representativeId: 1, memberIds: [1, 2], repeatedCount: 1 }],
    clickbait: {},
  })
  assert.deepEqual(projectedIds(), [1, 2, 3])
})

// --- runtime: L1+L3 first, L2/review only upgrade (never gate) -------------------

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

// A large view (>= 40 entries) with one L1 repeat pair and one uncertain-band clickbait entry.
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
  {
    id: 3,
    feed_id: 7,
    title: "Entenda o que mudou na lei trabalhista",
    status: "unread",
    url: "https://portal.example.invalid/news/3",
    content: "<p>texto</p>",
  },
]

test("a hung near-duplicates request never keeps the L1+L3 marks from appearing", async () => {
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
    assert.ok(
      Number(result.clickbait[3]?.score) >= 0.35 && Number(result.clickbait[3]?.score) < 0.7,
      "the L3 uncertain-band mark is published too",
    )
  } finally {
    dispose()
  }
})

test("the worker uses the marks snapshot taken when the list was opened, never live marks", async () => {
  start()
  setEntries(bigEntries())
  let resolvePairs = null
  const dispose = startFeedTriageRuntime({
    getPairs: () =>
      new Promise((resolve) => {
        resolvePairs = resolve
      }),
    nearDuplicatesEnabled: () => true,
  })
  try {
    const first = await waitFor(() => feedTriageResultState.get().largeView === true)
    assert.equal(first, true)
    const initial = feedTriageResultState.get()
    assert.equal(initial.clickbait[3]?.ownerMark, undefined)

    // A mark made after the list was opened...
    setOwnerMark(3, "clickbait", 7)
    // ...does not change the scope, so no re-run yet; then the late L2 response upgrades the
    // result within the same scope.
    resolvePairs({ pairs: [], nearDupMinCosine: 0.92 })
    const republished = await waitFor(() => feedTriageResultState.get() !== initial)
    assert.equal(republished, true, "the L2 upgrade re-published the result")
    // The re-run used the snapshot (no marks yet), not the live mark: nothing is baked.
    assert.equal(feedTriageResultState.get().clickbait[3]?.ownerMark, undefined)
    assert.equal(feedTriageResultState.get().clickbait[3]?.isClickbait, false)
    // The live mark still badges the entry immediately...
    updateSettings({ hideClickbait: true })
    const projection = feedTriageProjectionState.get()
    assert.equal(projection.clickbaitById[3].isClickbait, true, "badge via the live mark overlay")
    // Nothing is hidden in place (entry 2 is absent only because the L1 pair collapses under 1).
    assert.deepEqual(
      projectedIds(),
      bigEntries()
        .map(({ id }) => id)
        .filter((id) => id !== 2),
    )
  } finally {
    dispose()
    clearOwnerMark(3)
    updateSettings({ hideClickbait: false })
  }
})

test("a late LLM verdict is merged against the open-time marks snapshot, not live marks", async () => {
  start()
  setEntries(bigEntries())
  let resolveReview = null
  const dispose = startFeedTriageRuntime({
    getPairs: async () => ({ pairs: [], nearDupMinCosine: 0.92 }),
    nearDuplicatesEnabled: () => true,
    getReview: () =>
      new Promise((resolve) => {
        resolveReview = resolve
      }),
    triageReviewEnabled: () => true,
  })
  try {
    await waitFor(() => feedTriageResultState.get().largeView === true)
    // Mark entry 3 AFTER the list was opened, then the late review answers "confirm" for it.
    setOwnerMark(3, "clickbait", 7)
    resolveReview({
      available: true,
      verdicts: [{ id: 3, kind: "clickbait", verdict: "confirm", signals: [] }],
    })
    await waitFor(() => triageReviewState.get().available === true)
    const merged = feedTriageResultState.get()
    assert.equal(
      merged.clickbait[3].ownerMark,
      undefined,
      "the snapshot had no mark: nothing baked",
    )
    assert.equal(
      merged.clickbait[3].llmVerdict,
      undefined,
      "a confirm never applies to an entry marked after opening",
    )
    // The live mark still badges the entry immediately.
    assert.equal(feedTriageProjectionState.get().clickbaitById[3].isClickbait, true)
  } finally {
    dispose()
    clearOwnerMark(3)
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
    getPairs: async () => ({ pairs: [], nearDupMinCosine: 0.92 }),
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
    // Another refresh for the same view (a local dismissal re-runs the runtime) must not re-ask.
    dismissClickbaitEntry(1, 7)
    await new Promise((resolve) => setTimeout(resolve, 400))
    assert.equal(reviewCalls, 1, "no retry storm: at most one review call per view per session")
    // The marks stay exactly as L1+L3 left them.
    assert.ok(feedTriageResultState.get().groups.length > 0)
    assert.equal(feedTriageResultState.get().clickbait[3]?.isClickbait, false)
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
      return { pairs: [] }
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
    updateSettings({ hideClickbait: true })
    await new Promise((resolve) => setTimeout(resolve, 0))
    assert.deepEqual([pairs, reviews], [1, 1])
    setEntries([{ ...list[0], title: "Updated headline" }, ...list.slice(1)])
    await waitFor(() => reviews === 2)
    assert.deepEqual([pairs, reviews], [2, 2])
  } finally {
    dispose()
  }
})

test("reader and relative read targets skip repeats and hidden clickbait", async () => {
  start()
  const { setActiveContent } = await load("store/contentState.js")
  const { visibleEntriesState, prevContentState, nextContentState } = await load(
    "store/feedTriageState.js",
  )
  const { getRelativeUnreadTargetIds } = await load("utils/relative-read-targets.js")
  const last = { id: 4, title: "Last", status: "unread" }
  setEntries([...entries, last])
  updateSettings({ hideClickbait: true })
  feedTriageResultState.set({
    scope: "visible",
    largeView: true,
    groups: [{ representativeId: 1, memberIds: [1, 2], repeatedCount: 1 }],
    clickbait: { 3: { isClickbait: true } },
  })
  setActiveContent(entries[0])
  assert.equal(nextContentState.get()?.id, 4)
  setActiveContent(last)
  assert.equal(prevContentState.get()?.id, 1)
  assert.deepEqual(getRelativeUnreadTargetIds(visibleEntriesState.get(), 4, "above"), [1])
  assert.deepEqual(getRelativeUnreadTargetIds(visibleEntriesState.get(), 1, "below"), [4])
})

test("local feedback raises the threshold for cached scores without clearing LLM confirmations", () => {
  start()
  setEntries([1010, 1011].map((id) => ({ id, feed_id: 808, title: String(id) })))
  updateSettings({ hideClickbait: true })
  const badge = { score: 0.6, threshold: 0.57, isClickbait: true, signals: [] }
  feedTriageResultState.set({
    scope: "cached",
    largeView: true,
    groups: [],
    clickbait: { 1010: badge, 1011: { ...badge, signals: ["llm"] } },
  })
  assert.deepEqual(projectedIds(), [])
  for (const id of [1012, 1013, 1014]) {
    dismissClickbaitEntry(id, 808)
  }
  // Hiding is not recomputed for the open page (open-time snapshot), but the badges re-derive
  // against the moved per-feed threshold.
  assert.deepEqual(projectedIds(), [])
  const after = feedTriageProjectionState.get()
  assert.equal(after.clickbaitById[1010].isClickbait, false, "threshold moved: badge cleared")
  assert.equal(after.clickbaitById[1011].isClickbait, true, "LLM confirmation keeps its badge")
})

// --- owner marks (clickbait / not clickbait) ----------------------------------

test("an in-place owner 'clickbait' mark badges but never hides the story currently shown", () => {
  start()
  setEntries([{ id: 2001, feed_id: 55, title: "Plain story, not badged by the model" }])
  feedTriageResultState.set({ scope: "own1", largeView: true, groups: [], clickbait: {} })
  feedTriageViewState.set({ scope: "own1", ids: new Set() })
  assert.equal(feedTriageProjectionState.get().clickbaitById[2001], undefined)

  setOwnerMark(2001, "clickbait", 55)
  let projection = feedTriageProjectionState.get()
  assert.equal(projection.clickbaitById[2001].isClickbait, true)
  assert.deepEqual(projection.clickbaitById[2001].signals, ["owner"])
  assert.deepEqual(projectedIds(), [2001], "marking clickbait never hides the story by itself")

  updateSettings({ hideClickbait: true })
  assert.deepEqual(
    projectedIds(),
    [2001],
    "an in-place mark never hides in place, even with hideClickbait on",
  )
  updateSettings({ hideClickbait: false })
  projection = feedTriageProjectionState.get()
  assert.deepEqual(projectedIds(), [2001])
  clearOwnerMark(2001)
  assert.equal(feedTriageProjectionState.get().clickbaitById[2001], undefined)
})

test("a mark baked into the worker result follows hideClickbait on that list load", () => {
  start()
  setEntries([{ id: 2004, feed_id: 58, title: "Already marked when the list loaded" }])
  feedTriageResultState.set({
    scope: "own4",
    largeView: true,
    groups: [],
    clickbait: {
      2004: {
        score: 0.9,
        isClickbait: true,
        signals: ["owner"],
        threshold: 0.57,
        ownerMark: "clickbait",
      },
    },
  })
  feedTriageViewState.set({ scope: "own4", ids: new Set() })
  setOwnerMark(2004, "clickbait", 58) // the same mark the worker already baked in
  updateSettings({ hideClickbait: true })
  assert.deepEqual(projectedIds(), [], "a baked owner mark is hidden with hideClickbait")
  assert.equal(feedTriageProjectionState.get().clickbaitById[2004].isClickbait, true)
  updateSettings({ hideClickbait: false })
  assert.deepEqual(projectedIds(), [2004])
  clearOwnerMark(2004)
})

test("switching a baked 'not clickbait' to a live 'clickbait' mark badges but never hides in place", () => {
  start()
  setEntries([{ id: 2006, feed_id: 60, title: "Was cleared when the list was opened" }])
  // The snapshot at list-open time had "not-clickbait" for this entry: the worker baked it.
  feedTriageResultState.set({
    scope: "own6",
    largeView: true,
    groups: [],
    clickbait: {
      2006: {
        score: 0.9,
        isClickbait: false,
        signals: ["owner"],
        threshold: 0.57,
        ownerMark: "not-clickbait",
      },
    },
  })
  feedTriageViewState.set({ scope: "own6", ids: new Set() })
  setOwnerMark(2006, "not-clickbait", 60) // the snapshot mark
  updateSettings({ hideClickbait: true })
  assert.deepEqual(projectedIds(), [2006], "the snapshot mark never hid it")

  // The owner now switches the mark to clickbait while the list is open.
  setOwnerMark(2006, "clickbait", 60)
  const projection = feedTriageProjectionState.get()
  assert.equal(projection.clickbaitById[2006].isClickbait, true, "the live mark badges it")
  assert.deepEqual(projectedIds(), [2006], "but hiding still follows the open-time snapshot only")
  clearOwnerMark(2006)
  updateSettings({ hideClickbait: false })
})

test("owner marks never hide when triage is off or the view is small", () => {
  start()
  updateSettings({ feedTriage: false, hideClickbait: true })
  setEntries([{ id: 2005, feed_id: 59, title: "Triage off" }])
  feedTriageResultState.set({ scope: null, largeView: false, groups: [], clickbait: {} })
  setOwnerMark(2005, "clickbait", 59)
  let projection = feedTriageProjectionState.get()
  assert.equal(projection.clickbaitById[2005].isClickbait, true)
  assert.deepEqual(projectedIds(), [2005], "never hidden when triage is off")

  updateSettings({ feedTriage: true })
  feedTriageResultState.set({ scope: "own5", largeView: false, groups: [], clickbait: {} })
  feedTriageViewState.set({ scope: "own5", ids: new Set() })
  assert.deepEqual(projectedIds(), [2005], "never hidden on a small view either")
  clearOwnerMark(2005)
})

test("LLM verdicts outrank the model threshold under reprojection; the owner mark outranks both", () => {
  start()
  setEntries([1020, 1021, 1022].map((id) => ({ id, feed_id: 909, title: String(id) })))
  const base = { score: 0.6, threshold: 0.57, isClickbait: true, signals: [] }
  feedTriageResultState.set({
    scope: "llm1",
    largeView: true,
    groups: [],
    clickbait: {
      1020: { ...base, llmVerdict: "clear" },
      1021: { ...base, llmVerdict: "confirm", signals: ["llm"] },
      1022: base,
    },
  })
  feedTriageViewState.set({ scope: "llm1", ids: new Set() })
  // score 0.60 >= threshold 0.57 would badge 1022; the stored verdicts decide 1020/1021.
  let projection = feedTriageProjectionState.get()
  assert.equal(projection.clickbaitById[1020].isClickbait, false, "LLM clear wins over the score")
  assert.equal(projection.clickbaitById[1021].isClickbait, true, "LLM confirm wins over the score")
  assert.equal(projection.clickbaitById[1022].isClickbait, true)

  // Reprojection against a moved per-feed threshold (0.60 -> raised): the cleared entry must
  // not get the badge back, a confirmed one keeps it, and an unreviewed one follows the score.
  for (const id of [1030, 1031, 1032]) {
    setOwnerMark(id, "not-clickbait", 909)
  }
  projection = feedTriageProjectionState.get()
  assert.ok(projection.clickbaitById[1022].threshold > 0.6, "threshold moved up")
  assert.equal(projection.clickbaitById[1020].isClickbait, false, "clear survives reprojection")
  assert.equal(projection.clickbaitById[1021].isClickbait, true, "confirm survives reprojection")
  assert.equal(projection.clickbaitById[1022].isClickbait, false, "no verdict follows the score")

  // The owner mark wins over the LLM verdict in both directions.
  setOwnerMark(1020, "clickbait", 909)
  assert.equal(feedTriageProjectionState.get().clickbaitById[1020].isClickbait, true)
  setOwnerMark(1021, "not-clickbait", 909)
  assert.equal(feedTriageProjectionState.get().clickbaitById[1021].isClickbait, false)
  for (const id of [1020, 1021, 1022, 1030, 1031, 1032]) {
    clearOwnerMark(id)
  }
})

test("an owner 'not clickbait' mark clears a model badge and wins over an owner 'clickbait' mark", () => {
  start()
  setEntries([{ id: 2002, feed_id: 56, title: "Badged by the model" }])
  feedTriageResultState.set({
    scope: "own2",
    largeView: true,
    groups: [],
    clickbait: {
      2002: { score: 0.9, isClickbait: true, signals: ["curiosity_lexicon"], threshold: 0.57 },
    },
  })
  feedTriageViewState.set({ scope: "own2", ids: new Set() })
  assert.equal(feedTriageProjectionState.get().clickbaitById[2002].isClickbait, true)

  setOwnerMark(2002, "not-clickbait", 56)
  let projection = feedTriageProjectionState.get()
  assert.equal(projection.clickbaitById[2002].isClickbait, false)
  assert.equal(projection.clickbaitById[2002].ownerMark, "not-clickbait")

  // Changing the mark to clickbait badges it again (the owner mark always wins).
  setOwnerMark(2002, "clickbait", 56)
  projection = feedTriageProjectionState.get()
  assert.equal(projection.clickbaitById[2002].isClickbait, true)
  clearOwnerMark(2002)
  assert.equal(
    feedTriageProjectionState.get().clickbaitById[2002].isClickbait,
    true,
    "back to the model verdict",
  )
})

test("owner marks overlay even a small view where triage did not run", () => {
  start()
  setEntries([{ id: 2003, feed_id: 57, title: "Small view story" }])
  feedTriageResultState.set({ scope: "own3", largeView: false, groups: [], clickbait: {} })
  feedTriageViewState.set({ scope: "own3", ids: new Set() })
  setOwnerMark(2003, "clickbait", 57)
  const projection = feedTriageProjectionState.get()
  assert.equal(projection.clickbaitById[2003].isClickbait, true)
  assert.deepEqual(projectedIds(), [2003])
  clearOwnerMark(2003)
  assert.equal(feedTriageProjectionState.get().clickbaitById[2003], undefined)
})
