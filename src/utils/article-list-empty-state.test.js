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
  assert.deepEqual(state.actions, ["show-all"])
  assert.deepEqual(resolveArticleListEmptyState({ ...empty, starredCount: 0 }).actions, [])
})

test("other views showing unread only keep offering Show all", () => {
  const state = resolveArticleListEmptyState({ ...empty, infoFrom: "all", starredCount: 0 })
  assert.equal(state.reason, "no-unread-articles")
  assert.deepEqual(state.actions, ["show-all"])
})

test("an empty list with nothing filtered out offers no Show all", () => {
  const all = resolveArticleListEmptyState({ ...empty, showStatus: "all", starredCount: 0 })
  assert.equal(all.reason, "no-starred-articles")
  assert.deepEqual(all.actions, [])
})

test("an empty search offers Search all stories unless it already searched all stories", () => {
  const unread = resolveArticleListEmptyState({
    ...empty,
    infoFrom: "all",
    showStatus: "unread",
    filterString: "alpha",
    starredCount: 0,
  })
  assert.equal(unread.reason, "no-search-results")
  assert.deepEqual(unread.actions, ["search-all"])
  assert.deepEqual(unread.filters, { date: null, query: "alpha", status: "unread" })

  const starred = resolveArticleListEmptyState({
    ...empty,
    infoFrom: "feed",
    infoId: 7,
    showStatus: "starred",
    filterString: "alpha",
    starredCount: 0,
  })
  assert.equal(starred.reason, "no-search-results")
  assert.deepEqual(starred.actions, ["search-all"])

  // Searching all stories names the query and offers Clear search instead.
  const all = resolveArticleListEmptyState({
    ...empty,
    infoFrom: "all",
    showStatus: "all",
    filterString: "alpha",
    starredCount: 0,
  })
  assert.equal(all.reason, "no-search-results")
  assert.deepEqual(all.actions, ["clear-search"])
  assert.deepEqual(all.filters, { date: null, query: "alpha", status: "all" })
})

test("an empty date with the Unread filter offers Show read stories too", () => {
  const unread = resolveArticleListEmptyState({
    ...empty,
    infoFrom: "all",
    showStatus: "unread",
    filterDate: "2026-06-10",
    starredCount: 0,
  })
  assert.equal(unread.reason, "no-filter-results")
  assert.deepEqual(unread.actions, ["show-read-too"])

  const all = resolveArticleListEmptyState({
    ...empty,
    infoFrom: "all",
    showStatus: "all",
    filterDate: "2026-06-10",
    starredCount: 0,
  })
  assert.equal(all.reason, "no-filter-results")
  assert.deepEqual(all.actions, [])

  // A search outranks the date: its own actions apply.
  const search = resolveArticleListEmptyState({
    ...empty,
    infoFrom: "all",
    showStatus: "unread",
    filterDate: "2026-06-10",
    filterString: "alpha",
    starredCount: 0,
  })
  assert.equal(search.reason, "no-search-results")
  assert.deepEqual(search.actions, ["search-all"])
})

test("a list that is loading, failed or has entries has no empty state", () => {
  assert.equal(resolveArticleListEmptyState({ ...empty, entryCount: 2 }), null)
  assert.equal(resolveArticleListEmptyState({ ...empty, isArticleListReady: false }), null)
  assert.equal(resolveArticleListEmptyState({ ...empty, articleListError: true }), null)
})
