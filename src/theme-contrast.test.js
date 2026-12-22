import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import test from "node:test"

const themeCss = readFileSync(new URL("theme.css", import.meta.url), "utf8")

// Reads the custom properties declared directly in one top-level theme block.
const readThemeBlock = (selector) => {
  const start = themeCss.indexOf(`${selector} {`)
  assert.notEqual(start, -1, `Missing theme block ${selector}`)
  const end = themeCss.indexOf("\n}", start)
  const block = themeCss.slice(start, end)
  return Object.fromEntries(
    [...block.matchAll(/^\s*(--nf-[\w-]+):\s*([^;]+);/gm)].map(([, name, value]) => [
      name,
      value.trim(),
    ]),
  )
}

const light = readThemeBlock("body")
const dark = { ...light, ...readThemeBlock('body[arco-theme="dark"]') }

const parseColor = (value) => {
  const shortHex = /^#([\da-f])([\da-f])([\da-f])$/i.exec(value)
  if (shortHex) {
    return parseColor(
      `#${shortHex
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

const flatten = (foreground, background) => {
  const top = parseColor(foreground)
  const bottom = parseColor(background)
  assert.equal(bottom.alpha, 1, `Backdrop ${background} must be opaque`)
  return top.rgb.map((channel, index) =>
    Math.round(channel * top.alpha + bottom.rgb[index] * (1 - top.alpha)),
  )
}

const luminance = (rgb) => {
  const [r, g, b] = rgb.map((channel) => {
    const value = channel / 255
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

const contrast = (first, second) => {
  const [lighter, darker] = [luminance(first), luminance(second)].toSorted((a, b) => b - a)
  return (lighter + 0.05) / (darker + 0.05)
}

const TEXT_TOKENS = ["--nf-text-secondary", "--nf-text-tertiary", "--nf-text-muted"]
const SURFACE_TOKENS = [
  "--nf-canvas",
  "--nf-surface-content",
  "--nf-surface-elevated",
  "--nf-surface-raised",
]

for (const [themeName, theme] of [
  ["light", light],
  ["dark", dark],
]) {
  const minimum = themeName === "dark" ? 7 : 4.5
  test(`${themeName} text tokens meet ${minimum}:1 on every content surface`, () => {
    for (const textToken of TEXT_TOKENS) {
      for (const surfaceToken of SURFACE_TOKENS) {
        const ratio = contrast(
          parseColor(theme[textToken]).rgb,
          parseColor(theme[surfaceToken]).rgb,
        )
        assert.ok(
          ratio >= minimum,
          `${themeName} ${textToken} on ${surfaceToken} is ${ratio.toFixed(2)}:1, below ${minimum}:1`,
        )
      }
    }
  })

  test(`${themeName} glass keeps secondary and accent labels readable over every app surface`, () => {
    // Floating bars and headers sit over app content. Labels use the primary token over arbitrary
    // photos (src/color-contrast.test.js); secondary text and the accent are checked over the app's
    // own surfaces.
    for (const surfaceToken of SURFACE_TOKENS) {
      const glass = flatten(theme["--nf-glass-fill"], theme[surfaceToken])
      for (const textToken of ["--nf-text-primary", "--nf-text-secondary", "--nf-accent"]) {
        const ratioValue = contrast(parseColor(theme[textToken]).rgb, glass)
        assert.ok(
          ratioValue >= 4.5,
          `${themeName} ${textToken} on glass over ${surfaceToken} is ${ratioValue.toFixed(2)}:1`,
        )
      }
    }
  })
}

// List views (docs/design/list-views.md): media labels and the text ladder on the list page and on
// row cards and tiles. Tokens that alias another token resolve through it.
const resolve = (theme, value) => {
  const alias = /^var\((--nf-[\w-]+)\)$/.exec(value)
  return alias ? resolve(theme, theme[alias[1]]) : value
}

for (const [themeName, theme] of [
  ["light", light],
  ["dark", dark],
]) {
  test(`${themeName} media labels and list text meet 4.5:1 on the list page and on cards`, () => {
    for (const surfaceToken of ["--nf-surface-list", "--nf-surface-card"]) {
      const surface = parseColor(resolve(theme, theme[surfaceToken])).rgb
      for (const textToken of [
        "--nf-text-primary",
        "--nf-text-secondary",
        "--nf-text-tertiary",
        "--nf-media-podcast",
        "--nf-media-video",
      ]) {
        const ratio = contrast(parseColor(resolve(theme, theme[textToken])).rgb, surface)
        assert.ok(
          ratio >= 4.5,
          `${themeName} ${textToken} on ${surfaceToken} is ${ratio.toFixed(2)}:1, below 4.5:1`,
        )
      }
    }
  })
}

test("dark secondary remains distinct from tertiary and the switch track keeps its ink", () => {
  assert.equal(dark["--nf-control-track-off"], "#9e9b96")
  assert.ok(
    contrast(
      parseColor(dark["--nf-text-secondary"]).rgb,
      parseColor(dark["--nf-text-tertiary"]).rgb,
    ) > 1.3,
  )
  assert.match(dark["--nf-accent-text"], /var\(--nf-accent\) 55%, #fff/)
})
