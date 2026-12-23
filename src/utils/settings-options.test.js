/* eslint import/extensions: off -- Native Node ESM tests require explicit file extensions. */
import assert from "node:assert/strict"
import test from "node:test"

import { FONT_FAMILIES, getFontTracking } from "./settings-options.js"

const OPEN_FACES = /Fira|Open Sans|Noto|LXGW/u

test("tight faces get a little letter spacing, open ones none", () => {
  for (const fontFamily of FONT_FAMILIES) {
    const tracking = getFontTracking(fontFamily)
    if (OPEN_FACES.test(fontFamily)) {
      assert.equal(tracking, "normal", fontFamily)
    } else {
      assert.match(tracking, /^0\.0(?:06|12)em$/u, fontFamily)
    }
  }
})

test("a font the app does not know keeps its own spacing", () => {
  assert.equal(getFontTracking("Papyrus"), "normal")
  assert.equal(getFontTracking(), "normal")
})
