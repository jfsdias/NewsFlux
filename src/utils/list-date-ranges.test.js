import assert from "node:assert/strict"
import process from "node:process"
import test, { afterEach, mock } from "node:test"

import dayjs from "dayjs"

import {
  getListDateBounds,
  getListDatePickerValue,
  isListDateRange,
  LIST_DATE_RANGES,
} from "./list-date-ranges.js" // eslint-disable-line import/extensions -- Node ESM tests require the explicit extension.

const seconds = (...parts) => new Date(...parts).getTime() / 1000
const at = (...parts) => mock.timers.enable({ apis: ["Date"], now: new Date(...parts).getTime() })
// Miniflux compares with ">" and "<": what the list holds for these bounds.
const holds = ({ after, before }, second) => second > after && (before === null || second < before)

afterEach(() => mock.timers.reset())

test("a range counts whole days, today included, and has no upper bound", () => {
  at(2026, 5, 10, 21, 30)
  const firstDay = { today: 10, "3d": 8, "7d": 4, "30d": 12 }
  assert.deepEqual(LIST_DATE_RANGES, [
    "today",
    "yesterday",
    ...Object.keys(firstDay).filter((name) => name !== "today"),
  ])
  for (const [range, day] of Object.entries(firstDay)) {
    const bounds = getListDateBounds(range)
    const start = seconds(2026, range === "30d" ? 4 : 5, day)
    assert.equal(bounds.before, null, range)
    assert.equal(holds(bounds, start), true, `${range} holds its first midnight`)
    assert.equal(holds(bounds, start - 1), false, `${range} leaves the day before out`)
  }
})

test("a range moves with the calendar, not with the clock", () => {
  at(2026, 5, 10, 0, 5)
  const morning = getListDateBounds("7d")
  mock.timers.setTime(new Date(2026, 5, 10, 23, 55).getTime())
  assert.deepEqual(getListDateBounds("7d"), morning, "the same day asks the server the same thing")
  mock.timers.setTime(new Date(2026, 5, 11, 0, 5).getTime())
  assert.equal(getListDateBounds("7d").after - morning.after, 24 * 3600)
})

test("past midnight a range still means the days of the list on screen", () => {
  at(2026, 5, 10, 23, 50)
  const shown = Object.fromEntries(
    LIST_DATE_RANGES.map((range) => [range, getListDateBounds(range)]),
  )
  mock.timers.setTime(new Date(2026, 5, 11, 0, 5).getTime())
  for (const range of LIST_DATE_RANGES) {
    assert.deepEqual(getListDateBounds(range, "2026-06-10"), shown[range], range)
    assert.notDeepEqual(getListDateBounds(range), shown[range], `${range} moves when asked again`)
  }
  assert.deepEqual(getListDateBounds("2026-06-02", "2026-06-10"), getListDateBounds("2026-06-02"))
})

test("a single day holds all of it, both midnights included and neither neighbour", () => {
  for (const day of ["2026-06-10", dayjs("2026-06-10"), dayjs("2026-06-10T15:00")]) {
    const bounds = getListDateBounds(day)
    assert.equal(holds(bounds, seconds(2026, 5, 10)), true, "published at 00:00:00")
    assert.equal(holds(bounds, seconds(2026, 5, 10, 23, 59, 59)), true, "published at 23:59:59")
    assert.equal(holds(bounds, seconds(2026, 5, 9, 23, 59, 59)), false)
    assert.equal(holds(bounds, seconds(2026, 5, 11)), false)
  }
})

test("only the known names are ranges", () => {
  for (const value of ["", null, undefined, "2026-06-10", "5d", "constructor", "toString", 7]) {
    assert.equal(isListDateRange(value), false, String(value))
  }
  assert.equal(
    LIST_DATE_RANGES.every((range) => isListDateRange(range)),
    true,
  )
  assert.equal(isListDateRange("yesterday"), true)
})

test("the calendar marks today for Today, yesterday for Yesterday, a chosen day, none for longer ranges", () => {
  at(2026, 5, 10, 21, 30)
  assert.equal(getListDatePickerValue("today").format("YYYY-MM-DD"), "2026-06-10")
  assert.equal(getListDatePickerValue("yesterday").format("YYYY-MM-DD"), "2026-06-09")
  assert.equal(getListDatePickerValue("2026-06-02"), "2026-06-02")
  assert.equal(getListDatePickerValue("7d"), null)
  assert.equal(getListDatePickerValue(null), null)
})

test("Yesterday holds the whole local day before today, both midnights included", () => {
  at(2026, 5, 10, 21, 30)
  const bounds = getListDateBounds("yesterday")
  assert.equal(bounds.before, seconds(2026, 5, 9, 23, 59, 59) + 1)
  assert.equal(bounds.after, seconds(2026, 5, 9) - 1)
  assert.equal(holds(bounds, seconds(2026, 5, 9)), true, "published at 00:00:00")
  assert.equal(holds(bounds, seconds(2026, 5, 9, 23, 59, 59)), true, "published at 23:59:59")
  assert.equal(holds(bounds, seconds(2026, 5, 8, 23, 59, 59)), false)
  assert.equal(holds(bounds, seconds(2026, 5, 10)), false, "today is out")
})

test("Yesterday across a month start is the last day of the previous month", () => {
  at(2026, 2, 1, 9, 0) // 2026-03-01
  const bounds = getListDateBounds("yesterday")
  assert.equal(holds(bounds, seconds(2026, 1, 28, 12)), true)
  assert.equal(holds(bounds, seconds(2026, 1, 28, 23, 59, 59)), true)
  assert.equal(holds(bounds, seconds(2026, 1, 27, 23, 59, 59)), false)
  assert.equal(holds(bounds, seconds(2026, 2, 1)), false)
  assert.equal(getListDatePickerValue("yesterday").format("YYYY-MM-DD"), "2026-02-28")
})

test("Yesterday across a clock change keeps the whole local day, whatever its length", () => {
  // Europe/Lisbon springs forward on 2027-03-28: that day has 23 hours.
  const previousTz = process.env.TZ
  process.env.TZ = "Europe/Lisbon"
  try {
    at(2027, 2, 29, 12, 0) // 2027-03-29, the day after the change
    const bounds = getListDateBounds("yesterday")
    const dayStart = seconds(2027, 2, 28) // local midnight, WET
    const dayEnd = dayStart + 23 * 3600 - 1 // the 23-hour day ends at 23:59:59 WEST
    assert.equal(bounds.after, dayStart - 1)
    assert.equal(bounds.before, dayEnd + 1)
    assert.equal(holds(bounds, dayStart), true)
    assert.equal(holds(bounds, dayEnd), true)
    assert.equal(holds(bounds, dayEnd + 1), false)
    assert.equal(holds(bounds, dayStart - 1), false)
  } finally {
    if (previousTz === undefined) {
      delete process.env.TZ
    } else {
      process.env.TZ = previousTz
    }
  }
})
