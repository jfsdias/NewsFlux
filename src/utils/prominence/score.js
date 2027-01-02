/* eslint-disable import/extensions -- Node ESM tests require file extensions. */
import { medianGapHours, plainWordCount, wordStats } from "./source-stats.js"
export const PROMINENCE_WEIGHTS = Object.freeze({
  coverage: 1,
  substance: 0.8,
  freshness: 0.6,
  affinity: 0.6,
  image: 0.3,
  read: -0.5,
  readElsewhere: -0.7,
})
// Phase 2a: the floor a server title-embedding pair must reach to reinforce coverage/readElsewhere
// (the near-duplicates endpoint reports raw pairs down to NEAR_DUP_REVIEW_FLOOR = 0.85).
export const PROMINENCE_SERVER_MIN_COSINE = 0.85
// Phase 2b: the server affinity maps the max title-embedding cosine to history onto [0, 1] with
// this linear band — cosine <= 0.55 is no affinity, cosine >= 0.80 is full affinity.
export const PROMINENCE_AFFINITY_MIN_COSINE = 0.55
export const PROMINENCE_AFFINITY_FULL_COSINE = 0.8
const clamp = (x) => (Number.isFinite(x) ? Math.max(0, Math.min(1, x)) : 0)
/**
 * @param {Object} entry
 * @param {{ now?: number, stats?: Object,
 *   crossFeed?: { otherSources?: number, readElsewhere?: boolean } | null, affinity?: number,
 *   serverAffinity?: number, notNews?: boolean, imageClass?: string }} [options]
 */
export function scoreProminence(
  entry,
  {
    now = Date.now(),
    stats,
    crossFeed,
    affinity,
    serverAffinity = 0,
    notNews = false,
    imageClass,
  } = {},
) {
  const { median, mad, samples } = wordStats(stats)
  const delta = plainWordCount(entry.content) - median
  const gap = medianGapHours(stats)
  const halfLife = gap === null ? 6 : Math.max(2, 3 * gap)
  const age = Math.max(0, (now - Date.parse(entry.published_at)) / 3_600_000)
  const otherSources = crossFeed?.otherSources ?? 0
  // Phase 2b: affinity = max(phase-1 affinity, server affinity) — the server can only raise it.
  const phaseAffinity = clamp(affinity)
  const mergedAffinity = Math.max(phaseAffinity, clamp(serverAffinity))
  const components = {
    coverage: clamp(otherSources / 3),
    substance: samples < 10 ? 0 : mad === 0 ? Number(delta > 0) : clamp(delta / (2 * mad * 1.4826)),
    freshness: clamp(0.5 ** (age / halfLife)),
    affinity: mergedAffinity,
    image: Number(imageClass === "strong"),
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
    disqualified: notNews === true,
    // The explanation says the server term won when it is strictly the larger one.
    affinityFromServer: clamp(serverAffinity) > phaseAffinity,
  }
}
