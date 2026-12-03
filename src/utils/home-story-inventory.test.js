import assert from "node:assert/strict"
import test from "node:test"

// Node's native test runner requires the extension.
// eslint-disable-next-line import/extensions
import { groupHomeStories } from "./home-editorial-intelligence.js"

const article = (id, title) => ({
  id,
  feed_id: id,
  title,
  published_at: "2026-01-01T00:00:00Z",
  status: "unread",
})
const project = (entries) =>
  groupHomeStories(entries).map((group) => group.entries.map(({ id }) => id))

const characterize = (t, label, entries) => {
  const original = structuredClone(entries)
  const result = project(entries)
  t.diagnostic(`${label}: ${JSON.stringify(result)}`)
  // These assertions protect basic isolation and repeatability, not a disputed grouping result.
  assert.deepEqual(project(entries), result)
  assert.deepEqual(entries, original)
  const ids = result.flat()
  assert.equal(new Set(ids).size, ids.length)
  assert.ok(ids.every((id) => entries.some((entry) => entry.id === id)))
}

test("characterize contradictory-decision titles without treating the match as correct", (t) => {
  characterize(t, "opposite-decisions", [
    article(1, "Court approves climate bill parliament vote"),
    article(2, "Court rejects climate bill parliament vote"),
  ])
})

test("characterize grouping under input permutations without requiring a specific partition", (t) => {
  const entries = [
    article(1, "alpha bravo charlie delta"),
    article(2, "alpha bravo charlie echo"),
    article(3, "bravo charlie echo foxtrot"),
  ]
  characterize(t, "forward", entries)
  characterize(t, "reverse", entries.toReversed())
})

test("characterize exact-title copies separately from related coverage", (t) => {
  characterize(t, "exact-title", [
    article(1, "Court approves climate bill parliament vote"),
    article(2, "Court approves climate bill parliament vote"),
  ])
})
