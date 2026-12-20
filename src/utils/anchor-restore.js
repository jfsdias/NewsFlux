/**
 * The anchor-restore math for a layout change (viewport resize, column-count change, scroller
 * replacement): which scroll offset the restore must pass to the virtualizer's scrollToIndex, and
 * where the anchor row lands relative to the scroller's top.
 *
 * virtua's scrollToIndex(index, { align: "start", offset }) scrolls to
 * `offset + startMargin + itemOffset(index)`, so the anchor row ends up exactly `-offset` below
 * the scroller's top. A captured offset below 0 means the anchor was partially scrolled above
 * the top when it was captured; reproducing that negative position is what once left the anchor off
 * screen after a resize (NF-E03-2 on CI): the row can be shorter at the new width, and a row placed
 * above the top sits outside the virtualizer's mount buffer, so nothing can measure or correct it.
 * The restore therefore never targets above the top: a partially visible anchor is placed at the
 * top, where it is mounted and visible by construction; a positive captured offset is kept exactly.
 */

/**
 * Where the anchor lands relative to the scroller's top after the restore: always at or below
 * the top, so the entry that was first visible at capture time is still on screen after the
 * relayout. Non-finite captured offsets degrade to the top.
 *
 * @param {number} capturedOffset The anchor's `elementTop - scrollerTop` at capture time.
 * @returns {number} The anchor's viewport offset after the restore, never negative.
 */
export const resolveAnchorRestoreTarget = (capturedOffset) =>
  Number.isFinite(capturedOffset) ? Math.max(0, capturedOffset) : 0

/**
 * The `offset` to pass to scrollToIndex for that landing position: the negated, clamped target.
 *
 * @param {number} capturedOffset The anchor's `elementTop - scrollerTop` at capture time.
 * @returns {number} The `offset` for scrollToIndex; the anchor lands at `-offset >= 0`.
 */
export const resolveAnchorRestoreOffset = (capturedOffset) => {
  const target = resolveAnchorRestoreTarget(capturedOffset)
  return target === 0 ? 0 : -target
}
