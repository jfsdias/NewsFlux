/* eslint-disable import/extensions, import/no-relative-parent-imports -- Direct Node ESM tests require relative paths with extensions. */
import { headlineConflict, headlineSignature, headlineSimilarity } from "../story-headline-match.js"

// Measured thresholds for cross-source story links (27 December 2026), on three sets of headlines judged by hand: 312 of
// 322 pairs right. Technology, culture and law do best (223 of 227); daily papers, whose stories move by the hour, 89
// of 95.
export const SAME_STORY_MAX_AGE_MS = 72 * 3_600_000
export const SAME_STORY_MIN_SCORE = 5
export const SAME_STORY_MIN_COSINE = 0.75
export const SAME_STORY_MIN_HEADLINE_SIMILARITY = 0.3
export const SAME_STORY_MAX_NEAR = 10
export const SAME_STORY_MAX_SPREAD_MS = 12 * 3_600_000
// By the next day a subject has moved on: a story that late has to say nearly the same.
export const SAME_STORY_LATE_MS = 18 * 3_600_000
export const SAME_STORY_LATE_MIN_COSINE = 0.78

// Whole-word match with Unicode letter/digit boundaries so accented words like "opinião" and
// "pré-jogo" behave identically to ASCII words.
const OWN_PIECE_PATTERN =
  /(?<![\p{L}\p{N}])(?:reviews?|reviewed|reviewers?|hands[- ]on|unboxings?|first impressions|primeiras impress\p{L}+|roundup|ask me|tips|dicas|things to|how to|como (?:usar|fazer|assistir)|worth it|vale a pena|everything (?:we know|new)|tudo (?:sobre|o que)|ao vivo|pr[eé]-jogo|p[oó]s-jogo|opini[aã]o|entrevista|interview|a day with|what to expect|o que esperar)(?![\p{L}\p{N}])/iu
// "10 things…", "Os 25 melhores…", "Top 5": two of them are never the same news.
const LIST_PATTERN =
  /(?<![\p{L}\p{N}])(?:top \d{1,2}|\d{1,2} (?:\p{L}+ )?(?:best|worst|things|ways|reasons|hacks|ideas|gifts|mistakes|melhores|piores|coisas|formas|maneiras|motivos|raz[oõ]es|ideias|presentes|curiosidades|erros|furos))(?![\p{L}\p{N}])/iu

const VIDEO_HOSTS = ["youtube.com", "youtu.be"]

const positiveInt = (value) => {
  const numeric = Number(value)
  return Number.isSafeInteger(numeric) && numeric > 0 ? numeric : null
}

const isFiniteNumber = (value) => typeof value === "number" && Number.isFinite(value)

const parseTimestamp = (value) => {
  if (typeof value !== "string" || !value.trim()) {
    return Number.NaN
  }
  return Date.parse(value)
}

const isVideoHost = (rawUrl) => {
  if (typeof rawUrl !== "string" || !rawUrl.trim()) {
    return false
  }
  try {
    const host = new URL(rawUrl).hostname.toLowerCase().replace(/\.$/u, "")
    return VIDEO_HOSTS.some((domain) => host === domain || host.endsWith(`.${domain}`))
  } catch {
    return false
  }
}

export const isVideoSource = (feed) => isVideoHost(feed?.feed_url) || isVideoHost(feed?.site_url)

export const isOwnPiece = (title) => {
  const text = typeof title === "string" ? title.normalize("NFC").trim() : ""
  return OWN_PIECE_PATTERN.test(text) || LIST_PATTERN.test(text)
}

/**
 * Decides whether one server-suggested `other` story reports the same news as `entry`.
 * Missing numbers, titles, dates or feeds never count as the same story.
 *
 * @param {{
 *   entry: { id?: number, feed_id?: number, feed?: { id?: number }, title?: string, published_at?: string } | null,
 *   entryFeed: { feed_url?: string, site_url?: string } | null,
 *   entryNear: number,
 *   other: { id?: number, feed_id?: number, title?: string, published_at?: string, score: number, cosine: number, near: number } | null,
 *   otherFeed: { feed_url?: string, site_url?: string } | null,
 * }} params
 */
export const isSameStory = ({ entry, entryFeed, entryNear, other, otherFeed }) => {
  if (!entry || !other || !entryFeed || !otherFeed) {
    return false
  }

  const entryFeedId = positiveInt(entry.feed_id ?? entry.feed?.id)
  const otherFeedId = positiveInt(other.feed_id)
  if (entryFeedId === null || otherFeedId === null || entryFeedId === otherFeedId) {
    return false
  }

  const entryId = positiveInt(entry.id)
  const otherId = positiveInt(other.id)
  if (entryId !== null && otherId !== null && entryId === otherId) {
    return false
  }

  if (
    !isFiniteNumber(entryNear) ||
    entryNear < 0 ||
    entryNear >= SAME_STORY_MAX_NEAR ||
    !isFiniteNumber(other.near) ||
    other.near < 0 ||
    other.near >= SAME_STORY_MAX_NEAR ||
    !isFiniteNumber(other.score) ||
    other.score < SAME_STORY_MIN_SCORE ||
    !isFiniteNumber(other.cosine)
  ) {
    return false
  }

  const entryTitle = typeof entry.title === "string" ? entry.title.trim() : ""
  const otherTitle = typeof other.title === "string" ? other.title.trim() : ""
  if (!entryTitle || !otherTitle) {
    return false
  }

  const entryTime = parseTimestamp(entry.published_at)
  const otherTime = parseTimestamp(other.published_at)
  const apart = Math.abs(entryTime - otherTime)
  if (!Number.isFinite(apart) || apart > SAME_STORY_MAX_AGE_MS) {
    return false
  }

  if (isVideoSource(entryFeed) || isVideoSource(otherFeed)) {
    return false
  }

  if (isOwnPiece(entryTitle) || isOwnPiece(otherTitle)) {
    return false
  }

  const sigA = headlineSignature(entryTitle)
  const sigB = headlineSignature(otherTitle)
  if (headlineConflict(sigA, sigB)) {
    return false
  }

  if (apart > SAME_STORY_LATE_MS) {
    return other.cosine >= SAME_STORY_LATE_MIN_COSINE
  }
  return (
    other.cosine >= SAME_STORY_MIN_COSINE ||
    headlineSimilarity(sigA, sigB) >= SAME_STORY_MIN_HEADLINE_SIMILARITY
  )
}

// A source that ran several matching stories days apart is following a subject: which one of them is the same news as
// this one cannot be told from headlines. Within hours, it is the same item posted again.
const isRunningCoverage = (stories) => {
  const times = stories.map((story) => Date.parse(story.published_at))
  return Math.max(...times) - Math.min(...times) > SAME_STORY_MAX_SPREAD_MS
}

/**
 * The stories of other sources that report the same news as `entry`, among those the index suggests. It reads the
 * same from either side: a story and its copy each name the other, or neither does.
 *
 * @param {{
 *   entry: Parameters<typeof isSameStory>[0]["entry"],
 *   entryFeed: Parameters<typeof isSameStory>[0]["entryFeed"],
 *   answer: { near: number, others: readonly any[] },
 *   feedOf: (other: { feed_id: number }) => Parameters<typeof isSameStory>[0]["otherFeed"],
 * }} params Each of `others` has in `rivals` the stories of the source of `entry` that the index suggests for it.
 */
export const sameStoriesOf = ({ entry, entryFeed, answer, feedOf }) => {
  const matches = answer.others.filter((other) =>
    isSameStory({ entry, entryFeed, entryNear: answer.near, other, otherFeed: feedOf(other) }),
  )
  return matches.filter((other) => {
    const rivals = other.rivals.filter((rival) =>
      isSameStory({
        entry: other,
        entryFeed: feedOf(other),
        entryNear: other.near,
        other: rival,
        otherFeed: entryFeed,
      }),
    )
    return (
      !isRunningCoverage(matches.filter(({ feed_id: feedId }) => feedId === other.feed_id)) &&
      !isRunningCoverage([entry, ...rivals])
    )
  })
}
