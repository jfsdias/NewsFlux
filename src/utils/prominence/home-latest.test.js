/* eslint-disable import/extensions -- Direct Node ESM tests require extensions. */
import assert from "node:assert/strict"
import test from "node:test"

import createLatestSession from "./home-latest.js"

const entries = Array.from({ length: 12 }, (_, id) => ({ id, feed_id: id, status: "unread" }))
const rows = entries.map((entry) => ({ entry }))
const scores = new Map(entries.map(({ id }) => [id, { score: id }]))

test("Latest pools all loaded sources except the candidate, with the feed sample minimum", () => {
  const result = createLatestSession()(rows.slice(0, 2), entries, scores)
  assert.equal(result.get(1).prominence.gate, 8)
  assert.equal(result.get(1).type, "medium")
  assert.equal(
    createLatestSession()(rows.slice(0, 2), entries.slice(0, 9), scores).get(1).type,
    "lead",
  )
})

test("Latest counts a group once and demotes adjacent leads within the medium budget", () => {
  const displayed = [
    { ...rows[0], story: { memberCount: 3 } },
    ...rows.slice(1, 8),
    rows[11],
    rows[10],
    rows[9],
  ]
  const result = createLatestSession()(displayed, entries.slice(0, 9), scores)
  assert.equal(result.get(7).type, "lead")
  assert.equal(result.get(11).type, "medium")
  assert.equal(result.get(10).type, "medium")
  assert.equal(result.get(9).type, undefined)
})

test("Latest seals a short page through read, score changes and append", () => {
  const assign = createLatestSession()
  const before = assign(rows.slice(0, 2), entries.slice(0, 2), scores).get(1)
  const after = assign(
    [rows[0], { entry: { ...entries[1], status: "read" } }, ...rows.slice(2)],
    entries,
    new Map(scores).set(1, { score: 0 }),
  )
  assert.equal(after.get(1), before)
  assert.equal(before.type, "lead")
  assert.equal(after.get(9).type, "lead")
})

test("Latest splits prepend and append around a sealed lead", () => {
  const assign = createLatestSession()
  const window = entries.slice(0, 8)
  assign(rows.slice(3, 5), window, new Map(scores).set(3, { score: 30 }))
  const result = assign(rows.slice(0, 8), window, scores)
  assert.equal(result.get(2).type, "medium")
  assert.equal(result.get(1).type, "medium")
  assert.equal(result.get(3).type, "lead")
  assert.equal(result.get(7).type, "lead")
})
