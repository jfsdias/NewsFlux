/**
 * Morning Edition card tint: a deep, quiet colour taken from a story's hero image (or, without
 * one, from its feed), so each card reads as a printed photograph lying on the paper.
 *
 * Pure functions only (no DOM): the canvas sampling lives in useCardTint. Colours are sRGB
 * triplets of 0–255 integers; OKLCH is { l: 0–1, c: ≥ 0, h: degrees }.
 */

export const TINT_L_MIN = 0.22
export const TINT_L_MAX = 0.3
export const TINT_C_MAX = 0.06
export const ON_TINT_LIGHT = "#F6EFE4"
export const ON_TINT_DARK = "#17120E"
const MIN_TEXT_CONTRAST = 4.5
const ACCENT_L = 0.78
const ACCENT_C_MAX = 0.1
// The light theme's tile tint: the same hue as a pale wash behind dark text.
const LIGHT_TINT_L = 0.955
export const LIGHT_TINT_C_MAX = 0.03

// Six quiet tints for stories without a usable image, picked by feed id: same depth as a clamped
// image tint, hues spread across the accent families.
const FALLBACK_TINTS = Object.freeze([
  { l: 0.27, c: 0.05, h: 29 },
  { l: 0.27, c: 0.05, h: 60 },
  { l: 0.27, c: 0.05, h: 150 },
  { l: 0.27, c: 0.05, h: 204 },
  { l: 0.27, c: 0.05, h: 264 },
  { l: 0.27, c: 0.05, h: 330 },
])

// A pixel is "grey" (no usable key colour) below this spread between its channels.
const GREY_CHROMA = 24
const MIN_ALPHA = 128

const clamp = (value, min, max) => Math.min(max, Math.max(min, value))

const toLinear = (channel) => {
  const value = channel / 255
  return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
}

const fromLinear = (value) => {
  const encoded = value <= 0.0031308 ? value * 12.92 : 1.055 * value ** (1 / 2.4) - 0.055
  return Math.round(clamp(encoded, 0, 1) * 255)
}

/** sRGB (0–255) → OKLCH, using Björn Ottosson's OKLab matrices. */
export const srgbToOklch = ([red, green, blue]) => {
  const r = toLinear(red)
  const g = toLinear(green)
  const b = toLinear(blue)
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  const lightness = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s
  const a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s
  const bAxis = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s
  const chroma = Math.hypot(a, bAxis)
  const hue = chroma < 1e-4 ? 0 : (Math.atan2(bAxis, a) * 180) / Math.PI
  return { l: lightness, c: chroma, h: (hue + 360) % 360 }
}

/** OKLCH → sRGB (0–255 integers); out-of-gamut channels are clipped. */
export const oklchToSrgb = ({ l: lightness, c: chroma, h: hue }) => {
  const radians = (hue * Math.PI) / 180
  const a = chroma * Math.cos(radians)
  const b = chroma * Math.sin(radians)
  const l = (lightness + 0.3963377774 * a + 0.2158037573 * b) ** 3
  const m = (lightness - 0.1055613458 * a - 0.0638541728 * b) ** 3
  const s = (lightness - 0.0894841775 * a - 1.291485548 * b) ** 3
  return [
    fromLinear(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
    fromLinear(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
    fromLinear(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
  ]
}

/** Deep and quiet: L into 0.22–0.30, chroma capped at 0.06, hue kept. */
export const clampTint = ({ l, c, h }) => ({
  l: clamp(l, TINT_L_MIN, TINT_L_MAX),
  c: Math.min(c, TINT_C_MAX),
  h,
})

export const hexToRgb = (hex) => {
  const value = hex.replace("#", "")
  return [0, 2, 4].map((offset) => Number.parseInt(value.slice(offset, offset + 2), 16))
}

export const rgbToHex = (rgb) =>
  `#${rgb.map((channel) => channel.toString(16).padStart(2, "0").toUpperCase()).join("")}`

const relativeLuminance = (rgb) => {
  const [r, g, b] = rgb.map((channel) => toLinear(channel))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

/** WCAG 2 contrast ratio between two sRGB colours (1–21). */
export const contrastRatio = (first, second) => {
  const a = relativeLuminance(first)
  const b = relativeLuminance(second)
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
}

/** The cream text unless it would fall below 4.5:1 on this tint; then the dark ink. */
export const pickOnTint = (tintRgb) =>
  contrastRatio(tintRgb, hexToRgb(ON_TINT_LIGHT)) >= MIN_TEXT_CONTRAST
    ? ON_TINT_LIGHT
    : ON_TINT_DARK

const normalizeFeedIndex = (feedId) => {
  const id = Number(feedId)
  if (!Number.isFinite(id)) {
    return 0
  }
  const { length } = FALLBACK_TINTS
  return ((Math.trunc(id) % length) + length) % length
}

const describeTint = (oklch, source) => {
  const tintRgb = oklchToSrgb(oklch)
  return {
    tint: rgbToHex(tintRgb),
    onTint: pickOnTint(tintRgb),
    accent: rgbToHex(
      oklchToSrgb({ l: ACCENT_L, c: Math.min(oklch.c * 2, ACCENT_C_MAX), h: oklch.h }),
    ),
    lightTint: rgbToHex(
      oklchToSrgb({ l: LIGHT_TINT_L, c: Math.min(oklch.c, LIGHT_TINT_C_MAX), h: oklch.h }),
    ),
    source,
  }
}

/** A stable tint for a feed (no usable image): one of six, by feed id. */
export const fallbackTint = (feedId) =>
  describeTint(FALLBACK_TINTS[normalizeFeedIndex(feedId)], "feed")

/** A source's own colours: from the key colour of its icon, or from a hue the reader picked. */
export const tintFromRgb = (rgb) => describeTint(clampTint(srgbToOklch(rgb)), "source")
export const tintFromHue = (hue) => describeTint({ l: 0.27, c: 0.05, h: hue }, "source")

/**
 * The card's colours: from the image's key colour when there is one, clamped deep and quiet;
 * otherwise the feed's fallback. Returns hex `tint`, `onTint` (text), `accent`, `lightTint` (the
 * pale wash the light theme uses) and `source`.
 */
export const deriveCardTint = ({ rgb, feedId }) =>
  rgb ? describeTint(clampTint(srgbToOklch(rgb)), "image") : fallbackTint(feedId)

/**
 * The dominant non-grey colour of an RGBA pixel array (e.g. a 24×24 canvas sample): pixels are
 * bucketed by their top four bits per channel; the fullest bucket wins (the first one seen on a
 * tie) and its average is returned. Null when every pixel is grey or transparent.
 */
export const pickDominantColor = (data) => {
  if (!data || data.length < 4) {
    return null
  }
  const buckets = new Map()
  for (let index = 0; index + 3 < data.length; index += 4) {
    const red = data[index]
    const green = data[index + 1]
    const blue = data[index + 2]
    if (data[index + 3] < MIN_ALPHA) {
      continue
    }
    if (Math.max(red, green, blue) - Math.min(red, green, blue) < GREY_CHROMA) {
      continue
    }
    const key = ((red >> 4) << 8) | ((green >> 4) << 4) | (blue >> 4)
    const bucket = buckets.get(key)
    if (bucket) {
      bucket.count += 1
      bucket.red += red
      bucket.green += green
      bucket.blue += blue
    } else {
      buckets.set(key, { count: 1, red, green, blue })
    }
  }
  let best = /** @type {{ count: number, red: number, green: number, blue: number } | null} */ (
    null
  )
  for (const bucket of buckets.values()) {
    if (!best || bucket.count > best.count) {
      best = bucket
    }
  }
  if (!best) {
    return null
  }
  return [best.red, best.green, best.blue].map((sum) => Math.round(sum / best.count))
}
