import assert from "node:assert/strict"
import test from "node:test"

// eslint-disable-next-line import/extensions -- Native ESM tests need the extension.
import pickListCover from "./list-cover.js"

const section = { type: "section", key: "day-1" }
const story = (id, type, image) => ({ type, key: `entry-${id}`, entry: { id }, image })
const pick = (rows, options = {}) =>
  pickListCover({
    filterString: "",
    infoFrom: "feed",
    isCompact: true,
    isFoldPaired: false,
    rows,
    ...options,
  })

test("the first story's large photo is the cover, whatever its own size in the list", () => {
  for (const type of ["lead", "medium", "row"]) {
    assert.equal(pick([section, story(1, type, "strong"), story(2, "lead", "strong")]), "entry-1")
  }
  assert.equal(pick([story(1, "row", "strong")], { infoFrom: "category" }), "entry-1")
})

test("a later photo never stands in for the first story's", () => {
  assert.equal(pick([section, story(1, "row", "none"), story(2, "lead", "strong")]), null)
  assert.equal(pick([section, story(1, "row", "thumb"), story(2, "lead", "strong")]), null)
})

test("a story already read when the list was laid out is not a cover", () => {
  assert.equal(pick([section, story(1, "brief", "strong"), story(2, "lead", "strong")]), null)
})

test("only phone lists of one source or one folder have a cover", () => {
  const rows = [section, story(1, "lead", "strong")]
  for (const infoFrom of ["all", "today", "starred", "history", undefined]) {
    assert.equal(pick(rows, { infoFrom }), null)
  }
  assert.equal(pick(rows, { isCompact: false }), null)
  assert.equal(pick(rows, { isFoldPaired: true }), null)
  assert.equal(pick(rows, { filterString: "lantern" }), null)
  assert.equal(pick(rows, { filterString: "  " }), "entry-1")
})

test("an empty list has no cover", () => {
  assert.equal(pick([]), null)
  assert.equal(pick([section]), null)
})
