import assert from "node:assert/strict"
import test from "node:test"

const { computeReadingProgress, isShortArticle } = await import(
  new URL("reading-progress.js", import.meta.url)
)

const metrics = { bodyHeight: 4000, bodyTop: 300, viewportHeight: 700 }

test("progress is 0 at the top of the article", () => {
  assert.equal(computeReadingProgress({ ...metrics, scrollTop: 0 }), 0)
  assert.equal(computeReadingProgress({ ...metrics, scrollTop: -50 }), 0)
})

test("progress grows with the scroll position and reaches 1 at the end of the body", () => {
  assert.equal(computeReadingProgress({ ...metrics, scrollTop: 1800 }), 0.5)
  assert.equal(computeReadingProgress({ ...metrics, scrollTop: 3600 }), 1)
  assert.equal(computeReadingProgress({ ...metrics, scrollTop: 9000 }), 1)
})

test("unusable metrics give 0 instead of NaN", () => {
  assert.equal(computeReadingProgress({ ...metrics, bodyHeight: 0, scrollTop: 500 }), 0)
  assert.equal(computeReadingProgress({ ...metrics, viewportHeight: 0, scrollTop: 500 }), 0)
  assert.equal(computeReadingProgress({ ...metrics, bodyTop: Number.NaN, scrollTop: 500 }), 0)
  assert.equal(computeReadingProgress({ ...metrics, scrollTop: Number.NaN }), 0)
})

test("short articles hide the indicator", () => {
  assert.equal(isShortArticle({ bodyHeight: 600, viewportHeight: 700 }), true)
  assert.equal(isShortArticle({ bodyHeight: 1049, viewportHeight: 700 }), true)
  assert.equal(isShortArticle({ bodyHeight: 1050, viewportHeight: 700 }), false)
  assert.equal(isShortArticle({ bodyHeight: 0, viewportHeight: 700 }), true)
  assert.equal(isShortArticle({ bodyHeight: 3000, viewportHeight: 0 }), true)
})
