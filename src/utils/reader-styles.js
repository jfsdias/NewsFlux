// Ready-made reading styles for the "Aa" sheet. A style is a value for every reading setting it
// covers and nothing else: choosing one only sets them, and the style in use is found by comparing.
export const READER_STYLE_SETTINGS = Object.freeze([
  "articleWidth",
  "fontFamily",
  "fontSize",
  "readerLineHeight",
  "readerTheme",
])

const SYSTEM_FONT = "system-ui"
const BOOK_FONT = "'Source Serif Pro', serif"

export const READER_STYLES = Object.freeze([
  {
    key: "standard",
    settings: {
      articleWidth: 69,
      fontFamily: SYSTEM_FONT,
      fontSize: 1.125,
      readerLineHeight: "default",
      readerTheme: "auto",
    },
  },
  {
    key: "compact",
    settings: {
      articleWidth: 69,
      fontFamily: SYSTEM_FONT,
      fontSize: 1,
      readerLineHeight: "compact",
      readerTheme: "auto",
    },
  },
  {
    key: "comfortable",
    settings: {
      articleWidth: 69,
      fontFamily: SYSTEM_FONT,
      fontSize: 1.3,
      readerLineHeight: "relaxed",
      readerTheme: "auto",
    },
  },
  {
    key: "book",
    settings: {
      articleWidth: 69,
      fontFamily: BOOK_FONT,
      fontSize: 1.2,
      readerLineHeight: "relaxed",
      readerTheme: "sepia",
    },
  },
  {
    key: "night",
    settings: {
      articleWidth: 69,
      fontFamily: BOOK_FONT,
      fontSize: 1.2,
      readerLineHeight: "relaxed",
      readerTheme: "warm-night",
    },
  },
  {
    key: "focus",
    settings: {
      articleWidth: 55,
      fontFamily: SYSTEM_FONT,
      fontSize: 1.2,
      readerLineHeight: "relaxed",
      readerTheme: "black",
    },
  },
])

const pickReaderStyle = (settings) =>
  Object.fromEntries(READER_STYLE_SETTINGS.map((name) => [name, settings[name]]))

// Settings are stored with two decimals, so the default size (1.125) comes back as 1.13.
const isSameValue = (first, second) =>
  typeof first === "number" ? Math.abs(first - second) < 0.01 : first === second

export const isSameReaderStyle = (first, second) =>
  READER_STYLE_SETTINGS.every((name) => isSameValue(first[name], second[name]))

/** The key of the ready-made style these settings are, or null when the reader made their own. */
export const findReaderStyle = (settings) =>
  READER_STYLES.find((style) => isSameReaderStyle(style.settings, settings))?.key ?? null

const isResizedStyle = (settings) =>
  READER_STYLES.some((style) =>
    isSameReaderStyle(style.settings, { ...settings, fontSize: style.settings.fontSize }),
  )

/**
 * The settings to save when a style, ready-made or the reader's own, is chosen. Choices made by hand
 * would be gone after one tap, so they are kept as the reader's own style, to go back to. A
 * ready-made style in another size does not take the place of an own style already kept.
 */
export const chooseReaderStyle = (settings, chosen) => {
  const own = settings.readerOwnStyle
  const isMadeByHand = own ? !isResizedStyle(settings) : findReaderStyle(settings) === null
  return { ...chosen, readerOwnStyle: isMadeByHand ? pickReaderStyle(settings) : own }
}
