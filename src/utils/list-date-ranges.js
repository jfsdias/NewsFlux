import dayjs from "dayjs"

// A list's date filter is one value: a day ("2026-12-20", or the Dayjs the picker gives) or one of
// these names. A name keeps its meaning tomorrow, which a date does not: that is what makes it
// worth saving in a view. Everything that compares or stores the filter treats both alike.
// The number is how many days it covers, today included.
const RANGE_DAYS = { today: 1, "3d": 3, "7d": 7, "30d": 30 }

/** @typedef {keyof typeof RANGE_DAYS} ListDateRange */

export const LIST_DATE_RANGES = /** @type {ListDateRange[]} */ (Object.keys(RANGE_DAYS))

/**
 * @param {unknown} filterDate
 * @returns {filterDate is ListDateRange}
 */
export const isListDateRange = (filterDate) =>
  typeof filterDate === "string" && Object.hasOwn(RANGE_DAYS, filterDate)

/**
 * "Today", "Last 7 days"; `short` drops the "Last" where the buttons sit side by side.
 * @param {ListDateRange} range
 * @param {(key: string, params?: object) => string} t
 * @param {{ short?: boolean }} [options]
 */
export const getListDateRangeLabel = (range, t, { short = false } = {}) =>
  range === "today"
    ? t("search.today")
    : t(short ? "search.range_days_short" : "search.range_days", { count: RANGE_DAYS[range] })

/**
 * What to ask Miniflux for, in seconds. Its `*_after` and `*_before` leave the limit itself out, so
 * each bound is one second outside the days wanted: feeds that give only a date publish at exactly
 * midnight, and the day filter used to lose them.
 *
 * A range counts whole days, like the list's own day sections. Its limit changes at midnight only,
 * so paging, refreshing and marking as read during the day all mean the same stories.
 *
 * @param {import("dayjs").ConfigType} filterDate
 * @returns {{ after: number, before: number | null }}
 */
export const getListDateBounds = (filterDate) => {
  if (isListDateRange(filterDate)) {
    const firstDay = dayjs()
      .startOf("day")
      .subtract(RANGE_DAYS[filterDate] - 1, "day")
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
  return filterDate === "today" ? dayjs().startOf("day") : null
}
