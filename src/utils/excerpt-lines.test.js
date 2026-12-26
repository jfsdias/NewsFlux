import assert from "node:assert/strict"
import test from "node:test"

/* eslint-disable import/extensions -- Native Node ESM tests import source files directly. */
import {
  EXCERPT_LINES_CHOICES,
  excerptLinesFor,
  getExcerptLinesChoice,
  keepWholeSentences,
  sanitizeExcerptLines,
  setExcerptLinesChoice,
} from "./excerpt-lines.js"
/* eslint-enable import/extensions */

test("excerptLinesBySource keeps 0 to 4 lines per source and the identity of a valid map", () => {
  const valid = { 4: 0, 9: 4 }
  assert.equal(sanitizeExcerptLines(valid), valid)
  assert.deepEqual(
    sanitizeExcerptLines({ 4: 1, 5: 5, 6: -1, 7: "2", 8: 1.5, 9: "auto", 10: null, x: 2, 0: 2 }),
    { 4: 1 },
  )
  for (const invalid of [null, [], "2", 3]) {
    assert.deepEqual(sanitizeExcerptLines(invalid), {})
  }
})

test("a number of lines is stored per source, and Automatic removes it", () => {
  assert.equal(getExcerptLinesChoice({}, 9), "auto")
  let choices = { 4: 2 }
  for (const choice of EXCERPT_LINES_CHOICES.slice(1)) {
    choices = setExcerptLinesChoice(choices, 9, choice)
    assert.deepEqual(choices, { 4: 2, 9: choice })
    assert.equal(getExcerptLinesChoice(choices, 9), choice)
  }
  assert.deepEqual(setExcerptLinesChoice(choices, 9, "auto"), { 4: 2 })
})

const unchosen = (hasImage, lines) =>
  excerptLinesFor({ choices: { 4: 3 }, hasImage, lines, sourceId: 9 })
const chosen = (choice, options) =>
  excerptLinesFor({ choices: { 9: choice }, hasImage: true, lines: 2, sourceId: 9, ...options })

test("without a choice, a story with no photo shows two lines at most", () => {
  assert.equal(unchosen(false, 4), 2)
  assert.equal(unchosen(false, 1), 1)
  assert.equal(unchosen(false, 0), 0)
  assert.equal(
    excerptLinesFor({ choices: {}, hasImage: false, lines: 4, sourceId: 9, textLines: 3 }),
    3,
  )
  assert.equal(unchosen(true, 4), 4)
  assert.equal(unchosen(true, 0), 0)
})

test("the source's choice wins, and the layout's room only cuts it", () => {
  assert.equal(chosen(0), 0)
  assert.equal(chosen(4), 4)
  assert.equal(chosen(4, { hasImage: false }), 4)
  assert.equal(chosen(3, { lines: 0 }), 3)
  assert.equal(chosen(4, { max: 2 }), 2)
  assert.equal(chosen(1, { max: 2 }), 1)
  assert.equal(chosen(0, { max: 2 }), 0)
})

test("a longer excerpt ends at a sentence, never in the middle of a number or a word", () => {
  assert.equal(keepWholeSentences("One. Two. Three", 60), "One. Two. Three")
  assert.equal(keepWholeSentences("One. Two. Three goes on", 12), "One. Two.")
  assert.equal(keepWholeSentences("It costs 3.50 now", 11), "")
  assert.equal(
    keepWholeSentences("First one.\nSecond one. Third one", 25),
    "First one.\nSecond one.",
  )
})
