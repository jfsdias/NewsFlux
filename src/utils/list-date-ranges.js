import dayjs from "dayjs"

// A list's date filter is one value: a day ("2026-12-20", or the Dayjs the picker gives) or one of
// these names. A name keeps its meaning tomorrow, which a date does not: that is what makes it
// worth saving in a view. Everything that compares or stores the filter treats both alike.
// The number is how many days it covers, today included; "yesterday" is the whole local day
// before today and covers none of today.
const RANGE_DAYS = { today: 1, "3d": 3, "7d": 7, "30d": 30 }
const YESTERDAY = "yesterday"

/** @typedef {keyof typeof RANGE_DAYS | typeof YESTERDAY} ListDateRange */

export const LIST_DATE_RANGES = /** @type {ListDateRange[]} */ ([
  "today",
  YESTERDAY,
  "3d",
  "7d",
  "30d",
])

/**
 * @param {unknown} filterDate
 * @returns {filterDate is ListDateRange}
 */
export const isListDateRange = (filterDate) =>
  filterDate === YESTERDAY ||
  (typeof filterDate === "string" && Object.hasOwn(RANGE_DAYS, filterDate))

/**
 * "Today", "Yesterday", "Last 7 days"; `short` drops the "Last" where the buttons sit side by side.
 * @param {ListDateRange} range
 * @param {(key: string, params?: object) => string} t
 * @param {{ short?: boolean }} [options]
 */
export const getListDateRangeLabel = (range, t, { short = false } = {}) => {
  if (range === "today") {
    return t("search.today")
  }
  if (range === YESTERDAY) {
    return t("search.yesterday")
  }
  return t(short ? "search.range_days_short" : "search.range_days", { count: RANGE_DAYS[range] })
}

/**
 * What to ask Miniflux for, in seconds. Its `*_after` and `*_before` leave the limit itself out, so
 * each bound is one second outside the days wanted: feeds that give only a date publish at exactly
 * midnight, and the day filter used to lose them.
 *
 * A range counts whole days, like the list's own day sections, from `listDay`: the day its list was
 * asked on. Past midnight the next pages and "Mark all" still mean the days on screen; the list moves
 * to the new day when it is asked again.
 *
 * @param {import("dayjs").ConfigType} filterDate
 * @param {string | null} [listDay] "YYYY-MM-DD"; today without one
 * @returns {{ after: number, before: number | null }}
 */
export const getListDateBounds = (filterDate, listDay = null) => {
  if (isListDateRange(filterDate)) {
    const today = dayjs(listDay ?? undefined)
    if (filterDate === YESTERDAY) {
      const day = today.subtract(1, "day")
      return { after: day.startOf("day").unix() - 1, before: day.endOf("day").unix() + 1 }
    }
    const firstDay = today.startOf("day").subtract(RANGE_DAYS[filterDate] - 1, "day")
    return { after: firstDay.unix() - 1, before: null }
  }
  const day = dayjs(filterDate)
  return { after: day.startOf("day").unix() - 1, before: day.endOf("day").unix() + 1 }
}

/**
 * The day the calendar marks; a range longer than a day marks none.
 * @param {import("dayjs").ConfigType} filterDate
 */
export const getListDatePickerValue = (filterDate) => {
  if (!isListDateRange(filterDate)) {
    return filterDate ?? null
  }
  if (filterDate === "today") {
    return dayjs().startOf("day")
  }
  if (filterDate === YESTERDAY) {
    return dayjs().subtract(1, "day").startOf("day")
  }
  return null
}
