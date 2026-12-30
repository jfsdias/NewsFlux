// Which sources need the reader's attention on the Sources page, and in which order.

// How many "Needs attention" cards are on show before "Show more".
export const ATTENTION_VISIBLE_LIMIT = 3

const ATTENTION_RANK = Object.freeze({ error: 0, paused: 1, stale: 2 })

const isAttentionStatus = (status) => Object.hasOwn(ATTENTION_RANK, status)

export const getFeedFailureCount = (feed) => {
  const count = Number(feed?.parsing_error_count ?? 0)
  return Number.isFinite(count) && count > 0 ? Math.trunc(count) : 0
}

/**
 * Feeds that are failing, paused or stale: errors first (most failures first), then paused, then
 * stale (longest unchecked first); ties by title.
 *
 * @param {Array<object>} feeds
 * @param {Map<number|string, {status: string, days: number}>} healthByFeed
 * @returns {Array<{ feed: object, health: object }>}
 */
export const getAttentionItems = (feeds, healthByFeed) =>
  feeds
    .map((feed) => ({ feed, health: healthByFeed.get(feed.id) }))
    .filter(({ health }) => health && isAttentionStatus(health.status))
    .toSorted((left, right) => {
      const rank = ATTENTION_RANK[left.health.status] - ATTENTION_RANK[right.health.status]
      if (rank !== 0) {
        return rank
      }
      if (
        left.health.status === "error" &&
        getFeedFailureCount(left.feed) !== getFeedFailureCount(right.feed)
      ) {
        return getFeedFailureCount(right.feed) - getFeedFailureCount(left.feed)
      }
      if (left.health.status === "stale" && left.health.days !== right.health.days) {
        return right.health.days - left.health.days
      }
      return String(left.feed.title).localeCompare(String(right.feed.title))
    })

/** The feed's site address when it is a plain http(s) URL, otherwise null (never `javascript:`). */
export const getOpenableSiteUrl = (feed) => {
  const value = feed?.site_url
  if (typeof value !== "string") {
    return null
  }
  try {
    const url = new URL(value.trim())
    return url.protocol === "http:" || url.protocol === "https:" ? url.href : null
  } catch {
    return null
  }
}
