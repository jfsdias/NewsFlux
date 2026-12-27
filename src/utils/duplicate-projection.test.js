/* eslint-disable import/extensions -- Native ESM tests import these utilities directly. */

import assert from "node:assert/strict"
import { test } from "node:test"

import { duplicateKey, projectDuplicates } from "./duplicate-projection.js"
import { getRelativeUnreadTargetIds } from "./relative-read-targets.js"

test("grouping and disabling grouping preserve canonical entries and chronological positions", () => {
  const entries = [
    { id: 1, title: "same", status: "unread", feed: { title: "A" } },
    { id: 2, title: "other", starred: true },
    { id: 3, title: "same", status: "unread", feed: { title: "B" } },
  ]
  const collapsed = projectDuplicates(entries, "title")
  assert.deepEqual(
    collapsed.entries.map((e) => e.id),
    [1, 2],
  )
  assert.deepEqual(collapsed.copies.get(1), [entries[2]])
  assert.deepEqual(projectDuplicates(entries, "none").entries, entries)
  assert.equal(entries[2].status, "unread")
  assert.equal(entries[1].starred, true)
})
test("missing keys, disabled setting and repeated page IDs do not hide entries", () => {
  const entries = [{ id: 1, title: "" }, { id: 2 }, { id: 3, title: "x" }, { id: 3, title: "x" }]
  assert.deepEqual(projectDuplicates(entries, "title").entries, entries)
  assert.deepEqual(projectDuplicates(entries, "none").entries, entries)
})
test("URL duplicates ignore a site's front page and are off only when chosen", () => {
  const entries = [
    { id: 1, url: "https://example.com/" },
    { id: 2, url: "https://example.com/" },
    { id: 3, url: "https://example.com/story?id=7" },
    { id: 4, url: "https://example.com/story?id=7" },
    { id: 5, url: "https://example.com/?p=9" },
    { id: 6, url: "https://example.com/?p=9" },
  ]
  assert.deepEqual(
    projectDuplicates(entries, "url").entries.map(({ id }) => id),
    [1, 2, 3, 5],
  )
  assert.equal(duplicateKey(entries[0], "url"), null)
  assert.equal(duplicateKey(entries[2], "url"), "https://example.com/story?id=7")
  assert.equal(duplicateKey({ url: "not a url" }, "url"), "not a url")
  assert.equal(duplicateKey(entries[2], "none"), null)
})

test("equal titles can always be revealed independently", () => {
  const entries = [
    { id: 1, title: "Update" },
    { id: 2, title: "Update" },
  ]
  assert.deepEqual(projectDuplicates(entries, "title").copies.get(1), [entries.at(-1)])
})

test("relative actions target displayed entries in collapsed and ungrouped groups", () => {
  const entries = [
    { id: 1, title: "same", status: "unread" },
    { id: 2, title: "same", status: "unread" },
    { id: 3, title: "other", status: "unread" },
  ]
  const collapsed = projectDuplicates(entries, "title").entries
  const ungrouped = projectDuplicates(entries, "none").entries
  assert.deepEqual(getRelativeUnreadTargetIds(collapsed, 3, "above"), [1])
  assert.deepEqual(getRelativeUnreadTargetIds(ungrouped, 3, "above"), [1, 2])
  assert.deepEqual(getRelativeUnreadTargetIds(collapsed, 1, "below"), [3])
  assert.deepEqual(getRelativeUnreadTargetIds(ungrouped, 1, "below"), [2, 3])
})
