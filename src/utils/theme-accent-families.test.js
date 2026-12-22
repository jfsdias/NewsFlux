import assert from "node:assert/strict"
import { existsSync, readFileSync } from "node:fs"
import { registerHooks } from "node:module"
import path from "node:path"
import { test } from "node:test"
import { fileURLToPath, pathToFileURL } from "node:url"

const sourceRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const sourceRootUrlPrefix = pathToFileURL(`${sourceRoot}${path.sep}`).href

registerHooks({
  resolve(specifier, context, nextResolve) {
    let target = null
    if (specifier.startsWith("@/")) {
      target = path.resolve(sourceRoot, specifier.slice(2))
    } else if (
      (specifier.startsWith("./") || specifier.startsWith("../")) &&
      context.parentURL?.startsWith(sourceRootUrlPrefix) &&
      !path.extname(specifier)
    ) {
      target = path.resolve(path.dirname(fileURLToPath(context.parentURL)), specifier)
    }

    if (target) {
      if (!path.extname(target)) {
        const jsTarget = `${target}.js`
        const jsxTarget = `${target}.jsx`
        if (existsSync(jsTarget)) {
          return nextResolve(pathToFileURL(jsTarget).href, context)
        }
        if (existsSync(jsxTarget)) {
          return nextResolve(pathToFileURL(jsxTarget).href, context)
        }
      } else if (existsSync(target)) {
        return nextResolve(pathToFileURL(target).href, context)
      }
    }

    return nextResolve(specifier, context)
  },
})

const { accentFamilies, applyColor, colors, getAccentFamily, getColorValue, getDisplayColorValue } =
  await import("./colors")

// WCAG 2.1 relative luminance and contrast ratio helpers
function hexToRgb(hex) {
  const m = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex)
  if (!m) {
    throw new Error(`Invalid hex color: ${hex}`)
  }
  return [Number.parseInt(m[1], 16), Number.parseInt(m[2], 16), Number.parseInt(m[3], 16)]
}

function sRGBtoLin(c) {
  const v = c / 255
  return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)
}

function getRelativeLuminance(hex) {
  const [r, g, b] = hexToRgb(hex)
  return 0.2126 * sRGBtoLin(r) + 0.7152 * sRGBtoLin(g) + 0.0722 * sRGBtoLin(b)
}

function getContrastRatio(hex1, hex2) {
  const l1 = getRelativeLuminance(hex1)
  const l2 = getRelativeLuminance(hex2)
  const lighter = Math.max(l1, l2)
  const darker = Math.min(l1, l2)
  return (lighter + 0.05) / (darker + 0.05)
}

const REQUIRED_COLOR_NAMES = ["Red", "Orange", "Yellow", "Green", "Blue", "Violet"]
const REQUIRED_TOKEN_KEYS = ["accent", "surface", "hover", "border", "onAccent"]

test("all six persisted color names resolve with complete semantic definitions", () => {
  for (const name of REQUIRED_COLOR_NAMES) {
    assert.ok(accentFamilies[name], `Expected accentFamily for ${name}`)
    assert.ok(colors[name], `Expected colors export entry for ${name}`)

    const family = getAccentFamily(name)
    assert.equal(family, accentFamilies[name])
    assert.ok(typeof family.name === "string" && family.name.length > 0)

    for (const mode of ["dark", "light"]) {
      assert.ok(family[mode], `Expected ${mode} mode definition for ${name}`)
      for (const token of REQUIRED_TOKEN_KEYS) {
        assert.ok(family[mode][token], `Expected token ${token} for ${name} in ${mode} mode`)
        assert.match(
          family[mode][token],
          /^#[0-9A-Fa-f]{6}$/,
          `Expected valid 6-char hex for ${name}.${mode}.${token}`,
        )
      }
    }
  }
})

test("unknown color fallback safely defaults to Blue", () => {
  const fallbackFamily = getAccentFamily("NonExistentColor")
  assert.equal(fallbackFamily, accentFamilies.Blue)
  assert.equal(fallbackFamily.name, "Editorial Blue")

  const displayColor = getDisplayColorValue("UnknownColor", true)
  assert.equal(displayColor, accentFamilies.Blue.dark.accent)
})

test("Editorial Gold semantic family resolves correctly", () => {
  const gold = getAccentFamily("Yellow")
  assert.equal(gold.name, "Editorial Gold")
  assert.equal(gold.dark.accent, "#E5B84B")
  assert.equal(gold.dark.surface, "#2A2314")
  assert.equal(gold.dark.onAccent, "#0F0F10")
})

test("Editorial Crimson semantic family resolves correctly", () => {
  const crimson = getAccentFamily("Red")
  assert.equal(crimson.name, "Editorial Crimson")
  assert.equal(crimson.dark.accent, "#F05257")
  assert.equal(crimson.dark.surface, "#271315")
  assert.equal(crimson.dark.onAccent, "#0F0F10")
})

test("getColorValue and getDisplayColorValue return valid hex for both modes", () => {
  for (const name of REQUIRED_COLOR_NAMES) {
    const darkVal = getColorValue(name, true)
    const lightVal = getColorValue(name, false)
    assert.equal(darkVal, accentFamilies[name].dark.accent)
    assert.equal(lightVal, accentFamilies[name].light.accent)

    const darkDisplay = getDisplayColorValue(name, true)
    const lightDisplay = getDisplayColorValue(name, false)
    assert.equal(darkDisplay, darkVal)
    assert.equal(lightDisplay, lightVal)
  }
})

test("applyColor applies both Arco --primary-* and NewsFlux --nf-accent* tokens to document", () => {
  const setProperties = new Map()
  let attributeName = null
  let attributeValue = null

  const mockDocument = {
    body: {
      style: {
        setProperty: (key, val) => {
          setProperties.set(key, val)
        },
      },
      setAttribute: (name, val) => {
        attributeName = name
        attributeValue = val
      },
    },
  }

  const prevDoc = globalThis.document
  try {
    globalThis.document = mockDocument

    applyColor("Yellow", true)

    // Verify Arco primary tokens 1 through 10
    for (let i = 1; i <= 10; i++) {
      assert.ok(setProperties.has(`--primary-${i}`), `Missing --primary-${i}`)
      assert.match(
        setProperties.get(`--primary-${i}`),
        /^\d+,\s*\d+,\s*\d+$/,
        `--primary-${i} should be RGB string`,
      )
    }

    // Verify semantic accent tokens
    assert.equal(setProperties.get("--nf-accent"), "#E5B84B")
    assert.equal(setProperties.get("--nf-accent-surface"), "#2A2314")
    assert.equal(setProperties.get("--nf-accent-hover"), "#3C321C")
    assert.equal(setProperties.get("--nf-accent-border"), "#5E4E25")
    assert.equal(setProperties.get("--nf-on-accent"), "#0F0F10")
    assert.equal(setProperties.get("--nf-accent-focus"), "#F6D37E")
    assert.equal(setProperties.get("--nf-accent-pressed"), "#4D4023")

    // Verify attribute
    assert.equal(attributeName, "color-name")
    assert.equal(attributeValue, "Yellow")
  } finally {
    globalThis.document = prevDoc
  }
})

test("applyColor falls back gracefully for unknown color names", () => {
  const setProperties = new Map()
  let attributeValue = null

  const mockDocument = {
    body: {
      style: {
        setProperty: (key, val) => {
          setProperties.set(key, val)
        },
      },
      setAttribute: (name, val) => {
        if (name === "color-name") {
          attributeValue = val
        }
      },
    },
  }

  const prevDoc = globalThis.document
  try {
    globalThis.document = mockDocument
    applyColor("InvalidPaletteColor", true)

    assert.equal(setProperties.get("--nf-accent"), accentFamilies.Blue.dark.accent)
    assert.equal(attributeValue, "Blue")
  } finally {
    globalThis.document = prevDoc
  }
})

test("small dark accent labels reach 7:1 on every family surface", () => {
  for (const { name, dark } of Object.values(accentFamilies)) {
    const ink = hexToRgb(dark.accent)
      .map((channel) =>
        Math.round(channel * 0.55 + 255 * 0.45)
          .toString(16)
          .padStart(2, "0"),
      )
      .join("")
    assert.ok(getContrastRatio(ink, dark.surface) >= 7, name)
  }
})

test("deterministic contrast: all dark theme accent text on surface exceeds 4.5:1", () => {
  for (const name of REQUIRED_COLOR_NAMES) {
    const family = accentFamilies[name]
    const cr = getContrastRatio(family.dark.accent, family.dark.surface)
    assert.ok(
      cr >= 4.5,
      `Expected ${family.name} dark accent text on surface to achieve >=4.5:1, got ${cr.toFixed(2)}:1`,
    )
  }
})

test("deterministic contrast: all dark theme on-accent text on accent exceeds 4.5:1", () => {
  for (const name of REQUIRED_COLOR_NAMES) {
    const family = accentFamilies[name]
    const cr = getContrastRatio(family.dark.onAccent, family.dark.accent)
    assert.ok(
      cr >= 4.5,
      `Expected ${family.name} dark on-accent text on accent to achieve >=4.5:1, got ${cr.toFixed(2)}:1`,
    )
  }
})

test("deterministic contrast: all dark theme accent text on OLED canvas (#0B0D10) exceeds 4.5:1", () => {
  const canvas = "#0B0D10"
  for (const name of REQUIRED_COLOR_NAMES) {
    const family = accentFamilies[name]
    const cr = getContrastRatio(family.dark.accent, canvas)
    assert.ok(
      cr >= 4.5,
      `Expected ${family.name} dark accent text on OLED canvas to achieve >=4.5:1, got ${cr.toFixed(2)}:1`,
    )
  }
})

test("deterministic contrast: all light theme accent text on surface exceeds 4.5:1", () => {
  for (const name of REQUIRED_COLOR_NAMES) {
    const family = accentFamilies[name]
    const cr = getContrastRatio(family.light.accent, family.light.surface)
    assert.ok(
      cr >= 4.5,
      `Expected ${family.name} light accent text on surface to achieve >=4.5:1, got ${cr.toFixed(2)}:1`,
    )
  }
})

test("deterministic contrast: all light theme on-accent text on accent exceeds 4.5:1", () => {
  for (const name of REQUIRED_COLOR_NAMES) {
    const family = accentFamilies[name]
    const cr = getContrastRatio(family.light.onAccent, family.light.accent)
    assert.ok(
      cr >= 4.5,
      `Expected ${family.name} light on-accent text on accent to achieve >=4.5:1, got ${cr.toFixed(2)}:1`,
    )
  }
})

test("deterministic contrast: resolves A11Y_CONTRAST_COMPACT_NAV_01 with safe margin", () => {
  // Baseline finding: badge ≈ 3.68:1 (white on Blue), selected label ≈ 3.77:1
  // Target: >= 4.5:1 with safety margin above 4.50
  const blueDark = accentFamilies.Blue.dark
  const goldDark = accentFamilies.Yellow.dark
  const crimsonDark = accentFamilies.Red.dark

  // Badge text (onAccent on accent)
  const blueBadgeContrast = getContrastRatio(blueDark.onAccent, blueDark.accent)
  const goldBadgeContrast = getContrastRatio(goldDark.onAccent, goldDark.accent)
  const crimsonBadgeContrast = getContrastRatio(crimsonDark.onAccent, crimsonDark.accent)

  assert.ok(
    blueBadgeContrast >= 5,
    `Blue badge contrast ${blueBadgeContrast.toFixed(2)}:1 >= 5.0:1`,
  )
  assert.ok(
    goldBadgeContrast >= 10,
    `Gold badge contrast ${goldBadgeContrast.toFixed(2)}:1 >= 10.0:1`,
  )
  assert.ok(
    crimsonBadgeContrast >= 5,
    `Crimson badge contrast ${crimsonBadgeContrast.toFixed(2)}:1 >= 5.0:1`,
  )

  // Compact nav selected label (accent on surface or canvas)
  const blueLabelContrast = getContrastRatio(blueDark.accent, blueDark.surface)
  const goldLabelContrast = getContrastRatio(goldDark.accent, goldDark.surface)
  const crimsonLabelContrast = getContrastRatio(crimsonDark.accent, crimsonDark.surface)

  assert.ok(
    blueLabelContrast >= 5,
    `Blue label contrast ${blueLabelContrast.toFixed(2)}:1 >= 5.0:1`,
  )
  assert.ok(
    goldLabelContrast >= 8,
    `Gold label contrast ${goldLabelContrast.toFixed(2)}:1 >= 8.0:1`,
  )
  assert.ok(
    crimsonLabelContrast >= 5,
    `Crimson label contrast ${crimsonLabelContrast.toFixed(2)}:1 >= 5.0:1`,
  )
})

test("on-accent policy: one dark ink and one light ink across every accent family", () => {
  const darkInks = new Set()
  const lightInks = new Set()
  for (const name of REQUIRED_COLOR_NAMES) {
    const { dark, light } = accentFamilies[name]
    darkInks.add(dark.onAccent.toLowerCase())
    lightInks.add(light.onAccent.toLowerCase())
    // The chosen ink is the better of the two candidates against each accent.
    const darkBest = Math.max(
      getContrastRatio("#0F0F10", dark.accent),
      getContrastRatio("#FFFFFF", dark.accent),
    )
    assert.equal(getContrastRatio(dark.onAccent, dark.accent), darkBest, `${name} dark ink`)
    const lightBest = Math.max(
      getContrastRatio("#0F0F10", light.accent),
      getContrastRatio("#FFFFFF", light.accent),
    )
    assert.equal(getContrastRatio(light.onAccent, light.accent), lightBest, `${name} light ink`)
    assert.ok(getContrastRatio(dark.onAccent, dark.accent) >= 4.5, `${name} dark >= 4.5:1`)
    assert.ok(getContrastRatio(light.onAccent, light.accent) >= 4.5, `${name} light >= 4.5:1`)
  }
  assert.deepEqual([...darkInks], ["#0f0f10"])
  assert.deepEqual([...lightInks], ["#ffffff"])
})

test("on-accent policy: stylesheet fallbacks use the same ink and meet 4.5:1", async () => {
  const { readFileSync } = await import("node:fs")
  const read = (rel) => readFileSync(path.join(sourceRoot, rel), "utf8")
  const themeCss = read("theme.css")
  const readerCss = read("components/Article/ReaderThemes.css")
  const darkBlock = themeCss.slice(themeCss.indexOf('body[arco-theme="dark"] {'))
  assert.match(darkBlock, /--nf-on-accent:\s*#0f0f10;/i)
  assert.match(themeCss, /--nf-on-accent:\s*#ffffff;/i)
  assert.match(readerCss, /--nf-on-accent:\s*#0f0f10;/i)
  // Reader-theme accents that ship their own ink.
  assert.ok(getContrastRatio("#15110c", "#e0a35f") >= 4.5, "warm-night ink on accent")
  assert.ok(getContrastRatio("#0f0f10", "#5b8cff") >= 4.5, "reader dark ink on accent")
  assert.ok(getContrastRatio("#ffffff", "#9a4a14") >= 4.5, "reader sepia ink on accent")
})

test("OLED text and UI accents meet WCAG contrast on black and raised surfaces", (context) => {
  const css = readFileSync(path.join(sourceRoot, "theme.css"), "utf8")
  const palette = css.slice(css.indexOf(":root[data-pure-black]")).split("}", 1)[0]
  const token = (name) => {
    const match = new RegExp(`--nf-${name}: (#[a-f0-9]{6});`, "i").exec(palette)
    assert.ok(match, `Missing OLED token ${name}`)
    return match[1]
  }
  const elevated = Number.parseInt(token("surface-elevated").slice(1), 16)
  assert.ok(elevated >= 0x0b_0b_0b && elevated <= 0x12_12_12)
  assert.equal(token("canvas"), "#000000")
  assert.equal(token("surface-content"), token("canvas"))
  for (const background of [token("canvas"), token("surface-elevated")]) {
    const check = (name, hex, minimum) => {
      const ratio = getContrastRatio(hex, background)
      context.diagnostic([name, hex, background, ratio.toFixed(2)].join(" "))
      assert.ok(ratio >= minimum, name)
    }
    for (const name of ["text-primary", "reader-text"]) {
      check(name, token(name), 4.5)
    }
    for (const [name, family] of Object.entries(accentFamilies)) {
      check(name, family.dark.accent, 3)
    }
  }
})

test("OLED Arco backgrounds override every accent ramp", () => {
  const css = readFileSync(path.join(sourceRoot, "theme.css"), "utf8")
  const oled = /:root\[data-pure-black\] body\[arco-theme="dark"\],[^{]+\{([^}]+)\}/.exec(css)
  assert.ok(oled, "Missing OLED dark body rule")
  for (const level of [1, 2, 3, 4, 5, "popup"]) {
    const value = level <= 2 ? "#000000" : "var(--nf-surface-elevated)"
    assert.ok(oled[1].includes(`--color-bg-${level}: ${value};`), `bg-${level}`)
  }
  for (const name of Object.keys(accentFamilies)) {
    for (const rule of css.matchAll(/([^{}]+)\{([^{}]+)\}/g)) {
      if (!rule[1].includes(`[color-name="${name}"]`) || !rule[2].includes("--color-bg-")) {
        continue
      }
      // The OLED body selector has three pseudo-class/attribute components.
      assert.ok(rule.index < oled.index, name)
      assert.ok(!rule[1].includes("#") && (rule[1].match(/[.[:]/g) ?? []).length <= 3, name)
    }
  }
})

// --- Grey ramps are neutral for every accent family (DESIGN.md §2.2, owner 2026-12-20, D8) ---

// Arco's grey ramps and every neutral NewsFlux token: surfaces, ink, separators, borders, fills
// and the glass recipe. Accent-derived tokens (--primary-*, --nf-accent-*, --nf-state-*,
// --nf-focus-ring) are deliberately not grey and may change per family.
const GREY_TOKEN_PATTERN =
  /^--(?:gray-\d+|color-(?:bg|fill|border|text|neutral)(?:-\d+)?|nf-(?:canvas|surface[\w-]*|text[\w-]*|separator[\w-]*|card-border|control-track-off|scrollbar-thumb|source-mark[\w-]*|code-[\w-]+|glass[\w-]*))$/

const stripCssComments = (css) => css.replaceAll(/\/\*[\s\S]*?\*\//g, "")

// Parses a stylesheet into source-ordered rules, descending into @media blocks (their conditions
// apply equally to every family, so they cannot skew the comparison).
const parseCssRules = (css) => {
  const rules = []
  const walk = (text) => {
    let index = 0
    while (index < text.length) {
      const open = text.indexOf("{", index)
      if (open === -1) {
        return
      }
      const selector = text.slice(index, open).trim()
      let depth = 1
      let close = open + 1
      while (close < text.length && depth > 0) {
        if (text[close] === "{") {
          depth += 1
        } else if (text[close] === "}") {
          depth -= 1
        }
        close += 1
      }
      const body = text.slice(open + 1, close - 1)
      if (selector.startsWith("@")) {
        walk(body)
      } else if (selector) {
        rules.push({ selector, body })
      }
      index = close
    }
  }
  walk(stripCssComments(css))
  return rules
}

const parseAttrs = (attrText) => {
  const attrs = []
  for (const match of attrText.matchAll(/\[([^\]=~|^$*\s]+)(?:="([^"]*)")?\]/g)) {
    attrs.push({ name: match[1], value: match[2] })
  }
  return attrs
}

const BODY_SELECTOR = /^body((?:\[[^\]]*\])*)$/

// Whether one comma-part of a rule's selector styles the <body> element itself in the given
// context (theme attributes + accent family). Descendant/class selectors never land on body.
const selectorMatchesBodyContext = (selectorPart, context) => {
  let rest = selectorPart.trim()
  if (rest.startsWith(":root")) {
    const root = /^:root((?:\[[^\]]*\])*)\s*/.exec(rest)
    if (!root) {
      return false
    }
    for (const attr of parseAttrs(root[1])) {
      if (attr.name === "data-pure-black" && !context.pureBlack) {
        return false
      }
    }
    rest = rest.slice(root[0].length)
  }
  const body = BODY_SELECTOR.exec(rest)
  if (!body) {
    return false
  }
  for (const attr of parseAttrs(body[1])) {
    if (attr.name === "arco-theme" && attr.value === "dark" && !context.dark) {
      return false
    }
    if (attr.name === "color-name" && attr.value !== context.family) {
      return false
    }
  }
  return true
}

const specificityOf = (selectorPart) => [
  (selectorPart.match(/\[[^\]]*\]/g) ?? []).length +
    (selectorPart.match(/(?<!:):(?!:)[\w-]+/g) ?? []).length,
  (selectorPart.match(/\b(?:body|:root)\b/g) ?? []).length,
]

// Resolves the grey tokens a <body> carries in one theme context for one accent family, applying
// the matching body rules in specificity then source order (a mini cascade for body rules only).
const resolveBodyGreyTokens = (rules, context) => {
  const matched = []
  for (const [order, rule] of rules.entries()) {
    for (const part of rule.selector.split(",")) {
      if (selectorMatchesBodyContext(part, context)) {
        matched.push({ rule, order, specificity: specificityOf(part) })
        break
      }
    }
  }
  matched.sort(
    (a, b) =>
      a.specificity[0] - b.specificity[0] ||
      a.specificity[1] - b.specificity[1] ||
      a.order - b.order,
  )
  const tokens = {}
  for (const { rule } of matched) {
    for (const declaration of rule.body.split(";")) {
      const colon = declaration.indexOf(":")
      if (colon === -1) {
        continue
      }
      const property = declaration.slice(0, colon).trim()
      if (GREY_TOKEN_PATTERN.test(property)) {
        tokens[property] = declaration.slice(colon + 1).trim()
      }
    }
  }
  return tokens
}

test("grey tokens are identical for every accent family in light, dark and Black", () => {
  const css = readFileSync(path.join(sourceRoot, "theme.css"), "utf8")
  const rules = parseCssRules(css)
  const themes = {
    light: { dark: false, pureBlack: false },
    dark: { dark: true, pureBlack: false },
    black: { dark: true, pureBlack: true },
  }
  for (const [themeName, themeContext] of Object.entries(themes)) {
    const perFamily = {}
    for (const name of REQUIRED_COLOR_NAMES) {
      perFamily[name] = resolveBodyGreyTokens(rules, { ...themeContext, family: name })
    }
    const reference = perFamily.Blue
    assert.ok(
      Object.keys(reference).length > 10,
      `${themeName}: expected the body to resolve a grey ramp, got ${Object.keys(reference).length} tokens`,
    )
    for (const name of REQUIRED_COLOR_NAMES) {
      assert.deepEqual(
        perFamily[name],
        reference,
        `${themeName}: grey tokens differ for the ${name} family`,
      )
    }
  }
  // Spot checks: the ramps really resolve per theme (and Black really is pure black); they just
  // never depend on the family.
  const light = resolveBodyGreyTokens(rules, { dark: false, pureBlack: false, family: "Blue" })
  const dark = resolveBodyGreyTokens(rules, { dark: true, pureBlack: false, family: "Blue" })
  const black = resolveBodyGreyTokens(rules, { dark: true, pureBlack: true, family: "Blue" })
  assert.equal(light["--nf-canvas"], "#f1f1ee")
  assert.equal(dark["--nf-canvas"], "#0f0f10")
  assert.equal(black["--nf-canvas"], "#000000")
  assert.equal(black["--color-bg-1"], "#000000")
  assert.notEqual(dark["--nf-text-primary"], light["--nf-text-primary"])
})

test("applyColor writes only accent tokens, never a grey ramp token", () => {
  const accentProperty = /^--(?:primary-\d+|nf-accent[\w-]*|nf-on-accent)$/
  for (const name of REQUIRED_COLOR_NAMES) {
    for (const isDark of [true, false]) {
      const setProperties = new Map()
      const mockDocument = {
        body: {
          style: { setProperty: (key, value) => setProperties.set(key, value) },
          setAttribute: () => {},
        },
      }
      const prevDoc = globalThis.document
      try {
        globalThis.document = mockDocument
        applyColor(name, isDark)
      } finally {
        globalThis.document = prevDoc
      }
      assert.ok(setProperties.size > 0, `${name} ${isDark}: applyColor set nothing`)
      for (const key of setProperties.keys()) {
        assert.match(key, accentProperty, `${name} ${isDark}: non-accent property ${key}`)
        assert.ok(!GREY_TOKEN_PATTERN.test(key), `${name} ${isDark}: grey token ${key}`)
      }
    }
  }
})
