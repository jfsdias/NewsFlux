/**
 * Immersive reader: pure rules for the hero tint, the wide-screen presentation, the side rail and
 * the pull to the next story (docs/design/immersive-reader.md). No DOM here; the components and
 * hooks read these.
 */

// Node's direct unit runner requires the extension; Vite resolves the same module.
// eslint-disable-next-line import/extensions
import { contrastRatio, hexToRgb, oklchToSrgb, rgbToHex, srgbToOklch } from "./card-tint.js"

/** Body text needs WCAG AA (4.5:1) on the tint; the clamp below keeps every text role above it. */
export const READER_MIN_CONTRAST = 4.5

/*
 * Reading backgrounds per polarity. Dark: a deep, muted tone of the image (OKLCH L 0.17–0.235, a
 * little darker than the Catch up card so a long read stays calm). Light: a pale wash of the same
 * hue (L 0.95–0.97) so the page still reads as paper.
 */
const POLARITIES = {
  dark: {
    lMin: 0.17,
    lMax: 0.235,
    lShift: -0.05,
    cMax: 0.045,
    step: -0.01,
    text: "#ECE6DC",
    muted: "#B8B0A4",
    linkL: 0.83,
  },
  light: {
    lMin: 0.95,
    lMax: 0.97,
    lShift: 0,
    cMax: 0.022,
    step: 0.005,
    text: "#1F1B16",
    muted: "#5C554C",
    linkL: 0.47,
  },
}
const LINK_C_MAX = 0.11
const MAX_STEPS = 40

const clamp = (value, min, max) => Math.min(max, Math.max(min, value))

const toOklch = (colour) => {
  if (typeof colour === "string") {
    return srgbToOklch(hexToRgb(colour))
  }
  if (Array.isArray(colour)) {
    return srgbToOklch(colour)
  }
  return colour
}

/**
 * The reading background and its text colours for a tint (a hex string, an sRGB triplet or an
 * OKLCH object) in one polarity. Lightness and chroma are clamped to the polarity's range, then
 * the background is stepped further from the text until body text, muted text (source, author,
 * captions) and links all reach 4.5:1. Returns hex colours plus the measured contrast ratios.
 *
 * @param {string | number[] | { l: number, c: number, h: number }} tint
 * @param {"dark" | "light"} [polarity]
 */
export const deriveReaderTint = (tint, polarity = "dark") => {
  const rules = POLARITIES[polarity] ?? POLARITIES.dark
  const source = toOklch(tint)
  const hue = source?.h ?? 0
  const chroma = Math.min(source?.c ?? 0, rules.cMax)
  let lightness = clamp((source?.l ?? 0.25) + rules.lShift, rules.lMin, rules.lMax)
  const linkOklch = {
    l: rules.linkL,
    c: Math.min(Math.max(chroma * 2.5, 0.06), LINK_C_MAX),
    h: hue,
  }
  let linkRgb = oklchToSrgb(linkOklch)
  const textRgb = hexToRgb(rules.text)
  const mutedRgb = hexToRgb(rules.muted)

  let backgroundRgb = oklchToSrgb({ l: lightness, c: chroma, h: hue })
  const measure = () => ({
    text: contrastRatio(backgroundRgb, textRgb),
    muted: contrastRatio(backgroundRgb, mutedRgb),
    link: contrastRatio(backgroundRgb, linkRgb),
  })
  let contrast = measure()
  for (
    let step = 0;
    step < MAX_STEPS &&
    Math.min(contrast.text, contrast.muted, contrast.link) < READER_MIN_CONTRAST;
    step += 1
  ) {
    lightness = clamp(lightness + rules.step, 0, 1)
    backgroundRgb = oklchToSrgb({ l: lightness, c: chroma, h: hue })
    contrast = measure()
  }
  // A link that still falls short (a vivid hue) gives up chroma until it reads.
  for (let step = 0; step < MAX_STEPS && contrast.link < READER_MIN_CONTRAST; step += 1) {
    linkOklch.c = Math.max(0, linkOklch.c - 0.01)
    linkOklch.l = clamp(linkOklch.l + (polarity === "light" ? -0.01 : 0.01), 0, 1)
    linkRgb = oklchToSrgb(linkOklch)
    contrast = measure()
  }

  return {
    background: rgbToHex(backgroundRgb),
    text: rules.text,
    muted: rules.muted,
    link: rgbToHex(linkRgb),
    contrast,
  }
}

/** Both polarities at once: CSS picks the one the reader is showing. */
export const deriveReaderTints = (tint) => ({
  dark: deriveReaderTint(tint, "dark"),
  light: deriveReaderTint(tint, "light"),
})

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
