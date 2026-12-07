/* eslint import/extensions: off -- Native node:test ESM requires explicit extensions. */
import assert from "node:assert/strict"
import { test } from "node:test"

import { displayedContentVersion, mustSaveBeforeAi, withFetchedContent } from "./fetched-content.js"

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
