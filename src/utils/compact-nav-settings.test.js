import assert from "node:assert/strict"
import { existsSync } from "node:fs"
import { registerHooks } from "node:module"
import path from "node:path"
import { test } from "node:test"
import { fileURLToPath, pathToFileURL } from "node:url"

// The bottom-bar destination pick as the settings schema sees it: defaults, the decode path a
// stored (possibly corrupted) value goes through, and the encode path a persist goes through.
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

const { createDefaultSettings, decodeSettings, encodeSettings, sanitizeSettings } =
  await import("@/utils/settings-schema")

const DEFAULT_PICK = ["home", "today", "starred", "sources"]

test("BAR-PICK: the default settings carry the default bottom-bar pick", () => {
  const settings = createDefaultSettings("en-US")
  assert.deepEqual(settings.compactNavDestinations, DEFAULT_PICK)
})

test("BAR-PICK: decode keeps a valid stored pick and drops unknown keys and duplicates", () => {
  const decoded = decodeSettings(
    JSON.stringify({ compactNavDestinations: ["sources", "nope", "all", "all", "home"] }),
  )
  assert.deepEqual(decoded.compactNavDestinations, ["sources", "all", "home"])
})

test("BAR-PICK: decode falls back to the default for fewer than 2 or more than 4 valid keys", () => {
  for (const stored of [
    ["home"],
    ["home", "all", "today", "starred", "sources"],
    ["bogus"],
    [],
    "not-an-array",
    { key: "home" },
  ]) {
    const decoded = decodeSettings(JSON.stringify({ compactNavDestinations: stored }))
    assert.deepEqual(decoded.compactNavDestinations, DEFAULT_PICK, JSON.stringify(stored))
  }
})

test("BAR-PICK: decode falls back to the default when the whole stored value is corrupt", () => {
  const decoded = decodeSettings("{not json")
  assert.deepEqual(decoded.compactNavDestinations, DEFAULT_PICK)
  assert.deepEqual(decodeSettings(JSON.stringify(null)).compactNavDestinations, DEFAULT_PICK)
})

test("BAR-PICK: sanitize keeps the pick inside the 2..4 window", () => {
  assert.deepEqual(
    sanitizeSettings({ compactNavDestinations: ["all", "home"] }).compactNavDestinations,
    ["all", "home"],
  )
  assert.deepEqual(
    sanitizeSettings({ compactNavDestinations: ["all", "home", "today", "starred", "sources"] })
      .compactNavDestinations,
    DEFAULT_PICK,
  )
})

test("BAR-PICK: the encode path round-trips the pick through sanitize", () => {
  const encoded = encodeSettings({ compactNavDestinations: ["today", "home", "home", "x"] })
  assert.deepEqual(JSON.parse(encoded).compactNavDestinations, ["today", "home"])
  assert.deepEqual(
    JSON.parse(encodeSettings({ compactNavDestinations: ["only-one"] })).compactNavDestinations,
    DEFAULT_PICK,
  )
  // A full valid encode keeps every other setting's default shape intact.
  const roundTrip = decodeSettings(encoded)
  assert.deepEqual(roundTrip.compactNavDestinations, ["today", "home"])
})

test("BAR-PICK: a pick with Highlights survives the settings encode and decode", () => {
  const pick = ["home", "highlights", "sources"]
  const encoded = encodeSettings({ compactNavDestinations: pick })
  assert.deepEqual(JSON.parse(encoded).compactNavDestinations, pick)
  assert.deepEqual(decodeSettings(encoded).compactNavDestinations, pick)
})
