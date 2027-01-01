import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import test from "node:test"

import Polyglot from "node-polyglot"

import {
  AFFINITY_MIN_IMPRESSIONS,
  affinityLabelState,
  affinityReason,
  affinityStateFromServer,
  buildAffinityRows as localizedRows,
  describeAffinityWindow,
  describeRelative,
  exportFilename,
  learnedAffinityByFeed,
  MAX_AFFINITY_ROWS,
  rarelyOpenedByFeed,
  sanitizeExportPayload,
} from "./reading-affinity.js" // eslint-disable-line import/extensions

const translator = (locale) =>
  new Polyglot({
    locale,
    phrases: JSON.parse(
      readFileSync(new URL(`../locales/${locale}.json`, import.meta.url), "utf8"),
    ),
  })
const en = translator("en-US")
const buildAffinityRows = (payload, catalog) => localizedRows(payload, catalog, en)

const source = (feedId, state, affinity, extra = {}) => ({
  feed_id: feedId,
  decayed_impressions: 40,
  decayed_opens: 12,
  decayed_read_to_end: 5,
  decayed_stars: 0,
  affinity,
  read_to_end_rate: 0.4,
  state,
  weight: 1,
  reason: "ignored",
  ...extra,
})

const feeds = new Map([
  ["1", { id: 1, title: "Alpha" }],
  ["2", { id: 2, title: "Beta" }],
  ["3", { id: 3, title: "Gamma" }],
])

test("maps server states to the labels shown to the reader", () => {
  assert.equal(affinityStateFromServer("preferred"), "boosted")
  assert.equal(affinityStateFromServer("neutral"), "neutral")
  assert.equal(affinityStateFromServer("rarely_opened"), "rarely_opened")
  assert.equal(affinityStateFromServer("learning"), "learning")
  assert.equal(affinityStateFromServer("surprise"), "learning")
  assert.equal(affinityStateFromServer(), "learning")
})

test("reason text is one shared function and matches the service wording", () => {
  assert.equal(affinityReason("learning", en), "Not enough reading yet to learn about this source.")
  assert.equal(
    affinityReason("neutral", en),
    "You open stories from this source about as often as from your other sources.",
  )
  assert.equal(
    affinityReason("boosted", en),
    "You open more of the stories you see from this source than from your other sources.",
  )
  assert.equal(
    affinityReason("rarely_opened", en),
    "You rarely open the stories you see from this source.",
  )
  assert.equal(affinityReason("unknown", en), affinityReason("learning", en))
})

test("a neutral source with a Home weight clearly off 1 is lifted or lowered", () => {
  assert.equal(affinityLabelState("neutral", 1.02), "lifted")
  assert.equal(affinityLabelState("neutral", 1.01), "neutral")
  assert.equal(affinityLabelState("neutral", 1), "neutral")
  assert.equal(affinityLabelState("neutral", 0.98), "lowered")
  assert.equal(affinityLabelState("learning", 1), "learning")
  assert.equal(affinityLabelState("boosted", 1.3), "boosted")
  assert.equal(affinityLabelState("neutral", Number.NaN), "neutral")
  assert.equal(affinityLabelState("neutral"), "neutral")
  const rows = buildAffinityRows(
    {
      account_open_rate: 0.3,
      sources: [
        source(1, "neutral", 0.4, { weight: 1.3 }),
        source(2, "neutral", 0.2, { weight: 0.9 }),
        source(3, "neutral", 0.3, { weight: 1 }),
      ],
    },
    feeds,
  )
  const byId = new Map(rows.map((row) => [row.feedId, row]))
  assert.equal(byId.get(1).state, "lifted")
  assert.equal(byId.get(1).reason, en.t("settings.affinity.reason.lifted"))
  assert.equal(byId.get(2).state, "lowered")
  assert.equal(byId.get(2).reason, en.t("settings.affinity.reason.lowered"))
  assert.equal(byId.get(3).state, "neutral")
  assert.equal(byId.get(3).reason, en.t("settings.affinity.reason.neutral"))
})

test("rows resolve names from feeds, mark unknown IDs and round counts", () => {
  const rows = buildAffinityRows(
    {
      sources: [
        source(1, "neutral", 0.3, { decayed_impressions: 40.4, decayed_opens: 11.6 }),
        source(99, "neutral", 0.2),
      ],
    },
    feeds,
  )
  const alpha = rows.find((row) => row.feedId === 1)
  assert.equal(alpha.name, "Alpha")
  assert.equal(alpha.seen, 40)
  assert.equal(alpha.opened, 12)
  assert.equal(alpha.readToEnd, 5)
  assert.equal(alpha.affinityPercent, 30)
  assert.equal(alpha.state, "neutral")
  assert.equal(alpha.reason, affinityReason("neutral", en))
  assert.equal(rows.find((row) => row.feedId === 99).name, en.t("settings.affinity.removed"))
  assert.equal(en.t("settings.affinity.removed"), "Removed source")
})

test("sorts boosted, neutral, rarely opened, then learning; affinity descending inside a state", () => {
  const rows = buildAffinityRows(
    {
      sources: [
        source(1, "learning", 0.9),
        source(2, "rarely_opened", 0.05),
        source(3, "neutral", 0.2),
        source(4, "preferred", 0.5),
        source(5, "neutral", 0.3),
        source(6, "preferred", 0.6),
      ],
    },
    new Map(),
  )
  assert.deepEqual(
    rows.map((row) => row.feedId),
    [6, 4, 5, 3, 2, 1],
  )
})

test("ties fall back to name then feed id so the order is stable", () => {
  const rows = buildAffinityRows(
    { sources: [source(3, "neutral", 0.2), source(2, "neutral", 0.2), source(1, "neutral", 0.2)] },
    feeds,
  )
  assert.deepEqual(
    rows.map((row) => row.feedId),
    [1, 2, 3],
  )
})

test("drops malformed sources and bounds the number of rows", () => {
  const many = Array.from({ length: MAX_AFFINITY_ROWS + 25 }, (_, index) =>
    source(index + 1, "neutral", 0.2),
  )
  const rows = buildAffinityRows(
    {
      sources: [
        ...many,
        { feed_id: "x" },
        null,
        source(-4, "neutral", 0.1),
        source(7, "neutral", Number.NaN),
      ],
    },
    new Map(),
  )
  assert.equal(rows.length, MAX_AFFINITY_ROWS)
  assert.deepEqual(buildAffinityRows(null, new Map()), [])
  assert.deepEqual(buildAffinityRows({ sources: "no" }, new Map()), [])
})

test("affinity percent is clamped to 0..100", () => {
  const [high, low] = buildAffinityRows(
    { sources: [source(1, "neutral", 1.7), source(2, "neutral", -0.2)] },
    feeds,
  )
  assert.equal(high.affinityPercent, 100)
  assert.equal(low.affinityPercent, 0)
})

test("window sentence names the half-life and the minimum evidence", () => {
  assert.equal(AFFINITY_MIN_IMPRESSIONS, 20)
  assert.equal(
    describeAffinityWindow({ half_life_days: 30 }, en),
    "Recent reading counts more: what you read counts half as much after 30 days. A source needs at least 20 stories seen before it leaves learning.",
  )
  assert.match(describeAffinityWindow({}, en), /after 30 days/)
})

test("export filename uses the UTC day", () => {
  assert.equal(
    exportFilename(new Date("2026-11-29T23:59:00Z")),
    "newsflux-reading-signals-2026-11-29.json",
  )
})

test("export keeps only schema and the six aggregate fields per row", () => {
  const cleaned = sanitizeExportPayload({
    schema: 1,
    title: "leak",
    rows: [
      {
        feed_id: 1,
        day: "2026-11-28",
        impressions: 3,
        opens: 1,
        read_to_end: 0,
        stars: 0,
        url: "x",
      },
      { feed_id: "bad" },
      null,
    ],
  })
  assert.deepEqual(cleaned, {
    schema: 1,
    rows: [{ feed_id: 1, day: "2026-11-28", impressions: 3, opens: 1, read_to_end: 0, stars: 0 }],
  })
  assert.equal(sanitizeExportPayload("nope"), null)
})

test("meter shows the open rate relative to the account average", () => {
  const rows = buildAffinityRows(
    {
      account_open_rate: 0.3,
      sources: [
        source(1, "preferred", 0.62),
        source(2, "neutral", 0.3),
        source(3, "rarely_opened", 0.15),
        source(4, "rarely_opened", 0.1),
        source(5, "learning", 0.9),
        source(6, "preferred", 1),
      ],
    },
    feeds,
  )
  const byId = new Map(rows.map((row) => [row.feedId, row]))
  assert.equal(byId.get(1).relativeText, "2.1× your average")
  assert.equal(byId.get(1).meterPercent, 69)
  assert.equal(byId.get(2).relativeText, "About your average")
  assert.equal(byId.get(2).meterPercent, 33)
  assert.equal(byId.get(3).relativeText, "0.5× your average")
  assert.equal(byId.get(4).relativeText, "0.3× your average")
  assert.equal(byId.get(5).relative, null)
  assert.equal(byId.get(5).relativeText, null)
  assert.equal(byId.get(6).meterPercent, 100)
  assert.equal(describeRelative(2, en), "2× your average")
})

test("without an account average there is nothing to compare against", () => {
  for (const payload of [
    { sources: [source(1, "neutral", 0.3)] },
    { account_open_rate: 0, sources: [source(1, "neutral", 0.3)] },
  ]) {
    const [row] = buildAffinityRows(payload, feeds)
    assert.equal(row.relative, null)
    assert.equal(row.relativeText, null)
    assert.equal(row.meterPercent, 0)
  }
})

test("without a service weight the learned part is log2 of the relative open rate, clamped", () => {
  const legacy = (feedId, state, value) => source(feedId, state, value, { weight: undefined })
  const affinity = learnedAffinityByFeed({
    account_open_rate: 0.2,
    sources: [
      legacy(1, "preferred", 0.4),
      legacy(2, "neutral", 0.2),
      legacy(3, "rarely_opened", 0.05),
      legacy(4, "preferred", 1),
      legacy(5, "learning", 0.9),
      { feed_id: "bad" },
    ],
  })
  assert.deepEqual(
    [...affinity],
    [
      ["1", 1],
      ["2", 0],
      ["3", -1],
      ["4", 1],
    ],
  )
  assert.equal(learnedAffinityByFeed({ sources: [source(1, "preferred", 0.4)] }).size, 0)
  assert.equal(learnedAffinityByFeed(null).size, 0)
})

test("the learned part follows the service's Home weight, including a neutral source above average", () => {
  const affinity = learnedAffinityByFeed({
    account_open_rate: 0.2,
    sources: [
      // Open rates well off the average, but the service is not confident: weight 1.
      source(1, "neutral", 0.3, { weight: 1 }),
      source(2, "neutral", 0.13, { weight: 1 }),
      source(3, "preferred", 0.4, { weight: 1.12 }),
      source(4, "rarely_opened", 0.05, { weight: 0.7 }),
      source(5, "preferred", 0.9, { weight: 1.3 }),
      source(6, "learning", 0.9, { weight: 1 }),
      source(7, "preferred", 0.4, { weight: Number.NaN }),
      source(8, "neutral", 0.26, { weight: 1.03 }),
    ],
  })
  const rounded = [...affinity].map(([feed, value]) => [feed, Math.round(value * 1000) / 1000])
  assert.deepEqual(rounded, [
    ["1", 0],
    ["2", 0],
    ["3", 0.4],
    ["4", -1],
    ["5", 1],
    // A malformed weight falls back to the relative open rate (0.4 / 0.2 = 2x).
    ["7", 1],
    ["8", 0.1],
  ])
})

const readRepoFile = (path) => readFileSync(new URL(path, import.meta.url), "utf8")

test("rarelyOpenedByFeed maps only rarely_opened sources with rounded counts", () => {
  const rarely = rarelyOpenedByFeed({
    account_open_rate: 0.3,
    sources: [
      source(1, "preferred", 0.62),
      source(2, "neutral", 0.3),
      source(3, "rarely_opened", 0.1, { decayed_impressions: 60.4, decayed_opens: 2.6 }),
      source(4, "learning", 0.28),
      source(5, "rarely_opened", 0.05, { decayed_impressions: 100, decayed_opens: 0 }),
      // Unknown states count as learning, never as rarely opened.
      source(6, "surprise", 0.01),
    ],
  })
  assert.deepEqual(
    [...rarely],
    [
      ["3", { seen: 60, opened: 3 }],
      ["5", { seen: 100, opened: 0 }],
    ],
  )
})

test("rarelyOpenedByFeed drops malformed rows, duplicate and invalid ids, and malformed payloads", () => {
  const rarely = rarelyOpenedByFeed({
    sources: [
      source(3, "rarely_opened", 0.1),
      source(3, "rarely_opened", 0.2, { decayed_impressions: 10, decayed_opens: 9 }), // duplicate: first wins
      source(0, "rarely_opened", 0.1),
      source(-2, "rarely_opened", 0.1),
      source("4", "rarely_opened", 0.1),
      { feed_id: 7, state: "rarely_opened", affinity: 0.1 }, // missing counts
      source(8, "rarely_opened", Number.NaN),
      null,
    ],
  })
  assert.deepEqual([...rarely], [["3", { seen: 40, opened: 12 }]])
  assert.equal(rarelyOpenedByFeed(null).size, 0)
  assert.equal(rarelyOpenedByFeed("nope").size, 0)
  assert.equal(rarelyOpenedByFeed({ sources: "no" }).size, 0)
  assert.equal(rarelyOpenedByFeed({ sources: [source(1, "neutral", 0.3)] }).size, 0)
})

test("the Home weight range matches the reading-signals service", () => {
  const service = readRepoFile("../../services/reading_signals/affinity.py").match(
    /^MAX_WEIGHT_DELTA = ([\d.]+)/mu,
  )?.[1]
  const client = readRepoFile("./reading-affinity.js").match(
    /HOME_WEIGHT_MAX_DELTA = ([\d.]+)/u,
  )?.[1]
  assert.ok(service && client)
  assert.equal(Number(client), Number(service))
})

test("Portuguese reading rows and Home share the translated boosted reason", () => {
  const pt = translator("pt-BR")
  const [row] = localizedRows(
    { account_open_rate: 0.2, sources: [source(99, "preferred", 0.3)] },
    feeds,
    pt,
  )
  assert.equal(row.reason, affinityReason("boosted", pt))
  assert.match(row.reason, /proporção maior/)
  assert.equal(row.name, "Fonte removida")
  assert.equal(row.relativeText, "1,5× a sua média")
  assert.match(describeAffinityWindow({ half_life_days: 15 }, pt), /15 dias.*20 notícias/)
})
