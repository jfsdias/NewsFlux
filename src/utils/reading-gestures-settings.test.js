import assert from "node:assert/strict"
import { existsSync } from "node:fs"
import { registerHooks } from "node:module"
import path from "node:path"
import { test } from "node:test"
import { fileURLToPath, pathToFileURL } from "node:url"

// The reading-gesture device settings as the settings schema sanitises them: what a swipe to the
// left does on a list row, and which half of a half-folded screen holds the Catch up buttons.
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

test("defaults keep today's behaviour: swipe left marks read, buttons on the bottom half", () => {
  const settings = createDefaultSettings()
  assert.equal(settings.swipeLeftAction, "read")
  assert.equal(settings.deskControlsPosition, "bottom")
})

test("the swapped values are kept and survive a backup round trip", () => {
  const stored = encodeSettings({
    ...createDefaultSettings(),
    deskControlsPosition: "top",
    swipeLeftAction: "later",
  })
  const restored = decodeSettings(stored)
  assert.equal(restored.swipeLeftAction, "later")
  assert.equal(restored.deskControlsPosition, "top")
})

test("unknown or malformed values fall back to the defaults", () => {
  for (const [swipeLeftAction, deskControlsPosition] of [
    ["star", "left"],
    ["READ", "Top"],
    [1, true],
    [null, undefined],
    [["later"], { top: true }],
  ]) {
    const settings = sanitizeSettings({ deskControlsPosition, swipeLeftAction })
    assert.equal(settings.swipeLeftAction, "read", String(swipeLeftAction))
    assert.equal(settings.deskControlsPosition, "bottom", String(deskControlsPosition))
  }
})

test("a bad value keeps the previous good one rather than resetting it", () => {
  const previous = {
    ...createDefaultSettings(),
    deskControlsPosition: "top",
    swipeLeftAction: "later",
  }
  const settings = sanitizeSettings(
    { deskControlsPosition: "middle", swipeLeftAction: "x" },
    previous,
  )
  assert.equal(settings.swipeLeftAction, "later")
  assert.equal(settings.deskControlsPosition, "top")
})
