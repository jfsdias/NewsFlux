// A source's own colour (DESIGN.md §2.3): taken from its icon, or picked by the reader, or off.
// Pure helpers only: no I/O, no store imports. Native Node ESM tests import this directly.
/* eslint-disable import/extensions -- Native Node ESM tests import sibling helpers directly. */
import { pickDominantColor, tintFromHue, tintFromRgb } from "./card-tint.js"
/* eslint-enable import/extensions */

export const SOURCE_TINT_AUTO = "auto"
const SOURCE_TINT_OFF = "off"
/** The colours the reader can give a source, by their OKLCH hue. */
export const SOURCE_TINT_HUES = Object.freeze({
  red: 27,
  orange: 60,
  green: 150,
  teal: 200,
  blue: 262,
  pink: 345,
})
export const SOURCE_TINT_CHOICES = Object.freeze([
  SOURCE_TINT_AUTO,
  ...Object.keys(SOURCE_TINT_HUES),
  SOURCE_TINT_OFF,
])

// Below this share of the drawn pixels, an icon's colour is a detail, not the colour of the source.
const MIN_COLOURED_SHARE = 0.04

const isStoredChoice = (choice) =>
  choice === SOURCE_TINT_OFF || Object.hasOwn(SOURCE_TINT_HUES, choice)
const isFeedKey = (key) => /^[1-9]\d*$/.test(key)

/**
 * The `sourceTints` setting: a feed id with the reader's choice. "Automatic" is the absence of an
 * entry. A valid map keeps its identity so selectors only notify when a choice actually changes.
 */
export const sanitizeSourceTints = (value, fallback = {}) => {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return fallback
  }
  const entries = Object.entries(value)
  const valid = entries.filter(
    ([key, choice]) => isFeedKey(key) && typeof choice === "string" && isStoredChoice(choice),
  )
  return valid.length === entries.length ? value : Object.fromEntries(valid)
}

export const getSourceTintChoice = (sourceTints, feedId) =>
  sourceTints?.[feedId] ?? SOURCE_TINT_AUTO

export const setSourceTintChoice = (sourceTints, feedId, choice) => {
  const { [feedId]: _previous, ...rest } = sourceTints ?? {}
  return isStoredChoice(choice) ? { ...rest, [feedId]: choice } : rest
}

/** The key colour of an icon's RGBA pixels; null for a black, white, grey or empty icon. */
export const pickIconColor = (data) => {
  let coloured = 0
  let drawn = 0
  for (let index = 0; index + 3 < (data?.length ?? 0); index += 4) {
    if (data[index + 3] < 128) {
      continue
    }
    drawn += 1
    const channels = [data[index], data[index + 1], data[index + 2]]
    if (Math.max(...channels) - Math.min(...channels) >= 24) {
      coloured += 1
    }
  }
  return drawn > 0 && coloured / drawn >= MIN_COLOURED_SHARE ? pickDominantColor(data) : null
}

/**
 * The source's colours (see `describeTint` in card-tint), or null when it has none: turned off by
 * the reader, or an icon without a colour of its own.
 */
export const resolveSourceTint = (choice, iconRgb) => {
  if (choice === SOURCE_TINT_OFF) {
    return null
  }
  if (Object.hasOwn(SOURCE_TINT_HUES, choice)) {
    return tintFromHue(SOURCE_TINT_HUES[choice])
  }
  return iconRgb ? tintFromRgb(iconRgb) : null
}
