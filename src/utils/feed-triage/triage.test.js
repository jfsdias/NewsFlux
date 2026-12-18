/* eslint-disable import/extensions -- node --test needs the explicit extension */
import assert from "node:assert/strict"
import test from "node:test"

import {
  findRepeatedGroups,
  isLargeView,
  prepareEntry,
  projectRepeatedGroups,
  TRIAGE_FEED_DAILY_MIN,
  TRIAGE_MIN_ENTRIES,
  triageView,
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
const entry = (id, overrides = {}) => ({
  id,
  feed_id: 10,
  feed: { id: 10, title: "Portal Exemplo" },
  title: `Notícia ${id}`,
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
      feed_id: 99,
      feed: { id: 99, title: "Outro" },
    }),
  ]
  const groups = findRepeatedGroups(prepared(entries))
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

  // 3 dismissals for a feed raise its threshold by +0.1 (ceiling 0.95).
  const borderline = entry(902, { title: "Veja o que aconteceu com este morador" })
  const base = triageView([...big, borderline], { nowMs: NOW })
  const raised = triageView([...big, borderline], { nowMs: NOW, dismissCounts: { 10: 3 } })
  assert.ok(raised.clickbait[902].threshold > base.clickbait[902].threshold)
  assert.ok(
    Math.abs(raised.clickbait[902].threshold - (base.clickbait[902].threshold + 0.1)) < 1e-12,
  )
})
