/**
 * Immersive reader: pure rules for the link colour, the wide-screen presentation, the side rail and
 * the pull to the next story (docs/design/immersive-reader.md). No DOM here; the components and
 * hooks read these.
 */

// Node's direct unit runner requires the extension; Vite resolves the same module.
// eslint-disable-next-line import/extensions
import { contrastRatio, hexToRgb, oklchToSrgb, rgbToHex } from "./card-tint.js"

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
 * missing) and More last. Back stays its own button in the top corner; Previous and the rest
 * live in More.
 *
 * @param {{ canSummarize?: boolean, canShare?: boolean }} params
 * @returns {Array<"next" | "star" | "status" | "fetch" | "summarize" | "text" | "share" | "open" | "more">}
 */
export const resolveReaderRailOrder = ({ canShare = false, canSummarize = false } = {}) => [
  "next",
  "star",
  "status",
  "fetch",
  ...(canSummarize ? ["summarize"] : []),
  "text",
  canShare ? "share" : "open",
  "more",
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

// At minimum density a slot uses 44px and a 2px gap, with 3px at either edge.
export const fitReaderRail = (order, length) => {
  const capacity = Math.max(3, Math.floor((length - 4) / 46))
  const priority = ["star", "status", "summarize", "fetch", "share", "open"]
  const overflow = priority.filter((key) => order.includes(key)).slice(capacity - 3)
  return { visible: order.filter((key) => !overflow.includes(key)), overflow }
}
