/**
 * Height the list reserves above its first row for the overlaid glass header. The header folds its
 * secondary row away while the list scrolls down and opens it again on the way up; the reserve
 * keeps the open height through both, so the rows never move under the finger. `hidden` is the part
 * of that row the fold still hides: measured with it, a header halfway through opening already
 * counts as open. An open header sets the reserve freely, taller or shorter.
 *
 * @param {{ hidden?: number, isCollapsed: boolean, measured: number, previous: number }} params
 * @returns {number} Pixels, rounded up so the first row never sits under the header's edge.
 */
const resolveListHeaderInset = ({ hidden = 0, isCollapsed, measured, previous }) => {
  const isMoving = hidden >= 1
  const height = Math.max(0, Math.ceil(measured + (isMoving ? hidden : 0)))
  // Fractions of a pixel in the two boxes can round to the next one: that is not a new height.
  if (isMoving && Math.abs(height - previous) <= 1) {
    return previous
  }
  return isCollapsed ? Math.max(previous, height) : height
}

export default resolveListHeaderInset
