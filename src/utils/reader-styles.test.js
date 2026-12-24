import assert from "node:assert/strict"
import { existsSync } from "node:fs"
import { registerHooks } from "node:module"
import path from "node:path"
import { test } from "node:test"
import { fileURLToPath, pathToFileURL } from "node:url"

// The ready-made reading styles against the settings schema that stores them.
const sourceRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")

registerHooks({
  resolve(specifier, context, nextResolve) {
    const fromAlias = specifier.startsWith("@/")
    const relative =
      (specifier.startsWith("./") || specifier.startsWith("../")) &&
      context.parentURL?.startsWith("file:") &&
      !path.extname(specifier)
    if (fromAlias || relative) {
      const target = fromAlias
        ? path.resolve(sourceRoot, specifier.slice(2))
        : path.resolve(path.dirname(fileURLToPath(context.parentURL)), specifier)
      for (const candidate of [`${target}.js`, `${target}.jsx`]) {
        if (existsSync(candidate)) {
          return nextResolve(pathToFileURL(candidate).href)
        }
      }
    }
    return nextResolve(specifier)
  },
})

const {
  chooseReaderStyle,
  findReaderStyle,
  isSameReaderStyle,
  READER_STYLE_SETTINGS,
  READER_STYLES,
} = await import("@/utils/reader-styles")
const { createDefaultSettings, sanitizeSettings } = await import("@/utils/settings-schema")

const storedOwnStyle = (readerOwnStyle) => sanitizeSettings({ readerOwnStyle }).readerOwnStyle
const styleNamed = (key) => READER_STYLES.find((style) => style.key === key)
const OWN = {
  articleWidth: 77,
  fontFamily: "serif",
  fontSize: 1.4,
  readerLineHeight: "compact",
  readerTheme: "sepia",
}

test("a reader who changed nothing is on the standard style", () => {
  assert.equal(findReaderStyle(createDefaultSettings()), "standard")
})

test("every style is a complete, storable and different set of choices", () => {
  for (const { key, settings } of READER_STYLES) {
    assert.deepEqual(Object.keys(settings).toSorted(), READER_STYLE_SETTINGS.toSorted(), key)
    // A value the settings refuse would come back as another one, and as no style.
    const stored = sanitizeSettings({ ...createDefaultSettings(), ...settings })
    assert.equal(isSameReaderStyle(stored, settings), true, key)
    assert.equal(findReaderStyle(stored), key)
  }
})

test("a style of the reader's own is none of the ready-made ones", () => {
  assert.equal(findReaderStyle(OWN), null)
  // One choice changed is enough to leave a style (the sepia page is Book's own).
  for (const name of READER_STYLE_SETTINGS) {
    assert.equal(
      findReaderStyle({ ...styleNamed("book").settings, [name]: OWN[name] }) === null,
      name !== "readerTheme",
      name,
    )
  }
})

test("choosing a style keeps the choices made by hand, and only those", () => {
  const first = chooseReaderStyle(
    { ...OWN, readerOwnStyle: null, themeMode: "dark" },
    styleNamed("night"),
  )
  assert.deepEqual(first, { ...styleNamed("night").settings, readerOwnStyle: OWN })
  // The next style replaces a ready-made one: what was made by hand is still the same.
  const second = chooseReaderStyle(first, styleNamed("compact"))
  assert.deepEqual(second, { ...styleNamed("compact").settings, readerOwnStyle: OWN })
  // From the defaults there is nothing to keep.
  assert.equal(chooseReaderStyle(createDefaultSettings(), styleNamed("book")).readerOwnStyle, null)
})

test("the reader's own style is stored whole or not at all", () => {
  assert.deepEqual(storedOwnStyle(OWN), OWN)
  assert.deepEqual(storedOwnStyle({ ...OWN, extra: "dropped" }), OWN)
  for (const broken of [
    null,
    "sepia",
    [OWN],
    {},
    { ...OWN, readerTheme: "neon" },
    { ...OWN, fontSize: "large" },
    { ...OWN, articleWidth: undefined },
  ]) {
    assert.equal(storedOwnStyle(broken), null)
  }
})
