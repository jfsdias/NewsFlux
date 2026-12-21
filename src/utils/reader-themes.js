// Reader themes: a colour scheme for the reading surface that is independent of the app's light/dark
// mode. The palettes live in ReaderThemes.css (scoped by data-reader-theme); the swatch colours here
// preview them and give the status bar its colour, and src/reader-theme-contrast.test.js keeps both in sync.
export const READER_THEME_AUTO = "auto"

export const READER_THEME_OPTIONS = Object.freeze([
  { value: READER_THEME_AUTO, labelKey: "reader_chrome.theme_auto" },
  {
    value: "light",
    labelKey: "reader_chrome.theme_light",
    background: "#ffffff",
    text: "#3e4856",
    isDark: false,
  },
  {
    value: "sepia",
    labelKey: "reader_chrome.theme_sepia",
    background: "#f4ecd8",
    text: "#45392a",
    link: "#8a3a0f",
    isDark: false,
  },
  {
    value: "dark",
    labelKey: "reader_chrome.theme_dark",
    background: "#181818",
    text: "#cfcdc9",
    isDark: true,
  },
  {
    value: "black",
    labelKey: "reader_chrome.theme_black",
    background: "#000000",
    text: "#d2d0cd",
    isDark: true,
  },
  {
    value: "warm-night",
    labelKey: "reader_chrome.theme_warm_night",
    background: "#15110c",
    text: "#cdbfa6",
    link: "#e0a35f",
    isDark: true,
  },
])

export const READER_THEMES = Object.freeze(READER_THEME_OPTIONS.map(({ value }) => value))

export const getReaderTheme = (value) =>
  READER_THEME_OPTIONS.find((option) => option.value === value && option.background) ?? null

export const READER_LINE_HEIGHT_OPTIONS = Object.freeze([
  { value: "compact", labelKey: "reader_chrome.leading_compact" },
  { value: "default", labelKey: "reader_chrome.leading_default" },
  { value: "relaxed", labelKey: "reader_chrome.leading_relaxed" },
])

export const READER_LINE_HEIGHTS = Object.freeze(
  READER_LINE_HEIGHT_OPTIONS.map(({ value }) => value),
)
