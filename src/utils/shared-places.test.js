import assert from "node:assert/strict"
import test from "node:test"

/* eslint-disable import/extensions -- Native Node ESM tests import source files directly. */
import {
  findDroppedPlaces,
  judgePlace,
  MAX_SHARED_PLACES,
  mergePlaces,
  sanitizePlaces,
} from "./shared-places.js"
/* eslint-enable import/extensions */

const SCOPE = "a".repeat(64)
const place = (entryId, at, text = at) => ({
  entryId,
  scope: SCOPE,
  line: { text, gap: 4 },
  at,
})
const ids = (places) => places.map(({ entryId }) => entryId)

test("of two devices, each story keeps its later place, newest first", () => {
  const merged = mergePlaces([], [place(1, 50), place(2, 10)], [place(2, 40), place(3, 30)])
  assert.deepEqual(merged, [place(1, 50), place(2, 40), place(3, 30)])
})

// Places of the stories from `first` on, saved in that order.
const many = (first, length = 15) =>
  Array.from({ length }, (_, index) => place(first + index, first + index))

test("the list holds the twenty newest", () => {
  const merged = mergePlaces([], many(1), many(101))
  assert.equal(merged.length, MAX_SHARED_PLACES)
  assert.deepEqual(ids(merged).slice(0, 2), [115, 114])
  assert.equal(merged.at(-1).entryId, 11)
})

test("a story finished on one device does not come back with the other's list", () => {
  const agreed = [place(1, 10), place(2, 20)]
  const readMore = [place(3, 30), ...agreed]
  assert.deepEqual(ids(mergePlaces(agreed, readMore, [place(2, 20)])), [3, 2])
  assert.deepEqual(ids(mergePlaces(agreed, [place(2, 20)], readMore)), [3, 2])
  // Read again after it was finished elsewhere: a new place.
  assert.deepEqual(ids(mergePlaces(agreed, [place(1, 40), place(2, 20)], [place(2, 20)])), [1, 2])
})

test("what comes from the server is cleaned like the local records", () => {
  const good = place(1, 10)
  const bad = [
    null,
    { ...good, entryId: 0 },
    { ...good, entryId: "2" },
    { ...good, entryId: 3, scope: "a title" },
    { ...good, entryId: 4, line: { text: -1, gap: 0 } },
    { ...good, entryId: 5, line: null },
    { ...good, entryId: 6, at: "now" },
  ]
  assert.deepEqual(sanitizePlaces([...bad, { ...good, title: "a title", url: "x" }]), [good])
  assert.deepEqual(sanitizePlaces({ 0: good }), [])
  assert.deepEqual(sanitizePlaces([place(1, 5), place(1, 9)]), [place(1, 9)])
})

test("only what left the list for another reason than room counts as dropped", () => {
  assert.deepEqual(ids(findDroppedPlaces([place(1, 10), place(2, 20)], [place(2, 20)])), [1])
  const full = many(100, MAX_SHARED_PLACES)
  const newest = sanitizePlaces([place(999, 999), ...full])
  assert.deepEqual(findDroppedPlaces(full, newest), [])
})

// A long article: 300 px of title above a body of 5,000, on a screen of 900.
const metrics = { bodyHeight: 5000, bodyTop: 300, scrollTop: 2000, viewportHeight: 900 }

test("a story enters the list with a screen read and leaves it at its top or its end", () => {
  assert.equal(judgePlace(metrics, false), "keep")
  assert.equal(judgePlace({ ...metrics, scrollTop: 600 }, false), "none")
  // Already listed, it follows the reader back until the title shows again.
  assert.equal(judgePlace({ ...metrics, scrollTop: 600 }, true), "keep")
  assert.equal(judgePlace({ ...metrics, scrollTop: 0 }, true), "drop")
  assert.equal(judgePlace({ ...metrics, scrollTop: 299 }, true), "drop")
  assert.equal(judgePlace({ ...metrics, scrollTop: 4399.5 }, true), "drop")
})

test("a short story never enters", () => {
  // Under 1.5 screens of text, with more below it than a screen of scrolling.
  const short = { bodyHeight: 1300, bodyTop: 900, scrollTop: 950, viewportHeight: 900 }
  assert.equal(judgePlace(short, false), "none")
  assert.equal(judgePlace({ ...short, bodyHeight: 1400 }, false), "keep")
})
