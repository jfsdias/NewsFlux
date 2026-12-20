import assert from "node:assert/strict"
import { existsSync, readdirSync } from "node:fs"
import { registerHooks } from "node:module"
import path from "node:path"
import { test } from "node:test"
import { fileURLToPath, pathToFileURL } from "node:url"

// The interface ships in en-US and pt-BR. Saved settings and browser languages from the removed
// locales (de-DE, es-ES, fr-FR, ja-JP, zh-CN) must resolve to en-US, never to a missing file.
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

const { createDefaultSettings, decodeSettings, sanitizeSettings, INTERFACE_LANGUAGES } =
  await import("@/utils/settings-schema")

test("en-US and pt-BR are the shipped interface locales", () => {
  const files = readdirSync(path.join(sourceRoot, "locales"))
    .filter((name) => name.endsWith(".json"))
    .toSorted()
  assert.deepEqual(
    files,
    [...INTERFACE_LANGUAGES].toSorted().map((language) => `${language}.json`),
  )
  assert.deepEqual([...INTERFACE_LANGUAGES].toSorted(), ["en-US", "pt-BR"])
})

test("a saved or browser language from a removed locale resolves to en-US", () => {
  for (const language of ["de-DE", "es-ES", "fr-FR", "ja-JP", "zh-CN", "zh-Hans-CN", "ja"]) {
    assert.equal(createDefaultSettings(language).language, "en-US", language)
    assert.equal(sanitizeSettings({ language }).language, "en-US", language)
    assert.equal(decodeSettings(JSON.stringify({ language })).language, "en-US", language)
  }
  // Other saved settings are kept when the language is replaced.
  assert.equal(
    sanitizeSettings({ language: "ja-JP", aiSummaryLength: "brief" }).aiSummaryLength,
    "brief",
  )
  assert.equal(sanitizeSettings({ language: 42 }).language, "en-US")
  assert.equal(sanitizeSettings({}).language, "en-US")
})

test("pt-BR is kept when saved, and pt* browsers default to pt-BR", () => {
  for (const language of ["pt-BR", "pt-PT", "pt"]) {
    assert.equal(createDefaultSettings(language).language, "pt-BR", language)
  }
  assert.equal(sanitizeSettings({ language: "pt-BR" }).language, "pt-BR")
  assert.equal(decodeSettings(JSON.stringify({ language: "pt-BR" })).language, "pt-BR")
  // en-US stays en-US, and anything else defaults to en-US.
  assert.equal(createDefaultSettings("en-US").language, "en-US")
  assert.equal(createDefaultSettings("en-GB").language, "en-US")
  assert.equal(createDefaultSettings().language, "en-US")
  // A pt* browser with no saved language gets pt-BR through the stored-settings fallback.
  const ptDefaults = createDefaultSettings("pt-BR")
  assert.equal(decodeSettings("{}", ptDefaults).language, "pt-BR")
  // …but a saved removed-locale value still maps to en-US even on a pt* browser.
  assert.equal(decodeSettings(JSON.stringify({ language: "de-DE" }), ptDefaults).language, "en-US")
})

// The AI summary language defaults to Brazilian Portuguese, whatever the interface language.
// Whatever is stored is kept.
test("an unchosen summary language is pt-BR; a stored one is kept", () => {
  assert.equal(createDefaultSettings().language, "en-US")
  assert.equal(createDefaultSettings().aiSummaryLanguage, "pt-BR")
  assert.equal(createDefaultSettings("pt-BR").aiSummaryLanguage, "pt-BR")
  assert.equal(sanitizeSettings({}).aiSummaryLanguage, "pt-BR")
  assert.equal(decodeSettings("{}", createDefaultSettings()).aiSummaryLanguage, "pt-BR")
  assert.equal(decodeSettings("not json", createDefaultSettings()).aiSummaryLanguage, "pt-BR")
  // Not a language at all: back to the default, never to the stored nonsense.
  assert.equal(sanitizeSettings({ aiSummaryLanguage: "klingon" }).aiSummaryLanguage, "pt-BR")

  for (const chosen of ["pt-BR", "original", "en", "es"]) {
    const stored = JSON.stringify({ aiSummaryLanguage: chosen })
    assert.equal(decodeSettings(stored, createDefaultSettings()).aiSummaryLanguage, chosen)
    assert.equal(sanitizeSettings({ aiSummaryLanguage: chosen }).aiSummaryLanguage, chosen)
  }
})
