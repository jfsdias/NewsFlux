/**
 * How many stories a Catch up page holds (docs/design/morning-edition.md): pure geometry. Given
 * the measured page area (the space between the header and the page footer) and the posture, it
 * picks a composition and a slot count using minimum card heights. CSS lets the cards grow
 * for full headlines and the page scroll vertically without changing which stories it holds.
 *
 * Compositions:
 * - wide: the lead across the top (image beside the text), secondaries in one row below.
 * - short: the same with a smaller lead and text-only secondaries (the outer screen, landscape).
 * - portrait: the lead on top (image above the text), compact rows below; any page taller than
 *   wide, or any page in a portrait window.
 * - band: one row, lead first (the top half of desk mode).
 */

export const PAGE_GAP = 12

export const PAGE_LAYOUTS = Object.freeze({
  wide: Object.freeze({ leadMin: 220, rowHeight: 196, cardMinWidth: 172, min: 2, max: 4 }),
  short: Object.freeze({ leadMin: 156, rowHeight: 124, cardMinWidth: 150, min: 1, max: 3 }),
  portrait: Object.freeze({
    leadMin: 176,
    // From this page height the lead also shows two lines of the excerpt (morning-edition.css).
    excerptFrom: 500,
    excerptHeight: 50,
    rowHeight: 68,
    rowGap: 8,
    min: 0,
    max: 6,
  }),
  band: Object.freeze({ leadShare: 0.4, leadMinWidth: 280, cardMinWidth: 150, min: 1, max: 3 }),
})

// Compositions whose secondary stories have room for a thumbnail.
export const hasThumbnails = (kind) => kind === "wide" || kind === "portrait"

const clamp = (value, min, max) => Math.min(max, Math.max(min, value))

const fitColumns = (width, cardMinWidth) =>
  Math.floor((width + PAGE_GAP) / (cardMinWidth + PAGE_GAP))

const pickKind = ({ desk, height, portrait, width }) => {
  if (desk) {
    return "band"
  }
  if (portrait || height > width) {
    return "portrait"
  }
  const { wide, short } = PAGE_LAYOUTS
  if (height >= wide.leadMin + PAGE_GAP + wide.rowHeight) {
    return "wide"
  }
  if (height >= short.leadMin + PAGE_GAP + short.rowHeight) {
    return "short"
  }
  return "band"
}

/** The columns `count` secondary cards stand in: as many as there are, so that no page has a hole. */
export const columnsFor = (kind, count) => (kind === "portrait" ? 1 : Math.max(1, count))

/**
 * How a page holds its cards whole, from the heights they have at this width: the lead above a row
 * of cards (wide, short), above a column of them (portrait) or beside them (band). Where the lead
 * lies across the page its excerpt gives way before a story does ("tight").
 *
 * @param {{ kind: string, pageHeight: number }} layout as computePageLayout gives it
 * @param {{ lead: number, tightLead: number }} leadHeights with its excerpt and without
 * @param {number[]} secondaryHeights each at the columns `columnsFor` gives them
 * @returns {"full" | "tight" | null} null when the cards do not fit
 */
export const fitPage = ({ kind, pageHeight }, { lead, tightLead }, secondaryHeights) => {
  const tallest = Math.max(0, ...secondaryHeights)
  // Half a pixel for the fractions the browser rounds away.
  const fits = (leadHeight) => {
    if (kind === "band") {
      return Math.max(leadHeight, tallest) <= pageHeight + 0.5
    }
    if (secondaryHeights.length === 0) {
      return leadHeight <= pageHeight + 0.5
    }
    const rowGaps = (secondaryHeights.length - 1) * PAGE_LAYOUTS.portrait.rowGap
    const cards =
      kind === "portrait"
        ? secondaryHeights.reduce((sum, height) => sum + height, rowGaps)
        : tallest
    return leadHeight + PAGE_GAP + cards <= pageHeight + 0.5
  }
  if (fits(lead)) {
    return "full"
  }
  return kind !== "portrait" && fits(tightLead) ? "tight" : null
}

/**
 * @param {{ width: number, height: number,
 *   posture?: { desk?: boolean, portrait?: boolean, spread?: { hingeWidth: number } | null } }} area
 *   the page area in CSS pixels (on a spread, both pages and the hinge between them); `portrait`
 *   is the window's orientation, `desk` the laptop posture's top half
 * @returns {{ kind: string, pagesPerView: number, pageWidth: number, pageHeight: number,
 *   secondaries: number, slots: number, rowHeight: number }}
 */
export const computePageLayout = ({ height, posture = {}, width }) => {
  const spread = posture.spread ?? null
  const pagesPerView = spread ? 2 : 1
  const pageWidth = Math.max(0, spread ? (width - spread.hingeWidth) / 2 : width)
  const pageHeight = Math.max(0, height)
  const kind = pickKind({
    desk: Boolean(posture.desk),
    height: pageHeight,
    portrait: Boolean(posture.portrait),
    width: pageWidth,
  })

  let secondaries
  let rowHeight = 0
  if (kind === "portrait") {
    const { excerptFrom, excerptHeight, leadMin, max, min, rowGap } = PAGE_LAYOUTS.portrait
    rowHeight = PAGE_LAYOUTS.portrait.rowHeight
    const lead = leadMin + (pageHeight >= excerptFrom ? excerptHeight : 0)
    const rows = Math.floor((pageHeight - lead - PAGE_GAP + rowGap) / (rowHeight + rowGap))
    secondaries = clamp(rows, min, max)
  } else if (kind === "band") {
    const { cardMinWidth, leadMinWidth, leadShare, max, min } = PAGE_LAYOUTS.band
    const leadWidth = Math.max(leadMinWidth, pageWidth * leadShare)
    secondaries = clamp(fitColumns(pageWidth - leadWidth - PAGE_GAP, cardMinWidth), min, max)
  } else {
    const layout = PAGE_LAYOUTS[kind]
    rowHeight = layout.rowHeight
    secondaries = clamp(fitColumns(pageWidth, layout.cardMinWidth), layout.min, layout.max)
  }

  return {
    kind,
    pagesPerView,
    pageWidth,
    pageHeight,
    secondaries,
    slots: secondaries + 1,
    rowHeight,
  }
}
