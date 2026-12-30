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
  commitHomeSnapshot,
  contentState,
  dynamicCountState,
  notNewsProjectionState,
  resetContent,
  standsOutState,
} = await load("store/contentState.js")
const { visibleEntriesState } = await load("store/feedTriageState.js")
const { asideItemsState, isAsideOpenState, setAsideOpen } = await load("store/notNewsState.js")
const { restoreOwnerMarks, setStoriesKind } = await load("store/ownerMarksState.js")
const { updateSettings } = await load("store/settingsState.js")
const { DEFAULT_NOT_NEWS_MODES } = await load("utils/not-news/verdict.js")

const story = (id, title, status = "unread") => ({
  id,
  title,
  status,
  url: `https://site.example/a/${id}`,
  feed: { id: 1 },
})
const NEWS = story(1, "Senate committee approves new limits on bank fees")
const OFFER = story(2, "Wireless earbuds are 45% off today only")
const DRAW = story(3, "Mega-Sena draw 2,955: see the winning numbers")
const LAST = story(4, "Police arrest three over lottery ticket fraud")

// Each start is a list loaded anew.
let loadedAt = 1000

const start = ({ entries = [NEWS, OFFER, DRAW, LAST], modes = {}, ...content } = {}) => {
  loadedAt += 1000
  resetContent()
  restoreOwnerMarks({})
  updateSettings({
    notNewsModes: { ...DEFAULT_NOT_NEWS_MODES, ...modes },
    removeDuplicates: "none",
    showStatus: "all",
  })
  contentState.set({
    ...contentState.get(),
    articleListUpdatedAt: loadedAt,
    infoFrom: "feed",
    // A list of its own each time, so the row starts closed (as a list loaded again used to).
    infoId: loadedAt,
    isArticleListReady: true,
    entries,
    total: entries.length,
    ...content,
  })
}
const shown = () => visibleEntriesState.get().map(({ id }) => id)
const aside = () => asideItemsState.get().map(({ entry }) => entry.id)

test("what is not news waits in a closed row; open, it follows the list", () => {
  start()
  assert.deepEqual(shown(), [1, 4])
  assert.deepEqual(aside(), [2, 3])
  assert.equal(isAsideOpenState.get(), false)
  setAsideOpen(true)
  assert.deepEqual(shown(), [1, 4, 2, 3])
  // This list loaded again, as after an Undo of a bulk mark: the row stays open.
  contentState.setKey("articleListUpdatedAt", loadedAt + 1)
  assert.equal(isAsideOpenState.get(), true)
  // Another list starts closed.
  contentState.setKey("infoId", 2)
  assert.equal(isAsideOpenState.get(), false)
})

test("gathered stories still count; hidden ones do not", () => {
  start()
  assert.equal(dynamicCountState.get(), 4)
  start({ modes: { lottery: "hide" } })
  assert.equal(dynamicCountState.get(), 3)
  assert.deepEqual(aside(), [2])
})

test("saved, read and searched stories keep every story in its place", () => {
  for (const content of [
    { infoFrom: "starred" },
    { infoFrom: "history" },
    { filterString: "earbuds" },
  ]) {
    start({ ...content, modes: { deal: "hide" } })
    assert.deepEqual(shown(), [1, 2, 3, 4], JSON.stringify(content))
  }
  start()
  updateSettings({ showStatus: "starred" })
  assert.deepEqual(shown(), [1, 2, 3, 4])
})

test("Home and Catch up gather it too, whatever the lists show, and Catch up ends where its session does", () => {
  for (const infoFrom of ["home", "morning"]) {
    start({ infoFrom })
    updateSettings({ showStatus: "starred" })
    assert.deepEqual(shown(), [1, 4], infoFrom)
    assert.deepEqual(aside(), [2, 3], infoFrom)
  }
  start({ infoFrom: "home", loadMoreVisible: true })
  assert.deepEqual(aside(), [])
  start({ infoFrom: "morning", loadMoreVisible: true })
  assert.deepEqual(aside(), [2, 3])
})

const loadHome = (entries) =>
  commitHomeSnapshot({
    entries,
    homePaginationBoundary: null,
    loadMoreVisible: false,
    total: entries.length,
  })

test("only news stands out, and what the reader marks waits for Home to load again", () => {
  const prominent = () =>
    [NEWS, OFFER, DRAW, LAST].filter((entry) => standsOutState.get()(entry)).map(({ id }) => id)
  start({ infoFrom: "home", modes: { deal: "label" } })
  assert.deepEqual(shown(), [1, 2, 4], "a labelled offer stays among the stories")
  assert.deepEqual(prominent(), [1, 4])

  setStoriesKind([NEWS], "sponsored", { loadedAt })
  setStoriesKind([OFFER], null, { loadedAt })
  assert.deepEqual(shown(), [1, 2, 4])
  assert.deepEqual(prominent(), [1, 4])

  const later = Date.now() + 60_000
  const { now } = Date
  Date.now = () => later
  try {
    loadHome([NEWS, OFFER, DRAW, LAST])
  } finally {
    Date.now = now
  }
  assert.deepEqual(shown(), [2, 4])
  assert.deepEqual(prominent(), [2, 4])
})

test("a story the reader had taken for an offer, and now for news, stands out from the next load on", () => {
  start({ infoFrom: "home", modes: { deal: "label" } })
  const before = Date.now()
  setStoriesKind([NEWS], "deal", { loadedAt })
  contentState.setKey("articleListUpdatedAt", before + 1000)
  assert.equal(standsOutState.get()(NEWS), false)

  const { now } = Date
  Date.now = () => before + 2000
  try {
    setStoriesKind([NEWS], null, { loadedAt: before + 1000 })
  } finally {
    Date.now = now
  }
  assert.equal(standsOutState.get()(NEWS), false)
  contentState.setKey("articleListUpdatedAt", before + 3000)
  assert.equal(standsOutState.get()(NEWS), true)
})

test("the row waits for the last page, unless there is no news to push it down", () => {
  start({ loadMoreVisible: true })
  assert.deepEqual(shown(), [1, 4])
  assert.deepEqual(aside(), [])
  contentState.setKey("loadMoreError", true)
  assert.deepEqual(aside(), [2, 3])

  start({ entries: [OFFER, DRAW], loadMoreVisible: true })
  assert.deepEqual(shown(), [2, 3], "a list of offers only opens by itself")
  setAsideOpen(true)
  contentState.setKey("entries", [OFFER, DRAW, LAST])
  assert.deepEqual(shown(), [4, 2, 3], "and stays open when news arrives")
})

test("a list where everything is hidden says so in the closed row", () => {
  start({ entries: [OFFER, DRAW], modes: { deal: "hide", lottery: "hide" } })
  assert.deepEqual(shown(), [])
  assert.deepEqual(aside(), [2, 3])
  assert.equal(isAsideOpenState.get(), false)
})

test("This is news brings a story back at once; a new kind waits for the next load", () => {
  start()
  setStoriesKind([OFFER], null)
  assert.deepEqual(shown(), [1, 2, 4])
  setStoriesKind([NEWS], "sponsored")
  assert.deepEqual(shown(), [1, 2, 4])
  contentState.setKey("articleListUpdatedAt", Date.now() + 1)
  assert.deepEqual(shown(), [2, 4])
  assert.deepEqual(aside(), [1, 3])
})

test("no change of type moves a story of the list on screen", () => {
  start({ modes: { guide: "label" } })
  // In the row by an earlier word of the reader, now a type that stays in the list.
  restoreOwnerMarks({ 1: { mark: "clickbait", kind: "deal", at: 10 } })
  assert.deepEqual(aside(), [1, 2, 3])
  setStoriesKind([NEWS], "guide", { loadedAt })
  setStoriesKind([OFFER], "guide", { loadedAt })
  assert.deepEqual(aside(), [1, 2, 3])
  setStoriesKind([OFFER], "deal", { loadedAt })
  assert.deepEqual(aside(), [1, 2, 3])
  // Back in the list as news, then taken for an offer after all.
  setStoriesKind([OFFER], null, { loadedAt })
  setStoriesKind([OFFER], "deal", { loadedAt })
  assert.deepEqual(shown(), [2, 4])
  contentState.setKey("articleListUpdatedAt", Date.now() + 1)
  assert.deepEqual(shown(), [1, 4])
  assert.deepEqual(aside(), [2, 3])
})

test("changes elsewhere in the page give the list the same rows", () => {
  start()
  const before = notNewsProjectionState.get().visible
  contentState.setKey("isArticleLoading", true)
  assert.equal(notNewsProjectionState.get().visible, before)
})
