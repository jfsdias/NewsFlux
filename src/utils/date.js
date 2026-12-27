import dayjs from "dayjs"
import duration from "dayjs/plugin/duration"
import localizedFormat from "dayjs/plugin/localizedFormat"
import relativeTime from "dayjs/plugin/relativeTime"
import utc from "dayjs/plugin/utc"

import { polyglotState } from "@/hooks/useLanguage"

dayjs.extend(duration)
dayjs.extend(localizedFormat)
dayjs.extend(relativeTime)
dayjs.extend(utc)

export const checkIsInLast24Hours = (dateString) => {
  const targetDate = /^\d+$/.test(dateString) ? dayjs(Number(dateString) * 1000) : dayjs(dateString)
  return targetDate.isAfter(dayjs().subtract(24, "hour"))
}

export const get24HoursAgoTimestamp = () => dayjs().subtract(24, "hour").unix()

export const getTimestamp = (dateString) => dayjs(dateString).unix()

export const formatLocalizedDate = (dateString) => dayjs(dateString).format("LL")

// Day section headers in the editorial list: weekday and localized date.
export const formatSectionDate = (dateString) => dayjs(dateString).format("dddd, LL")

export const formatShortDate = (dateString) => {
  const date = dayjs(dateString)
  return date.format(date.isSame(dayjs(), "year") ? "MMM D" : "ll")
}

// "9:40 PM" on the given day, "Tue 9:40 PM" on another one.
export const formatDayTime = (dateString, today) => {
  const date = dayjs(dateString)
  return date.format(date.isSame(today, "day") ? "LT" : "ddd LT")
}

export const generateReadableDate = (dateString) => dayjs(dateString).format("dddd · LL · LT")

// `asOf` (optional, ms or date) freezes the reference time, e.g. a Home snapshot that must not drift.
export const generateRelativeTime = (dateString, showDetailed, asOf) => {
  const { polyglot } = polyglotState.get()

  if (!showDetailed) {
    const now = asOf == null ? dayjs() : dayjs(asOf)
    const target = dayjs(dateString)
    const relativeTime = target.from(now)
    const diffInSeconds = dayjs.duration(now.diff(target)).asSeconds()
    if (diffInSeconds >= 0 && diffInSeconds < 60) {
      return polyglot.t("date.just_now")
    }
    return relativeTime
  }

  const now = dayjs()
  const target = dayjs(dateString)
  const diff = target.diff(now)
  const diffDuration = dayjs.duration(Math.abs(diff))

  const years = diffDuration.years()
  const months = diffDuration.months()
  const days = diffDuration.days()
  const hours = diffDuration.hours()
  const minutes = diffDuration.minutes()

  const timeUnits = []
  if (years > 0) {
    timeUnits.push(polyglot.t("date.years", years))
  }
  if (months > 0) {
    timeUnits.push(polyglot.t("date.months", months))
  }
  if (days > 0) {
    timeUnits.push(polyglot.t("date.days", days))
  }
  if (hours > 0) {
    timeUnits.push(polyglot.t("date.hours", hours))
  }
  if (minutes > 0) {
    timeUnits.push(polyglot.t("date.minutes", minutes))
  }

  if (timeUnits.length === 0) {
    return polyglot.t("date.just_now")
  }

  const relativeTime = timeUnits.join(" ")
  return diff > 0
    ? polyglot.t("date.in_time", { time: relativeTime })
    : polyglot.t("date.time_ago", { time: relativeTime })
}

// Short form for dense rows: "now", "18 min", "2 h", "3 d". Future dates read as "now".
export const generateCompactRelativeTime = (dateString) => {
  const { polyglot } = polyglotState.get()
  const minutes = Math.max(0, dayjs().diff(dayjs(dateString), "minute"))

  if (minutes < 1) {
    return polyglot.t("date.short_now")
  }
  if (minutes < 60) {
    return polyglot.t("date.short_minutes", { count: minutes })
  }
  const hours = Math.floor(minutes / 60)
  if (hours < 24) {
    return polyglot.t("date.short_hours", { count: hours })
  }
  const days = Math.floor(hours / 24)
  if (days < 30) {
    return polyglot.t("date.short_days", { count: days })
  }
  if (days < 365) {
    return polyglot.t("date.short_months", { count: Math.floor(days / 30) })
  }
  return polyglot.t("date.short_years", { count: Math.floor(days / 365) })
}

// The short form as a phrase of its own: "just now", "18 min ago", "2 h ago".
export const generateCompactTimeAgo = (dateString) => {
  const { polyglot } = polyglotState.get()

  return dayjs().diff(dayjs(dateString), "minute") < 1
    ? polyglot.t("date.just_now")
    : polyglot.t("date.time_ago", { time: generateCompactRelativeTime(dateString) })
}

export const generateReadingTime = (time) => {
  const { polyglot } = polyglotState.get()

  const minuteStr = polyglot.t("date.minutes", time)
  return polyglot.t("article_card.reading_time", { time: minuteStr })
}
