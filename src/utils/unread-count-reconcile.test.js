/* eslint-disable import/extensions -- Native ESM tests import these utilities directly. */

import assert from "node:assert/strict"
import { test } from "node:test"

import { getHiddenFeedSignature, shouldReconcileEmptyUnreadAll } from "./unread-count-reconcile.js"

const plain = {
  source: "all",
  showStatus: "unread",
  total: 0,
  offline: false,
  filterString: "",
  filterDate: null,
  offset: 0,
  isCurrent: true,
  showHiddenFeeds: false,
  catalogReady: true,
  hiddenFeedSignatureAtRequest: "3,7",
  hiddenFeedSignatureNow: "3,7",
}

test("a plain empty Unread answer for All reconciles the counters", () => {
  assert.equal(shouldReconcileEmptyUnreadAll(plain), true)
  assert.equal(
    shouldReconcileEmptyUnreadAll({
      ...plain,
      showHiddenFeeds: true,
      catalogReady: false,
      hiddenFeedSignatureAtRequest: undefined,
    }),
    true,
  )
})

test("anything that narrows the request or the answer leaves the counters alone", () => {
  const blocked = [
    { source: "feed" },
    { source: "category" },
    { source: "today" },
    { showStatus: "all" },
    { showStatus: "starred" },
    { total: 1 },
    { total: undefined },
    { total: null },
    { offline: true },
    { filterString: "climate" },
    { filterDate: "2026-12-07" },
    { offset: 50 },
    { isCurrent: false },
    { isCurrent: undefined },
    { catalogReady: false },
    { hiddenFeedSignatureAtRequest: undefined },
    { hiddenFeedSignatureNow: "3" },
    { hiddenFeedSignatureNow: "3,7,9" },
  ]
  for (const override of blocked) {
    assert.equal(
      shouldReconcileEmptyUnreadAll({ ...plain, ...override }),
      false,
      JSON.stringify(override),
    )
  }
})

test("the hidden-feed signature ignores order and detects changes", () => {
  assert.equal(getHiddenFeedSignature(new Set([7, 3])), "3,7")
  assert.equal(getHiddenFeedSignature(new Set([10, 9, 2])), "2,9,10")
  assert.equal(getHiddenFeedSignature(new Set()), "")
  assert.equal(getHiddenFeedSignature(null), "")
  assert.notEqual(getHiddenFeedSignature(new Set([3])), getHiddenFeedSignature(new Set([3, 7])))
})
