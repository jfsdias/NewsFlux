// NF-0904: view model for the "Your reading" page. Pure, no I/O. The reason text lives only in
// `affinityReason` so Home cards (NF-0905) can show the exact same sentence.

export const AFFINITY_MIN_IMPRESSIONS = 20 // keep in sync with services/reading_signals/affinity.py
const AFFINITY_HALF_LIFE_DAYS = 30
export const MAX_AFFINITY_ROWS = 500
// The service's Home weight stays within 1 ± this (MAX_WEIGHT_DELTA in
// services/reading_signals/affinity.py; reading-affinity.test.js checks they agree).
const HOME_WEIGHT_MAX_DELTA = 0.3
// The meter spans 0x to 3x the account average; the average sits at one third of the track.
const METER_MAX_RELATIVE = 3
const ABOUT_AVERAGE_RANGE = [0.95, 1.05]

const SERVER_STATES = Object.freeze({
  learning: "learning",
  neutral: "neutral",
  preferred: "boosted",
  rarely_opened: "rarely_opened",
})
const STATE_ORDER = Object.freeze({
  boosted: 0,
  neutral: 1,
  lifted: 1,
  lowered: 1,
  rarely_opened: 2,
  learning: 3,
})
const EXPORT_ROW_KEYS = ["feed_id", "day", "impressions", "opens", "read_to_end", "stars"]
const DAY = /^\d{4}-\d{2}-\d{2}$/u

const isFeedId = (value) => Number.isSafeInteger(value) && value > 0
const isCount = (value) => typeof value === "number" && Number.isFinite(value) && value >= 0
const isPlainObject = (value) =>
  value !== null && typeof value === "object" && !Array.isArray(value)

export const affinityStateFromServer = (state) => SERVER_STATES[state] ?? "learning"

export const affinityReason = (state, polyglot) =>
  polyglot.t(`settings.affinity.reason.${Object.hasOwn(STATE_ORDER, state) ? state : "learning"}`)

// A neutral source whose Home weight sits clearly off 1 is not quite neutral: the page says
// "A little more" / "A little less" instead. Anything else keeps its state word.
export const affinityLabelState = (state, weight) => {
  if (state !== "neutral" || typeof weight !== "number" || !Number.isFinite(weight)) {
    return state
  }
  if (weight >= 1.02) {
    return "lifted"
  }
  if (weight <= 0.98) {
    return "lowered"
  }
  return state
}

export const describeAffinityWindow = (payload, polyglot) => {
  const days =
    Number.isSafeInteger(payload?.half_life_days) && payload.half_life_days > 0
      ? payload.half_life_days
      : AFFINITY_HALF_LIFE_DAYS
  return polyglot.t("settings.affinity.window", { days, min: AFFINITY_MIN_IMPRESSIONS })
}

// Open rate of one source relative to the account average (1 = same as your other sources).
// Learning sources and accounts without an average have no comparison yet.
const relativeOpenRate = (affinity, accountOpenRate, state) =>
  state !== "learning" && isCount(accountOpenRate) && accountOpenRate > 0
    ? affinity / accountOpenRate
    : null

// "2× your average", "0.5× your average" or "About your average" next to the average.
export const describeRelative = (relative, polyglot) => {
  if (relative === null) {
    return null
  }
  if (relative >= ABOUT_AVERAGE_RANGE[0] && relative <= ABOUT_AVERAGE_RANGE[1]) {
    return polyglot.t("settings.affinity.average")
  }
  return polyglot.t("settings.affinity.relative", {
    multiple: Number(relative.toFixed(1)).toLocaleString(polyglot.locale()),
  })
}

// One source row of the affinity payload, or null when malformed. Shared by every selector
// below so they all accept exactly the same rows.
const parseAffinitySource = (source) => {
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
  return source
}

const toRow = (source, feedsById, accountOpenRate, polyglot) => {
  const valid = parseAffinitySource(source)
  if (!valid) {
    return null
  }
  const state = affinityStateFromServer(valid.state)
  const label = affinityLabelState(state, valid.weight)
  const title = feedsById.get(String(valid.feed_id))?.title
  const relative = relativeOpenRate(valid.affinity, accountOpenRate, state)
  return {
    feedId: valid.feed_id,
    name:
      typeof title === "string" && title.trim()
        ? title.trim()
        : polyglot.t("settings.affinity.removed"),
    seen: Math.round(valid.decayed_impressions),
    opened: Math.round(valid.decayed_opens),
    readToEnd: Math.round(valid.decayed_read_to_end),
    affinityPercent: Math.round(Math.min(1, Math.max(0, valid.affinity)) * 100),
    relative,
    relativeText: describeRelative(relative, polyglot),
    meterPercent:
      relative === null
        ? 0
        : Math.round(
            (Math.min(METER_MAX_RELATIVE, Math.max(0, relative)) / METER_MAX_RELATIVE) * 100,
          ),
    state: label,
    reason: affinityReason(label, polyglot),
  }
}

const compareRows = (a, b) =>
  STATE_ORDER[a.state] - STATE_ORDER[b.state] ||
  b.affinityPercent - a.affinityPercent ||
  a.name.localeCompare(b.name) ||
  a.feedId - b.feedId

export const buildAffinityRows = (payload, feedsById, polyglot) => {
  const sources = Array.isArray(payload?.sources) ? payload.sources : []
  const accountOpenRate = payload?.account_open_rate
  return sources
    .map((source) => toRow(source, feedsById, accountOpenRate, polyglot))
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

// The learned part of the Home score, in [-1, 1], keyed by feed id as a string. It follows the
// service's conservative Home weight (1 ± 0.3, from the credible interval bound nearest the
// average, so an interval spanning the average counts 0 and the full ±1 needs strong evidence). A service without
// `weight` falls back to log2 of the open rate relative to the account average (2x is +1, half
// is -1). Sources still learning and accounts without an average contribute nothing.
export const learnedAffinityByFeed = (payload) => {
  const affinity = new Map()
  const accountOpenRate = payload?.account_open_rate
  if (!isCount(accountOpenRate) || accountOpenRate <= 0) {
    return affinity
  }
  for (const source of Array.isArray(payload?.sources) ? payload.sources : []) {
    if (
      !isPlainObject(source) ||
      !isFeedId(source.feed_id) ||
      affinityStateFromServer(source.state) === "learning" ||
      !isCount(source.affinity)
    ) {
      continue
    }
    const learned =
      typeof source.weight === "number" && Number.isFinite(source.weight)
        ? (source.weight - 1) / HOME_WEIGHT_MAX_DELTA
        : Math.log2(source.affinity / accountOpenRate || 1e-6)
    affinity.set(String(source.feed_id), Math.min(1, Math.max(-1, learned)))
  }
  return affinity
}

// NF-0907: the sources the service flags `rarely_opened`, keyed by feed id as a string, with the
// rounded decayed counts ("Opened 3 of 60 recent stories"). A malformed payload yields an empty
// Map, and a duplicate feed id keeps its first valid row.
export const rarelyOpenedByFeed = (payload) => {
  const rarelyOpened = new Map()
  for (const source of Array.isArray(payload?.sources) ? payload.sources : []) {
    const valid = parseAffinitySource(source)
    if (!valid || affinityStateFromServer(valid.state) !== "rarely_opened") {
      continue
    }
    const key = String(valid.feed_id)
    if (!rarelyOpened.has(key)) {
      rarelyOpened.set(key, {
        seen: Math.round(valid.decayed_impressions),
        opened: Math.round(valid.decayed_opens),
      })
    }
  }
  return rarelyOpened
}
