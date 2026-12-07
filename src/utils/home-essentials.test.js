import assert from "node:assert/strict"
import test from "node:test"

import {
  buildEssentialItems,
  countEssentialSources,
  formatHomeDate,
  readAtFirstSight,
  rememberFirstSeenStatus,
} from "./home-essentials.js" // eslint-disable-line import/extensions

const entry = (id, feedId) => ({
  id,
  feed_id: feedId,
  feed: { id: feedId, title: `Feed ${feedId}` },
})

test("lists the other sources of a story once each and never the headline's own source", () => {
  const a = entry(1, 10)
  const b = entry(2, 11)
  const c = entry(3, 12)
  const sameSource = entry(4, 11)
  const items = buildEssentialItems(
    [a, entry(9, 20)],
    [{ entries: [a, b, sameSource, c], reason: "headline" }],
  )
  assert.deepEqual(
    items[0].others.map((item) => item.id),
    [2, 3],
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

test("an entry keeps the status it had when it first loaded, for ranking", () => {
  const first = rememberFirstSeenStatus(new Map(), [
    { id: 1, status: "unread" },
    { id: 2, status: "read" },
  ])
  // Reading entry 1 later changes nothing; a newly loaded entry is remembered as it arrives.
  const same = rememberFirstSeenStatus(first, [
    { id: 1, status: "read" },
    { id: 2, status: "read" },
  ])
  assert.equal(same, first)
  const grown = rememberFirstSeenStatus(first, [
    { id: 1, status: "read" },
    { id: 3, status: "read" },
  ])
  assert.notEqual(grown, first)
  assert.deepEqual(
    [...first],
    [
      [1, "unread"],
      [2, "read"],
    ],
  )
  assert.deepEqual([...readAtFirstSight(grown)].toSorted(), [2, 3])
})
