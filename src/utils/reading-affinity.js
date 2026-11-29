// NF-0904: view model for the "Your reading" page. Pure, no I/O. The reason text lives only in
// `affinityReason` so Home cards (NF-0905) can show the exact same sentence.

export const REMOVED_SOURCE_NAME = "Removed source"
export const AFFINITY_MIN_IMPRESSIONS = 30 // keep in sync with services/reading_signals/affinity.py
const AFFINITY_HALF_LIFE_DAYS = 30
export const MAX_AFFINITY_ROWS = 500

const SERVER_STATES = Object.freeze({
  learning: "learning",
  neutral: "neutral",
  preferred: "boosted",
  rarely_opened: "rarely_opened",
})
const STATE_ORDER = Object.freeze({ boosted: 0, neutral: 1, rarely_opened: 2, learning: 3 })
export const AFFINITY_STATE_LABELS = Object.freeze({
  boosted: "Boosted",
  neutral: "Neutral",
  rarely_opened: "Rarely opened",
  learning: "Learning",
})
const REASONS = Object.freeze({
  learning: "Not enough reading yet to learn about this source.",
  neutral: "You open stories from this source about as often as from your other sources.",
  boosted: "You open more of the stories you see from this source than from your other sources.",
  rarely_opened: "You rarely open the stories you see from this source.",
})
const EXPORT_ROW_KEYS = ["feed_id", "day", "impressions", "opens", "read_to_end", "stars"]
const DAY = /^\d{4}-\d{2}-\d{2}$/u

const isFeedId = (value) => Number.isSafeInteger(value) && value > 0
const isCount = (value) => typeof value === "number" && Number.isFinite(value) && value >= 0
const isPlainObject = (value) =>
  value !== null && typeof value === "object" && !Array.isArray(value)

export const affinityStateFromServer = (state) => SERVER_STATES[state] ?? "learning"

// `metrics` is accepted so callers can pass the row; the wording does not depend on it today.
export const affinityReason = (state) => REASONS[state] ?? REASONS.learning

export const describeAffinityWindow = (payload) => {
  const days =
    Number.isSafeInteger(payload?.half_life_days) && payload.half_life_days > 0
      ? payload.half_life_days
      : AFFINITY_HALF_LIFE_DAYS
  return `Recent reading counts more: what you read counts half as much after ${days} days. A source needs at least ${AFFINITY_MIN_IMPRESSIONS} stories seen before it leaves learning.`
}

const toRow = (source, feedsById) => {
  if (
    !isPlainObject(source) ||
    !isFeedId(source.feed_id) ||
    !isCount(source.decayed_impressions) ||
    !isCount(source.decayed_opens) ||
    !isCount(source.decayed_read_to_end) ||
    typeof source.affinity !== "number" ||
    !Number.isFinite(source.affinity)
  ) {
    return null
  }
  const state = affinityStateFromServer(source.state)
  const title = feedsById.get(String(source.feed_id))?.title
  return {
    feedId: source.feed_id,
    name: typeof title === "string" && title.trim() ? title.trim() : REMOVED_SOURCE_NAME,
    seen: Math.round(source.decayed_impressions),
    opened: Math.round(source.decayed_opens),
    readToEnd: Math.round(source.decayed_read_to_end),
    affinityPercent: Math.round(Math.min(1, Math.max(0, source.affinity)) * 100),
    state,
    reason: affinityReason(state),
  }
}

const compareRows = (a, b) =>
  STATE_ORDER[a.state] - STATE_ORDER[b.state] ||
  b.affinityPercent - a.affinityPercent ||
  a.name.localeCompare(b.name) ||
  a.feedId - b.feedId

export const buildAffinityRows = (payload, feedsById) => {
  const sources = Array.isArray(payload?.sources) ? payload.sources : []
  return sources
    .map((source) => toRow(source, feedsById))
    .filter(Boolean)
    .toSorted(compareRows)
    .slice(0, MAX_AFFINITY_ROWS)
}

export const exportFilename = (date = new Date()) =>
  `newsflux-reading-signals-${date.toISOString().slice(0, 10)}.json`

// Defence in depth: whatever the service returns, the downloaded file holds only aggregates.
export const sanitizeExportPayload = (payload) => {
  if (!isPlainObject(payload) || !Array.isArray(payload.rows)) {
    return null
  }
  const rows = []
  for (const row of payload.rows) {
    if (
      isPlainObject(row) &&
      isFeedId(row.feed_id) &&
      DAY.test(row.day ?? "") &&
      ["impressions", "opens", "read_to_end", "stars"].every((key) => isCount(row[key]))
    ) {
      rows.push(Object.fromEntries(EXPORT_ROW_KEYS.map((key) => [key, row[key]])))
    }
  }
  return { schema: payload.schema, rows }
}
