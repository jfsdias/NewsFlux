import assert from "node:assert/strict"
import test from "node:test"

const {
  DEFAULT_LIST_RAIL_BUTTONS,
  LIST_RAIL_BUTTON_ORDER,
  LIST_RAIL_BUTTONS,
  migrateListRailButtons,
  resolveListRailTools,
  resolveListRailVisibleButtons,
  sanitizeListRailButtons,
  toggleListRailButton,
} = await import(new URL("list-rail-buttons.js", import.meta.url))

test("the default is Search and Mark all; the canonical order has all seven", () => {
  assert.deepEqual([...DEFAULT_LIST_RAIL_BUTTONS], ["search", "mark-all"])
  assert.deepEqual(
    [...LIST_RAIL_BUTTON_ORDER],
    ["search", "date", "sort", "select", "older", "refresh", "mark-all"],
  )
})

test("the old key: the full set was nobody's choice, a smaller one stays", () => {
  assert.deepEqual(migrateListRailButtons([...LIST_RAIL_BUTTON_ORDER]), ["search", "mark-all"])
  assert.deepEqual(migrateListRailButtons([...LIST_RAIL_BUTTON_ORDER].toReversed()), [
    "search",
    "mark-all",
  ])
  assert.deepEqual(migrateListRailButtons(["sort", "older"]), ["sort", "older"])
  assert.deepEqual(migrateListRailButtons([]), [])
  assert.equal(migrateListRailButtons(), undefined)
  assert.equal(migrateListRailButtons("search"), undefined)
})

test("the rail draws the picks that apply to the list; More holds the rest", () => {
  const list = { source: "all", date: true, select: true }
  assert.deepEqual(resolveListRailTools(["mark-all", "search"], list), {
    visible: ["search", "mark-all"],
    menu: ["date", "sort", "select", "older", "refresh"],
  })
  assert.deepEqual(
    resolveListRailTools(["search", "mark-all"], { ...list, source: "history", select: false }),
    { visible: ["search"], menu: ["date", "sort", "refresh"] },
  )
  assert.deepEqual(resolveListRailTools([...LIST_RAIL_BUTTON_ORDER], list).menu, [])
  assert.deepEqual(resolveListRailTools(["mark-all"], { ...list, docked: true }), {
    visible: [],
    menu: ["search", "date", "sort", "select", "older", "refresh"],
  })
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
  const all = [...LIST_RAIL_BUTTON_ORDER]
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
    "mark-all",
    "date",
  ])
})
