import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"
import { runInNewContext } from "node:vm"

const boot = readFileSync(new URL("../../public/boot-theme.js", import.meta.url), "utf8")

test("only persisted OLED dark mode paints the shell and both theme colors before mount", () => {
  for (const [stored, dark, expected] of [
    ['{"pureBlack":true,"themeMode":"dark"}', false, true],
    ['{"pureBlack":true,"themeMode":"light"}', true, false],
    ['{"pureBlack":true,"themeMode":"system"}', true, true],
    ['{"pureBlack":true,"themeMode":"system"}', false, false],
    ['{"pureBlack":true}', true, true],
    ['{"pureBlack":false,"themeMode":"dark"}', true, false],
    ["{", true, false],
    [null, true, false],
    [undefined, true, false],
  ]) {
    const dataset = {}
    const colors = ["light", "dark"]
    runInNewContext(boot, {
      localStorage: {
        getItem(key) {
          if (stored === undefined) {
            throw new Error("Storage unavailable")
          }
          return key === "settings" ? stored : null
        },
      },
      matchMedia: (query) => ({ matches: dark && query === "(prefers-color-scheme: dark)" }),
      document: {
        documentElement: { dataset },
        querySelectorAll: (selector) =>
          selector === 'meta[name="theme-color"]'
            ? colors.map((_, index) => ({
                setAttribute(name, value) {
                  if (name === "content") {
                    colors[index] = value
                  }
                },
              }))
            : [],
      },
    })
    assert.equal(Object.hasOwn(dataset, "pureBlack"), expected, stored)
    assert.deepEqual(colors, expected ? ["#000000", "#000000"] : ["light", "dark"])
  }
})

test("Dynamic Type scales from the default iOS body and stops at twice normal", () => {
  const scale = runInNewContext(`${boot}\nbodyScale`, {})
  for (const [pixels, expected] of [
    [Number.NaN, 1],
    [13, 1],
    [17, 1],
    [25.5, 1.5],
    [34, 2],
    [50, 2],
  ]) {
    assert.equal(scale(pixels), expected)
  }
})
