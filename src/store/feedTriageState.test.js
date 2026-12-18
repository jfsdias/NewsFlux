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
  toggleRepeatedGroup,
} = await load("store/feedTriageState.js")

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
  assert.equal(afterDismiss.clickbaitById[2].isClickbait, false)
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
