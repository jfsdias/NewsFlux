/* eslint-disable import/extensions -- Node ESM tests require file extensions. */
import { medianGapHours, plainWordCount, wordStats } from "./source-stats.js"
export const PROMINENCE_WEIGHTS = Object.freeze({
  coverage: 1,
  substance: 0.8,
  freshness: 0.6,
  affinity: 0.6,
  image: 0.3,
  clickbait: -1.5,
  read: -0.5,
  readElsewhere: -0.7,
})
// Phase 2a: the floor a server title-embedding pair must reach to reinforce coverage/readElsewhere
// (the near-duplicates endpoint reports raw pairs down to NEAR_DUP_REVIEW_FLOOR = 0.85).
export const PROMINENCE_SERVER_MIN_COSINE = 0.85
const clamp = (x) => (Number.isFinite(x) ? Math.max(0, Math.min(1, x)) : 0)
export function scoreProminence(
  entry,
  { now = Date.now(), stats, crossFeed, affinity, clickbait, ownerMark = null, imageClass } = {},
) {
  const { median, mad, samples } = wordStats(stats)
  const delta = plainWordCount(entry.content) - median
  const gap = medianGapHours(stats)
  const halfLife = gap === null ? 6 : Math.max(2, 3 * gap)
  const age = Math.max(0, (now - Date.parse(entry.published_at)) / 3_600_000)
  const otherSources = crossFeed?.otherSources ?? 0
  const components = {
    coverage: clamp(otherSources / 3),
    substance: samples < 10 ? 0 : mad === 0 ? Number(delta > 0) : clamp(delta / (2 * mad * 1.4826)),
    freshness: clamp(0.5 ** (age / halfLife)),
    affinity: clamp(affinity),
    image: Number(imageClass === "strong"),
    clickbait: ownerMark ? Number(ownerMark === "clickbait") : clamp(clickbait?.score),
    read: Number(entry.status === "read"),
    readElsewhere: Number(Boolean(crossFeed?.readElsewhere)),
  }
  const score = Object.entries(components).reduce(
    (sum, [key, value]) => sum + value * PROMINENCE_WEIGHTS[key],
    0,
  )
  return {
    score,
    components,
    otherSources,
    disqualified: ownerMark ? ownerMark === "clickbait" : Boolean(clickbait?.isClickbait),
  }
}
