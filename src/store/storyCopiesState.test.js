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

Object.defineProperty(globalThis, "localStorage", {
  configurable: true,
  value: {
    getItem: () => null,
    removeItem: () => {},
    setItem: () => {},
  },
})

const load = (file) => import(pathToFileURL(path.join(sourceRoot, file)).href)
const {
  contentState,
  displayedEntriesState,
  duplicateProjectionState,
  invalidateArticleList,
  resetContent,
  setActiveContent,
  setArticleListSource,
  setEntries,
} = await load("store/contentState.js")
const { resetData } = await load("store/dataState.js")
const { updateSettings } = await load("store/settingsState.js")

const { feedTriageResultState } = await load("store/feedTriageState.js")
const {
  cardIdOf,
  createCardOpenState,
  differentHeadline,
  groupStoryCopies,
  openCardIdState,
  storyCopiesLabel,
  storyCopiesState,
} = await load("store/storyCopiesState.js")

const copy = (id, feed_id, title = "City park opens") => ({
  id,
  feed_id,
  title,
  published_at: new Date(1000 * id).toISOString(),
})
const ids = (items) => items.map(({ id }) => id)
const t = (key, args) => [key, args]
const start = (entries, groups = [], removeDuplicates = "title") => {
  resetContent()
  resetData()
  updateSettings({ removeDuplicates, feedTriage: true, hideClickbait: false })
  setArticleListSource({ from: "all" })
  setEntries(entries)
  feedTriageResultState.set({ scope: "test", largeView: true, groups, clickbait: {} })
  return storyCopiesState.get()
}

test("duplicates survive pagination and refresh without changing canonical entries", () => {
  const entries = [copy(1, 1), copy(2, 2), copy(3, 3, "A different story")]
  const before = structuredClone(entries)
  assert.deepEqual(ids(start(entries).get(1)), [2])
  invalidateArticleList()
  setEntries([...entries, copy(4, 2)])
  assert.deepEqual(ids(displayedEntriesState.get()), [1, 3])
  assert.deepEqual(ids(storyCopiesState.get().get(1)), [2, 4])
  assert.deepEqual(entries, before)
  assert.deepEqual(ids(contentState.get().entries), [1, 2, 3, 4])
  updateSettings({ removeDuplicates: "none" })
  assert.deepEqual(ids(displayedEntriesState.get()), [1, 2, 3, 4])
  assert.equal(storyCopiesState.get().size, 0)
})
test("starred and history stay exempt, new sources do not inherit copies", () => {
  start([copy(1, 1), copy(2, 1)])
  for (const from of ["starred", "history"]) {
    setArticleListSource({ from })
    assert.deepEqual(ids(duplicateProjectionState.get().entries), [1, 2])
    assert.equal(storyCopiesState.get().size, 0)
  }
  setArticleListSource({ from: "feed", id: 8 })
  setEntries([copy(4, 8)])
  assert.equal(storyCopiesState.get().size, 0)
})
test("triage alone keeps every same-source version, without the representative", () => {
  const items = [copy(1, 1), copy(2, 1), copy(3, 1)]
  const map = start(items, [{ representativeId: 2, memberIds: [1, 2, 3] }], "none")
  assert.deepEqual([...map.keys()], [2])
  assert.deepEqual(ids(map.get(2)), [1, 3])
  const { sources, versions } = groupStoryCopies(items[1], map.get(2))
  assert.deepEqual(sources, [])
  assert.deepEqual(ids(versions), [3, 1])
})
test("mixed projections carry the duplicates of every member exactly once", () => {
  const entries = [
    copy(1, 1),
    copy(2, 2),
    copy(3, 3, "Another"),
    copy(4, 1, "Another"),
    copy(5, 4, "Unique"),
  ]
  const map = start(entries, [{ representativeId: 1, memberIds: [1, 3, 3] }])
  assert.deepEqual([...map.keys()], [1])
  assert.deepEqual(
    ids(map.get(1)).toSorted((a, b) => a - b),
    [2, 3, 4],
  )
  const { sources, versions } = groupStoryCopies(entries[0], map.get(1))
  assert.deepEqual(
    sources.map((copies) => ids(copies)),
    [[3], [2]],
  )
  assert.deepEqual(ids(versions), [4])
})
test("two copies in B mean one source and two links, newest first, without embedded feeds", () => {
  const story = copy(1, 1)
  const { sources, versions } = groupStoryCopies(story, [
    copy(2, 2),
    copy(3, 3),
    copy(4, "2"),
    copy(5, 1),
  ])
  assert.deepEqual(
    sources.map((copies) => ids(copies)),
    [[4, 2], [3]],
  )
  assert.deepEqual(ids(versions), [5])
  assert.deepEqual(
    groupStoryCopies(story, [copy(2, 2), copy(4, 2)]).sources.map((copies) => ids(copies)),
    [[4, 2]],
  )
})
test("missing feeds and unique stories lose no entries", () => {
  assert.equal(start([copy(1), copy(2, 2, "Another")]).size, 0)
  const map = start([copy(1), copy(2), copy(3, 2)])
  assert.deepEqual(ids(map.get(1)), [2, 3])
  assert.deepEqual(ids(groupStoryCopies(copy(1), map.get(1)).versions), [2])
})
test("label uses one short name through 18 characters, otherwise the unique count", () => {
  assert.deepEqual(storyCopiesLabel(t, 1, "12345678901234567🌱"), [
    "article_card.also_in",
    { name: "12345678901234567🌱" },
  ])
  for (const [count, name] of [
    [1, "1234567890123456789"],
    [1, ""],
    [2, "Park"],
    [12, "Park"],
  ]) {
    assert.deepEqual(storyCopiesLabel(t, count, name), [
      "article_card.also_in_sources",
      { smart_count: count },
    ])
  }
})
test("headline ignores punctuation, case and surrounding whitespace, preserving accents and numbers", () => {
  assert.equal(differentHeadline("  Parque: abre! ", "PARQUE abre."), false)
  assert.equal(differentHeadline("Parque", "Párque"), true)
  assert.equal(differentHeadline("Park 1", "Park 2"), true)
})
test("an open copy stands at the card that lists it; a card and an unknown story at themselves", () => {
  start([copy(1, 1), copy(2, 2), copy(3, 3, "Another")])
  for (const [id, card] of [
    [1, 1],
    [2, 1],
    [3, 3],
    [9, 9],
    [null, null],
  ]) {
    assert.equal(cardIdOf(id), card)
  }
  assert.equal(openCardIdState.get(), null)
  setActiveContent(copy(2, 2))
  assert.equal(openCardIdState.get(), 1)
  assert.equal(createCardOpenState(1).get(), true)
  assert.equal(createCardOpenState(3).get(), false)
})
test("Home keeps its own order and coverage", () => {
  start([copy(1, 1), copy(2, 2)])
  setArticleListSource({ from: "home" })
  setEntries([copy(1, 1), copy(2, 2)])
  assert.equal(storyCopiesState.get().size, 0)
  assert.equal(cardIdOf(2), 2)
})
