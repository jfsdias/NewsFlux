/* eslint import/extensions: off -- Native node:test ESM requires explicit extensions. */
import assert from "node:assert/strict"
import { test } from "node:test"

import resolveArticleListEmptyState from "./article-list-empty-state.js"

const empty = {
  articleListError: false,
  catalogLoadState: { hasSnapshot: true },
  entryCount: 0,
  feedCount: 3,
  filterDate: null,
  filterString: "",
  infoFrom: "starred",
  isArticleListReady: true,
  showStatus: "unread",
  starredCount: 17,
}

test("Starred with unread only offers Show all while starred articles exist", () => {
  const state = resolveArticleListEmptyState(empty)
  assert.equal(state.reason, "no-unread-articles")
  assert.equal(state.showAll, true)
  assert.equal(resolveArticleListEmptyState({ ...empty, starredCount: 0 }).showAll, false)
})

test("other views showing unread only keep offering Show all", () => {
  const state = resolveArticleListEmptyState({ ...empty, infoFrom: "all", starredCount: 0 })
  assert.equal(state.reason, "no-unread-articles")
  assert.equal(state.showAll, true)
})

test("an empty list with nothing filtered out offers no Show all", () => {
  const all = resolveArticleListEmptyState({ ...empty, showStatus: "all", starredCount: 0 })
  assert.equal(all.reason, "no-starred-articles")
  assert.equal(all.showAll, false)
  const search = resolveArticleListEmptyState({ ...empty, filterString: "alpha" })
  assert.equal(search.reason, "no-search-results")
  assert.equal(search.showAll, false)
})

test("a list that is loading, failed or has entries has no empty state", () => {
  assert.equal(resolveArticleListEmptyState({ ...empty, entryCount: 2 }), null)
  assert.equal(resolveArticleListEmptyState({ ...empty, isArticleListReady: false }), null)
  assert.equal(resolveArticleListEmptyState({ ...empty, articleListError: true }), null)
})
