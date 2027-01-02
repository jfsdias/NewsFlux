// The Home story score: one scalar per entry instead of a chain of tie-breakers. Every component
// is bounded to [-1, 1] and the score is their weighted sum, so each factor trades off against the
// others in a way that can be read, tested and measured on the golden set (home-story-score.test.js).
// Pure, view-only and local: it reads only the entries already loaded on Home.

export const HOME_SCORE_WEIGHTS = Object.freeze({
  // What the reader asked for in Home tools; it outweighs everything else.
  preference: 3,
  // Newer first: halves every RECENCY_HALF_LIFE_HOURS.
  recency: 1.2,
  // A story reported by other sources matters more.
  coverage: 1,
  // Sources the reader starred from (and, less, their categories).
  favorites: 1,
  // Sources the reader opens more often than average; only with learning on.
  learned: 0.7,
  // Sources that publish less often get more of a say than a flood.
  rarity: 0.8,
  // Already read: still shown when it is clearly the best story, but an unread story about as
  // important comes first (0.3 is about two hours of freshness).
  unread: 0.3,
})

const RECENCY_HALF_LIFE_HOURS = 6
// Other sources at which coverage is fully counted.
const COVERAGE_SATURATION = 3
// Starred entries at which a source (or category) is fully counted.
const FAVORITES_SATURATION = 5
const FAVORITES_SOURCE_SHARE = 0.75

const clamp = (value) => Math.min(1, Math.max(-1, value))
const finite = (value) => (Number.isFinite(value) ? value : 0)
const feedOf = (entry) => entry.feed_id ?? entry.feed?.id

const recency = (entry, now) => {
  const age = now - Date.parse(entry.published_at)
  return Number.isFinite(age) ? 0.5 ** (Math.max(0, age) / 3_600_000 / RECENCY_HALF_LIFE_HOURS) : 0
}

const favorites = (entry, profile) => {
  if (!profile) {
    return 0
  }
  const source = profile.sourceCounts.get(String(feedOf(entry))) ?? 0
  const category = profile.categoryCounts.get(String(entry.feed?.category?.id)) ?? 0
  return (
    FAVORITES_SOURCE_SHARE * Math.min(1, source / FAVORITES_SATURATION) +
    (1 - FAVORITES_SOURCE_SHARE) * Math.min(1, category / FAVORITES_SATURATION)
  )
}

/**
 * Scores one entry. `read` says whether to rank it as already read (by default its status),
 * `otherSources` is how many other sources report the same story,
 * `sourceFrequency` maps a source to its entries in the window, `learnedAffinity` (a Map keyed by
 * feed id, values in [-1, 1]) is only given while learning from reading is on, and `profile` is the
 * starred-entries profile. Returns `{ score, components }`.
 */
/**
 * @param {Object} entry
 * @param {Object} options
 * @param {number} options.now
 * @param {Map<string, number>} options.sourceFrequency
 * @param {number} [options.otherSources]
 * @param {Record<string, number>} [options.preferences]
 * @param {Record<string, number>} [options.categoryPreferences]
 * @param {{ sourceCounts: Map<string, number>, categoryCounts: Map<string, number> } | null} [options.profile]
 * @param {Map<string, number> | null} [options.learnedAffinity]
 * @param {boolean} [options.read]
 */
export const scoreHomeStory = (
  entry,
  {
    now,
    sourceFrequency,
    otherSources = 0,
    preferences = {},
    categoryPreferences = {},
    profile = null,
    learnedAffinity = null,
    read = entry.status === "read",
  },
) => {
  const feed = String(feedOf(entry))
  const components = {
    preference: clamp(
      finite(preferences[feed]) + finite(categoryPreferences[String(entry.feed?.category?.id)]),
    ),
    recency: recency(entry, now),
    coverage: Math.min(1, otherSources / COVERAGE_SATURATION),
    favorites: favorites(entry, profile),
    learned: clamp(finite(learnedAffinity?.get(feed))),
    rarity: 1 / Math.max(1, sourceFrequency.get(feed) ?? 1),
    unread: read ? -1 : 0,
  }
  const score = Object.entries(HOME_SCORE_WEIGHTS).reduce(
    (total, [name, weight]) => total + weight * components[name],
    0,
  )
  return { score, components }
}
