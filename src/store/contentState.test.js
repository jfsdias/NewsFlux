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
  resetContent,
  restoreStoredContent,
  setActiveContent,
  setEntries,
} = await import(pathToFileURL(path.join(sourceRoot, "store/contentState.js")).href)
const { displayedContentVersion, mustSaveBeforeAi, patchEntries } = await import(
  pathToFileURL(path.join(sourceRoot, "utils/fetched-content.js")).href
)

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

test("the stored body comes back when the reader chooses the short version", () => {
  resetContent()
  contentState.set({
    ...contentState.get(),
    activeContent: { ...teaser, headings: [], starred: true },
    entries: [teaser],
  })
  try {
    applyFetchedContent(7, fetched, { saved: false })
    assert.equal(restoreStoredContent(8), false, "another article is left alone")
    assert.equal(restoreStoredContent(7), true)
    const state = contentState.get()
    assert.equal(state.activeContent.content, teaser.content)
    assert.equal(state.activeContent.reading_time, 1)
    assert.deepEqual(state.activeContent.headings, [])
    assert.equal(state.activeContent.starred, true, "fields other than the body are kept")
    assert.equal(state.isOriginalContentFetched, false)
    assert.equal(state.isFetchedContentSaved, false)
    assert.equal(mustSaveBeforeAi(state, 7), false)
    assert.equal(restoreStoredContent(7), false, "nothing is left to restore")
  } finally {
    resetContent()
  }
})

test("saved fetched content has no stored body to restore", () => {
  resetContent()
  contentState.set({ ...contentState.get(), activeContent: teaser, entries: [teaser] })
  try {
    applyFetchedContent(7, fetched, { saved: false })
    applyFetchedContent(7, fetched, { saved: true })
    assert.equal(restoreStoredContent(7), false)
    assert.equal(contentState.get().activeContent.content, fetched.content)
  } finally {
    resetContent()
  }
})
