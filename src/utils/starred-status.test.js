/* eslint import/extensions: off -- Native node:test ESM requires explicit extensions. */
import assert from "node:assert/strict"
import { test } from "node:test"

import nextStarredStatusSession from "./starred-status.js"

const base = { baseline: null, showStatus: "unread", smartView: false, source: "starred" }

test("Starred opens with All when other views show unread only, keeping the user's status", () => {
  assert.deepEqual(nextStarredStatusSession(base), {
    baseline: { showStatus: "unread" },
    showStatus: "all",
  })
})

test("Starred leaves All, an ongoing session and a Smart View alone", () => {
  assert.equal(nextStarredStatusSession({ ...base, showStatus: "all" }), null)
  assert.equal(
    nextStarredStatusSession({ ...base, baseline: { showStatus: "unread" } }),
    null,
    "an Unread chosen inside Starred stays",
  )
  assert.equal(nextStarredStatusSession({ ...base, smartView: true }), null)
})

test("leaving Starred brings the user's own status back", () => {
  assert.deepEqual(
    nextStarredStatusSession({
      ...base,
      baseline: { showStatus: "unread" },
      showStatus: "all",
      source: "all",
    }),
    { baseline: null, showStatus: "unread" },
  )
  assert.equal(nextStarredStatusSession({ ...base, source: "feed" }), null)
})
