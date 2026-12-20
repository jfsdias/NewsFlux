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
const rankScenario = (scenario, loaded = Infinity, overrides = {}) => {
  const entries = projectFocus(
    scenario.entries
      .toSorted((left, right) => left.ageHours - right.ageHours || left.id - right.id)
      .slice(0, loaded)
      .map((item) => toEntry(item)),
    scenario.focus ?? "",
  )
  const options = {
    ...overrides,
    now,
    preferences: scenario.preferences ?? {},
    groups: groupHomeStories(entries, { duplicateOption: "url" }),
    profile: starredProfile(scenario.starred),
    learnedAffinity: scenario.learned ? learnedAffinityByFeed(scenario.learned) : null,
  }
  const briefing = buildBriefing(entries, options)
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

test("quiet-source-off-reproduces-v1", () => {
  // Captured from e79ef312 before enabling the policy, in v1 then v2 fixture order.
  const expected = [
    [3, 4, 5, 6, 7],
    [17, 18, 19, 11, 12],
    [21, 22, 23, 24, 25],
    [32, 33, 34, 35, 31],
    [41, 42, 43, 44, 45],
    [52, 53, 54, 55, 51],
    [61, 62, 63, 64],
    [73, 74, 75, 76, 77],
    [102, 104, 105, 106, 107],
    [203, 204, 205, 206],
    [300, 301, 302, 303, 304],
    [402, 401, 403, 404, 405],
    [504, 501, 502, 505, 506],
    [703, 704, 705, 706, 701],
  ]

  for (const overrides of [{}, { homeQuietSourceDiversity: false }]) {
    assert.deepEqual(
      [...golden.scenarios, ...goldenV2.scenarios].map((scenario) =>
        rankScenario(scenario, Infinity, overrides).map((item) => item.id),
      ),
      expected,
    )
  }
})

const synthetic = (feeds) =>
  feeds.map((feed, index) => ({
    id: index + 1,
    feed,
    category: feed,
    ageHours: index / 3,
    title: `Council adopts transport proposal ${index}`,
    story: index + 1,
    gain: Math.max(1, 3 - Math.floor(index / 2)),
  }))
test("quiet-source-off uses v1 rarity including recent thin headlines", () => {
  // Observe the scores before sorting, without exposing test-only fields in the briefing.
  const scores = new Map()
  class ScoredEntries extends Array {
    toSorted(compare) {
      for (const { entry, score } of this) {
        scores.set(entry.id, score)
      }
      return super.toSorted(compare)
    }
  }
  const items = synthetic([1, 1, 1, 2, 2, 2])
  items[1].title = "The Morning"
  items[2].title = "The Morning"
  items[4].title = "The Morning"
  items[5].ageHours = 30
  const entries = ScoredEntries.from(items, toEntry)
  // v1 counts every recent entry before dropping thin headlines, excluding the 30h item.
  const sourceFrequency = new Map([
    ["1", 3],
    ["2", 2],
  ])
  for (const options of [{}, { homeQuietSourceDiversity: false }]) {
    scores.clear()
    buildBriefing(entries, { now, ...options })
    assert.deepEqual([...scores.keys()], [1, 4])
    for (const entry of [entries[0], entries[3]]) {
      const expected = scoreHomeStory(entry, { now, sourceFrequency })
      assert.equal(scores.get(entry.id), expected.score)
    }
  }
})

const balanced = (items, options = {}) =>
  buildBriefing(
    items.map((item) => toEntry(item)),
    { now, homeQuietSourceDiversity: true, ...options },
  )
test("quiet-source-counts-only-eligible-stories", () => {
  const items = synthetic([1, 1, 1, 2, 2])
  items[1].title = "The Morning"
  items[2].ageHours = 30
  assert.equal(balanced(items).reasons.get(1), "balance_one")
})
test("quiet-source-does-not-count-syndicated-copies", () => {
  const items = synthetic([1, 1, 1, 2])
  const result = balanced(items, {
    groups: [{ entries: items.slice(0, 3).map((item) => toEntry(item)) }],
  })
  assert.equal(result.entries.length, 2)
  assert.equal(result.reasons.get(1), "balance_one")
})
test("quiet-source-bounds-flood-repetition", () => {
  const result = balanced(synthetic([1, 1, 1, 1, 1, 2, 2, 3]), { preferences: { 1: 1 } })
  assert.deepEqual(
    result.entries.map((e) => e.feed_id),
    [1, 3, 2, 1, 2],
  )
  assert.deepEqual(result.relaxedConstraints, [])
})
test("quiet-source-relaxes-only-for-scarcity", () => {
  const result = balanced(synthetic([1, 1, 1, 1, 1, 1]))
  assert.equal(result.entries.length, 5)
  assert.deepEqual(result.relaxedConstraints, ["source-cap"])
  assert.deepEqual(balanced(synthetic([1, 1])).relaxedConstraints, [])
})
test("quiet-source-respects-explicit-single-feed-focus", () => {
  const items = synthetic([1, 1, 1, 1, 1])
  assert.deepEqual(
    balanced(items, { activeFeedId: "1" }),
    buildBriefing(
      items.map((item) => toEntry(item)),
      { now },
    ),
  )
})
test("quiet-source-stable-under-status-changes", () => {
  const entries = synthetic([1, 2, 3, 4, 5, 6]).map((item) => toEntry(item))
  const options = { now, homeQuietSourceDiversity: true, readEntryIds: new Set() }
  const ids = () => buildBriefing(entries, options).entries.map((e) => e.id)
  const before = ids()
  entries[0].status = "read"
  assert.deepEqual(ids(), before)
})
test("quiet-source-preferences-retain-priority", () => {
  assert.equal(
    balanced(synthetic([1, 2, 3, 3, 3]), { preferences: { 3: 1 } }).entries[0].feed_id,
    3,
  )
})

test("NF-0503 synthetic comparison", (t) => {
  for (const [name, feeds, preferences] of [
    ["flood", [1, 1, 1, 1, 1, 2, 2, 3], { 1: 1 }],
    ["sparse", [1, 2, 3]],
    ["same-source-only", [1, 1, 1, 1, 1, 1]],
    ["heavily syndicated", [1, 1, 1, 2, 3, 4, 5, 6]],
    ["preference-conflict", [1, 1, 1, 2, 2, 3, 4], { 1: 1, 2: -1 }],
  ]) {
    const entries = synthetic(feeds)
    const groups = []
    if (name === "heavily syndicated") {
      const copies = entries.slice(0, 4)
      for (const copy of copies) {
        copy.story = 1
        copy.gain = 3
      }
      groups.push({ entries: copies.map((item) => toEntry(item)) })
    }
    const stories = new Map()
    for (const { feed, story } of entries) {
      if (!stories.has(feed)) {
        stories.set(feed, new Set())
      }
      stories.get(feed).add(story)
    }
    for (const homeQuietSourceDiversity of [false, true]) {
      const ranked = balanced(entries, {
        groups,
        preferences,
        homeQuietSourceDiversity,
      }).entries.map((e) => entries[e.id - 1])
      const counts = Object.groupBy(ranked, (item) => item.feed)
      const distinct = new Set(ranked.map((item) => item.story)).size
      assert.equal(distinct, ranked.length)
      t.diagnostic(
        [
          name,
          homeQuietSourceDiversity ? "ON" : "V1",
          Object.keys(counts).length,
          Math.max(...Object.values(counts).map((list) => list.length)),
          Object.keys(counts).filter((id) => stories.get(Number(id)).size <= 2).length,
          new Set(ranked.map((item) => item.category)).size,
          ndcg({ entries }, ranked).toFixed(4),
          distinct,
        ].join(" | "),
      )
    }
  }
})
