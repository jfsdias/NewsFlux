import assert from "node:assert/strict"
import test from "node:test"

const {
  DEFAULT_LIST_RAIL_BUTTONS,
  LIST_RAIL_BUTTON_ORDER,
  LIST_RAIL_BUTTONS,
  resolveListRailVisibleButtons,
  sanitizeListRailButtons,
  toggleListRailButton,
} = await import(new URL("list-rail-buttons.js", import.meta.url))

test("the default is all seven buttons in canonical order", () => {
  assert.deepEqual(
    [...DEFAULT_LIST_RAIL_BUTTONS],
    ["search", "date", "sort", "select", "older", "refresh", "mark-all"],
  )
  assert.deepEqual([...LIST_RAIL_BUTTON_ORDER], [...DEFAULT_LIST_RAIL_BUTTONS])
})

test("decoding drops unknown keys and duplicates, keeps the pick order", () => {
  assert.deepEqual(sanitizeListRailButtons(["refresh", "nope", "search", "refresh"]), [
    "refresh",
    "search",
  ])
  assert.deepEqual(sanitizeListRailButtons([]), [])
  assert.deepEqual(sanitizeListRailButtons([42, null, "sort"]), ["sort"])
})

test("a non-array gives the default; an empty array is valid", () => {
  assert.deepEqual(sanitizeListRailButtons("search"), [...DEFAULT_LIST_RAIL_BUTTONS])
  assert.deepEqual(sanitizeListRailButtons(null), [...DEFAULT_LIST_RAIL_BUTTONS])
  assert.deepEqual(sanitizeListRailButtons({ 0: "search" }), [...DEFAULT_LIST_RAIL_BUTTONS])
  assert.deepEqual(sanitizeListRailButtons([]), [])
})

test("the rail renders the picks in canonical order, not pick order", () => {
  assert.deepEqual(resolveListRailVisibleButtons(["mark-all", "search", "refresh"]), [
    "search",
    "refresh",
    "mark-all",
  ])
  assert.deepEqual(resolveListRailVisibleButtons(["bogus"]), [])
  assert.deepEqual(resolveListRailVisibleButtons(), [...DEFAULT_LIST_RAIL_BUTTONS])
})

test("toggling adds and removes, and rejects unknown keys", () => {
  const all = [...DEFAULT_LIST_RAIL_BUTTONS]
  assert.deepEqual(toggleListRailButton(all, LIST_RAIL_BUTTONS.MARK_ALL), [
    "search",
    "date",
    "sort",
    "select",
    "older",
    "refresh",
  ])
  assert.deepEqual(toggleListRailButton([], LIST_RAIL_BUTTONS.SEARCH), ["search"])
  assert.deepEqual(toggleListRailButton(["search"], LIST_RAIL_BUTTONS.SEARCH), [])
  assert.equal(toggleListRailButton(all, "bogus"), null)
  // A corrupted stored value toggles against the default, never against garbage.
  assert.deepEqual(toggleListRailButton("junk", LIST_RAIL_BUTTONS.DATE), [
    "search",
    "sort",
    "select",
    "older",
    "refresh",
    "mark-all",
  ])
})
