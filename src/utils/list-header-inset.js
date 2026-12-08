/**
 * Height the list reserves above its first row for the overlaid glass header. The header folds its
 * secondary row away while the list scrolls down; the reserve keeps the expanded height meanwhile,
 * so the rows do not jump when it folds. It grows or shrinks freely whenever the header is expanded.
 *
 * @param {{ measured: number, previous: number, isCollapsed: boolean }} params
 * @returns {number} Pixels, rounded up so the first row never sits under the header's edge.
 */
const resolveListHeaderInset = ({ isCollapsed, measured, previous }) => {
  const height = Math.max(0, Math.ceil(measured))
  return isCollapsed ? Math.max(previous, height) : height
}

export default resolveListHeaderInset
