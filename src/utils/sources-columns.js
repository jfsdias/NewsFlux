/*
 * The Sources page on the open book has two columns that stack on their own. The folders keep the
 * catalogue's order, the left page first, and this picks how many of them stay there: the cut that
 * makes both pages closest in height, counted in rows.
 */

// Title, search and filters.
const HEADER_ROWS = 3

/**
 * How many folders go on the left page. `folderRows` is the height of each folder in rows: 1 when
 * closed, and 1 + its sources while the page is filtered. At least one folder stays on the left,
 * except when attention is on show.
 */
const countLeftColumnFolders = ({ attentionCards = 0, folderRows, savedViews = 0 }) => {
  const above =
    HEADER_ROWS +
    (attentionCards > 0 ? 1 + 2 * attentionCards : 0) +
    (savedViews > 0 ? 1 + savedViews : 0)
  const total = folderRows.reduce((sum, rows) => sum + rows, 0)
  const fewest = attentionCards > 0 ? 0 : Math.min(1, folderRows.length)
  let best = fewest
  let bestGap = Infinity
  let left = 0
  for (let count = 0; count <= folderRows.length; count += 1) {
    const gap = Math.abs(above + left - (total - left))
    // A tie goes to the left page: its header is shorter than the three rows it counts as.
    if (count >= fewest && gap <= bestGap) {
      best = count
      bestGap = gap
    }
    left += folderRows[count] ?? 0
  }
  return best
}

export default countLeftColumnFolders
