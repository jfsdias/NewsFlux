// The places in stories that pass between the reader's devices (ADR 0006): one short list, newest
// first. Pure. It holds where in a story the reader stopped, never its text, title or address.
/* eslint-disable import/extensions -- Native Node ESM tests import sibling helpers directly. */
import { validId, validKey, validLine } from "./reading-continuity.js"
import { computeReadingProgress, isShortArticle } from "./reading-progress.js"
/* eslint-enable import/extensions */

export const MAX_SHARED_PLACES = 20

/**
 * `scope` is the digest of the article's body: the line means nothing on another text.
 *
 * @typedef {{ entryId: number, scope: string, line: { text: number, gap: number }, at: number }} SharedPlace
 */

const isPlace = (place) =>
  validId(place?.entryId) && validKey(place.scope) && validLine(place.line) && validId(place.at)

/**
 * A list as this version keeps it: valid places, one for each story, the newest twenty.
 *
 * @param {unknown} value
 * @returns {SharedPlace[]}
 */
export const sanitizePlaces = (value) => {
  const newest = (Array.isArray(value) ? value : [])
    .filter((place) => isPlace(place))
    .toSorted((a, b) => b.at - a.at || b.entryId - a.entryId)
  const seen = new Set()
  return newest
    .filter(({ entryId }) => !seen.has(entryId) && Boolean(seen.add(entryId)))
    .slice(0, MAX_SHARED_PLACES)
    .map(({ at, entryId, line, scope }) => ({
      entryId,
      scope,
      line: { text: line.text, gap: line.gap },
      at,
    }))
}

/**
 * The lists of two devices put together: per story the later place. `agreed` is what the server held
 * when this device last heard of it: a story unchanged since on one side and missing from the other
 * was finished there, and does not come back.
 *
 * @param {SharedPlace[]} agreed
 * @param {SharedPlace[]} mine
 * @param {SharedPlace[]} theirs
 */
export const mergePlaces = (agreed, mine, theirs) => {
  const agreedAt = new Map(agreed.map(({ at, entryId }) => [entryId, at]))
  const notGone = (places, other) => {
    const there = new Set(other.map(({ entryId }) => entryId))
    return places.filter(
      ({ at, entryId }) => there.has(entryId) || (agreedAt.get(entryId) ?? 0) < at,
    )
  }
  return sanitizePlaces([...notGone(mine, theirs), ...notGone(theirs, mine)])
}

/**
 * The places that left a list for another reason than room for newer ones.
 *
 * @param {SharedPlace[]} before
 * @param {SharedPlace[]} after
 */
export const findDroppedPlaces = (before, after) => {
  const kept = new Set(after.map(({ entryId }) => entryId))
  const oldest = after.length < MAX_SHARED_PLACES ? 0 : (after.at(-1)?.at ?? 0)
  return before.filter(({ at, entryId }) => !kept.has(entryId) && at >= oldest)
}

/**
 * What the list is to hear of a story the reader moved in: "drop" with its title back on screen or
 * its end reached; "keep" for a long story with a screen read, and from then on; else "none".
 *
 * @param {{ bodyHeight: number, bodyTop: number, scrollTop: number, viewportHeight: number }} metrics
 * @param {boolean} isListed
 */
export const judgePlace = (metrics, isListed) => {
  const { bodyTop, scrollTop, viewportHeight } = metrics
  // A pixel of slack: the last scroll position is often a fraction short of the end.
  if (
    bodyTop > scrollTop ||
    computeReadingProgress({ ...metrics, scrollTop: scrollTop + 1 }) >= 1
  ) {
    return "drop"
  }
  const isRead = !isShortArticle(metrics) && scrollTop >= viewportHeight
  return isListed || isRead ? "keep" : "none"
}
