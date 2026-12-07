import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import test from "node:test"

const themeCss = readFileSync(new URL("theme.css", import.meta.url), "utf8")
const typographyCss = readFileSync(
  new URL("components/Article/ReaderTypography.css", import.meta.url),
  "utf8",
)

// Custom properties declared directly in one top-level block (selector followed by " {").
const readBlock = (css, selector) => {
  const start = css.indexOf(`${selector} {`)
  assert.notEqual(start, -1, `Missing block ${selector}`)
  const body = css.slice(start, css.indexOf("\n}", start))
  return Object.fromEntries(
    [...body.matchAll(/^\s*(--[\w-]+):\s*([^;]+);/gm)].map(([, name, value]) => [
      name,
      value.trim(),
    ]),
  )
}

const light = readBlock(themeCss, "body")
const dark = { ...light, ...readBlock(themeCss, 'body[arco-theme="dark"]') }
const HIGH_CONTRAST = "@media (prefers-contrast: more)"
const highContrastBody = themeCss.slice(
  themeCss.indexOf(HIGH_CONTRAST),
  themeCss.indexOf("@media (forced-colors"),
)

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

const rgbOf = (value) => parseColor(value).rgb
const SURFACES = [
  "--nf-canvas",
  "--nf-surface-content",
  "--nf-surface-elevated",
  "--nf-surface-raised",
]
// Same mix as `--nf-accent-text`: color-mix(in srgb, accent 55%, #fff).
const mixWithWhite = (accent, share) =>
  rgbOf(accent).map((channel) => Math.round(channel * share + 255 * (1 - share)))

for (const [name, theme] of [
  ["light", light],
  ["dark", dark],
]) {
  test(`${name}: body and secondary text reach 4.5:1, tertiary and disabled 3:1, on every surface`, () => {
    for (const surface of SURFACES) {
      for (const token of ["--nf-text-primary", "--nf-reader-text", "--nf-text-secondary"]) {
        const value = ratio(rgbOf(theme[token]), rgbOf(theme[surface]))
        assert.ok(value >= 4.5, `${token} on ${surface} is ${value.toFixed(2)}:1`)
      }
      for (const token of ["--nf-text-tertiary", "--nf-text-disabled"]) {
        const value = ratio(rgbOf(theme[token]), rgbOf(theme[surface]))
        assert.ok(value >= 3, `${token} on ${surface} is ${value.toFixed(2)}:1`)
      }
    }
  })

  test(`${name}: reader text sits between primary and secondary strength`, () => {
    const content = rgbOf(theme["--nf-surface-content"])
    const strength = (token) => ratio(rgbOf(theme[token]), content)
    assert.ok(strength("--nf-reader-text") <= strength("--nf-text-primary"))
    assert.ok(strength("--nf-reader-text") >= strength("--nf-text-secondary"))
  })

  test(`${name}: disabled text stays visibly weaker than muted text`, () => {
    const content = rgbOf(theme["--nf-surface-content"])
    assert.ok(
      ratio(rgbOf(theme["--nf-text-disabled"]), content) <
        ratio(rgbOf(theme["--nf-text-muted"]), content),
    )
  })

  test(`${name}: solid danger label reaches 4.5:1`, () => {
    const value = ratio(rgbOf(theme["--nf-on-danger"]), rgbOf(theme["--nf-danger-solid"]))
    assert.ok(value >= 4.5, `danger label is ${value.toFixed(2)}:1`)
  })

  test(`${name}: glass chrome keeps primary text at 4.5:1 over white and black photos`, () => {
    const brightness = Number(theme["--nf-glass-brightness"])
    for (const photo of [255, 0]) {
      const backdrop = Array.from({ length: 3 }, () => Math.round(photo * brightness))
      const fill = flatten(theme["--nf-glass-fill"], backdrop)
      const value = ratio(rgbOf(theme["--nf-text-primary"]), fill)
      assert.ok(value >= 4.5, `primary on glass over ${photo} is ${value.toFixed(2)}:1`)
    }
  })
}

test("dark links (accent mixed 55% with white) reach 4.5:1 on content for the default accent", () => {
  const link = mixWithWhite(dark["--nf-accent"], 0.55)
  assert.match(dark["--nf-accent-text"], /color-mix\(in srgb, var\(--nf-accent\) 55%, #fff\)/)
  assert.ok(ratio(link, rgbOf(dark["--nf-surface-content"])) >= 7)
})

test("glass fills match the design values and dark glass dims its backdrop", () => {
  assert.equal(light["--nf-glass-fill"], "rgb(255 255 255 / 72%)")
  assert.equal(dark["--nf-glass-fill"], "rgb(45 52 60 / 70%)")
  assert.equal(dark["--nf-glass-brightness"], "0.8")
})

test("Arco tertiary and quaternary text roles are bridged in light", () => {
  assert.equal(light["--color-text-3"], "var(--nf-text-tertiary)")
  assert.equal(light["--color-text-4"], "var(--nf-text-muted)")
})

test("prefers-contrast: more solidifies glass and lifts secondary text and separators", () => {
  assert.ok(highContrastBody.startsWith(HIGH_CONTRAST))
  for (const declaration of [
    "--nf-glass-fill: var(--nf-glass-fill-solid)",
    "--nf-text-secondary: var(--nf-text-primary)",
    "--nf-text-tertiary: var(--nf-text-primary)",
    "--nf-reader-text: var(--nf-text-primary)",
    "--nf-separator-subtle: var(--nf-separator-strong)",
  ]) {
    assert.ok(highContrastBody.includes(declaration), `missing ${declaration}`)
  }
  for (const [name, theme] of [
    ["light", light],
    ["dark", dark],
  ]) {
    const value = ratio(rgbOf(theme["--nf-separator-strong"]), rgbOf(theme["--nf-surface-content"]))
    assert.ok(value >= 3, `${name} strong separator is ${value.toFixed(2)}:1`)
  }
})

test("reader typography uses the accent text token and the new reading defaults", () => {
  assert.ok(typographyCss.includes("--reader-link: var(--nf-accent-text)"))
  assert.ok(typographyCss.includes("line-height: var(--reader-leading, 1.7)"))
  assert.ok(!typographyCss.includes("1.05rem"))
})

test("article width presets map to 41/52/58ch measures", () => {
  const sheet = readFileSync(
    new URL("components/Article/ReaderTextSheet.jsx", import.meta.url),
    "utf8",
  )
  const values = [...sheet.matchAll(/value: (\d+) \}/g)].map(([, value]) => Number(value))
  assert.deepEqual(
    values.map((value) => Math.round(Math.min(58, Math.max(40, value * 0.75)))),
    [41, 52, 58],
  )
})
