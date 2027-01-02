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

// Headings are read from the fetched HTML; node has no DOMParser, so a heading-free document.
globalThis.DOMParser ??= class {
  parseFromString() {
    return { querySelectorAll: () => [] }
  }
}

const {
  applyFetchedContent,
  clearArticleListSnapshot,
  commitArticleListSnapshot,
  contentState,
  dynamicCountState,
  listStatusState,
  resetContent,
  setActiveContent,
  setEntries,
  setFilterString,
  setSearchStatus,
} = await import(pathToFileURL(path.join(sourceRoot, "store/contentState.js")).href)
const {
  adjustUnreadInfo,
  commitCatalogData,
  commitCountsData,
  resetData,
  setHistoryCount,
  setUnreadInfo,
} = await import(pathToFileURL(path.join(sourceRoot, "store/dataState.js")).href)
const { settingsState } = await import(
  pathToFileURL(path.join(sourceRoot, "store/settingsState.js")).href
)
const { displayedContentVersion, mustSaveBeforeAi, patchEntries, storedContentVersion } =
  await import(pathToFileURL(path.join(sourceRoot, "utils/fetched-content.js")).href)

test("a search starts with a status of its own at 'all' and forgets it when it ends", () => {
  const saved = settingsState.get().showStatus
  try {
    resetContent()
    settingsState.set({ ...settingsState.get(), showStatus: "unread" })
    assert.equal(listStatusState.get(), "unread")

    setFilterString("linux")
    assert.equal(contentState.get().searchStatus, "all")
    assert.equal(listStatusState.get(), "all", "the saved setting is untouched by the search")

    setSearchStatus("unread")
    assert.equal(listStatusState.get(), "unread")

    // Another query of the same search keeps the status.
    setFilterString("kernel")
    assert.equal(contentState.get().searchStatus, "unread")
    assert.equal(listStatusState.get(), "unread")

    // Clearing the search forgets it: the list returns to the saved filter.
    setFilterString("")
    assert.equal(contentState.get().searchStatus, null)
    assert.equal(listStatusState.get(), "unread")
    assert.equal(settingsState.get().showStatus, "unread")
  } finally {
    settingsState.set({ ...settingsState.get(), showStatus: saved })
    resetContent()
  }
})

test("article snapshot entries and pagination metadata commit in one observable store update", () => {
  resetContent()
  const updates = []
  const unsubscribe = contentState.listen((state) => updates.push(state))
  const temporalPaginationState = {
    canonicalEntryIds: [1],
    requestKey: "all",
    sessionRevision: 4,
    snapshotRevision: 1,
  }

  try {
    commitArticleListSnapshot({
      entries: [{ id: 1, hash: "entry-1", title: "Article one", status: "unread" }],
      loadMoreVisible: true,
      snapshotIdentity: "session-4:all",
      temporalPaginationState,
      total: 12,
    })

    assert.equal(updates.length, 1)
    assert.deepEqual(
      updates[0].entries.map(({ id }) => id),
      [1],
    )
    assert.equal(updates[0].total, 12)
    assert.equal(updates[0].loadMoreVisible, true)
    assert.equal(updates[0].temporalPaginationState, temporalPaginationState)
    assert.equal(updates[0].articleListSnapshotIdentity, "session-4:all")
    assert.equal(updates[0].articleListSnapshotRevision, 1)
  } finally {
    unsubscribe()
    resetContent()
  }
})

test("clearing an invalid or cross-scope snapshot resets its entries and cursor together", () => {
  resetContent()
  contentState.set({
    ...contentState.get(),
    articleListSnapshotIdentity: "old-query",
    entries: [{ id: 5 }],
    loadMoreVisible: true,
    temporalPaginationState: { requestKey: "old-query" },
    total: 9,
  })

  const updates = []
  const unsubscribe = contentState.listen((state) => updates.push(state))
  try {
    clearArticleListSnapshot()
    assert.equal(updates.length, 1)
    assert.deepEqual(updates[0].entries, [])
    assert.equal(updates[0].total, 0)
    assert.equal(updates[0].loadMoreVisible, false)
    assert.equal(updates[0].temporalPaginationState, null)
    assert.equal(updates[0].articleListSnapshotIdentity, null)
  } finally {
    unsubscribe()
    resetContent()
  }
})

const teaser = { id: 7, hash: "h7", content: "<p>Teaser.</p>", reading_time: 1 }
const fetched = { content: "<p>The full article.</p>", reading_time: 4 }

test("fetched content Miniflux saved replaces the open article and its list copy together", () => {
  resetContent()
  contentState.set({ ...contentState.get(), activeContent: teaser, entries: [teaser] })
  const updates = []
  const unsubscribe = contentState.listen((state) => updates.push(state))
  try {
    assert.equal(applyFetchedContent(7, fetched, { saved: true }), true)
    assert.equal(updates.length, 1)
    const [state] = updates
    assert.equal(state.activeContent.content, fetched.content)
    assert.equal(state.activeContent.reading_time, 4)
    assert.deepEqual(state.activeContent.headings, [])
    assert.equal(state.isOriginalContentFetched, true)
    assert.equal(state.isFetchedContentSaved, true)
    assert.equal(state.entries[0].content, fetched.content)
  } finally {
    unsubscribe()
    resetContent()
  }
})

test("fetched content that is not saved stays in the open article only", () => {
  resetContent()
  contentState.set({ ...contentState.get(), activeContent: teaser, entries: [teaser] })
  try {
    assert.equal(applyFetchedContent(7, fetched, { saved: false }), true)
    const state = contentState.get()
    assert.equal(state.activeContent.content, fetched.content)
    assert.equal(state.isOriginalContentFetched, true)
    assert.equal(state.isFetchedContentSaved, false)
    assert.equal(state.entries[0], teaser)
  } finally {
    resetContent()
  }
})

test("fetched content for an article that is no longer open is dropped", () => {
  resetContent()
  contentState.set({ ...contentState.get(), activeContent: teaser, entries: [teaser] })
  try {
    assert.equal(applyFetchedContent(8, fetched, { saved: true }), false)
    assert.equal(contentState.get().activeContent, teaser)
    assert.equal(contentState.get().isOriginalContentFetched, false)
  } finally {
    resetContent()
  }
})

test("opening another article forgets the fetched and saved state", () => {
  resetContent()
  contentState.set({ ...contentState.get(), activeContent: teaser })
  try {
    applyFetchedContent(7, fetched, { saved: true })
    setActiveContent({ id: 9, hash: "h9", content: "<p>Other.</p>" })
    assert.equal(contentState.get().isOriginalContentFetched, false)
    assert.equal(contentState.get().isFetchedContentSaved, false)
  } finally {
    resetContent()
  }
})

test("starring unsaved fetched content keeps the stored body in the list, so reopening is honest", () => {
  resetContent()
  contentState.set({ ...contentState.get(), activeContent: teaser, entries: [teaser] })
  try {
    applyFetchedContent(7, fetched, { saved: false })
    // What the Reader's star and status actions do with the open article.
    const { activeContent } = contentState.get()
    setActiveContent({ ...activeContent, starred: true })
    setEntries((entries) => patchEntries(entries, new Map([[7, { starred: true }]])))
    assert.equal(
      contentState.get().isOriginalContentFetched,
      true,
      "the open article stays fetched",
    )

    // Navigate away and back: the Reader reopens the list copy.
    setActiveContent({ id: 9, hash: "h9", content: "<p>Other.</p>" })
    setActiveContent(contentState.get().entries.find(({ id }) => id === 7))
    const reopened = contentState.get()
    assert.equal(reopened.activeContent.starred, true)
    // Whenever the body on screen is what Miniflux stores, the AI may read Miniflux directly and
    // its cache key is the stored body's.
    assert.equal(reopened.activeContent.content, teaser.content)
    assert.equal(mustSaveBeforeAi(reopened, 7), false)
    assert.equal(displayedContentVersion(reopened.activeContent), displayedContentVersion(teaser))
  } finally {
    resetContent()
  }
})

test("unsaved fetched content keeps the short version Miniflux holds as what the AI reads", () => {
  resetContent()
  contentState.set({ ...contentState.get(), activeContent: teaser, entries: [teaser] })
  try {
    applyFetchedContent(7, fetched, { saved: false })
    const state = contentState.get()
    assert.equal(state.activeContent.content, fetched.content, "the full text stays on screen")
    assert.equal(storedContentVersion(state, 7), displayedContentVersion(teaser))
    assert.equal(storedContentVersion(state, 8), null, "another article has none")

    // Fetching again keeps the first stored body, not the earlier fetched one.
    applyFetchedContent(7, { ...fetched, content: "<p>Fetched again.</p>" }, { saved: false })
    assert.equal(storedContentVersion(contentState.get(), 7), displayedContentVersion(teaser))
  } finally {
    resetContent()
  }
})

test("saved fetched content has no short version left to read", () => {
  resetContent()
  contentState.set({ ...contentState.get(), activeContent: teaser, entries: [teaser] })
  try {
    applyFetchedContent(7, fetched, { saved: false })
    applyFetchedContent(7, fetched, { saved: true })
    assert.equal(contentState.get().storedContent, null)
    assert.equal(storedContentVersion(contentState.get(), 7), null)
    assert.equal(contentState.get().activeContent.content, fetched.content)
  } finally {
    resetContent()
  }
})

test("a list has no unread count until the feed counts arrive, and then the real one", () => {
  const settings = settingsState.get()
  resetData()
  resetContent()
  const seen = {}
  const read = (scope, showStatus) => {
    settingsState.set({ ...settingsState.get(), showStatus })
    contentState.set({ ...contentState.get(), ...scope, total: 40 })
    return dynamicCountState.get()
  }
  const all = { infoFrom: "all", infoId: null }
  // The address gives the id as text.
  const feed = { infoFrom: "feed", infoId: "7" }
  const catalog = {
    categoriesData: [{ id: 1, title: "News" }],
    feedsData: [{ id: 7, title: "Paper", category: { id: 1, title: "News" } }],
  }

  try {
    commitCatalogData(catalog)
    // A feed's list may answer before the sources: its own total is right without them.
    resetData()
    setUnreadInfo((previous) => ({ ...previous, 7: 40 }))
    assert.equal(read(feed, "unread"), 40)
    resetData()
    commitCatalogData(catalog)
    // Reading a story of a feed that has no count yet does not make it zero.
    adjustUnreadInfo({ 7: -1 })
    assert.ok(read(feed, "unread") < 0)

    // Pending: a number would be a wrong one ("0 unread" over a full list).
    assert.ok(read(all, "unread") < 0)
    assert.ok(read(feed, "unread") < 0)
    assert.ok(read({ infoFrom: "starred", infoId: null }, "all") < 0)
    // The total of the list itself comes with the stories and never waits.
    assert.equal(read(all, "all"), 40)

    commitCountsData({ unreadInfo: { 7: 26 }, starredCount: 3 })
    seen.all = read(all, "unread")
    seen.feed = read(feed, "unread")
    seen.starred = read({ infoFrom: "starred", infoId: null }, "all")
    assert.deepEqual(seen, { all: 26, feed: 26, starred: 3 })
    adjustUnreadInfo({ 7: -1, 8: 1 })
    assert.equal(read(feed, "unread"), 25)

    // One of the two requests failed: what did not come stays without a number.
    resetData()
    commitCatalogData(catalog)
    commitCountsData({ unreadTodayCount: 5 }, "counters failed")
    assert.equal(read({ infoFrom: "today", infoId: null }, "unread"), 5)
    assert.ok(read(all, "unread") < 0)
    assert.ok(read({ infoFrom: "category", infoId: 1 }, "unread") < 0)
    assert.ok(read({ infoFrom: "history", infoId: null }, "all") < 0)
    // A list answered by the server brings its own total, zero included.
    setHistoryCount(0)
    assert.equal(read({ infoFrom: "history", infoId: null }, "all"), 0)
    setUnreadInfo((previous) => ({ ...previous, 7: 9 }))
    assert.equal(read(feed, "unread"), 9)
    assert.ok(read(all, "unread") < 0)

    // A real zero is still a zero.
    commitCountsData({ unreadInfo: { 7: 0 }, starredCount: 0 })
    assert.equal(read(all, "unread"), 0)
  } finally {
    settingsState.set(settings)
    resetData()
    resetContent()
  }
})
