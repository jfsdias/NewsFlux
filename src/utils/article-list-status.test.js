/* eslint import/extensions: off -- Native node:test ESM requires explicit extensions. */
import assert from "node:assert/strict"
import { test } from "node:test"

import { nextSearchStatus, resolveArticleListStatus } from "./article-list-status.js"

test("without a search the list is in the saved status", () => {
  for (const savedStatus of ["unread", "all", "starred"]) {
    assert.equal(resolveArticleListStatus({ filterString: "" }, savedStatus), savedStatus)
    assert.equal(resolveArticleListStatus({}, savedStatus), savedStatus)
    assert.equal(resolveArticleListStatus({ filterString: null }, savedStatus), savedStatus)
  }
})

test("a search has a status of its own, 'all' when none was set", () => {
  assert.equal(resolveArticleListStatus({ filterString: "linux" }, "unread"), "all")
  assert.equal(
    resolveArticleListStatus({ filterString: "linux", searchStatus: "unread" }, "all"),
    "unread",
  )
  assert.equal(
    resolveArticleListStatus({ filterString: "linux", searchStatus: "starred" }, "unread"),
    "starred",
  )
})

test("a new search starts at 'all' and a running one keeps its status", () => {
  assert.equal(nextSearchStatus({ filterString: "", searchStatus: null }, "linux"), "all")
  assert.equal(
    nextSearchStatus({ filterString: "linux", searchStatus: "unread" }, "kernel"),
    "unread",
  )
  assert.equal(nextSearchStatus({ filterString: "linux", searchStatus: null }, "kernel"), "all")
})

test("clearing the search forgets the status", () => {
  assert.equal(nextSearchStatus({ filterString: "linux", searchStatus: "unread" }, ""), null)
  assert.equal(nextSearchStatus({ filterString: "", searchStatus: null }, ""), null)
  assert.equal(nextSearchStatus({ filterString: "linux", searchStatus: "unread" }, null), null)
})
