import assert from "node:assert/strict"
import test from "node:test"

import { buildEssentialItems, countEssentialSources, formatHomeDate } from "./home-essentials.js" // eslint-disable-line import/extensions

const entry = (id, feedId) => ({
  id,
  feed_id: feedId,
  feed: { id: feedId, title: `Feed ${feedId}` },
})

test("lists every other article of a story once, copies from one source included", () => {
  const a = entry(1, 10)
  const b = entry(2, 11)
  const c = entry(3, 12)
  const sameSource = entry(4, 11)
  const ownSource = entry(5, 10)
  const items = buildEssentialItems(
    [a, entry(9, 20)],
    [{ entries: [a, b, sameSource, c, ownSource, b], reason: "headline" }],
  )
  // Home hides every member elsewhere, so each must stay reachable from the Essential.
  assert.deepEqual(
    items[0].others.map((item) => item.id),
    [2, 4, 3, 5],
  )
  assert.equal(items[0].number, 1)
  assert.equal(items[0].reason, "headline")
  assert.deepEqual(items[1], { entry: entry(9, 20), number: 2, others: [], reason: null })
})

test("counts distinct sources across headlines and their other sources", () => {
  const a = entry(1, 10)
  const items = buildEssentialItems(
    [a, entry(2, 11)],
    [{ entries: [a, entry(3, 11), entry(4, 12)] }],
  )
  assert.equal(countEssentialSources(items), 3)
  assert.equal(countEssentialSources([]), 0)
})

test("formats the Home date as weekday, day and month", () => {
  assert.equal(formatHomeDate(new Date(2026, 10, 29, 12)), "Sunday, 29 November")
})
