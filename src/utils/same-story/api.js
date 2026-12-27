/* eslint-disable import/extensions, import/no-relative-parent-imports -- Direct Node ESM tests require relative paths with extensions. */
// Client for POST /api/story-candidates/v1/same-story: sends only entry ids (1..500 unique
// positive integers) and checks the response envelope and records strictly. Uses the shared
// VITE_STORY_CANDIDATE_RANKING build flag via storyCandidateRankingEndpoint.
import { storyCandidateRankingEndpoint } from "../story-candidate-api.js"

import { SAME_STORY_MAX_NEAR, SAME_STORY_MIN_SCORE } from "./rule.js"

export const SAME_STORY_ENDPOINT = "/api/story-candidates/v1/same-story"
export const SAME_STORY_TIMEOUT_MS = 4000
export const SAME_STORY_MAX_IDS = 500

const POSITIVE_INT_KEY_RE = /^[1-9]\d*$/u

export const sameStoryEndpoint = (configured, endpoint = SAME_STORY_ENDPOINT) =>
  storyCandidateRankingEndpoint(configured, endpoint)

const isRecord = (value) => value !== null && typeof value === "object" && !Array.isArray(value)
const isPositiveInt = (value) =>
  typeof value === "number" && Number.isSafeInteger(value) && value > 0
const isNonNegInt = (value) =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0
const isDate = (value) => typeof value === "string" && Number.isFinite(Date.parse(value))

const authHeaders = (auth) => {
  if (!auth?.token || !auth?.server) {
    throw new Error("Same-story lookup requires a Miniflux API key")
  }
  return { "X-Miniflux-API-Key": auth.token, "X-NewsFlux-Miniflux-Server": auth.server }
}

const validateIds = (ids) => {
  if (!Array.isArray(ids) || ids.length === 0 || ids.length > SAME_STORY_MAX_IDS) {
    throw new RangeError("Same-story lookup requires 1 to 500 ids")
  }
  const seen = new Set()
  for (const id of ids) {
    if (!isPositiveInt(id) || seen.has(id)) {
      throw new TypeError("Same-story ids must be unique positive integers")
    }
    seen.add(id)
  }
  return ids
}

const normalizeOther = (other, storyId) => {
  if (!isRecord(other)) {
    return null
  }
  const { id, feed_id: feedId, published_at: publishedAt, title, score, cosine, near } = other
  if (
    !isPositiveInt(id) ||
    id === storyId ||
    !isPositiveInt(feedId) ||
    !isDate(publishedAt) ||
    typeof title !== "string" ||
    !title.trim() ||
    typeof score !== "number" ||
    !Number.isFinite(score) ||
    typeof cosine !== "number" ||
    !Number.isFinite(cosine) ||
    Math.abs(cosine) > 1 + 1e-6 ||
    !isNonNegInt(near)
  ) {
    return null
  }
  return Object.freeze({
    id,
    feed_id: feedId,
    published_at: publishedAt,
    title,
    score,
    cosine: Math.max(-1, Math.min(1, cosine)),
    near,
  })
}

const normalizeStoryRecord = (rawId, story) => {
  if (!POSITIVE_INT_KEY_RE.test(rawId)) {
    return null
  }
  const storyId = Number(rawId)
  if (
    !isPositiveInt(storyId) ||
    !isRecord(story) ||
    !isPositiveInt(story.feed_id) ||
    !isDate(story.published_at) ||
    typeof story.title !== "string" ||
    !isNonNegInt(story.near) ||
    !Array.isArray(story.others)
  ) {
    return null
  }
  const others = []
  const seen = new Set()
  for (const candidate of story.others) {
    const normalized = normalizeOther(candidate, storyId)
    if (normalized && !seen.has(normalized.id)) {
      seen.add(normalized.id)
      others.push(normalized)
    }
  }
  return {
    storyId,
    record: Object.freeze({
      id: storyId,
      feed_id: story.feed_id,
      published_at: story.published_at,
      title: story.title,
      near: story.near,
      others: Object.freeze(others),
    }),
  }
}

export const normalizeSameStoryResponse = (response) => {
  if (!isRecord(response) || typeof response.available !== "boolean") {
    throw new TypeError("Invalid same-story response")
  }
  if (response.available === false) {
    if (response.persistent_state !== undefined && response.persistent_state !== false) {
      throw new TypeError("Invalid same-story persistent_state")
    }
    if (
      response.reason_code !== undefined &&
      response.reason_code !== null &&
      typeof response.reason_code !== "string"
    ) {
      throw new TypeError("Invalid same-story reason_code")
    }
    return Object.freeze({
      available: false,
      reasonCode: response.reason_code ?? null,
    })
  }

  if (
    response.persistent_state !== false ||
    typeof response.complete !== "boolean" ||
    !isRecord(response.stories) ||
    !Array.isArray(response.pending) ||
    !response.pending.every((id) => isPositiveInt(id))
  ) {
    throw new TypeError("Invalid same-story envelope")
  }

  const stories = new Map()
  for (const [rawId, rawStory] of Object.entries(response.stories)) {
    const normalized = normalizeStoryRecord(rawId, rawStory)
    if (normalized) {
      stories.set(normalized.storyId, normalized.record)
    }
  }

  return Object.freeze({
    available: true,
    complete: response.complete,
    pending: Object.freeze([...response.pending]),
    stories,
  })
}

/**
 * One question to the index.
 *
 * @param {number[]} ids
 * @param {{
 *   fetchImpl?: typeof globalThis.fetch,
 *   signal?: AbortSignal,
 *   auth?: { token?: string, server?: string } | null,
 *   timeoutMs?: number,
 * }} [options]
 */
const ask = async (
  ids,
  { fetchImpl = globalThis.fetch, signal, auth, timeoutMs = SAME_STORY_TIMEOUT_MS } = {},
) => {
  const validIds = validateIds(ids)
  if (typeof fetchImpl !== "function") {
    throw new TypeError("Same-story lookup requires fetch")
  }
  const headers = { "content-type": "application/json", ...authHeaders(auth) }
  const controller = new AbortController()
  const onAbort = () => controller.abort()
  if (signal) {
    if (signal.aborted) {
      controller.abort()
    } else {
      signal.addEventListener("abort", onAbort, { once: true })
    }
  }
  const timer = globalThis.setTimeout(() => controller.abort(), timeoutMs)

  try {
    const response = await fetchImpl(SAME_STORY_ENDPOINT, {
      method: "POST",
      mode: "same-origin",
      credentials: "omit",
      cache: "no-store",
      redirect: "error",
      referrerPolicy: "strict-origin",
      headers,
      body: JSON.stringify({ ids: validIds }),
      signal: controller.signal,
    })
    if (controller.signal.aborted) {
      throw new Error("Same-story lookup deadline exceeded")
    }
    if (!response?.ok) {
      throw new Error(`Same-story lookup failed with HTTP ${response?.status ?? "unknown"}`)
    }
    return normalizeSameStoryResponse(await response.json())
  } finally {
    globalThis.clearTimeout(timer)
    signal?.removeEventListener("abort", onAbort)
  }
}

const isCrowded = ({ near }) => near >= SAME_STORY_MAX_NEAR
const suggestedBy = (story) =>
  isCrowded(story)
    ? []
    : story.others.filter((other) => other.score >= SAME_STORY_MIN_SCORE && !isCrowded(other))

/**
 * What the index knows of these stories. Each suggestion comes with its `rivals`: the other stories of the asking
 * story's own source that the index suggests for it, which the rule needs to tell a copy from running coverage. A
 * story still being compared, or whose suggestions are, is only pending: half an answer could name a wrong copy.
 *
 * @param {Parameters<typeof ask>[0]} ids
 * @param {Parameters<typeof ask>[1]} [options]
 */
export const getSameStory = async (ids, options) => {
  const response = await ask(ids, options)
  if (!response.available) {
    return response
  }
  const answered = new Set(ids)
  const suggested = new Set(
    [...response.stories.values()].flatMap((story) => suggestedBy(story).map(({ id }) => id)),
  )
  const known = new Map(response.stories)
  const pending = new Set(response.pending)
  const unknown = [...suggested].filter((id) => !answered.has(id))
  for (let start = 0; start < unknown.length; start += SAME_STORY_MAX_IDS) {
    const more = await ask(unknown.slice(start, start + SAME_STORY_MAX_IDS), options)
    if (!more.available) {
      return more
    }
    for (const [id, story] of more.stories) {
      known.set(id, story)
    }
    for (const id of more.pending) {
      pending.add(id)
    }
  }

  const stories = new Map()
  const waiting = new Set(response.pending)
  for (const [id, story] of response.stories) {
    const kept = suggestedBy(story)
    if (pending.has(id) || kept.some((other) => pending.has(other.id))) {
      waiting.add(id)
      continue
    }
    const others = kept.map((other) =>
      Object.freeze({
        ...other,
        rivals: Object.freeze(
          (known.get(other.id)?.others ?? []).filter(
            (rival) => rival.feed_id === story.feed_id && rival.id !== id,
          ),
        ),
      }),
    )
    stories.set(id, Object.freeze({ ...story, others: Object.freeze(others) }))
  }
  return Object.freeze({ ...response, pending: Object.freeze([...waiting]), stories })
}
