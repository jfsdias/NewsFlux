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

test("glass recipe: 55-64% fill, blur 20px, saturate 180%, a specular rim, no backdrop dimming", () => {
  assert.equal(light["--nf-glass-fill"], "rgb(255 255 255 / 60%)")
  assert.equal(dark["--nf-glass-fill"], "rgb(14 17 21 / 62%)")
  for (const [name, theme] of [
    ["light", light],
    ["dark", dark],
  ]) {
    const { alpha } = parseColor(theme["--nf-glass-fill"])
    assert.ok(alpha >= 0.55 && alpha <= 0.64, `${name} glass alpha ${alpha}`)
    assert.equal(theme["--nf-glass-blur"], "20px")
    assert.equal(theme["--nf-glass-saturate"], "180%")
    assert.equal(theme["--nf-glass-brightness"], "1")
    assert.ok(parseColor(theme["--nf-glass-specular"]).alpha > 0, `${name} specular rim`)
    assert.ok(parseColor(theme["--nf-glass-hairline"]).alpha > 0, `${name} inner hairline`)
    assert.equal(theme["--nf-glass-bar-fill"], undefined, "one glass fill, no denser bar variant")
  }
})

test("glass surfaces share one recipe and fall back to solid fills", () => {
  const glassCss = readFileSync(new URL("liquid-glass.css", import.meta.url), "utf8")
  assert.match(glassCss, /\.nf-glass-bar::before/)
  assert.match(
    glassCss,
    /backdrop-filter: blur\(var\(--nf-glass-blur\)\) saturate\(var\(--nf-glass-saturate\)\)/,
  )
  assert.match(glassCss, /-webkit-backdrop-filter: blur\(var\(--nf-glass-blur\)\)/)
  assert.match(glassCss, /@supports not \(\(backdrop-filter: blur\(1px\)\)/)
  assert.match(
    glassCss,
    /@media \(prefers-reduced-transparency: reduce\), \(prefers-contrast: more\)/,
  )
  const reducedTransparency = themeCss.slice(
    themeCss.indexOf("@media (prefers-reduced-transparency"),
  )
  assert.ok(reducedTransparency.includes("--nf-glass-fill: var(--nf-glass-fill-solid)"))
  assert.ok(reducedTransparency.includes("--nf-glass-blur: 0px"))
  for (const file of [
    "components/Navigation/CompactNavigation.css",
    "components/Article/ReaderActionBar.css",
  ]) {
    const css = readFileSync(new URL(file, import.meta.url), "utf8")
    assert.ok(!css.includes("nf-glass-bar-fill"), `${file} uses the shared glass fill`)
    assert.ok(css.includes("--nf-floating-bar-clearance"), `${file} reserves the floating inset`)
  }
})

test("floating bars sit inset from the screen edges and clear the safe area", () => {
  assert.equal(light["--nf-floating-bar-height"], "56px")
  assert.equal(light["--nf-floating-bar-inset"], "12px")
  assert.match(light["--nf-floating-bar-clearance"], /safe-area-inset-bottom/)
})

for (const [name, theme] of [
  ["light", light],
  ["dark", dark],
]) {
  test(`${name}: primary, secondary and tertiary text are clearly spaced steps`, () => {
    const content = rgbOf(theme["--nf-surface-content"])
    const strength = (token) => ratio(rgbOf(theme[token]), content)
    assert.ok(strength("--nf-text-primary") - strength("--nf-text-secondary") >= 4)
    assert.ok(strength("--nf-text-secondary") - strength("--nf-text-tertiary") >= 2.5)
    assert.equal(theme["--nf-text-muted"], theme["--nf-text-tertiary"])
    for (const surface of SURFACES) {
      for (const token of ["--nf-text-secondary", "--nf-text-tertiary"]) {
        const value = ratio(rgbOf(theme[token]), rgbOf(theme[surface]))
        assert.ok(value >= 4.5, `${token} on ${surface} is ${value.toFixed(2)}:1`)
      }
    }
  })

  test(`${name}: the focus ring stays visible (3:1) on every surface`, () => {
    for (const surface of SURFACES) {
      const value = ratio(rgbOf(theme["--nf-accent-focus"]), rgbOf(theme[surface]))
      assert.ok(value >= 3, `focus on ${surface} is ${value.toFixed(2)}:1`)
    }
  })
}

test("one blue scale: unread dot and focus ring are steps of the accent family", () => {
  for (const theme of [light, dark]) {
    assert.equal(theme["--nf-status-unread"], "var(--nf-accent)")
    assert.equal(theme["--nf-focus-ring"], "var(--nf-accent-focus)")
    assert.equal(theme["--nf-accent-text"].includes("var(--nf-accent)"), true)
  }
  const readerThemes = readFileSync(
    new URL("components/Article/ReaderThemes.css", import.meta.url),
    "utf8",
  )
  assert.ok(
    !/--nf-(status-unread|focus-ring): #/.test(readerThemes),
    "reader themes follow the scale",
  )
})

test("unread rows: semibold primary title; read rows: regular secondary title", () => {
  const entry = readFileSync(
    new URL("components/Article/ArticleEntry.css", import.meta.url),
    "utf8",
  )
  const card = readFileSync(new URL("components/Article/ArticleCard.css", import.meta.url), "utf8")
  for (const selector of [".article-entry.unread", ".article-entry-card-shell.unread"]) {
    const rule = entry.slice(entry.indexOf(`${selector} .article-entry-title {`))
    const body = rule.slice(0, rule.indexOf("}"))
    assert.ok(body.includes("--nf-text-primary") && body.includes("font-weight: 600"), selector)
  }
  for (const selector of [".article-entry.read", ".article-entry-card-shell.read"]) {
    const rule = entry.slice(entry.indexOf(`${selector} .article-entry-title {`))
    const body = rule.slice(0, rule.indexOf("}"))
    assert.ok(body.includes("--nf-text-secondary") && body.includes("font-weight: 400"), selector)
  }
  const compactRead = card.slice(card.indexOf(".read\n  .card-content-compact"))
  assert.ok(compactRead.slice(0, compactRead.indexOf("}")).includes("font-weight: 400"))
})

test("status bar is translucent so glass reads through it", () => {
  const html = readFileSync(new URL("../index.html", import.meta.url), "utf8")
  assert.match(html, /content="black-translucent" name="apple-mobile-web-app-status-bar-style"/)
  const hook = readFileSync(new URL("hooks/useTheme.js", import.meta.url), "utf8")
  assert.ok(hook.includes('"black-translucent"'))
  assert.ok(hook.includes("statusScrim"))
})

test("light pages under the translucent status bar get a scrim that keeps white glyphs at 4.5:1", () => {
  const scrim = parseColor(light["--nf-status-scrim"])
  // Worst case: a pure white page behind the scrim.
  const backdrop = flatten(light["--nf-status-scrim"], [255, 255, 255])
  assert.ok(scrim.alpha > 0)
  const value = ratio([255, 255, 255], backdrop)
  assert.ok(value >= 4.5, `white status glyphs on the scrim are ${value.toFixed(2)}:1`)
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
