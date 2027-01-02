import assert from "node:assert/strict"
import test from "node:test"

// Node runs these tests without a bundler.
/* eslint-disable import/extensions -- Node runs tests without a bundler. */
import {
  canCaptureReaderScroll,
  clampReaderPosition,
  findReaderPosition,
  pickReaderPosition,
} from "./reader-position.js"

test("restores only the matching account, article and content version", () => {
  const records = [{ kind: "reader", account: "a", entryId: 1, scope: "digest", offset: 800 }]
  assert.deepEqual(findReaderPosition(records, "a", 1, "digest"), { line: null, offset: 800 })
  assert.equal(findReaderPosition(records, "b", 1, "digest"), null)
  assert.equal(findReaderPosition(records, "a", 2, "digest"), null)
  assert.equal(findReaderPosition(records, "a", 1, "changed"), null)
  assert.equal(findReaderPosition([{ ...records[0], offset: Infinity }], "a", 1, "digest"), null)
})

test("returns the line of text when the position has one", () => {
  const line = { text: 1200, gap: -8 }
  const records = [{ kind: "reader", account: "a", entryId: 1, scope: "digest", offset: 800, line }]
  assert.deepEqual(findReaderPosition(records, "a", 1, "digest"), { line, offset: 800 })
})

test("clamps positions to the scrollable range", () => {
  assert.equal(clampReaderPosition(800, 500, 100), 400)
  assert.equal(clampReaderPosition(800, 100, 500), 0)
})

test("gesture permits momentum briefly and reset immediately invalidates capture", () => {
  const gesture = { revision: 7, at: 1000 }
  assert.equal(canCaptureReaderScroll(gesture, 7, 1000), true)
  assert.equal(canCaptureReaderScroll(gesture, 7, 2400), true)
  assert.equal(canCaptureReaderScroll(gesture, 7, 2501), false)
  assert.equal(canCaptureReaderScroll(gesture, 8, 1100), false)
  assert.equal(canCaptureReaderScroll(null, 7, 1100), false)
})

test("of the place here and the shared one, the later wins", () => {
  const local = { line: { text: 100, gap: 0 }, offset: 800, at: 50 }
  const shared = { entryId: 1, scope: "digest", line: { text: 900, gap: 4 }, at: 60 }
  assert.deepEqual(pickReaderPosition(local, shared), { line: shared.line, offset: 800 })
  assert.equal(pickReaderPosition(local, { ...shared, at: 50 }), local)
  assert.equal(pickReaderPosition(local), local)
  assert.equal(pickReaderPosition(null), null)
  assert.deepEqual(pickReaderPosition(null, shared), { line: shared.line, offset: 0 })
  // Saved before the time was recorded: older than any shared place.
  const undated = { line: null, offset: 800 }
  assert.deepEqual(pickReaderPosition(undated, shared), { line: shared.line, offset: 800 })
})
