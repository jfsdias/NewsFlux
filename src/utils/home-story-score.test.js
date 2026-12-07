/* eslint-disable import/extensions -- Native Node ESM tests import these utilities directly. */
import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import test from "node:test"

import { buildBriefing, groupHomeStories, projectFocus } from "./home-editorial-intelligence.js"
import { createHomePersonalizationProfile } from "./home-personalization-profile.js"
import { HOME_SCORE_WEIGHTS, scoreHomeStory } from "./home-story-score.js"
import { learnedAffinityByFeed } from "./reading-affinity.js"

// The golden set is frozen: a change to it is a change of the measurement, so it must be deliberate.
const GOLDEN_URL = new URL("fixtures/home-ranking-golden-v1.json", import.meta.url)
const GOLDEN_SHA256 = "bc43200f9eb079bc7758017cbe89216beef7af5793d0c371934edd3cef4ad51d"
// Mean nDCG@5 of Essentials over the golden set. Raise it when the ranking improves; a change that
// lowers it fails here. The lexicographic ranking this score replaced measured 0.8514 on the same
// set, this one 0.9901, and 0.9968 once a source may repeat when fewer than five sources fill the
// list. The judgments are single-author synthetic premises, not user data.
const MEAN_NDCG_FLOOR = 0.99
const SCENARIO_NDCG_FLOOR = 0.9
const K = 5

const raw = readFileSync(GOLDEN_URL)
const golden = JSON.parse(raw)
const now = Date.parse(golden.now)

const toEntry = (item) => ({
  id: item.id,
  feed_id: item.feed,
  feed: { id: item.feed, title: `Source ${item.feed}`, category: { id: item.category } },
  title: item.title,
  url: item.url ?? `https://source${item.feed}.example.com/articles/${item.id}`,
  published_at: new Date(now - item.ageHours * 3_600_000).toISOString(),
  status: "unread",
})

const starredProfile = (starred = []) => {
  let id = 10_000
  const entries = starred.flatMap(({ feed, category, count }) =>
    Array.from({ length: count }, () => ({
      id: (id += 1),
      feed: { id: feed, category: { id: category } },
    })),
  )
  return starred.length > 0 ? createHomePersonalizationProfile({ entries }) : null
}

// Home loads entries newest first, so that is the input order here too. `loaded` keeps only the
// first N (the first pages); `focus` is the Focus on source feed id.
const rankScenario = (scenario, loaded = Infinity) => {
  const entries = projectFocus(
    scenario.entries
      .toSorted((left, right) => left.ageHours - right.ageHours || left.id - right.id)
      .slice(0, loaded)
      .map((item) => toEntry(item)),
    scenario.focus ?? "",
  )
  const briefing = buildBriefing(entries, {
    now,
    preferences: scenario.preferences ?? {},
    groups: groupHomeStories(entries, { duplicateOption: "url" }),
    profile: starredProfile(scenario.starred),
    learnedAffinity: scenario.learned ? learnedAffinityByFeed(scenario.learned) : null,
  })
  const byId = new Map(scenario.entries.map((item) => [item.id, item]))
  return briefing.entries.map(({ id }) => byId.get(id))
}

const dcg = (gains) =>
  gains.slice(0, K).reduce((sum, gain, index) => sum + (2 ** gain - 1) / Math.log2(index + 2), 0)

// Each story counts once: showing a second copy of a story already shown adds nothing.
const ndcg = (scenario, ranked) => {
  const seen = new Set()
  const gains = ranked.map(({ story, gain }) => {
    if (seen.has(story)) {
      return 0
    }
    seen.add(story)
    return gain
  })
  const bestByStory = new Map()
  for (const { story, gain } of scenario.entries) {
    bestByStory.set(story, Math.max(bestByStory.get(story) ?? 0, gain))
  }
  const ideal = dcg([...bestByStory.values()].toSorted((a, b) => b - a))
  return ideal === 0 ? 1 : dcg(gains) / ideal
}

test("the golden set is the frozen version", () => {
  assert.equal(createHash("sha256").update(raw).digest("hex"), GOLDEN_SHA256)
  assert.equal(golden.version, 1)
  assert.equal(new Set(golden.scenarios.map(({ id }) => id)).size, golden.scenarios.length)
})

test("Essentials ranking quality on the golden set (nDCG@5)", (t) => {
  const scores = golden.scenarios.map((scenario) => {
    const value = ndcg(scenario, rankScenario(scenario))
    t.diagnostic(`${scenario.id}: nDCG@${K} ${value.toFixed(4)}`)
    assert.ok(value >= SCENARIO_NDCG_FLOOR, `${scenario.id}: ${value.toFixed(4)}`)
    return value
  })
  const mean = scores.reduce((sum, value) => sum + value, 0) / scores.length
  t.diagnostic(`mean nDCG@${K}: ${mean.toFixed(4)}`)
  assert.ok(mean >= MEAN_NDCG_FLOOR, `mean nDCG@${K} ${mean.toFixed(4)}`)
})

test("the ranking is deterministic and does not mutate the golden entries", () => {
  for (const scenario of golden.scenarios) {
    const before = structuredClone(scenario)
    assert.deepEqual(rankScenario(scenario), rankScenario(scenario))
    assert.deepEqual(scenario, before)
  }
})

const context = (overrides = {}) => ({
  now,
  sourceFrequency: new Map([["1", 1]]),
  ...overrides,
})
const at = (hours, extra = {}) => ({
  id: 1,
  feed_id: 1,
  feed: { id: 1, category: { id: 2 } },
  published_at: new Date(now - hours * 3_600_000).toISOString(),
  ...extra,
})

test("every component is bounded and the score is their weighted sum", () => {
  const { score, components } = scoreHomeStory(
    at(3),
    context({
      otherSources: 7,
      preferences: { 1: 1 },
      categoryPreferences: { 2: 1 },
      learnedAffinity: new Map([["1", 5]]),
    }),
  )
  assert.deepEqual(Object.keys(components).toSorted(), Object.keys(HOME_SCORE_WEIGHTS).toSorted())
  for (const value of Object.values(components)) {
    assert.ok(value >= -1 && value <= 1, String(value))
  }
  assert.equal(components.coverage, 1)
  assert.equal(components.learned, 1)
  assert.equal(components.preference, 1)
  const sum = Object.entries(HOME_SCORE_WEIGHTS).reduce(
    (total, [name, weight]) => total + weight * components[name],
    0,
  )
  assert.equal(score, sum)
})

test("freshness halves every six hours and undated entries get none", () => {
  assert.equal(scoreHomeStory(at(0), context()).components.recency, 1)
  assert.equal(scoreHomeStory(at(6), context()).components.recency, 0.5)
  assert.equal(
    scoreHomeStory({ ...at(0), published_at: "invalid" }, context()).components.recency,
    0,
  )
})

test("learned affinity counts only when it is provided (learning on)", () => {
  const off = scoreHomeStory(at(1), context())
  const on = scoreHomeStory(at(1), context({ learnedAffinity: new Map([["1", -0.5]]) }))
  assert.equal(off.components.learned, 0)
  assert.equal(on.components.learned, -0.5)
  assert.ok(on.score < off.score)
})

test("read entries rank a little lower, by their status unless told otherwise", () => {
  const unread = scoreHomeStory(at(1, { status: "unread" }), context())
  const read = scoreHomeStory(at(1, { status: "read" }), context())
  assert.equal(unread.components.unread, 0)
  assert.equal(read.components.unread, -1)
  assert.ok(Math.abs(unread.score - read.score - HOME_SCORE_WEIGHTS.unread) < 1e-12)
  assert.equal(
    scoreHomeStory(at(1, { status: "read" }), context({ read: false })).components.unread,
    0,
  )
})

test("starred sources raise the score through the favorites component", () => {
  const profile = createHomePersonalizationProfile({
    entries: Array.from({ length: 5 }, (_, index) => ({
      id: 100 + index,
      feed: { id: 1, category: { id: 9 } },
    })),
  })
  const component = scoreHomeStory(at(1), context({ profile })).components.favorites
  assert.equal(component, 0.75)
  assert.equal(scoreHomeStory(at(1), context()).components.favorites, 0)
})

// Golden set v2 (v1 stays frozen above): premises v1 cannot see. Scenarios with a `knownGap` are
// premises the current algorithm misses; their recorded values are floors, so an improvement
// shows in the diagnostics and a regression fails. Raise a floor when a change improves it.
const GOLDEN_V2_URL = new URL("fixtures/home-ranking-golden-v2.json", import.meta.url)
const GOLDEN_V2_SHA256 = "7286f58fe160ca3d2a30b3468ec51208e2db562b5bf2824ca9efdde3dcc7b598"
const rawV2 = readFileSync(GOLDEN_V2_URL)
const goldenV2 = JSON.parse(rawV2)
// Story calibration v1 closed the templated-headline gap (it now meets the default floors) and
// raised paraphrase recall from 0 to a third; the fixture's gap notes stay as recorded.
const V2_FLOORS = {
  ndcg: { "paraphrase-recall": 0.94 },
  storyRecall: { "paraphrase-recall": 0.33 },
  storyPrecision: {},
  stability: { "pagination-stability": 0.66 },
}

// Pairwise agreement of the story grouping with the fixture's own story premise.
const storyAgreement = (scenario) => {
  const entries = scenario.entries.map((item) => toEntry(item))
  const groupOf = new Map()
  for (const [index, group] of groupHomeStories(entries, { duplicateOption: "url" }).entries()) {
    for (const entry of group.entries) {
      groupOf.set(entry.id, index)
    }
  }
  let truePairs = 0
  let predicted = 0
  let correct = 0
  const items = scenario.entries
  for (const [index, left] of items.entries()) {
    for (const right of items.slice(index + 1)) {
      const same = left.story === right.story
      const grouped = groupOf.has(left.id) && groupOf.get(left.id) === groupOf.get(right.id)
      truePairs += Number(same)
      predicted += Number(grouped)
      correct += Number(same && grouped)
    }
  }
  return {
    precision: predicted === 0 ? 1 : correct / predicted,
    recall: truePairs === 0 ? 1 : correct / truePairs,
  }
}

const jaccard = (left, right) => {
  const union = new Set([...left, ...right])
  return union.size === 0 ? 1 : left.filter((id) => right.includes(id)).length / union.size
}

test("the golden set v2 is the frozen version", () => {
  assert.equal(createHash("sha256").update(rawV2).digest("hex"), GOLDEN_V2_SHA256)
  assert.equal(goldenV2.version, 2)
  assert.equal(new Set(goldenV2.scenarios.map(({ id }) => id)).size, goldenV2.scenarios.length)
})

test("Essentials on the golden set v2: ranking, story grouping and stability", (t) => {
  for (const scenario of goldenV2.scenarios) {
    const value = ndcg(scenario, rankScenario(scenario))
    const { precision, recall } = storyAgreement(scenario)
    const gap = scenario.knownGap ? " (known gap)" : ""
    t.diagnostic(
      `${scenario.id}${gap}: nDCG@${K} ${value.toFixed(4)}, story precision ${precision.toFixed(2)}, recall ${recall.toFixed(2)}`,
    )
    assert.ok(value >= (V2_FLOORS.ndcg[scenario.id] ?? SCENARIO_NDCG_FLOOR), scenario.id)
    assert.ok(precision >= (V2_FLOORS.storyPrecision[scenario.id] ?? 1), scenario.id)
    assert.ok(recall >= (V2_FLOORS.storyRecall[scenario.id] ?? 1), scenario.id)
    const full = rankScenario(scenario).map(({ id }) => id)
    for (const loaded of scenario.loadedPrefixes ?? []) {
      const partial = rankScenario(scenario, loaded).map(({ id }) => id)
      const overlap = jaccard(partial, full)
      t.diagnostic(
        `${scenario.id}${gap}: Essentials overlap after ${loaded} loaded ${overlap.toFixed(2)}`,
      )
      assert.ok(overlap >= (V2_FLOORS.stability[scenario.id] ?? 1), scenario.id)
    }
  }
})
