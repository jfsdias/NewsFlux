import { ScoreProvider } from "./score-provider"
import { getFeedIdentity } from "./story-projection"

import { HOME_STORY_WINDOW_MS } from "@/utils/home-story-window"
import {
  headlineConflict,
  headlineSignature,
  headlineSimilarity,
} from "@/utils/story-headline-match"

/**
 * Score provider backed by the story candidate ranker sidecar (services/story_ranker).
 *
 * The sidecar only ranks candidate pairs (mean of the reranker's raw A->B and B->A logits); it
 * never says two entries are one story. This provider decides which ranked pairs Home may treat as
 * one story, conservatively, and the P3 engine then clusters them. A pair is used only when:
 * - both entries are in the Home snapshot, from different feeds, at most the Home story window
 *   (24 h) apart;
 * - the local matcher (story-headline-match.js) has no "never link" veto for it: opposite
 *   outcomes, a negation in one only, swapped winner and loser, different names, numbers or
 *   qualifiers. A ranker score never overrides a veto;
 * - its score is at least STORY_RANKER_MIN_SCORE, and either the headlines share some local
 *   evidence (similarity at least STORY_RANKER_LOCAL_FLOOR) or the pair is among the ranker's top
 *   STORY_RANKER_UNSUPPORTED_MAX_RANK (a paraphrase or another language, with no shared words).
 *
 * Calibration (README "Frozen model contract" and docs/STORY01_LINUX_CPU_RUNTIME_CONTRACT.md, R3C
 * holdout: 200 entries, 250 cross-feed candidate pairs): precision by rank was P@10 90 %, P@20 60 %,
 * P@50 30 %, and the rank-50 boundary sat at a mean logit of 1.875-1.9375. The largest score
 * difference between the reference backend and the production CPU runtime was 0.1875. So:
 * - a score at or below the rank-50 boundary is mostly a different story (30 %): never used. The
 *   floor is that boundary plus the largest cross-backend difference, 1.9375 + 0.1875 = 2.125;
 * - only the top-10 band reached 90 % precision, so a pair without local evidence must rank there;
 * - pairs with local evidence and no veto may come from lower ranks above the floor.
 * Ranks come from one request of at most 200 entries, the same size as the R3C snapshot.
 */

// Mean of the raw A->B and B->A reranker logits below which a pair is never one story.
export const STORY_RANKER_MIN_SCORE = 2.125
// A pair with no local headline evidence must be among this many best-ranked pairs.
export const STORY_RANKER_UNSUPPORTED_MAX_RANK = 10
// Local headline similarity that counts as supporting evidence, well under the local link threshold
// (HEADLINE_LINK_THRESHOLD 0.5 in home-editorial-intelligence.js, which links on its own).
export const STORY_RANKER_LOCAL_FLOOR = 0.2

const publishedMs = (article) => {
  const value = article?.published_at ?? article?.publishedAt
  return typeof value === "number" ? value : Date.parse(value)
}

// Logistic of the logit, so accepted pairs (score >= 2.125) land far above the P3 threshold (0.5)
// and keep the ranker's order.
const toUnitScore = (logit) => 1 / (1 + Math.exp(-logit))

/**
 * The ranker pairs Home may treat as one story (see the module comment), as ScoreProvider pairs.
 * Pure. `candidates` are normalized ranker candidates: { entryAId, entryBId, rank, rerankerScore }.
 * `thresholds` are the ones the server reported for the profile used ({ minScore, maxRank,
 * minLocalSimilarity }); when the sidecar did not send them (older server) the calibrated constants
 * above apply.
 *
 * @param {Array<Object>} articles - Home articles (id, title, feed, published_at)
 * @param {Array<Object>} candidates
 * @param {{ minScore: number, maxRank: number, minLocalSimilarity: number } | null} [thresholds]
 * @returns {Array<{ articleAId: number|string, articleBId: number|string, score: number }>}
 */
export const selectRankerPairs = (articles, candidates, thresholds = null) => {
  if (!Array.isArray(articles) || !Array.isArray(candidates) || candidates.length === 0) {
    return []
  }
  const minScore = thresholds?.minScore ?? STORY_RANKER_MIN_SCORE
  const maxRank = thresholds?.maxRank ?? STORY_RANKER_UNSUPPORTED_MAX_RANK
  const localFloor = thresholds?.minLocalSimilarity ?? STORY_RANKER_LOCAL_FLOOR
  const articleById = new Map()
  for (const article of articles) {
    if (article?.id != null) {
      articleById.set(String(article.id), article)
    }
  }
  const signatures = new Map()
  const signatureOf = (article) => {
    const key = String(article.id)
    let signature = signatures.get(key)
    if (signature === undefined) {
      signature = headlineSignature(article.title)
      signatures.set(key, signature)
    }
    return signature
  }

  const pairs = []
  for (const candidate of candidates) {
    const score = Number(candidate?.rerankerScore)
    const rank = Number(candidate?.rank)
    if (!Number.isFinite(score) || score < minScore || !Number.isFinite(rank)) {
      continue
    }
    const left = articleById.get(String(candidate.entryAId))
    const right = articleById.get(String(candidate.entryBId))
    if (!left || !right || left === right) {
      continue
    }
    const leftFeed = getFeedIdentity(left)
    const rightFeed = getFeedIdentity(right)
    if (!leftFeed || !rightFeed || leftFeed === rightFeed) {
      continue
    }
    const leftTime = publishedMs(left)
    const rightTime = publishedMs(right)
    if (
      !Number.isFinite(leftTime) ||
      !Number.isFinite(rightTime) ||
      Math.abs(leftTime - rightTime) > HOME_STORY_WINDOW_MS
    ) {
      continue
    }
    const leftSignature = signatureOf(left)
    const rightSignature = signatureOf(right)
    if (headlineConflict(leftSignature, rightSignature)) {
      continue
    }
    const supported = headlineSimilarity(leftSignature, rightSignature) >= localFloor
    if (!supported && rank > maxRank) {
      continue
    }
    pairs.push({ articleAId: left.id, articleBId: right.id, score: toUnitScore(score) })
  }
  return pairs
}

/**
 * ScoreProvider over the latest ranker answer. `readCandidates` returns the story candidate state
 * (src/store/storyCandidateState.js); anything but a ready answer gives no pairs, so Home stays as
 * it is while the ranker is off, loading, busy (429) or failing.
 */
export class RankerScoreProvider extends ScoreProvider {
  constructor({ readCandidates }) {
    super()
    this.readCandidates = readCandidates
  }

  async scorePairs(articles, context) {
    const state = this.readCandidates?.()
    return {
      // The profile is part of the version: switching profiles regroups even identical candidates.
      version: `ranker-1:${state?.profile ?? "default"}`,
      articleRevision: context?.articleRevision ?? "",
      pairs:
        state?.status === "ready"
          ? selectRankerPairs(articles, state.candidates, state.thresholds ?? null)
          : [],
    }
  }
}
