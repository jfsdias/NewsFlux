import assert from "node:assert/strict"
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
  assert.deepEqual(LIST_DATE_RANGES, Object.keys(firstDay))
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

test("a single day holds all of it, both midnights included and neither neighbour", () => {
  for (const day of ["2026-06-10", dayjs("2026-06-10"), dayjs("2026-06-10T15:00")]) {
    const bounds = getListDateBounds(day)
    assert.equal(holds(bounds, seconds(2026, 5, 10)), true, "published at 00:00:00")
    assert.equal(holds(bounds, seconds(2026, 5, 10, 23, 59, 59)), true, "published at 23:59:59")
    assert.equal(holds(bounds, seconds(2026, 5, 9, 23, 59, 59)), false)
    assert.equal(holds(bounds, seconds(2026, 5, 11)), false)
  }
})

test("only the four known names are ranges", () => {
  for (const value of ["", null, undefined, "2026-06-10", "5d", "constructor", "toString", 7]) {
    assert.equal(isListDateRange(value), false, String(value))
  }
  assert.equal(
    LIST_DATE_RANGES.every((range) => isListDateRange(range)),
    true,
  )
})

test("the calendar marks today for Today, the chosen day for a day and nothing for longer ranges", () => {
  at(2026, 5, 10, 21, 30)
  assert.equal(getListDatePickerValue("today").format("YYYY-MM-DD"), "2026-06-10")
  assert.equal(getListDatePickerValue("2026-06-02"), "2026-06-02")
  assert.equal(getListDatePickerValue("7d"), null)
  assert.equal(getListDatePickerValue(null), null)
})
