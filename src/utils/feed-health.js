// The holder of saved links is disabled on purpose: the server read it once at creation and never
// polls it again, so it can never fail and is never counted as paused or old.
// eslint-disable-next-line import/extensions
import { isSavedLinksHolder } from "./saved-links.js"

// Consecutive failed refreshes before a source is shown as failing and offered a retry. A single
// timeout or a flaky server recovers on Miniflux's next poll (the counter resets on success), so
// it is not worth an alert. Three matches Miniflux's default POLLING_PARSING_ERROR_LIMIT, after
// which Miniflux stops polling the feed until it is refreshed by hand: from there a retry is needed.
export const FEED_ERROR_ALERT_THRESHOLD = 3

export default function hasProviderReportedFeedError(feed) {
  return (
    !isSavedLinksHolder(feed) &&
    Number(feed?.parsing_error_count ?? 0) >= FEED_ERROR_ALERT_THRESHOLD &&
    feed?.disabled !== true
  )
}

export function feedCheckTime(feed, now = Date.now()) {
  const value = feed?.checked_at
  if (typeof value !== "string") {
    return null
  }
  const match =
    /^(\d{4})-(\d{2})-(\d{2})[Tt](\d{2}):(\d{2}):(\d{2})(?:\.\d+)?([Zz]|[+-]\d{2}:\d{2})$/.exec(
      value,
    )
  if (!match) {
    return null
  }
  const [, yearText, monthText, dayText, hourText, minuteText, secondText, zone] = match
  const [year, month, day, hour, minute, second] = [
    yearText,
    monthText,
    dayText,
    hourText,
    minuteText,
    secondText,
  ].map(Number)
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0)
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]
  if (
    year <= 1 ||
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > days[month - 1] ||
    hour > 23 ||
    minute > 59 ||
    second > 59
  ) {
    return null
  }
  if (
    zone.toUpperCase() !== "Z" &&
    (Number(zone.slice(1, 3)) > 23 || Number(zone.slice(4, 6)) > 59)
  ) {
    return null
  }
  const time = Date.parse(value)
  return Number.isFinite(time) && time <= now ? time : null
}

export function feedCheckAge(feed, now = Date.now()) {
  if (isSavedLinksHolder(feed)) {
    return "recent"
  }
  const time = feedCheckTime(feed, now)
  if (time === null) {
    return "unknown"
  }
  return now - time <= 24 * 60 * 60 * 1000 ? "recent" : "old"
}

export function providerErrorStatus(feed) {
  if (isSavedLinksHolder(feed)) {
    return "none"
  }
  const count = feed?.parsing_error_count
  if (typeof count !== "number" || !Number.isSafeInteger(count) || count < 0) {
    return "errorUnknown"
  }
  return count > 0 ? "errors" : "none"
}

export function summarizeFeedHealth(feeds, now = Date.now()) {
  const summary = {
    total: feeds.length,
    errors: 0,
    errorUnknown: 0,
    disabled: 0,
    recent: 0,
    old: 0,
    unknown: 0,
  }
  for (const feed of feeds) {
    const error = providerErrorStatus(feed)
    if (error !== "none") {
      summary[error] += 1
    }
    if (feed?.disabled === true && !isSavedLinksHolder(feed)) {
      summary.disabled += 1
    }
    summary[feedCheckAge(feed, now)] += 1
  }
  return summary
}
