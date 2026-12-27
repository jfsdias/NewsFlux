import { useStore } from "@nanostores/react"
import { computed } from "nanostores"

import { polyglotState } from "@/hooks/useLanguage"
import { clockState } from "@/store/clockState"
import {
  formatDayTime,
  formatLocalizedDate,
  formatSectionDate,
  formatShortDate,
  generateCompactRelativeTime,
  generateCompactTimeAgo,
  generateReadableDate,
  generateReadingTime,
  generateRelativeTime,
} from "@/utils/date"
import { getListDateRangeLabel, isListDateRange } from "@/utils/list-date-ranges"

// The date helpers read the language and the clock from outside React, so a compiled component
// would keep their first answer for ever. Here they are new functions whenever that answer can
// change, which is what makes the component ask again.
const dateLabelsState = computed(polyglotState, ({ polyglot }) => ({
  /**
   * @param {string} date
   * @param {number} today
   */
  formatDayTime: (date, today) => formatDayTime(date, today),
  /**
   * A list's date filter: "Last 7 days", or the day ("December 20, 2026"; short: "Dec 20").
   * @param {string} date
   * @param {{ short?: boolean }} [options]
   */
  formatListDate: (date, { short = false } = {}) =>
    isListDateRange(date)
      ? getListDateRangeLabel(date, polyglot.t.bind(polyglot))
      : short
        ? formatShortDate(date)
        : formatLocalizedDate(date),
  /** @param {string} date */
  formatLocalizedDate: (date) => formatLocalizedDate(date),
  /** @param {string} date */
  formatSectionDate: (date) => formatSectionDate(date),
  /** @param {string} date */
  formatShortDate: (date) => formatShortDate(date),
  /** @param {string} date */
  generateReadableDate: (date) => generateReadableDate(date),
  /** @param {number} minutes */
  generateReadingTime: (minutes) => generateReadingTime(minutes),
}))

const timeLabelsState = computed([polyglotState, clockState], () => ({
  /** @param {string} date */
  generateCompactRelativeTime: (date) => generateCompactRelativeTime(date),
  /** @param {string} date */
  generateCompactTimeAgo: (date) => generateCompactTimeAgo(date),
  /**
   * @param {string} date
   * @param {boolean} [detailed]
   * @param {number | string} [asOf]
   */
  generateRelativeTime: (date, detailed, asOf) => generateRelativeTime(date, detailed, asOf),
}))

/** Dates and reading times in the current language. */
const useDateLabels = () => useStore(dateLabelsState)

/** How long ago something was, in the current language, kept up to date while it is on screen. */
export const useTimeLabels = () => useStore(timeLabelsState)

export default useDateLabels
