import assert from "node:assert/strict"
import { test } from "node:test"

/* eslint-disable import/extensions -- Node's native ESM runner requires explicit extensions. */
import { resolveAnchorRestoreOffset, resolveAnchorRestoreTarget } from "./anchor-restore.js"
/* eslint-enable import/extensions */

// virtua's scrollToIndex(index, { align: "start", offset }) sets
// scrollTop = offset + startMargin + itemOffset(index), so the anchor row's top lands at
// `-offset` relative to the scroller's top. These tests pin the restore contract: the anchor can
// never be targeted above the scroller's top (where it would be off screen and outside the
// virtualizer's mount buffer), and a fully visible anchor keeps its exact position.

test("a partially above-the-top anchor is restored to the top, never above it", () => {
  // Captured while the anchor was scrolled partially past the scroller's top.
  assert.equal(resolveAnchorRestoreTarget(-1), 0)
  assert.equal(resolveAnchorRestoreTarget(-115), 0)
  assert.equal(resolveAnchorRestoreTarget(-590), 0)
  assert.equal(resolveAnchorRestoreOffset(-1), 0)
  assert.equal(resolveAnchorRestoreOffset(-115), 0)
  assert.equal(resolveAnchorRestoreOffset(-590), 0)
})

test("a fully visible anchor keeps its exact offset from the scroller's top", () => {
  assert.equal(resolveAnchorRestoreTarget(0), 0)
  assert.equal(resolveAnchorRestoreTarget(7), 7)
  assert.equal(resolveAnchorRestoreTarget(412), 412)
  assert.equal(resolveAnchorRestoreOffset(0), 0)
  assert.equal(resolveAnchorRestoreOffset(7), -7)
  assert.equal(resolveAnchorRestoreOffset(412), -412)
})

test("the restore offset always lands the anchor at or below the scroller's top", () => {
  // scrollToIndex places the anchor at -offset; simulate the jump for a sweep of captured
  // offsets and row heights: the anchor's bottom must stay below the scroller's top (visible).
  for (const captured of [-800, -590, -331, -115, -1, 0, 1, 115, 331, 590, 800]) {
    const offset = resolveAnchorRestoreOffset(captured)
    for (const rowHeight of [117, 250, 330, 590]) {
      const anchorTop = -offset // anchor's top relative to the scroller's top after the jump
      const anchorBottom = anchorTop + rowHeight
      assert.ok(
        anchorBottom > 0,
        `captured ${captured} with row height ${rowHeight}: anchor bottom ${anchorBottom} must be visible`,
      )
    }
  }
})

test("non-finite captured offsets degrade to the top instead of NaN scroll positions", () => {
  assert.equal(resolveAnchorRestoreTarget(Number.NaN), 0)
  assert.equal(resolveAnchorRestoreOffset(Number.NaN), 0)
  assert.equal(resolveAnchorRestoreTarget(Number.POSITIVE_INFINITY), 0)
  assert.equal(resolveAnchorRestoreOffset(Number.POSITIVE_INFINITY), 0)
})
