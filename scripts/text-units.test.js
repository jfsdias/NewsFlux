import assert from "node:assert/strict"
import test from "node:test"

import textUnits from "./text-units.js"

test("text units preserve geometry, quoted families and nested math", () => {
  for (const [prop, value, expected] of [
    ["font-size", "14px", "0.875rem"],
    ["font", '600 16px/20px "12px"', '600 1rem/1.25rem "12px"'],
    ["line-height", "24px", "1.5rem"],
    ["--nf-type-meta", "500 12px/16px sans-serif", "500 0.75rem/1rem sans-serif"],
    ["--mobile-input-font-size", "15.5px", "0.96875rem"],
    ["height", "16px"],
    ["font-size", "min(12px, max(10px, 1rem))"],
    [
      "font",
      "clamp(12px, calc(1vw + 8px), 22px)/24px serif",
      "clamp(12px, calc(1vw + 8px), 22px)/1.5rem serif",
    ],
  ]) {
    const decl = { prop, value }
    textUnits.Declaration(decl)
    assert.equal(decl.value, expected ?? value)
  }
})
