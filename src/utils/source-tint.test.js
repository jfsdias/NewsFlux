import assert from "node:assert/strict"
import test from "node:test"

/* eslint-disable import/extensions -- Native Node ESM tests import source files directly. */
import { contrastRatio, hexToRgb, srgbToOklch } from "./card-tint.js"
import {
  getSourceTintChoice,
  pickIconColor,
  resolveSourceTint,
  sanitizeSourceTints,
  setSourceTintChoice,
  SOURCE_TINT_CHOICES,
  SOURCE_TINT_HUES,
} from "./source-tint.js"
/* eslint-enable import/extensions */

const pixels = (...groups) =>
  Uint8ClampedArray.from(
    groups.flatMap(([count, ...rgba]) => Array.from({ length: count }, () => rgba).flat()),
  )
const hueGap = (first, second) => Math.abs(((first - second + 540) % 360) - 180)

test("sourceTints keeps valid choices and the identity of a valid map", () => {
  const valid = { 4: "off", 9: "teal" }
  assert.equal(sanitizeSourceTints(valid), valid)
  assert.deepEqual(
    sanitizeSourceTints({ 4: "off", 5: "auto", 6: "#fff", 7: 3, x: "red", "-1": "red", 0: "red" }),
    { 4: "off" },
  )
  assert.deepEqual(sanitizeSourceTints({ 4: "constructor" }), {})
  for (const invalid of [null, [], "off", 3]) {
    assert.deepEqual(sanitizeSourceTints(invalid), {})
  }
})

test("a choice is stored per source, and Automatic removes it", () => {
  const chosen = setSourceTintChoice({ 4: "off" }, 9, "blue")
  assert.deepEqual(chosen, { 4: "off", 9: "blue" })
  assert.equal(getSourceTintChoice(chosen, 9), "blue")
  assert.equal(getSourceTintChoice(chosen, 1), "auto")
  assert.deepEqual(setSourceTintChoice(chosen, 9, "auto"), { 4: "off" })
  assert.deepEqual(chosen, { 4: "off", 9: "blue" })
})

test("an icon gives its key colour, and a black, white or grey one gives none", () => {
  assert.deepEqual(
    pickIconColor(pixels([400, 255, 255, 255, 255], [176, 200, 20, 30, 255])),
    [200, 20, 30],
  )
  assert.equal(pickIconColor(pixels([300, 255, 255, 255, 255], [276, 10, 10, 10, 255])), null)
  assert.equal(pickIconColor(pixels([570, 20, 20, 20, 255], [6, 200, 20, 30, 255])), null)
  assert.equal(pickIconColor(pixels([576, 200, 20, 30, 0])), null)
  assert.equal(pickIconColor(null), null)
})

test("the reader's choice wins over the icon; off, or an icon without colour, is no tint", () => {
  const iconRgb = [200, 20, 30]
  assert.equal(resolveSourceTint("off", iconRgb), null)
  assert.equal(resolveSourceTint("auto", null), null)
  const automatic = resolveSourceTint("auto", iconRgb)
  assert.equal(automatic.source, "source")
  assert.ok(hueGap(srgbToOklch(hexToRgb(automatic.accent)).h, srgbToOklch(iconRgb).h) < 6)
  assert.deepEqual(SOURCE_TINT_CHOICES, ["auto", ...Object.keys(SOURCE_TINT_HUES), "off"])
  for (const [name, hue] of Object.entries(SOURCE_TINT_HUES)) {
    const { accent, onTint, tint } = resolveSourceTint(name, iconRgb)
    assert.ok(hueGap(srgbToOklch(hexToRgb(accent)).h, hue) < 6, name)
    assert.ok(contrastRatio(hexToRgb(tint), hexToRgb(onTint)) >= 4.5, name)
  }
})
