// NF-0702: how many of a source's stories of the last day another source also ran. Read from the
// headline rows the Home panorama keeps on the device (home-panorama-cache.js) and matched by the
// same rule as the Home stories, so nothing is requested, stored or sent. The number is close, not
// exact: a story another source told in quite other words is missed, and now and then two stories
// with alike headlines count as one.
// Pure, no I/O; the hook is useSourceOverlap.js.
/* eslint-disable import/extensions -- Native Node ESM tests import these modules directly. */
import { groupHomeStories } from "./home-editorial-intelligence.js"
import { livePanoramaRows, outletMember, PANORAMA_WINDOW_MS } from "./home-panorama.js"
import { outletOf } from "./story-outlets.js"
/* eslint-enable import/extensions */

// Under this many stories in the day the share says nothing about the source.
const OVERLAP_MIN_STORIES = 3
// The rows are as old as the last visit to Home. Past this their last day is not the reader's.
export const OVERLAP_MAX_AGE_MS = 3 * 60 * 60_000

/**
 * The rows of the stored value to compare: the last day's, or none when they do not speak for it — the
 * newest one is too old, or the day was so full that the device kept only its newest part.
 */
export const overlapRows = (cache, { feedsById, now }) => {
  const { cutAt = null, rows } = cache ?? {}
  if (cutAt !== null && now - cutAt < PANORAMA_WINDOW_MS) {
    return []
  }
  const live = livePanoramaRows(rows, { feedsById, now })
  const isFresh = live.some((row) => Date.parse(row.published_at) >= now - OVERLAP_MAX_AGE_MS)
  return isFresh ? live : []
}

/**
 * Feed id -> `{ total, repeated: null }` for every source with enough stories: the cheap half,
 * enough to keep the place of the line while the headlines are compared. A source of `known` (the
 * last answer) with the same total keeps its number meanwhile, so nothing blinks.
 * @param {any[]} rows
 * @param {Map<string, { total: number, repeated: number | null }> | null} [known]
 * @returns {Map<string, { total: number, repeated: number | null }>}
 */
export const countSourceStories = (rows, known = null) => {
  const totals = new Map()
  for (const row of rows) {
    const key = String(row.feed_id)
    totals.set(key, (totals.get(key) ?? 0) + 1)
  }
  return new Map(
    [...totals]
      .filter(([, total]) => total >= OVERLAP_MIN_STORIES)
      .map(([key, total]) => {
        const last = known?.get(key)
        return [key, last && last.total === total ? last : { total, repeated: null }]
      }),
  )
}

/**
 * The same map with `repeated`: how many of those stories are in a group with another outlet. Two
 * feeds of one site are one outlet, so a site's own second feed never counts as another source.
 */
export const measureSourceOverlap = (rows, { feedsById }) => {
  const repeated = new Map()
  for (const { entries } of groupHomeStories(rows)) {
    const outlets = entries.map((row) => outletOf(outletMember(row, feedsById)))
    if (new Set(outlets).size < 2) {
      continue
    }
    for (const { feed_id: feedId } of entries) {
      const key = String(feedId)
      repeated.set(key, (repeated.get(key) ?? 0) + 1)
    }
  }
  return new Map(
    [...countSourceStories(rows)].map(([key, { total }]) => [
      key,
      { total, repeated: repeated.get(key) ?? 0 },
    ]),
  )
}
