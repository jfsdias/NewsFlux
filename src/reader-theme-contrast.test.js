/* eslint import/extensions: off -- Native Node ESM tests require explicit file extensions. */
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import test from "node:test"

import {
  getReaderTheme,
  READER_LINE_HEIGHTS,
  READER_THEME_AUTO,
  READER_THEME_OPTIONS,
  READER_THEMES,
} from "./utils/reader-themes.js"

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8")
const themesCss = read("components/Article/ReaderThemes.css")
const typographyCss = read("components/Article/ReaderTypography.css")
const colorsSource = read("utils/colors.js")

// The bottom bar and the sheets are portaled out of .article-container and share its palettes.
const SCOPE = ":is(.article-container, .reader-action-bar, .reader-sheet, .reader-speech)"

// Custom properties of every rule whose selector list contains this selector, merged in file order.
const readBlock = (selector) => {
  const declarations = {}
  let found = false
  for (const [, selectors, body] of themesCss
    .replaceAll(/\/\*[\s\S]*?\*\//g, "")
    .matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (
      !selectors
        .split(/,(?![^()]*\))/)
        .some(
          (candidate) =>
            candidate
              .replaceAll(/\s+/g, " ")
              .replace("( ", "(")
              .replace(" )", ")")
              .trim()
              .replace(SCOPE, ".article-container") === selector,
        )
    ) {
      continue
    }
    found = true
    for (const [, name, value] of body.matchAll(/(--[\w-]+):\s*([^;]+);/g)) {
      declarations[name] = value.trim()
    }
  }
  assert.ok(found, `Missing block ${selector}`)
  return declarations
}

const THEME_NAMES = READER_THEMES.filter((name) => name !== READER_THEME_AUTO)
const palettes = Object.fromEntries(
  THEME_NAMES.map((name) => [name, readBlock(`.article-container[data-reader-theme="${name}"]`)]),
)
const DARK_THEMES = new Set(["dark", "black", "warm-night"])

const parseColor = (value) => {
  const short = /^#([\da-f])([\da-f])([\da-f])$/i.exec(value)
  if (short) {
    return parseColor(
      `#${short
        .slice(1)
        .map((digit) => digit + digit)
        .join("")}`,
    )
  }
  const hex = /^#([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i.exec(value)
  if (hex) {
    return { rgb: hex.slice(1).map((part) => Number.parseInt(part, 16)), alpha: 1 }
  }
  const rgb = /^rgb\((\d+) (\d+) (\d+)(?: \/ (\d+)%)?\)$/.exec(value)
  if (rgb) {
    return { rgb: rgb.slice(1, 4).map(Number), alpha: rgb[4] === undefined ? 1 : rgb[4] / 100 }
  }
  throw new Error(`Unsupported colour value: ${value}`)
}

const rgbOf = (value) => parseColor(value).rgb
const flatten = (foreground, background) => {
  const top = parseColor(foreground)
  return top.rgb.map((channel, index) =>
    Math.round(channel * top.alpha + background[index] * (1 - top.alpha)),
  )
}
const luminance = (rgb) => {
  const [r, g, b] = rgb.map((channel) => {
    const value = channel / 255
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
const ratio = (first, second) => {
  const [lighter, darker] = [luminance(first), luminance(second)].toSorted((a, b) => b - a)
  return (lighter + 0.05) / (darker + 0.05)
}
const mixWithWhite = (accent, share) =>
  rgbOf(accent).map((channel) => Math.round(channel * share + 255 * (1 - share)))

const SURFACES = ["--nf-surface-content", "--nf-surface-elevated", "--nf-surface-raised"]
const accentsOf = (polarity) =>
  [
    ...colorsSource.matchAll(
      new RegExp(String.raw`${polarity}: \{\s*accent: "(#[\dA-F]{6})"`, "g"),
    ),
  ].map(([, value]) => value)

for (const name of THEME_NAMES) {
  const theme = palettes[name]

  test(`reader theme ${name}: body and headings reach 7:1, secondary text 4.5:1, on every surface`, () => {
    for (const surface of SURFACES) {
      for (const token of ["--nf-reader-text", "--nf-text-primary"]) {
        const value = ratio(rgbOf(theme[token]), rgbOf(theme[surface]))
        assert.ok(value >= 7, `${name} ${token} on ${surface} is ${value.toFixed(2)}:1`)
      }
      for (const token of ["--nf-text-secondary", "--nf-text-tertiary", "--nf-text-muted"]) {
        const value = ratio(rgbOf(theme[token]), rgbOf(theme[surface]))
        assert.ok(value >= 4.5, `${name} ${token} on ${surface} is ${value.toFixed(2)}:1`)
      }
    }
  })

  test(`reader theme ${name}: the chips are readable and outlined against the page`, () => {
    // ReaderChrome.css paints the chips with text-secondary on surface-raised and a separator-strong border.
    const chip = rgbOf(theme["--nf-surface-raised"])
    assert.ok(ratio(rgbOf(theme["--nf-text-secondary"]), chip) >= 4.5, `${name} chip text`)
    assert.ok(
      ratio(rgbOf(theme["--nf-separator-strong"]), rgbOf(theme["--nf-surface-content"])) >= 3,
      `${name} chip outline against the page`,
    )
  })

  test(`reader theme ${name}: body sits between primary and secondary, disabled below muted`, () => {
    const content = rgbOf(theme["--nf-surface-content"])
    const strength = (token) => ratio(rgbOf(theme[token]), content)
    assert.ok(strength("--nf-reader-text") <= strength("--nf-text-primary"))
    assert.ok(strength("--nf-reader-text") >= strength("--nf-text-secondary"))
    assert.ok(strength("--nf-text-disabled") < strength("--nf-text-muted"))
  })

  test(`reader theme ${name}: strong separators are visible (3:1) and no token is pure white text`, () => {
    for (const surface of SURFACES) {
      const value = ratio(rgbOf(theme["--nf-separator-strong"]), rgbOf(theme[surface]))
      assert.ok(value >= 3, `${name} strong separator on ${surface} is ${value.toFixed(2)}:1`)
    }
    if (DARK_THEMES.has(name)) {
      for (const token of ["--nf-text-primary", "--nf-reader-text"]) {
        assert.notEqual(luminance(rgbOf(theme[token])), 1, `${name} ${token} must not be #fff`)
      }
    }
  })

  test(`reader theme ${name}: glass chrome keeps primary text at 4.5:1 over white and black photos`, () => {
    const brightness = Number(theme["--nf-glass-brightness"] ?? 1)
    for (const photo of [255, 0]) {
      const backdrop = Array.from({ length: 3 }, () => Math.round(photo * brightness))
      const value = ratio(
        rgbOf(theme["--nf-text-primary"]),
        flatten(theme["--nf-glass-fill"], backdrop),
      )
      assert.ok(
        value >= 4.5,
        `${name} primary on the glass fill over ${photo} is ${value.toFixed(2)}:1`,
      )
    }
  })

  test(`reader theme ${name}: the swatch previews the palette`, () => {
    const swatch = getReaderTheme(name)
    assert.deepEqual(rgbOf(swatch.background), rgbOf(theme["--nf-surface-content"]))
    assert.deepEqual(rgbOf(swatch.text), rgbOf(theme["--nf-reader-text"]))
    assert.equal(swatch.isDark, DARK_THEMES.has(name))
  })
}

test("Black is true #000 with surfaces and borders for separation", () => {
  assert.equal(palettes.black["--nf-surface-content"], "#000")
  assert.notEqual(palettes.black["--nf-surface-elevated"], "#000")
  assert.ok(luminance(rgbOf(palettes.black["--nf-surface-raised"])) > 0)
  assert.equal(palettes.black["--shadow"], "none")
})

test("links in every accent family reach 4.5:1 on content in each reader theme", () => {
  for (const [name, theme] of Object.entries(palettes)) {
    const content = rgbOf(theme["--nf-surface-content"])
    const swatch = getReaderTheme(name)
    const bodyLink = rgbOf(swatch.link ?? swatch.text)
    const families = accentsOf(swatch.isDark ? "dark" : "light")
    assert.equal(families.length, 6)
    for (const accent of families) {
      assert.ok(ratio(bodyLink, content) >= 4.5)
      if (!swatch.link) {
        assert.notDeepEqual(bodyLink, rgbOf(accent))
      }
    }
    if (!theme["--nf-accent-text"].startsWith("color-mix")) {
      const fixed = theme["--nf-accent-text"]
      if (fixed.startsWith("#")) {
        assert.ok(ratio(rgbOf(fixed), content) >= 4.5, `${name} fixed link colour`)
        continue
      }
    }
    const polarity = DARK_THEMES.has(name) ? "dark" : "light"
    const accents = accentsOf(polarity)
    assert.equal(accents.length, 6, "six accent families")
    for (const accent of accents) {
      const link =
        polarity === "dark" && theme["--nf-accent-text"].includes("55%")
          ? mixWithWhite(accent, 0.55)
          : rgbOf(accent)
      const value = ratio(link, content)
      assert.ok(value >= 4.5, `${name} link ${accent} is ${value.toFixed(2)}:1`)
    }
  }
})

test("the source and folder chips take reader tokens", () => {
  const chrome = read("components/Article/ReaderChrome.css")
  const rule =
    chrome.match(/\.article-content \.article-chips \.article-chip \{[^}]*\}/u)?.[0] ?? ""
  assert.match(rule, /color: var\(--nf-text-secondary\)/u)
  assert.match(rule, /background-color: var\(--nf-surface-raised\)/u)
  assert.match(rule, /border: 1px solid var\(--nf-separator-strong\)/u)
})

test("auto adds no override and unknown values are not themes", () => {
  assert.equal(getReaderTheme(READER_THEME_AUTO), null)
  assert.equal(getReaderTheme("neon"), null)
  assert.equal(READER_THEME_OPTIONS[0].value, READER_THEME_AUTO)
  assert.deepEqual(THEME_NAMES, ["light", "sepia", "dark", "black", "warm-night"])
})

test("reader themes honour prefers-contrast and prefers-reduced-transparency", () => {
  assert.ok(themesCss.includes("@media (prefers-contrast: more)"))
  assert.ok(themesCss.includes("@media (prefers-reduced-transparency: reduce)"))
  assert.ok(themesCss.includes("--nf-reader-text: var(--nf-text-primary)"))
})

test("line height choices keep leading at or above 1.5 and the default adds nothing", () => {
  assert.deepEqual(READER_LINE_HEIGHTS, ["compact", "default", "relaxed"])
  const compact = /data-reader-leading="compact"\] \{\s*--reader-leading: ([\d.]+)/.exec(
    typographyCss,
  )
  const relaxed = /data-reader-leading="relaxed"\] \{\s*--reader-leading: ([\d.]+)/.exec(
    typographyCss,
  )
  assert.ok(Number(compact[1]) >= 1.5)
  assert.ok(Number(relaxed[1]) > 1.7)
  assert.ok(!typographyCss.includes('data-reader-leading="default"'))
})

test("hyphenation needs a known article language and the narrow tier", () => {
  const rule = typographyCss.slice(typographyCss.indexOf("hyphens: auto") - 400)
  assert.ok(rule.includes(".article-container[lang]"))
  assert.equal(typographyCss.match(/hyphens: auto/g).length, 1)
  assert.ok(typographyCss.includes("text-wrap: pretty"))
  assert.ok(typographyCss.includes("text-wrap: balance"))
})
