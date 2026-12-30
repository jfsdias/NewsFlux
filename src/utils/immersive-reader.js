/**
 * Immersive reader: pure rules for the link colour, the wide-screen presentation, the side rail and
 * the pull to the next story (docs/design/immersive-reader.md). No DOM here; the components and
 * hooks read these.
 */

// Node's direct unit runner requires the extension; Vite resolves the same module.
// eslint-disable-next-line import/extensions
import { contrastRatio, hexToRgb, oklchToSrgb, rgbToHex } from "./card-tint.js"
// eslint-disable-next-line import/extensions
import { RAIL_CELL_HEIGHT } from "./rail-cell.js"

/** Links need WCAG AA (4.5:1) on the page, like the rest of the text. */
export const READER_MIN_CONTRAST = 4.5
const LINK_C_MAX = 0.11

const clamp = (value, min, max) => Math.min(max, Math.max(min, value))

export const WIDE_SCREEN_MODES = Object.freeze(["fill", "bars", "blurred"])
export const DEFAULT_WIDE_SCREEN_MODE = "fill"
/** Below this reader width the column already spans the screen, so every mode looks like Fill. */
export const WIDE_SCREEN_MIN_WIDTH = 820

/**
 * The wide-screen presentation actually shown: the chosen one once the reader is wide enough,
 * otherwise "fill". "blurred" needs an image to blur and a display that allows transparency;
 * without either it shows as "fill" too.
 *
 * @param {{ mode?: string, readerWidth: number, hasImage?: boolean, reducedTransparency?: boolean }} params
 * @returns {"fill" | "bars" | "blurred"}
 */
export const resolveWideScreenMode = ({
  hasImage = true,
  mode,
  readerWidth,
  reducedTransparency = false,
}) => {
  const chosen = WIDE_SCREEN_MODES.includes(mode) ? mode : DEFAULT_WIDE_SCREEN_MODE
  if (!Number.isFinite(readerWidth) || readerWidth < WIDE_SCREEN_MIN_WIDTH) {
    return DEFAULT_WIDE_SCREEN_MODE
  }
  if (chosen === "blurred" && (!hasImage || reducedTransparency)) {
    return DEFAULT_WIDE_SCREEN_MODE
  }
  return chosen
}

/**
 * The side rail, top to bottom: Next, Later (star), Read/unread, Fetch original content, Summarize
 * when this article can be summarized, Text, Share (or Open original where the system share sheet is
 * missing) and More last. The bottom bar holds the same, but Save (the star) sits at its trailing
 * end. Back stays its own button in the top corner; Previous and the rest live in More.
 *
 * @param {{ bar?: boolean, canSummarize?: boolean, canShare?: boolean }} params
 * @returns {Array<"next" | "star" | "status" | "fetch" | "summarize" | "text" | "share" | "open" | "more">}
 */
export const resolveReaderRailOrder = ({
  bar = false,
  canShare = false,
  canSummarize = false,
} = {}) => [
  "next",
  ...(bar ? [] : ["star"]),
  "status",
  "fetch",
  ...(canSummarize ? ["summarize"] : []),
  "text",
  canShare ? "share" : "open",
  "more",
  ...(bar ? ["star"] : []),
]

/** How far past the end (px) a pull must travel before letting go opens the next story. */
export const PULL_TO_NEXT_THRESHOLD = 96

/**
 * Progress of a pull past the end of the article. `distance` is how far the finger travelled up
 * since the pull began at the bottom; resistance halves it so the card follows the finger loosely.
 *
 * @param {{ distance: number, threshold?: number, atEnd: boolean, canNavigate: boolean }} params
 * @returns {{ progress: number, armed: boolean }}
 */
export const resolvePullToNext = ({
  atEnd,
  canNavigate,
  distance,
  threshold = PULL_TO_NEXT_THRESHOLD,
}) => {
  if (!atEnd || !canNavigate || !Number.isFinite(distance) || distance <= 0) {
    return { progress: 0, armed: false }
  }
  const progress = clamp(distance / 2 / threshold, 0, 1)
  return { progress, armed: progress >= 1 }
}

/**
 * The first-run coach mark shows once: on the immersive reader, until it has been seen.
 *
 * @param {{ immersive: boolean, seen: boolean }} params
 */
export const shouldShowReaderCoach = ({ immersive, seen }) => Boolean(immersive) && !seen

export const resolveBodyLinkColor = ({ storyHue, themeLink, bodyBg, themeLinkLightness }) => {
  if (!Number.isFinite(storyHue)) {
    return themeLink
  }
  const link = rgbToHex(oklchToSrgb({ l: themeLinkLightness, c: LINK_C_MAX, h: storyHue }))
  return contrastRatio(hexToRgb(link), hexToRgb(bodyBg)) >= READER_MIN_CONTRAST ? link : themeLink
}

// Readers up to this width, in windows taller than 480px, get the bottom bar. ImmersiveReader.css
// repeats the rule for the text's side padding.
const READER_BAR_MAX_WIDTH = 520
const READER_BAR_MIN_WINDOW_HEIGHT = 480
// The bar's own insets (10px), padding (4px) and border (1px) on both sides, less the 6px that
// fitReaderRail counts as the rail's insets.
const READER_BAR_CHROME = 24

export const isReaderBarLayout = ({ readerWidth, windowHeight }) =>
  readerWidth <= READER_BAR_MAX_WIDTH && windowHeight > READER_BAR_MIN_WINDOW_HEIGHT

export const getReaderBarRoom = (readerWidth) => readerWidth - READER_BAR_CHROME

// Kept in this order while there is room; Next, Text and More never fold, nor does Save in the bar.
const FOLDABLE = ["star", "status", "summarize", "fetch", "share", "open"]

const splitRail = (order, foldable, room) => {
  const overflow = foldable.filter((key) => order.includes(key)).slice(Math.max(0, room))
  return { visible: order.filter((key) => !overflow.includes(key)), overflow }
}

/**
 * Which actions stay on the rail or bar of this length, and which fold into More.
 *
 * At minimum density a slot uses 44px and a 2px gap, with 3px at either edge. In the bar, `pillWidth`
 * (the width of the labelled Save button) makes Save a pill: the other buttons then need 44px each
 * and no gap. When the pill would not fit beside Next, Text and More, Save is a round button.
 *
 * @param {string[]} order
 * @param {number} length
 * @param {{ bar?: boolean, pillWidth?: number }} [options]
 * @returns {{ visible: string[], overflow: string[], pill: boolean }}
 */
export const fitReaderRail = (order, length, { bar = false, pillWidth = 0 } = {}) => {
  const slots = Math.max(3, Math.floor((length - 4) / 46))
  if (!bar) {
    return { ...splitRail(order, FOLDABLE, slots - 3), pill: false }
  }
  const foldable = FOLDABLE.filter((key) => key !== "star")
  // The bar's content is 6px narrower than its length (see above); Next, Text and More come first.
  const beside = Math.floor((length - 6 - pillWidth) / 44)
  if (pillWidth > 0 && order.includes("star") && beside >= 3) {
    return { ...splitRail(order, foldable, beside - 3), pill: true }
  }
  return { ...splitRail(order, foldable, slots - 4), pill: false }
}

// With words, the order in which actions leave the side rail for More, last first: Share or Open,
// Fetch, Status, Summarize. Next, Save, Text and More stay.
const WORDED_FOLDABLE = ["summarize", "status", "fetch", "share", "open"]
// The least space between two cells.
const WORDED_GAP = 4

/**
 * The side rail with a word under every button: which actions stay in this height, and the space
 * between their cells (8px, or 4 where only that lets them in). Null where not even the four that
 * never fold fit with their words: then no button has one, and fitReaderRail decides.
 *
 * @param {string[]} order
 * @param {number} room
 * @returns {{ visible: string[], overflow: string[], gap: number } | null}
 */
export const fitWordedRail = (order, room) => {
  const slots = Math.floor((room + WORDED_GAP) / (RAIL_CELL_HEIGHT + WORDED_GAP))
  const fixed = order.filter((key) => !WORDED_FOLDABLE.includes(key)).length
  if (slots < fixed) {
    return null
  }
  const { visible, overflow } = splitRail(order, WORDED_FOLDABLE, slots - fixed)
  const loose = visible.length * (RAIL_CELL_HEIGHT + 8) - 8
  return { visible, overflow, gap: loose <= room ? 8 : WORDED_GAP }
}
