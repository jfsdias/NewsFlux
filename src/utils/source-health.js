// Node's direct unit runner requires the extension; Vite resolves the same module.
// eslint-disable-next-line import/extensions
import hasProviderReportedFeedError, { feedCheckTime } from "./feed-health.js"
// eslint-disable-next-line import/extensions
import { isSavedLinksHolder } from "./saved-links.js"

const DAY_MS = 24 * 60 * 60 * 1000

export const SOURCE_HEALTH_FILTERS = Object.freeze({ ALL: "all", STALE: "stale", ERROR: "error" })

/**
 * Health of one source for the Sources page, from the same provider data as the feed table:
 * a provider-reported parse error, a paused (disabled) feed, and how long ago the feed was last
 * checked. Miniflux does not report the date of the newest story, so "stale" means the feed has
 * not been checked for more than a day, not that it has stopped publishing.
 *
 * The holder of saved links is the exception: it is disabled on purpose (the server never polls
 * it again) and was read once at creation, so no place may call it paused, failing or stale.
 *
 * @param {{ disabled?: boolean }} feed
 * @param {number} [now]
 * @returns {{ status: "ok" | "stale" | "error" | "paused" | "unchecked", checkedAt: number | null, days: number }}
 */
export const getSourceHealth = (feed, now = Date.now()) => {
  const checkedAt = feedCheckTime(feed, now)

  if (isSavedLinksHolder(feed)) {
    return { status: "ok", checkedAt: checkedAt ?? now, days: 0 }
  }
  if (feed?.disabled === true) {
    return { status: "paused", checkedAt, days: 0 }
  }
  if (hasProviderReportedFeedError(feed)) {
    return { status: "error", checkedAt, days: 0 }
  }
  if (checkedAt === null) {
    return { status: "unchecked", checkedAt, days: 0 }
  }
  const age = now - checkedAt
  if (age > DAY_MS) {
    return { status: "stale", checkedAt, days: Math.floor(age / DAY_MS) }
  }
  return { status: "ok", checkedAt, days: 0 }
}

export const matchesSourceHealthFilter = (health, filter) =>
  filter === SOURCE_HEALTH_FILTERS.ALL || health.status === filter

/** Compact "how long ago" for a source row: "just now", "12 min ago", "3 h ago", "2 d ago". */
export const formatShortAge = (checkedAt, now = Date.now()) => {
  const minutes = Math.max(0, Math.floor((now - checkedAt) / 60_000))
  if (minutes < 1) {
    return "just now"
  }
  if (minutes < 60) {
    return `${minutes} min ago`
  }
  const hours = Math.floor(minutes / 60)
  if (hours < 24) {
    return `${hours} h ago`
  }
  return `${Math.floor(hours / 24)} d ago`
}
