/* eslint-disable import/extensions -- Native ESM tests import these utilities directly. */

import assert from "node:assert/strict"
import { test } from "node:test"

import { applyFullTextToFeeds } from "./source-full-text.js"

const feeds = [
  { id: 1, title: "Alpha", crawler: false, disabled: false },
  { id: 2, title: "Beta", crawler: true },
  { id: 3, title: "Gamma" },
]

test("only the feed with the id gets the flag; the others are the same objects", () => {
  const next = applyFullTextToFeeds(feeds, 1, true)
  assert.deepEqual(next[0], { id: 1, title: "Alpha", crawler: true, disabled: false })
  assert.equal(next[1], feeds[1])
  assert.equal(next[2], feeds[2])
  assert.equal(feeds[0].crawler, false, "the input list is not changed")
})

test("the id may come as a string, as the catalog keys it", () => {
  const next = applyFullTextToFeeds(feeds, "2", false)
  assert.equal(next[1].crawler, false)
  assert.equal(next[1].title, "Beta")
})

test("an id that is not in the list changes nothing", () => {
  const next = applyFullTextToFeeds(feeds, 99, true)
  assert.deepEqual(next, feeds)
})
