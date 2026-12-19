import assert from "node:assert/strict"
import { existsSync } from "node:fs"
import { registerHooks } from "node:module"
import path from "node:path"
import test from "node:test"
import { fileURLToPath, pathToFileURL } from "node:url"

const sourceRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..")
const sourceRootUrlPrefix = pathToFileURL(`${sourceRoot}${path.sep}`).href

registerHooks({
  resolve(specifier, context, nextResolve) {
    let target = null
    if (specifier.startsWith("@/")) {
      target = path.resolve(sourceRoot, specifier.slice(2))
    } else if (
      (specifier.startsWith("./") || specifier.startsWith("../")) &&
      context.parentURL?.startsWith(sourceRootUrlPrefix) &&
      !path.extname(specifier)
    ) {
      target = path.resolve(path.dirname(fileURLToPath(context.parentURL)), specifier)
    }
    if (target && !path.extname(target) && existsSync(`${target}.js`)) {
      return nextResolve(pathToFileURL(`${target}.js`).href, context)
    }
    return nextResolve(specifier, context)
  },
})

const {
  RankerScoreProvider,
  selectRankerPairs,
  STORY_RANKER_LOCAL_FLOOR,
  STORY_RANKER_MIN_SCORE,
  STORY_RANKER_UNSUPPORTED_MAX_RANK,
} = await import("./ranker-score-provider")
const { StoryRequestController } = await import("./request-controller")
const { runP3Clustering } = await import("./story-engine")
const { buildStoryProjections } = await import("./story-projection")
const { applyStoryProjection, storyRows } = await import("./home-story-adapter")
const { STORY_IDENTITY_DEFAULT_THRESHOLD } = await import("./constants")

const HOUR = 3_600_000
const BASE = Date.parse("2026-12-01T12:00:00Z")
const at = (hours) => new Date(BASE + hours * HOUR).toISOString()
const entry = (id, feedId, title, hours = 0) => ({
  id,
  title,
  feed: { id: feedId, title: `Source ${feedId}` },
  published_at: at(hours),
})
// A ranker candidate as normalizeStoryCandidateResponse returns it.
const candidate = (entryAId, entryBId, rerankerScore, rank) => ({
  entryAId,
  entryBId,
  rank,
  qwenScore: 0.9,
  rerankerScore,
})

// Synthetic headlines (no real feeds or data).
const PARAPHRASE_EN = "Central bank raises interest rates by half a point"
const PARAPHRASE_PT = "Banco central eleva os juros em meio ponto"
const SUPPORTED_A = "Harbor City council approves new tram line"
const SUPPORTED_B = "Câmara de Harbor City aprova nova linha de bonde"

test("calibrated constants: floor above the R3C rank-50 boundary plus the cross-backend delta", () => {
  // R3C: rank-50 boundary at a mean logit of 1.875-1.9375 (P@50 30 %), max CPU/MPS delta 0.1875.
  assert.equal(STORY_RANKER_MIN_SCORE, 1.9375 + 0.1875)
  // Logits step by 1/32: the floor is on the grid, so a tie is never decided by rounding.
  assert.equal((STORY_RANKER_MIN_SCORE * 32) % 1, 0)
  // Only the R3C top-10 band reached 90 % precision.
  assert.equal(STORY_RANKER_UNSUPPORTED_MAX_RANK, 10)
  assert.ok(STORY_RANKER_LOCAL_FLOOR > 0 && STORY_RANKER_LOCAL_FLOOR < 0.4)
  // Every accepted pair clears the P3 engine threshold.
  assert.ok(1 / (1 + Math.exp(-STORY_RANKER_MIN_SCORE)) > STORY_IDENTITY_DEFAULT_THRESHOLD)
})

test("a cross-language paraphrase links only from the top-ranked band", () => {
  const articles = [entry(1, 10, PARAPHRASE_EN), entry(2, 20, PARAPHRASE_PT, 2)]
  const top = selectRankerPairs(articles, [candidate(1, 2, 3, STORY_RANKER_UNSUPPORTED_MAX_RANK)])
  assert.equal(top.length, 1)
  assert.deepEqual([top[0].articleAId, top[0].articleBId], [1, 2])
  assert.ok(top[0].score > STORY_IDENTITY_DEFAULT_THRESHOLD)

  const lower = selectRankerPairs(articles, [
    candidate(1, 2, 3, STORY_RANKER_UNSUPPORTED_MAX_RANK + 1),
  ])
  assert.deepEqual(lower, [], "no shared words and outside the top band: not one story")
})

test("a pair with local evidence links from a lower rank", () => {
  const articles = [entry(1, 10, SUPPORTED_A), entry(2, 20, SUPPORTED_B, 1)]
  const pairs = selectRankerPairs(articles, [candidate(1, 2, STORY_RANKER_MIN_SCORE, 120)])
  assert.equal(pairs.length, 1)
})

test("scores below the calibrated floor never link, whatever the rank", () => {
  const articles = [entry(1, 10, SUPPORTED_A), entry(2, 20, SUPPORTED_B, 1)]
  assert.deepEqual(selectRankerPairs(articles, [candidate(1, 2, 2.09375, 1)]), [])
  assert.deepEqual(selectRankerPairs(articles, [candidate(1, 2, 1.9375, 1)]), [])
})

test("the local never-link vetoes hold against any ranker score", () => {
  const vetoed = [
    ["Central bank raises interest rates", "Central bank cuts interest rates"],
    ["Rovers beat United 2-1 in cup final", "United beat Rovers 2-1 in cup final"],
    ["Mayor Alvarez opens new bridge in Easton", "Mayor Brennan opens new bridge in Weston"],
  ]
  for (const [left, right] of vetoed) {
    const articles = [entry(1, 10, left), entry(2, 20, right, 1)]
    assert.deepEqual(
      selectRankerPairs(articles, [candidate(1, 2, 12, 1)]),
      [],
      `${left} / ${right}`,
    )
  }
})

test("only cross-feed pairs inside the 24 h window, with both entries on Home", () => {
  const sameFeed = [entry(1, 10, PARAPHRASE_EN), entry(2, 10, PARAPHRASE_PT, 1)]
  assert.deepEqual(selectRankerPairs(sameFeed, [candidate(1, 2, 6, 1)]), [])

  const apart = [entry(1, 10, PARAPHRASE_EN), entry(2, 20, PARAPHRASE_PT, 24.5)]
  assert.deepEqual(selectRankerPairs(apart, [candidate(1, 2, 6, 1)]), [])

  const inside = [entry(1, 10, PARAPHRASE_EN), entry(2, 20, PARAPHRASE_PT, 23.5)]
  assert.equal(selectRankerPairs(inside, [candidate(1, 2, 6, 1)]).length, 1)

  const undated = [
    entry(1, 10, PARAPHRASE_EN),
    { ...entry(2, 20, PARAPHRASE_PT), published_at: "" },
  ]
  assert.deepEqual(selectRankerPairs(undated, [candidate(1, 2, 6, 1)]), [])

  const missing = [entry(1, 10, PARAPHRASE_EN)]
  assert.deepEqual(selectRankerPairs(missing, [candidate(1, 2, 6, 1)]), [])
})

test("the provider gives pairs only for a ready ranker answer (fail-open otherwise)", async () => {
  const articles = [entry(1, 10, PARAPHRASE_EN), entry(2, 20, PARAPHRASE_PT, 1)]
  const candidates = [candidate(1, 2, 4, 1)]
  for (const status of ["idle", "pending", "failed"]) {
    const provider = new RankerScoreProvider({ readCandidates: () => ({ status, candidates }) })
    const result = await provider.scorePairs(articles, { articleRevision: "r" })
    assert.deepEqual(result.pairs, [], status)
    assert.equal(result.articleRevision, "r")
  }
  const missing = new RankerScoreProvider({ readCandidates: () => null })
  const missingResult = await missing.scorePairs(articles, {})
  assert.deepEqual(missingResult.pairs, [])

  const ready = new RankerScoreProvider({
    readCandidates: () => ({ status: "ready", candidates }),
  })
  const readyResult = await ready.scorePairs(articles, {})
  assert.equal(readyResult.pairs.length, 1)
})

// Runs the story worker's work inline, as the real worker does.
class InlineStoryWorker {
  constructor() {
    this.listeners = new Map()
  }
  addEventListener(type, listener) {
    this.listeners.set(type, listener)
  }
  removeEventListener(type) {
    this.listeners.delete(type)
  }
  terminate() {}
  postMessage(data) {
    const clusters = runP3Clustering(data.articles, data.pairScores, data.policy)
    const projections = buildStoryProjections(clusters, data.articles)
    queueMicrotask(() =>
      this.listeners.get("message")?.({
        data: { type: "STORY_PROJECTION_SUCCESS", requestId: data.requestId, projections },
      }),
    )
  }
}

test("Recent groups ranked same-story entries and keeps every entry reachable", async () => {
  const recent = [
    entry(1, 10, PARAPHRASE_EN, 0),
    entry(2, 20, "Wildfire closes mountain highway near Pine Ridge", 1),
    entry(3, 30, PARAPHRASE_PT, 2),
    entry(4, 40, "Central bank cuts interest rates", 3),
    entry(5, 50, "Alpha Tech opens research lab in Easton", 4),
  ]
  const candidates = [
    candidate(1, 3, 4.5, 1), // paraphrase across languages: grouped
    candidate(1, 4, 5, 2), // opposite outcome: vetoed
    candidate(2, 5, 1.5, 3), // below the floor
  ]
  const controller = new StoryRequestController({
    isEnabled: () => true,
    scoreProvider: new RankerScoreProvider({
      readCandidates: () => ({ status: "ready", candidates }),
    }),
    workerFactory: () => new InlineStoryWorker(),
  })
  const result = await controller.processHomeArticles({ articles: recent, sessionRevision: 1 })
  assert.equal(result.status, "ready")

  const copyOfFive = entry(6, 60, "Alpha Tech opens research lab in Easton", 4)
  const othersById = new Map([[5, [copyOfFive]]])
  const rows = storyRows(applyStoryProjection(recent, result.projections), othersById)

  assert.deepEqual(
    rows.map(({ entry: row }) => row.id),
    [1, 2, 4, 5],
    "the story sits at its first member's place",
  )
  assert.deepEqual(
    rows[0].others.map(({ id }) => id),
    [3],
  )
  assert.equal(rows[0].story.memberCount, 2)
  assert.deepEqual(
    rows[3].others.map(({ id }) => id),
    [6],
    "composition's own +N list is kept",
  )
  const reachable = rows.flatMap(({ entry: row, others }) => [
    row.id,
    ...others.map(({ id }) => id),
  ])
  assert.deepEqual(reachable.toSorted(), [1, 2, 3, 4, 5, 6], "every entry shown once")
})

test("a story row also lists what composition hid under its alternatives, each once", () => {
  const [a, b, c, d] = [1, 2, 3, 4].map((id) => entry(id, id * 10, `Title ${id}`))
  const items = [
    {
      type: "story",
      data: { storyId: "s", memberCount: 2 },
      representative: a,
      alternatives: [b],
    },
  ]
  const rows = storyRows(
    items,
    new Map([
      [1, [c]],
      [2, [d, c]],
    ]),
  )
  assert.deepEqual(
    rows[0].others.map(({ id }) => id),
    [3, 2, 4],
  )
})

test("the controller parses Miniflux ISO dates, so the 24 h span applies inside a cluster", async () => {
  let posted = null
  const controller = new StoryRequestController({
    isEnabled: () => true,
    scoreProvider: {
      scorePairs: async () => ({ pairs: [{ articleAId: 1, articleBId: 2, score: 0.9 }] }),
    },
    workerFactory: () => {
      const worker = new InlineStoryWorker()
      const postMessage = worker.postMessage.bind(worker)
      worker.postMessage = (data) => {
        posted = data
        postMessage(data)
      }
      return worker
    },
  })
  await controller.processHomeArticles({
    articles: [entry(1, 10, "A"), entry(2, 20, "B", 30)],
    sessionRevision: 1,
  })
  assert.equal(posted.articles[0].publishedAt, BASE / 1000)
  assert.equal(posted.articles[1].publishedAt - posted.articles[0].publishedAt, 30 * 3600)
})

test("the thresholds come from the rank response, with the calibrated constants as fallback", () => {
  const articles = [entry(1, 10, SUPPORTED_A), entry(2, 20, SUPPORTED_B, 1)]
  // A higher server floor rejects a score the local constant would accept.
  assert.equal(selectRankerPairs(articles, [candidate(1, 2, 2.5, 1)]).length, 1)
  assert.deepEqual(
    selectRankerPairs(articles, [candidate(1, 2, 2.5, 1)], {
      minScore: 3,
      maxRank: 10,
      minLocalSimilarity: 0.2,
    }),
    [],
  )
  // A lower max_rank shrinks the top band for pairs without local evidence.
  const paraphrase = [entry(1, 10, PARAPHRASE_EN), entry(2, 20, PARAPHRASE_PT, 2)]
  assert.equal(
    selectRankerPairs(paraphrase, [candidate(1, 2, 3, 5)], {
      minScore: 2.125,
      maxRank: 5,
      minLocalSimilarity: 0.2,
    }).length,
    1,
  )
  assert.deepEqual(
    selectRankerPairs(paraphrase, [candidate(1, 2, 3, 6)], {
      minScore: 2.125,
      maxRank: 5,
      minLocalSimilarity: 0.2,
    }),
    [],
  )
  // Null thresholds (older sidecar) behave exactly like the constants.
  assert.deepEqual(
    selectRankerPairs(paraphrase, [candidate(1, 2, 3, 6)], null),
    selectRankerPairs(paraphrase, [candidate(1, 2, 3, 6)]),
  )
})

test("the provider reads the thresholds and profile from the candidate state", async () => {
  const articles = [entry(1, 10, SUPPORTED_A), entry(2, 20, SUPPORTED_B, 1)]
  const provider = new RankerScoreProvider({
    readCandidates: () => ({
      status: "ready",
      profile: "mistral-hosted",
      candidates: [candidate(1, 2, 2.5, 1)],
      thresholds: { minScore: 3, maxRank: 10, minLocalSimilarity: 0.2 },
    }),
  })
  const result = await provider.scorePairs(articles, { articleRevision: "r1" })
  assert.equal(result.version, "ranker-1:mistral-hosted")
  assert.deepEqual(result.pairs, [], "the response threshold (3) rejects the 2.5 score")

  const fallback = new RankerScoreProvider({
    readCandidates: () => ({
      status: "ready",
      profile: "qwen-local",
      candidates: [candidate(1, 2, 2.5, 1)],
      thresholds: null,
    }),
  })
  const fallbackResult = await fallback.scorePairs(articles, { articleRevision: "r1" })
  assert.equal(fallbackResult.version, "ranker-1:qwen-local")
  assert.equal(
    fallbackResult.pairs.length,
    1,
    "null thresholds fall back to the calibrated constants",
  )
})
