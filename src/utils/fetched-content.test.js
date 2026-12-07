/* eslint import/extensions: off -- Native node:test ESM requires explicit extensions. */
import assert from "node:assert/strict"
import { test } from "node:test"

import {
  aiResultSource,
  displayedContentVersion,
  fetchedContentAiPlan,
  mustSaveBeforeAi,
  patchEntries,
  storedContentVersion,
  withFetchedContent,
} from "./fetched-content.js"

const teaser = { id: 7, hash: "h7", content: "<p>Teaser.</p>", reading_time: 1 }
const full = { content: "<p>Teaser.</p><p>The full article.</p>", reading_time: 4 }

test("the displayed content version follows the body, not only the Miniflux entry hash", () => {
  // Miniflux keeps an entry's hash when its content is fetched, so the hash alone would reuse
  // a summary or translation of the teaser for the full article.
  const fetched = { ...teaser, content: full.content }
  assert.notEqual(displayedContentVersion(teaser), displayedContentVersion(fetched))
  assert.equal(displayedContentVersion(teaser), displayedContentVersion({ ...teaser }))
  assert.notEqual(
    displayedContentVersion(teaser),
    displayedContentVersion({ ...teaser, hash: "h8" }),
  )
})

test("the displayed content version is empty without an article", () => {
  assert.equal(displayedContentVersion(null), "")
  assert.equal(
    displayedContentVersion({ id: 1, hash: "h" }),
    displayedContentVersion({ id: 1, hash: "h", content: "" }),
  )
})

test("AI must first save fetched content that Miniflux does not hold yet", () => {
  const state = {
    activeContent: teaser,
    isOriginalContentFetched: true,
    isFetchedContentSaved: false,
  }
  assert.equal(mustSaveBeforeAi(state, 7), true)
})

test("AI reads Miniflux directly for the feed content or saved fetched content", () => {
  assert.equal(
    mustSaveBeforeAi(
      { activeContent: teaser, isOriginalContentFetched: false, isFetchedContentSaved: false },
      7,
    ),
    false,
  )
  assert.equal(
    mustSaveBeforeAi(
      { activeContent: teaser, isOriginalContentFetched: true, isFetchedContentSaved: true },
      7,
    ),
    false,
  )
})

test("only the article that is open can need a save", () => {
  const state = {
    activeContent: teaser,
    isOriginalContentFetched: true,
    isFetchedContentSaved: false,
  }
  assert.equal(mustSaveBeforeAi(state, 8), false)
  assert.equal(mustSaveBeforeAi({ ...state, activeContent: null }, 7), false)
})

test("fetched content replaces the body, headings and reading time of that entry only", () => {
  const other = { id: 9, hash: "h9", content: "<p>Other.</p>", reading_time: 2 }
  const entries = [{ ...teaser, headings: [] }, other]
  const headings = [{ id: "heading-0", text: "Part one", level: 2 }]
  const next = withFetchedContent(entries, 7, { ...full, headings })
  assert.deepEqual(next[0], { ...teaser, content: full.content, headings, reading_time: 4 })
  assert.equal(next[1], other)
  assert.deepEqual(entries[0], { ...teaser, headings: [] }, "the previous list is not mutated")
})

test("a missing reading time keeps the entry's own", () => {
  const [next] = withFetchedContent([teaser], 7, { content: full.content })
  assert.equal(next.reading_time, 1)
})

test("a list without the entry is returned unchanged", () => {
  const entries = [teaser]
  assert.equal(withFetchedContent(entries, 99, full), entries)
})

test("a status or star change patches only those fields of the list copy", () => {
  // The Reader passes the open article, which may hold fetched content Miniflux does not store.
  // The list copy must keep the stored body, or reopening the article would show the fetched
  // body as if Miniflux held it while the AI reads the teaser.
  const other = { id: 9, hash: "h9", content: "<p>Other.</p>", starred: false }
  const entries = [{ ...teaser, starred: false, status: "unread" }, other]
  const next = patchEntries(entries, new Map([[7, { starred: true, status: "read" }]]))
  assert.deepEqual(next[0], { ...teaser, starred: true, status: "read" })
  assert.equal(next[0].content, teaser.content)
  assert.equal(next[1], other)
  assert.equal(entries[0].starred, false, "the previous list is not mutated")
})

test("patching entries that are not listed returns the same list", () => {
  const entries = [teaser]
  assert.equal(patchEntries(entries, new Map([[99, { starred: true }]])), entries)
})

test("AI runs directly unless the open article shows fetched content Miniflux does not hold", () => {
  const unsaved = {
    activeContent: teaser,
    isOriginalContentFetched: true,
    isFetchedContentSaved: false,
  }
  assert.equal(
    fetchedContentAiPlan({ ...unsaved, isOriginalContentFetched: false }, 7, {}),
    "direct",
  )
  assert.equal(fetchedContentAiPlan({ ...unsaved, isFetchedContentSaved: true }, 7, {}), "direct")
  assert.equal(fetchedContentAiPlan(unsaved, 8, { autoSave: false }), "direct")
  // With "Auto-save fetched content" on, the reader already chose to save fetched content.
  assert.equal(fetchedContentAiPlan(unsaved, 7, { autoSave: true }), "save")
  // Otherwise saving replaces the feed's text in every app, so the reader is asked first.
  assert.equal(fetchedContentAiPlan(unsaved, 7, { autoSave: false }), "ask")
})

test("the short version's identity is what the AI reads while unsaved fetched content shows", () => {
  const unsaved = {
    activeContent: { ...teaser, content: full.content },
    isOriginalContentFetched: true,
    isFetchedContentSaved: false,
    storedContent: { content: teaser.content },
  }
  assert.equal(storedContentVersion(unsaved, 7), displayedContentVersion(teaser))
  assert.equal(storedContentVersion(unsaved, 8), null)
  assert.equal(storedContentVersion({ ...unsaved, isFetchedContentSaved: true }, 7), null)
  assert.equal(storedContentVersion({ ...unsaved, storedContent: null }, 7), null)
  assert.equal(storedContentVersion(null, 7), null)
})

test("an AI result is shown as made from the screen, the short version, or not at all", () => {
  const versions = { displayedVersion: "full", shortVersion: "short" }
  assert.equal(aiResultSource("full", versions), "displayed")
  assert.equal(aiResultSource("short", versions), "short")
  assert.equal(aiResultSource("older", versions), null)
  assert.equal(aiResultSource(null, { displayedVersion: "full", shortVersion: null }), null)
  assert.equal(
    aiResultSource("full", { displayedVersion: "full", shortVersion: null }),
    "displayed",
  )
})
