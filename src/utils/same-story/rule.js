/* eslint-disable import/extensions, import/no-relative-parent-imports -- Direct Node ESM tests require relative paths with extensions. */
import { headlineConflict, headlineSignature, headlineSimilarity } from "../story-headline-match.js"

// Measured thresholds for cross-source story links (103 of 109 pairs right by hand, 27 December 2026).
export const SAME_STORY_MAX_AGE_MS = 72 * 3_600_000
export const SAME_STORY_MIN_SCORE = 5
export const SAME_STORY_MIN_COSINE = 0.75
export const SAME_STORY_MIN_HEADLINE_SIMILARITY = 0.3
export const SAME_STORY_MAX_NEAR = 10

// Whole-word match with Unicode letter/digit boundaries so accented words like "opinião" and
// "pré-jogo" behave identically to ASCII words.
const OWN_PIECE_PATTERN =
  /(?<![\p{L}\p{N}])(?:reviews?|reviewed|reviewers?|hands[- ]on|unboxings?|first impressions|primeiras impress\p{L}+|roundup|ask me|tips|dicas|things to|how to|como (?:usar|fazer|assistir)|worth it|vale a pena|everything (?:we know|new)|tudo (?:sobre|o que)|ao vivo|pr[eé]-jogo|p[oó]s-jogo|opini[aã]o|entrevista|interview|a day with)(?![\p{L}\p{N}])/iu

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

export const isOwnPiece = (title) =>
  typeof title === "string" && OWN_PIECE_PATTERN.test(title.normalize("NFC").trim())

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
  if (
    !Number.isFinite(entryTime) ||
    !Number.isFinite(otherTime) ||
    Math.abs(entryTime - otherTime) > SAME_STORY_MAX_AGE_MS
  ) {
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

  return (
    other.cosine >= SAME_STORY_MIN_COSINE ||
    headlineSimilarity(sigA, sigB) >= SAME_STORY_MIN_HEADLINE_SIMILARITY
  )
}
