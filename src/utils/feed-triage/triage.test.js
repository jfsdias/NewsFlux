/* eslint-disable import/extensions -- node --test needs the explicit extension */
import assert from "node:assert/strict"
import test from "node:test"

import { simhash64, SIMHASH_MIN_DISTINCT_TOKENS, simhashNear } from "./simhash.js"
import {
  applyReviewVerdicts,
  findRepeatedGroups,
  isLargeView,
  prepareEntry,
  projectRepeatedGroups,
  SIMHASH_GROUP_MAX_ITEMS,
  SIMHASH_TITLE_DICE_MIN,
  TRIAGE_FEED_DAILY_MIN,
  TRIAGE_MIN_ENTRIES,
  triageView,
  uncertainReviewItems,
} from "./triage.js"

const NOW = Date.parse("2026-12-18T12:00:00Z")

// Long article bodies for the SimHash cases (>= 80 words).
const LONG_A =
  "A city council approved on Tuesday a new package of measures to reduce traffic congestion in the central districts, including expanded bus lanes, a congestion charge for private cars entering the historic center on weekdays, and stricter parking rules for residents and visitors alike. The mayor said the decision follows two years of studies and public consultations with neighborhood associations, transport operators, and local shop owners who fear losing customers if driving becomes more expensive. The package also includes investments in cycling infrastructure, with twelve new kilometers of protected bike lanes planned for the next three years, and a subsidy for electric vehicles used by delivery companies. Opposition parties criticized the timeline, arguing that the measures should have been implemented before the summer tourist season. Environmental groups welcomed the decision but asked for faster implementation of the congestion charge, which is expected to start next year."
const LONG_A_CHANGED = LONG_A.replace(
  "The mayor said the decision follows two years of studies",
  "The council president said the vote closes a debate that lasted two full years",
)
const LONG_B =
  "The national football team secured a place in the final after a dramatic penalty shootout against the defending champions, with the goalkeeper saving two penalties in the second half of the match. The coach praised the team discipline and said the preparation focused on set pieces and mental strength during the week in the training camp. Thousands of fans gathered in the capital main square to celebrate the victory late into the night, waving flags and singing the national anthem. The federation announced a bonus for each player and a parade through the city center on Friday. Rival clubs congratulated the team, while sports commentators debated whether the defensive strategy used in the second half could be repeated in the final against a stronger opponent."

// Short body by default: below 80 words, so no SimHash interferes with the other rules.
// Numeric fixture IDs in titles would trigger the headline number-conflict veto.
const label = (id) => String.fromCodePoint(97 + Math.floor(id / 26), 97 + (id % 26))
const entry = (id, overrides = {}) => ({
  id,
  feed_id: 10,
  feed: { id: 10, title: "Portal Exemplo" },
  title: `Notícia ${label(id)}`,
  url: `https://portal.example.invalid/news/${id}`,
  published_at: new Date(NOW - id * 60_000).toISOString(),
  content: `<p>Texto ${id}.</p>`,
  ...overrides,
})

const prepared = (entries) => entries.map((entry) => prepareEntry(entry))

test("isLargeView: 40 loaded entries, or one feed with 30 entries in the last 24 h", () => {
  // Spread over many feeds so the per-feed daily rule cannot fire.
  const many = Array.from({ length: TRIAGE_MIN_ENTRIES }, (_, index) =>
    entry(index + 1, { feed_id: (index % 8) + 1 }),
  )
  assert.equal(isLargeView(many, NOW), true)
  assert.equal(isLargeView(many.slice(0, TRIAGE_MIN_ENTRIES - 1), NOW), false)

  const daily = Array.from({ length: TRIAGE_FEED_DAILY_MIN }, (_, index) =>
    entry(index + 1, { published_at: new Date(NOW - index * 60_000).toISOString() }),
  )
  assert.equal(isLargeView(daily, NOW), true)
  assert.equal(isLargeView(daily.slice(0, TRIAGE_FEED_DAILY_MIN - 1), NOW), false)
  // Entries older than 24 h do not count towards the daily feed threshold.
  const old = Array.from({ length: TRIAGE_FEED_DAILY_MIN }, (_, index) =>
    entry(index + 1, {
      published_at: new Date(NOW - 25 * 3_600_000 - index * 60_000).toISOString(),
    }),
  )
  assert.equal(isLargeView(old, NOW), false)
  // A feed with 30 recent entries inside a small view still counts.
  const mixed = [
    ...daily,
    ...Array.from({ length: 5 }, (_, index) => entry(100 + index, { feed_id: 2 })),
  ]
  assert.equal(isLargeView(mixed, NOW), true)
})

test("canonical URL equality groups republished copies (utm/amp/fragment/www)", () => {
  const entries = [
    entry(1, { url: "https://portal.example.invalid/news/story?id=7" }),
    entry(2, {
      url: "https://www.portal.example.invalid/news/story/?id=7&utm_source=rss&fbclid=abc#top",
    }),
    entry(3, { url: "https://portal.example.invalid/amp/news/story?outputType=amp&id=7" }),
    entry(4, { url: "https://portal.example.invalid/news/other?id=8" }),
  ]
  const groups = findRepeatedGroups(prepared(entries))
  assert.equal(groups.length, 1)
  assert.deepEqual(groups[0].memberIds, [1, 2, 3])
  assert.equal(groups[0].repeatedCount, 2)
})

test("normalized title equality groups editorial-prefix and site-suffix variants", () => {
  const entries = [
    entry(1, { title: "Chuva forte atinge a zona sul da cidade" }),
    entry(2, { title: "ATUALIZADO: Chuva forte atinge a zona sul da cidade" }),
    entry(3, { title: "[URGENTE] Chuva forte atinge a zona sul da cidade - Portal Exemplo" }),
    entry(4, { title: "Chuva forte atinge a zona norte da cidade" }),
  ]
  const groups = findRepeatedGroups(prepared(entries))
  assert.equal(groups.length, 1)
  assert.deepEqual(groups[0].memberIds, [1, 2, 3])
})

test("SimHash groups a copy with one paragraph changed, not a different story", () => {
  const entries = [
    entry(1, { content: `<p>${LONG_A}</p>` }),
    entry(2, { content: `<p>${LONG_A_CHANGED}</p>` }),
    entry(3, { content: `<p>${LONG_B}</p>` }),
  ]
  const groups = findRepeatedGroups(prepared(entries))
  assert.deepEqual(
    groups.map((group) => group.memberIds),
    [[1, 2]],
  )
})

// --- SimHash content-rule guards (mass-collapse regression) --------------------
//
// The OLD e2e mock content: a shared filler repeated enough to pass the 80-word minimum, so every
// entry had a SimHash within Hamming 3 of every other — 150 distinct entries collapsed into one
// group. That content is the regression fixture below.

const OLD_LOW_VOCAB_BODY = [
  "<p>Lorem ipsum dolor sit amet consectetur adipiscing elit sed do eiusmod tempor ".repeat(3),
  "<h2>Subtítulo</h2>",
  "<p>Lorem ipsum dolor sit amet consectetur adipiscing elit sed do eiusmod tempor ".repeat(8),
  "<blockquote>Lorem ipsum dolor sit amet consectetur adipiscing elit sed do eiusmod tempor </blockquote>",
  "<pre><code>const x = 1\nconsole.log(x)</code></pre>",
  "<p>Lorem ipsum dolor sit amet consectetur adipiscing elit sed do eiusmod tempor ".repeat(6),
  "</p>",
].join("")

// Titles whose pairwise token Dice is exactly 0.5: above the SimHash title floor
// (SIMHASH_TITLE_DICE_MIN) but below the plain title clause (TITLE_DICE_MIN = 0.6), so the ONLY
// rule that could group these entries is the SimHash content rule itself.
const diceHalfTitle = (i) =>
  `Comum u${label(i)}a u${label(i)}b u${label(i)}c u${label(i)}d u${label(i)}e de alfa beta gama delta`

test("150 distinct low-vocabulary entries do NOT mass-collapse on SimHash", () => {
  // The fixture really is the old failure mode: >= 80 words, SimHash present, and every pair
  // within Hamming 3 — only the distinct-token guard stops the collapse.
  const hashA = simhash64(OLD_LOW_VOCAB_BODY)
  const hashB = simhash64(OLD_LOW_VOCAB_BODY.replace("const x = 1", "const x = 2"))
  assert.ok(hashA !== null, "the old content did get a SimHash")
  assert.ok(simhashNear(hashA, hashB), "and all such entries were SimHash-near (the old bug)")
  const preparedEntries = prepared(
    Array.from({ length: 150 }, (_, i) =>
      entry(i + 1, {
        title: diceHalfTitle(i + 1),
        url: `https://portal.example.invalid/boletim/${i + 1}`,
        content: OLD_LOW_VOCAB_BODY.replace("const x = 1", `const x = ${i + 1}`),
      }),
    ),
  )
  for (const item of preparedEntries) {
    assert.ok(
      item.simhashDistinct < SIMHASH_MIN_DISTINCT_TOKENS,
      "the old boilerplate body has a small vocabulary",
    )
  }
  const groups = findRepeatedGroups(preparedEntries)
  assert.deepEqual(groups, [], "no SimHash grouping below the distinct-token floor")
})

test("the SimHash content rule requires title agreement (Dice >= 0.5) or matching canonical URLs", () => {
  // Two SimHash-near rich bodies (a real republished copy) with DISSIMILAR titles and different
  // URLs must not group: the old rule grouped them on the hash alone.
  const dissimilar = [
    entry(1, {
      title: "City council approves a traffic package for the capital",
      url: "https://portal.example.invalid/news/a",
      content: `<p>${LONG_A}</p>`,
    }),
    entry(2, {
      title: "National football team reaches the final on penalties",
      url: "https://portal.example.invalid/news/b",
      content: `<p>${LONG_A_CHANGED}</p>`,
    }),
  ]
  assert.ok(
    simhashNear(simhash64(LONG_A), simhash64(LONG_A_CHANGED)),
    "the bodies are SimHash-near",
  )
  assert.deepEqual(findRepeatedGroups(prepared(dissimilar)), [], "no title agreement, no group")

  // Same bodies, titles agreeing exactly at the SimHash floor (Dice 0.5 < 0.6, so only the SimHash
  // clause can group them), different URLs -> group.
  const agreeing = [
    entry(1, {
      title: diceHalfTitle(1),
      url: "https://portal.example.invalid/news/a",
      content: `<p>${LONG_A}</p>`,
    }),
    entry(2, {
      title: diceHalfTitle(2),
      url: "https://portal.example.invalid/news/b",
      content: `<p>${LONG_A_CHANGED}</p>`,
    }),
  ]
  const groups = findRepeatedGroups(prepared(agreeing))
  assert.deepEqual(
    groups.map((group) => group.memberIds),
    [[1, 2]],
    "title Dice at the floor lets the SimHash rule group",
  )
})

test("an oversized SimHash-only group is a false positive and is not collapsed; small ones still group", () => {
  const richBody = `<p>${LONG_A}</p>`
  // 150 entries sharing one rich body (SimHash-equal, distinct URLs, titles at Dice 0.5 so only
  // the SimHash clause applies): one SimHash-only group of 150 > SIMHASH_GROUP_MAX_ITEMS and
  // > 20% of the view -> banned, not collapsed.
  const mass = prepared(
    Array.from({ length: 150 }, (_, i) =>
      entry(i + 1, {
        title: diceHalfTitle(i + 1),
        url: `https://portal.example.invalid/m/${i + 1}`,
        content: richBody,
      }),
    ),
  )
  assert.deepEqual(findRepeatedGroups(mass), [], "the oversized SimHash group is not collapsed")

  // Control: in a large view a small SimHash group (2 of 40) is legitimate and still groups.
  const view = [
    ...Array.from({ length: TRIAGE_MIN_ENTRIES - 2 }, (_, i) =>
      entry(100 + i, { title: `Filler ${i}`, content: `<p>Texto ${i}.</p>` }),
    ),
    entry(1, { title: diceHalfTitle(1), content: richBody }),
    entry(2, { title: diceHalfTitle(2), content: `<p>${LONG_A_CHANGED}</p>` }),
  ]
  const groups = findRepeatedGroups(prepared(view))
  assert.deepEqual(
    groups.map((group) => group.memberIds),
    [[1, 2]],
    "a small SimHash group in a large view still groups",
  )
  assert.ok(SIMHASH_GROUP_MAX_ITEMS >= 2 && SIMHASH_TITLE_DICE_MIN <= 0.6)
})

test("the oversize SimHash guard runs on EVERY triaged view: 30, 39, 40 and 150 entries never mass-collapse", () => {
  // Regression: the guard used to apply only at >= TRIAGE_MIN_ENTRIES (40) loaded entries, so a
  // feed-daily view of 30-39 entries (one feed with >= 30 entries in 24 h) collapsed into a
  // single group when every body was SimHash-near with titles at Dice 0.5. All four sizes are
  // large views (30/39 via the feed-daily rule, 40/150 via the entry count) and all four must
  // refuse the mass collapse: the group exceeds SIMHASH_GROUP_MAX_ITEMS (25) and 20% of the view.
  const richBody = `<p>${LONG_A}</p>`
  for (const size of [TRIAGE_FEED_DAILY_MIN, TRIAGE_MIN_ENTRIES - 1, TRIAGE_MIN_ENTRIES, 150]) {
    const entries = Array.from({ length: size }, (_, i) =>
      entry(i + 1, {
        title: diceHalfTitle(i + 1),
        url: `https://portal.example.invalid/m/${i + 1}`,
        content: richBody,
        // one feed, all published inside the 24 h window: the feed-daily rule fires at 30/39
        published_at: new Date(NOW - (i + 1) * 60_000).toISOString(),
      }),
    )
    const preparedEntries = prepared(entries)
    for (const item of preparedEntries) {
      assert.ok(
        simhashNear(preparedEntries[0].simhash, item.simhash),
        `size ${size}: every pair is SimHash-near (the fixture really is the collapse case)`,
      )
      assert.ok(
        item.simhashDistinct >= SIMHASH_MIN_DISTINCT_TOKENS,
        `size ${size}: rich bodies pass the distinct-token floor`,
      )
    }
    const result = triageView(entries, { nowMs: NOW })
    assert.equal(result.largeView, true, `size ${size}: triage runs on this view`)
    assert.deepEqual(
      result.groups,
      [],
      `size ${size}: the oversized SimHash-only group is banned on every triaged view, not just >= 40 entries`,
    )
  }
})

test("control: a small SimHash group still groups in a feed-daily (30-entry) view", () => {
  // The guard must not over-ban: in a 30-entry single-feed view a legitimate 2-item SimHash
  // group (2 <= 25 items and 2 <= 20% of 30) still collapses.
  const richBody = `<p>${LONG_A}</p>`
  const entries = [
    ...Array.from({ length: TRIAGE_FEED_DAILY_MIN - 2 }, (_, i) =>
      entry(100 + i, {
        title: `Filler ${i}`,
        content: `<p>Texto ${i}.</p>`,
        published_at: new Date(NOW - (i + 1) * 60_000).toISOString(),
      }),
    ),
    entry(1, {
      title: diceHalfTitle(1),
      url: "https://portal.example.invalid/news/a",
      content: richBody,
      published_at: new Date(NOW - 60_000).toISOString(),
    }),
    entry(2, {
      title: diceHalfTitle(2),
      url: "https://portal.example.invalid/news/b",
      content: `<p>${LONG_A_CHANGED}</p>`,
      published_at: new Date(NOW - 120_000).toISOString(),
    }),
  ]
  const result = triageView(entries, { nowMs: NOW })
  assert.equal(result.largeView, true)
  assert.deepEqual(
    result.groups.map((group) => group.memberIds),
    [[1, 2]],
    "a small SimHash group in a feed-daily view still groups",
  )
})

test("number-conflict veto beats cosine and Dice: '3 mortos' x '5 mortos' is not a repeat", () => {
  const entries = [
    entry(1, { title: "Acidente deixa 3 mortos em rodovia federal" }),
    entry(2, { title: "Acidente deixa 5 mortos em rodovia federal" }),
  ]
  // Even with a strong L2 cosine pair for the same feed, the veto wins.
  const groups = findRepeatedGroups(prepared(entries), {
    nearDupPairs: [{ entryAId: 1, entryBId: 2, cosine: 0.99 }],
  })
  assert.equal(groups.length, 0)
})

test("L2 cosine >= 0.92 groups same-feed pairs; cross-feed cosine alone does not", () => {
  const entries = [
    entry(1, { title: "Banco do Brasil anuncia novo pacote de crédito rural" }),
    entry(2, { title: "Banco do Brasil anuncia novo pacote de crédito rural", feed_id: 10 }),
    entry(3, {
      title: "Banco do Brasil anuncia novo pacote de crédito rural",
      feed_id: 99,
      feed: { id: 99, title: "Outro Portal" },
    }),
  ]
  // Identical titles group via the title key regardless of feed.
  const groups = findRepeatedGroups(prepared(entries), {
    nearDupPairs: [{ entryAId: 1, entryBId: 2, cosine: 0.95 }],
  })
  assert.deepEqual(
    groups.map((group) => group.memberIds),
    [[1, 2, 3]],
  )

  // Paraphrased titles: only the same-feed cosine rule can group them.
  const paraphrased = [
    entry(1, { title: "Banco do Brasil anuncia novo pacote de crédito rural" }),
    entry(2, { title: "BB lança novo pacote de crédito para o agro", feed_id: 10 }),
    entry(3, {
      title: "Governo lança novo programa de crédito para produtores rurais",
      feed_id: 99,
      feed: { id: 99, title: "Outro Portal" },
    }),
  ]
  const result = findRepeatedGroups(prepared(paraphrased), {
    nearDupPairs: [
      { entryAId: 1, entryBId: 2, cosine: 0.95 },
      { entryAId: 1, entryBId: 3, cosine: 0.97 },
    ],
  })
  assert.deepEqual(
    result.map((group) => group.memberIds),
    [[1, 2]],
  )
})

test("Dice of normalized title tokens >= 0.6 groups paraphrases", () => {
  const entries = [
    entry(1, { title: "Chuva forte causa alagamentos na zona sul da cidade" }),
    entry(2, {
      title: "Alagamentos na zona sul da cidade são causados por chuva forte",
    }),
  ]
  const groups = findRepeatedGroups(prepared(entries))
  assert.deepEqual(findRepeatedGroups(prepared([entries[0], { ...entries[1], feed_id: 99 }])), [])
  assert.deepEqual(
    findRepeatedGroups(
      prepared([entries[0], { ...entries[1], published_at: "2026-12-16T00:00:00Z" }]),
    ),
    [],
  )
  assert.equal(groups.length, 1)
})

test("representative is most words, then oldest, then smallest id", () => {
  const entries = [
    entry(3, { content: `<p>${LONG_B}</p>`, published_at: new Date(NOW - 3000).toISOString() }),
    entry(1, {
      content: `<p>${LONG_A} ${"palavras extras repetidas aqui ".repeat(30)}</p>`,
      published_at: new Date(NOW - 1000).toISOString(),
    }),
    entry(2, { content: `<p>${LONG_B}</p>`, published_at: new Date(NOW - 2000).toISOString() }),
  ]
  for (const item of entries) {
    item.url = "https://portal.example.invalid/news/same?id=1"
  }
  const groups = findRepeatedGroups(prepared(entries))
  assert.equal(groups.length, 1)
  assert.equal(groups[0].representativeId, 1) // most words
  // Tie on words -> oldest wins.
  const tie = [
    entry(5, {
      url: "https://x.invalid/a",
      content: `<p>${LONG_A}</p>`,
      published_at: new Date(NOW - 5000).toISOString(),
    }),
    entry(4, {
      url: "https://x.invalid/a",
      content: `<p>${LONG_A}</p>`,
      published_at: new Date(NOW - 9000).toISOString(),
    }),
  ]
  assert.equal(findRepeatedGroups(prepared(tie))[0].representativeId, 4)
})

test("projectRepeatedGroups hides non-representatives until expanded, order untouched", () => {
  const entries = [entry(1), entry(2), entry(3), entry(4)]
  for (const item of entries) {
    item.url = "https://portal.example.invalid/news/same"
  }
  const groups = findRepeatedGroups(prepared(entries))
  // All bodies tie on word count, so the oldest entry (id 4) is the representative.
  assert.equal(groups[0].representativeId, 4)
  const collapsed = projectRepeatedGroups(entries, groups)
  assert.deepEqual(
    collapsed.entries.map((item) => item.id),
    [4],
  )
  assert.equal(collapsed.counts.get(4), 4)
  const expanded = projectRepeatedGroups(entries, groups, new Set([4]))
  assert.deepEqual(
    expanded.entries.map((item) => item.id),
    [1, 2, 3, 4],
  )
})

test("triageView only runs on large views and returns clickbait with per-feed thresholds", () => {
  const small = Array.from({ length: TRIAGE_MIN_ENTRIES - 1 }, (_, index) =>
    entry(index + 1, { feed_id: (index % 8) + 1 }),
  )
  const smallResult = triageView(small, { nowMs: NOW })
  assert.equal(smallResult.largeView, false)
  assert.deepEqual(smallResult.groups, [])

  const big = Array.from({ length: TRIAGE_MIN_ENTRIES }, (_, index) =>
    entry(index + 1, { feed_id: (index % 8) + 1 }),
  )
  big.push(
    entry(900, { title: "Você não vai acreditar no que este cachorro fez" }),
    entry(901, { title: "Banco Central mantém taxa de juros em 10,5% ao ano" }),
  )
  const result = triageView(big, { nowMs: NOW })
  assert.equal(result.largeView, true)
  assert.equal(result.clickbait[900].isClickbait, true)
  assert.equal(result.clickbait[901].isClickbait, false)
  assert.ok(result.clickbait[900].signals.length > 0)

  // 3 "not clickbait" owner marks for a feed raise its threshold by +0.1 (ceiling 0.95).
  const borderline = entry(902, { title: "Veja o que aconteceu com este morador" })
  const base = triageView([...big, borderline], { nowMs: NOW })
  const raised = triageView([...big, borderline], {
    nowMs: NOW,
    markCounts: { 10: { notClickbait: 3 } },
  })
  assert.ok(raised.clickbait[902].threshold > base.clickbait[902].threshold)
  assert.ok(
    Math.abs(raised.clickbait[902].threshold - (base.clickbait[902].threshold + 0.1)) < 1e-12,
  )
})

// --- LLM review: uncertain band + merge rules ---------------------------------

test("uncertainReviewItems selects only the uncertain band, capped at 40, titles only", () => {
  const entries = []
  const clickbait = {}
  for (let i = 1; i <= 50; i += 1) {
    entries.push(entry(i, { title: `Headline ${i}` }))
    const score = i <= 30 ? 0.5 : 0.9 // 30 in the band [0.35, 0.70), 20 above
    clickbait[i] = { score, isClickbait: score >= 0.57, signals: [], threshold: 0.57 }
  }
  entries.push(entry(100, { title: "Alpha event" }), entry(101, { title: "Alpha event" }))
  const nearDupPairs = [
    { entryAId: 100, entryBId: 101, cosine: 0.88 }, // band [0.85, 0.92)
    { entryAId: 1, entryBId: 2, cosine: 0.95 }, // above the threshold: not uncertain
    { entryAId: 3, entryBId: 4, cosine: 0.5 }, // below 0.85: not sent
  ]
  const { items, pairById } = uncertainReviewItems(entries, {
    clickbait,
    nearDupPairs,
    nearDupMinCosine: 0.92,
  })
  assert.equal(items.length, 31, "30 clickbait in the band + 1 dup pair")
  assert.ok(items.every((item) => item.kind === "clickbait" || item.kind === "dup_pair"))
  for (const item of items) {
    assert.deepEqual(
      Object.keys(item).toSorted(),
      item.kind === "dup_pair"
        ? ["feed_id", "id", "kind", "pair_title", "title"]
        : ["feed_id", "id", "kind", "title"],
    )
  }
  const dup = items.find((item) => item.kind === "dup_pair")
  assert.equal(dup?.id, "pair:100:101")
  assert.equal(dup?.pair_title, "Alpha event")
  assert.deepEqual(pairById.get("pair:100:101"), [100, 101])
  // no body/url ever leaves
  assert.ok(!JSON.stringify(items).includes("content"))

  // with more than 40 band items the list is capped at 40 and dropped dup pairs lose their mapping
  const many = []
  const manyClickbait = {}
  for (let i = 1; i <= 45; i += 1) {
    many.push(entry(i, { title: `Headline ${i}` }))
    manyClickbait[i] = { score: 0.5, isClickbait: false, signals: [], threshold: 0.57 }
  }
  many.push(entry(100, { title: "Alpha event" }), entry(101, { title: "Alpha event" }))
  const capped = uncertainReviewItems(many, {
    clickbait: manyClickbait,
    nearDupPairs: [{ entryAId: 100, entryBId: 101, cosine: 0.88 }],
    nearDupMinCosine: 0.92,
  })
  assert.equal(capped.items.length, 40)
  assert.ok(capped.items.every((item) => item.kind === "clickbait"))
  assert.equal(capped.pairById.size, 0, "the dropped dup pair is not mapped")
})

test("uncertainReviewItems gives each dup pair a unique deterministic id and dedupes identical pairs", () => {
  // Regression: pairs (1,2) and (1,3) used to share the review id 1, so the server rejected the
  // batch with duplicate_item and one pair overwrote the other in the map.
  const entries = [
    ...Array.from({ length: TRIAGE_MIN_ENTRIES }, (_, i) =>
      entry(100 + i, { title: `Filler ${i}` }),
    ),
    entry(1, { title: "Alpha event" }),
    entry(2, { title: "Alpha event again" }),
    entry(3, { title: "Alpha event too" }),
  ]
  const nearDupPairs = [
    { entryAId: 1, entryBId: 2, cosine: 0.9 },
    { entryAId: 1, entryBId: 3, cosine: 0.88 },
    { entryAId: 2, entryBId: 1, cosine: 0.9 }, // same pair, reversed: deduped
    { entryAId: 3, entryBId: 1, cosine: 0.88 }, // same pair, reversed: deduped
  ]
  const { items, pairById } = uncertainReviewItems(entries, {
    clickbait: {},
    nearDupPairs,
    nearDupMinCosine: 0.92,
  })
  const dups = items.filter((item) => item.kind === "dup_pair")
  assert.deepEqual(
    dups.map((item) => item.id),
    ["pair:1:2", "pair:1:3"],
    "one entry in two pairs -> two distinct items",
  )
  assert.deepEqual(pairById.get("pair:1:2"), [1, 2])
  assert.deepEqual(pairById.get("pair:1:3"), [1, 3])
  assert.equal(new Set(items.map((item) => `${item.kind}:${item.id}`)).size, items.length)

  // Both pairs merge back correctly when the review confirms them.
  const result = triageView(entries, { nowMs: NOW, nearDupPairs, nearDupMinCosine: 0.92 })
  const merged = applyReviewVerdicts(
    result,
    entries,
    [
      { id: "pair:1:2", kind: "dup_pair", verdict: "confirm", signals: [] },
      { id: "pair:1:3", kind: "dup_pair", verdict: "confirm", signals: [] },
    ],
    { pairById, nearDupPairs, nearDupMinCosine: 0.92 },
  )
  assert.deepEqual(
    merged.groups.map((group) => group.memberIds),
    [[1, 2, 3]],
    "both confirmed pairs group, merged back through their own ids",
  )
})

test("uncertainReviewItems uses the server-echoed near_dup_min_cosine for the band", () => {
  const entries = [entry(1, { title: "A" }), entry(2, { title: "B" })]
  const nearDupPairs = [{ entryAId: 1, entryBId: 2, cosine: 0.9 }]
  const atDefault = uncertainReviewItems(entries, {
    clickbait: {},
    nearDupPairs,
    nearDupMinCosine: null,
  })
  assert.equal(atDefault.items.length, 1, "0.9 is inside [0.85, 0.92)")
  const stricter = uncertainReviewItems(entries, {
    clickbait: {},
    nearDupPairs,
    nearDupMinCosine: 0.95,
  })
  assert.equal(stricter.items.length, 1, "0.9 is inside [0.85, 0.95)")
  const looser = uncertainReviewItems(entries, {
    clickbait: {},
    nearDupPairs,
    nearDupMinCosine: 0.88,
  })
  assert.equal(looser.items.length, 0, "0.9 is above the 0.88 grouping threshold")
})

test("applyReviewVerdicts confirms an uncertain clickbait mark and adds the LLM signal", () => {
  const entries = Array.from({ length: TRIAGE_MIN_ENTRIES }, (_, i) => entry(i + 1))
  entries.push(entry(500, { title: "Some headline" }))
  const result = {
    largeView: true,
    groups: [],
    clickbait: {
      500: { score: 0.5, isClickbait: false, signals: ["curiosity_lexicon"], threshold: 0.57 },
    },
  }
  const merged = applyReviewVerdicts(
    result,
    entries,
    [{ id: 500, kind: "clickbait", verdict: "confirm", signals: ["curiosity_gap"] }],
    { dismissedIds: new Set() },
  )
  assert.equal(merged.clickbait[500].isClickbait, true)
  assert.ok(merged.clickbait[500].signals.includes("llm"), "LLM shows as a badge signal source")
})

test("triageView bakes the owner marks into the clickbait result", () => {
  const big = Array.from({ length: TRIAGE_MIN_ENTRIES }, (_, index) =>
    entry(index + 1, { feed_id: (index % 8) + 1 }),
  )
  big.push(
    entry(910, { title: "Banco Central mantém taxa de juros em 10,5% ao ano" }), // model: clear
    entry(911, { title: "Você não vai acreditar no que este cachorro fez" }), // model: clickbait
  )
  const plain = triageView(big, { nowMs: NOW })
  assert.equal(plain.clickbait[910].isClickbait, false)
  assert.equal(plain.clickbait[911].isClickbait, true)

  const marked = triageView(big, {
    nowMs: NOW,
    ownerMarks: { 910: "clickbait", 911: "not-clickbait" },
  })
  // The owner mark wins over the model and is baked in, so a later projection can tell a
  // baked mark from an in-place one.
  assert.equal(marked.clickbait[910].isClickbait, true)
  assert.equal(marked.clickbait[910].ownerMark, "clickbait")
  assert.deepEqual(marked.clickbait[910].signals, ["owner"])
  assert.equal(marked.clickbait[911].isClickbait, false)
  assert.equal(marked.clickbait[911].ownerMark, "not-clickbait")
  assert.deepEqual(marked.clickbait[911].signals, ["owner"])
  // Unmarked entries are untouched.
  assert.equal(marked.clickbait[1].ownerMark, undefined)
})

test("applyReviewVerdicts stores the LLM verdict so a reprojection cannot bring a cleared badge back", () => {
  const entries = Array.from({ length: TRIAGE_MIN_ENTRIES }, (_, i) => entry(i + 1))
  entries.push(entry(510, { title: "Uncertain one" }), entry(511, { title: "Another one" }))
  const result = {
    largeView: true,
    groups: [],
    clickbait: {
      510: { score: 0.5, isClickbait: true, signals: ["curiosity_lexicon"], threshold: 0.57 },
      511: { score: 0.5, isClickbait: false, signals: ["curiosity_lexicon"], threshold: 0.57 },
    },
  }
  const merged = applyReviewVerdicts(
    result,
    entries,
    [
      { id: 510, kind: "clickbait", verdict: "clear", signals: [] },
      { id: 511, kind: "clickbait", verdict: "confirm", signals: [] },
    ],
    {},
  )
  assert.equal(merged.clickbait[510].isClickbait, false)
  assert.equal(merged.clickbait[510].llmVerdict, "clear", "the clear verdict is stored")
  assert.equal(merged.clickbait[511].isClickbait, true)
  assert.equal(merged.clickbait[511].llmVerdict, "confirm", "the confirm verdict is stored")
  assert.ok(merged.clickbait[511].signals.includes("llm"))
})

test("a late verdict uses the open-time marks snapshot: clear never overrides a snapshot clickbait mark; confirm never applies over snapshot or after-opening marks", () => {
  const entries = Array.from({ length: TRIAGE_MIN_ENTRIES }, (_, i) => entry(i + 1))
  entries.push(
    entry(520, { title: "Snapshot clickbait" }),
    entry(521, { title: "Snapshot not clickbait" }),
    entry(522, { title: "Marked after opening" }),
    entry(523, { title: "Clean band entry" }),
  )
  const result = {
    largeView: true,
    groups: [],
    clickbait: {
      520: { score: 0.5, isClickbait: true, signals: [], threshold: 0.57, ownerMark: "clickbait" },
      521: {
        score: 0.5,
        isClickbait: false,
        signals: [],
        threshold: 0.57,
        ownerMark: "not-clickbait",
      },
      522: { score: 0.5, isClickbait: true, signals: ["curiosity_lexicon"], threshold: 0.57 },
      523: { score: 0.5, isClickbait: false, signals: [], threshold: 0.57 },
    },
  }
  const merged = applyReviewVerdicts(
    result,
    entries,
    [
      { id: 520, kind: "clickbait", verdict: "clear", signals: [] },
      { id: 521, kind: "clickbait", verdict: "confirm", signals: [] },
      { id: 522, kind: "clickbait", verdict: "confirm", signals: [] },
      { id: 523, kind: "clickbait", verdict: "confirm", signals: [] },
    ],
    {
      ownerMarks: { 520: "clickbait", 521: "not-clickbait" }, // marks snapshot at list-open time
      liveOwnerMarks: new Map([[522, "not-clickbait"]]), // marked after opening
    },
  )
  assert.equal(
    merged.clickbait[520].isClickbait,
    true,
    "clear never overrides a snapshot clickbait mark",
  )
  assert.equal(merged.clickbait[520].llmVerdict, undefined)
  assert.equal(
    merged.clickbait[521].isClickbait,
    false,
    "confirm never overrides a snapshot not-clickbait mark",
  )
  assert.equal(merged.clickbait[521].llmVerdict, undefined)
  assert.equal(
    merged.clickbait[522].llmVerdict,
    undefined,
    "no verdict recorded for a mark made after opening",
  )
  assert.equal(merged.clickbait[523].isClickbait, true, "a clean entry is confirmed normally")
  assert.equal(merged.clickbait[523].llmVerdict, "confirm")
})

test("applyReviewVerdicts clears an uncertain mark but never outside the band or over dismissals", () => {
  const entries = Array.from({ length: TRIAGE_MIN_ENTRIES }, (_, i) => entry(i + 1))
  entries.push(entry(501, { title: "Uncertain one" }), entry(502, { title: "Certain one" }))
  const result = {
    largeView: true,
    groups: [],
    clickbait: {
      501: { score: 0.5, isClickbait: true, signals: ["curiosity_lexicon"], threshold: 0.57 },
      502: { score: 0.9, isClickbait: true, signals: ["superlative_emotion"], threshold: 0.57 },
    },
  }
  // a clear outside the band is ignored
  const outside = applyReviewVerdicts(
    result,
    entries,
    [{ id: 502, kind: "clickbait", verdict: "clear", signals: [] }],
    {},
  )
  assert.equal(outside.clickbait[502].isClickbait, true)
  // a clear inside the band clears
  const cleared = applyReviewVerdicts(
    result,
    entries,
    [{ id: 501, kind: "clickbait", verdict: "clear", signals: [] }],
    {},
  )
  assert.equal(cleared.clickbait[501].isClickbait, false)
  // the owner's "not clickbait" always wins: a confirm for a dismissed entry changes nothing
  // (the projection keeps it unmarked regardless)
  const dismissed = applyReviewVerdicts(
    result,
    entries,
    [{ id: 501, kind: "clickbait", verdict: "confirm", signals: [] }],
    { ownerMarks: { 501: "not-clickbait" } },
  )
  assert.equal(dismissed.clickbait[501].isClickbait, true, "untouched by the LLM")
  assert.ok(!dismissed.clickbait[501].signals.includes("llm"), "no LLM source on a dismissed entry")
  // a non-large-view result is returned untouched
  assert.equal(
    applyReviewVerdicts(
      { largeView: false, groups: [], clickbait: {} },
      entries,
      [{ id: 1, kind: "clickbait", verdict: "clear" }],
      {},
    ).largeView,
    false,
  )
})

test("applyReviewVerdicts confirms an uncertain dup pair into a group but never a vetoed one", () => {
  const entries = Array.from({ length: TRIAGE_MIN_ENTRIES }, (_, i) => entry(i + 1))
  entries.push(
    entry(600, { title: "Chuva causa 3 mortes em Petrópolis" }),
    entry(601, { title: "Chuva causa 5 mortes em Petrópolis" }),
    entry(602, { title: "Incêndio atinge 2 casas no centro" }),
    entry(603, { title: "Incêndio atinge 2 casas no centro" }),
  )
  const nearDupPairs = [
    { entryAId: 600, entryBId: 601, cosine: 0.9 }, // vetoed: different numbers
    { entryAId: 602, entryBId: 603, cosine: 0.9 }, // identical title: heuristic hit anyway
  ]
  const result = triageView(entries, { nowMs: NOW, nearDupPairs, nearDupMinCosine: 0.92 })
  const { pairById } = uncertainReviewItems(entries, {
    clickbait: result.clickbait,
    nearDupPairs,
    nearDupMinCosine: 0.92,
  })
  const verdicts = [
    { id: "pair:600:601", kind: "dup_pair", verdict: "confirm", signals: [] },
    { id: "pair:602:603", kind: "dup_pair", verdict: "confirm", signals: [] },
  ]
  const merged = applyReviewVerdicts(result, entries, verdicts, {
    pairById,
    nearDupPairs,
    nearDupMinCosine: 0.92,
  })
  const groupMembers = (id) =>
    merged.groups.find((group) => group.memberIds.includes(id))?.memberIds ?? [id]
  assert.deepEqual(groupMembers(600).toSorted(), [600], "the number veto beats the LLM confirm")
  assert.ok(groupMembers(602).includes(603), "the confirmed pair groups")
  // an L2 pair at/above the threshold is NOT part of the uncertain band: a "clear" verdict for it
  // must never ungroup a heuristic/L2 hit
  entries.push(
    entry(610, { title: "Deslizamento interdita avenida" }),
    entry(611, { title: "Deslizamento interdita a avenida" }),
  )
  const l2Pair = { entryAId: 610, entryBId: 611, cosine: 0.99 }
  const withL2 = triageView(entries, {
    nowMs: NOW,
    nearDupPairs: [...nearDupPairs, l2Pair],
    nearDupMinCosine: 0.92,
  })
  assert.ok(
    withL2.groups.some((group) => group.memberIds.includes(610) && group.memberIds.includes(611)),
    "L2 groups at >= threshold",
  )
  const band = uncertainReviewItems(entries, {
    clickbait: withL2.clickbait,
    nearDupPairs: [...nearDupPairs, l2Pair],
    nearDupMinCosine: 0.92,
  })
  assert.ok(
    ![...band.pairById.keys()].includes("pair:610:611"),
    "the L2 pair is not in the review band",
  )
  const mergedL2 = applyReviewVerdicts(
    withL2,
    entries,
    [{ id: 610, kind: "dup_pair", verdict: "clear", signals: [] }],
    {
      pairById: new Map([[610, [610, 611]]]),
      nearDupPairs: [...nearDupPairs, l2Pair],
      nearDupMinCosine: 0.92,
    },
  )
  assert.ok(
    mergedL2.groups.some((group) => group.memberIds.includes(610) && group.memberIds.includes(611)),
    "the LLM never overrides an L2 hit",
  )
})

test("cross-feed pairs are neither reviewed nor grouped by confirmation", () => {
  const list = [
    entry(1, { title: "Banco anuncia crédito" }),
    entry(2, { title: "Financiamento rural", feed_id: 20 }),
  ]
  assert.deepEqual(
    uncertainReviewItems(list, { nearDupPairs: [{ entryAId: 1, entryBId: 2, cosine: 0.89 }] })
      .items,
    [],
  )
  assert.deepEqual(findRepeatedGroups(prepared(list), { confirmedPairs: new Set(["1:2"]) }), [])
})

test("a neutral bridge cannot join conflicting headlines", () => {
  const list = [
    "Acidente deixa 3 mortos em rodovia federal",
    "Acidente deixa mortos em rodovia federal",
    "Acidente deixa 5 mortos em rodovia federal",
  ].map((title, i) => entry(i + 1, { title }))
  for (const pair of [list.slice(0, 2), list.slice(1)]) {
    assert.equal(findRepeatedGroups(prepared(pair)).length, 1)
  }
  assert.deepEqual(
    findRepeatedGroups(prepared(list)).map((g) => g.memberIds),
    [[1, 2]],
  )
})
