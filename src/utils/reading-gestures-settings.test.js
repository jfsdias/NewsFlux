import assert from "node:assert/strict"
import { existsSync } from "node:fs"
import { registerHooks } from "node:module"
import path from "node:path"
import { test } from "node:test"
import { fileURLToPath, pathToFileURL } from "node:url"

// Reading and gesture preferences pass through the same schema on load and import.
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

const aside = {
  sponsored: "aside",
  lottery: "aside",
  deal: "aside",
  guide: "aside",
  clickbait: "aside",
}

test("each kind defaults to aside and ignores invalid modes and unknown kinds", () => {
  assert.deepEqual(createDefaultSettings().notNewsModes, aside)
  for (const notNewsModes of [null, false, 1, "hide", ["hide"], { guide: "skip", other: "hide" }]) {
    assert.deepEqual(sanitizeSettings({ notNewsModes }).notNewsModes, aside)
  }
})

test("partial choices keep valid fallback modes and fill malformed ones from defaults", () => {
  const fallback = { notNewsModes: { sponsored: "hide", deal: "skip", guide: "label" } }
  const modes = { guide: "hide", lottery: "label", sponsored: "skip", other: "hide" }
  assert.deepEqual(sanitizeSettings({ notNewsModes: modes }, fallback).notNewsModes, {
    ...aside,
    sponsored: "hide",
    guide: "hide",
    lottery: "label",
  })
})

test("load and import migrate only an explicit legacy hide choice", () => {
  for (const hideClickbait of [true, false, "true", 1]) {
    const legacy = { hideClickbait }
    const expected = hideClickbait === true ? { ...aside, clickbait: "hide" } : aside
    for (const settings of [decodeSettings(JSON.stringify(legacy)), sanitizeSettings(legacy)]) {
      assert.deepEqual(settings.notNewsModes, expected)
      assert.ok(!Object.hasOwn(settings, "hideClickbait"))
    }
  }
})

test("stored modes take precedence over the legacy switch even when partial", () => {
  const migrated = decodeSettings('{"hideClickbait":true}')
  const changed = { ...migrated.notNewsModes, clickbait: "label" }
  const saved = encodeSettings({ ...migrated, notNewsModes: changed })
  assert.deepEqual(decodeSettings(saved).notNewsModes, changed)
  for (const notNewsModes of [changed, { guide: "hide" }]) {
    const both = { hideClickbait: true, notNewsModes }
    assert.deepEqual(decodeSettings(JSON.stringify(both)).notNewsModes, {
      ...aside,
      ...notNewsModes,
    })
  }
})
