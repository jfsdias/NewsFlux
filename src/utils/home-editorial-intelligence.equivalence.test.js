import assert from "node:assert/strict"
import { test } from "node:test"

import {
  buildBriefing,
  groupHomeStories,
  selectBriefing,
  // eslint-disable-next-line import/extensions
} from "./home-editorial-intelligence.js"

// ---- Oracle: verbatim copy of the pre-optimization implementation (origin/main 3018e365). ----
const tokens = (title) =>
  new Set(
    String(title ?? "")
      .toLocaleLowerCase("en-US")
      .normalize("NFKD")
      .replaceAll(/\p{M}/gu, "")
      .match(/[\p{L}\p{N}]{4,}/gu),
  )
const sourceId = (entry) => entry.feed_id ?? entry.feed?.id
const duplicate = (a, b) =>
  ["hash", "url", "title"].some(
    (key) => typeof a[key] === "string" && a[key].trim() && a[key] === b[key],
  )
const related = (a, b) => {
  if (
    duplicate(a, b) ||
    sourceId(a) == null ||
    sourceId(b) == null ||
    sourceId(a) === sourceId(b)
  ) {
    return false
  }
  const aTime = Date.parse(a.published_at)
  const bTime = Date.parse(b.published_at)
  if (!Number.isFinite(aTime) || !Number.isFinite(bTime) || Math.abs(aTime - bTime) > 86_400_000) {
    return false
  }
  const left = tokens(a.title)
  const right = tokens(b.title)
  const common = [...left].filter((word) => right.has(word))
  return common.length >= 3 && common.length / Math.max(left.size, right.size) >= 0.6
}

// Every member must directly match every other member; no transitive chaining.
const oracleGroupHomeStories = (entries) => {
  const groups = []
  for (const entry of entries) {
    if (
      entry?.id == null ||
      groups.some((group) => group.entries.some((item) => item.id === entry.id))
    ) {
      continue
    }
    const match = groups.find((group) => group.entries.every((item) => related(item, entry)))
    if (match) {
      match.entries.push(entry)
    } else {
      groups.push({ entries: [entry] })
    }
  }
  return groups.filter((group) => group.entries.length > 1)
}

const projectFocus = (entries, feedId) =>
  feedId === "" ? entries : entries.filter((entry) => String(sourceId(entry)) === feedId)
const oracleBuildBriefing = (
  entries,
  { now = Date.now(), preferences = {}, categoryPreferences = {} } = {},
) => {
  const recent = entries.filter((entry) => {
    const time = Date.parse(entry.published_at)
    return Number.isFinite(time) && time <= now && now - time <= 86_400_000
  })
  const sourceFrequency = new Map()
  for (const entry of recent) {
    const source = sourceId(entry)
    if (source != null) {
      sourceFrequency.set(String(source), (sourceFrequency.get(String(source)) ?? 0) + 1)
    }
  }
  const ranked = recent
    .map((entry, index) => ({
      entry,
      index,
      frequency: sourceFrequency.get(String(sourceId(entry))) ?? Number.POSITIVE_INFINITY,
      score:
        (preferences[String(sourceId(entry))] ?? 0) +
        (categoryPreferences[String(entry.feed?.category?.id)] ?? 0),
    }))
    .toSorted((a, b) => b.score - a.score || a.frequency - b.frequency || a.index - b.index)
  const chosen = []
  const usedSources = new Set()
  const usedCategories = new Set()
  const stories = oracleGroupHomeStories(recent)
  const storyById = new Map(
    stories.flatMap((group, index) => group.entries.map((entry) => [entry.id, index])),
  )
  const usedStories = new Set()
  for (const requireNewCategory of [true, false]) {
    for (const item of ranked) {
      const source = sourceId(item.entry)
      const category = item.entry.feed?.category?.id
      const story = storyById.get(item.entry.id)
      if (
        chosen.includes(item.entry) ||
        chosen.some((existing) => duplicate(existing, item.entry)) ||
        (source != null && usedSources.has(source)) ||
        (story != null && usedStories.has(story)) ||
        (requireNewCategory && category != null && usedCategories.has(category))
      ) {
        continue
      }
      chosen.push(item.entry)
      if (source != null) {
        usedSources.add(source)
      }
      if (category != null) {
        usedCategories.add(category)
      }
      if (story != null) {
        usedStories.add(story)
      }
      if (chosen.length === 5) {
        break
      }
    }
    if (chosen.length === 5) {
      break
    }
  }
  return {
    entries: chosen,
    recentCount: recent.length,
    sourceCount: new Set(entries.map((entry) => sourceId(entry)).filter((id) => id != null)).size,
    unreadCount: entries.filter((entry) => entry.status === "unread").length,
  }
}

// ---- Fixtures ----
let seed = 12_345
const rnd = () => {
  seed = (seed * 1_664_525 + 1_013_904_223) % 4_294_967_296
  return seed / 4_294_967_296
}
const EN =
  "government announces budget plan market stocks rally after central bank holds rates apple unveils iphone chip climate summit ends without deal election results show close race football club signs striker record transfer storm hits coast thousands power study finds coffee linked longer life startup raises million funding round 2026 5g".split(
    " ",
  )
const PT =
  "governo anuncia novo plano para economia bolsa sobe após banco central mantém juros eleição resultado mostra disputa acirrada futebol clube contrata atacante recorde tempestade atinge litoral milhares energia estudo indica café ligado vida longa startup capta milhões rodada investimento 2026 ações".split(
    " ",
  )
const makeEntries = ({ n, feeds, hours, now }) => {
  const stories = []
  const out = []
  for (let i = 0; i < n; i += 1) {
    const feedId = 1 + Math.floor(rnd() * feeds)
    const vocab = feedId % 3 === 0 ? PT : EN
    let title
    if (stories.length > 0 && rnd() < 0.35) {
      const words = [...stories[Math.floor(rnd() * stories.length)]]
      words.splice(Math.floor(rnd() * words.length), 1)
      if (rnd() < 0.5) {
        words.push(vocab[Math.floor(rnd() * vocab.length)])
      }
      title = words.join(" ")
      const style = rnd()
      if (style < 0.15) {
        title = title.toUpperCase()
      } else if (style < 0.3) {
        title = title.normalize("NFD")
      } else if (style < 0.35) {
        title = `${title} ação café`
      }
    } else {
      const words = Array.from(
        { length: 5 + Math.floor(rnd() * 6) },
        () => vocab[Math.floor(rnd() * vocab.length)],
      )
      stories.push(words)
      title = words.join(" ")
    }
    const roll = rnd()
    out.push({
      id: i + 1,
      feed_id: roll < 0.02 ? undefined : feedId,
      feed: { id: feedId, category: { id: feedId % 7 } },
      status: rnd() < 0.7 ? "unread" : "read",
      title: roll > 0.98 ? undefined : roll > 0.96 ? "" : title,
      url: roll < 0.04 ? "https://dup.example/a" : `https://site${feedId}.example/a/${i}`,
      hash: roll < 0.06 ? "dup-hash" : `h${i}`,
      published_at:
        roll > 0.5 && roll < 0.52
          ? "not a date"
          : new Date(now - Math.floor(rnd() * hours * 3_600_000)).toISOString(),
    })
  }
  return out
}
const now = Date.UTC(2026, 10, 29, 12)
const generated = [
  makeEntries({ n: 300, feeds: 30, hours: 48, now }),
  makeEntries({ n: 300, feeds: 30, hours: 48, now }),
  makeEntries({ n: 120, feeds: 6, hours: 24, now }),
  makeEntries({ n: 600, feeds: 60, hours: 48, now }),
]
const entry = (id, feed, title, date = "2026-01-01T00:00:00Z") => ({
  id,
  feed_id: feed,
  title,
  published_at: date,
  status: "unread",
})
const handwritten = [
  [],
  [entry(1, 1, "Major climate agreement reaches global summit")],
  [
    entry(1, 1, "Major climate agreement reaches global summit"),
    entry(2, 2, "Global summit reaches major climate agreement today"),
    entry(3, 3, "Global summit reaches major climate agreement"),
    entry(3, 4, "Duplicate id is skipped"),
    entry(4, 1, "Global summit reaches major climate agreement"),
    { title: "no id" },
  ],
  [entry(1, 1, "Café ção açúcar mundial"), entry(2, 2, "Cafe cao acucar mundial")],
]

test("groupHomeStories output deep-equals the original implementation", () => {
  let nonEmpty = 0
  for (const entries of [...handwritten, ...generated]) {
    const expected = oracleGroupHomeStories(entries)
    const actual = groupHomeStories(entries)
    assert.deepEqual(actual, expected)
    // Same entry object identities, not copies.
    for (const [index, group] of actual.entries()) {
      for (const [at, item] of group.entries.entries()) {
        assert.equal(item, expected[index].entries[at])
      }
    }
    nonEmpty += expected.length > 0 ? 1 : 0
  }
  assert.ok(nonEmpty >= 4, "fixtures must actually contain story groups")
})

test("buildBriefing output deep-equals the original implementation", () => {
  const optionSets = [
    {},
    { preferences: { 3: 2, 5: -1 }, categoryPreferences: { 2: 1, 4: -1 } },
    { preferences: { 1: 5 } },
  ]
  for (const entries of [...handwritten, ...generated]) {
    for (const options of optionSets) {
      for (const at of [now, now - 6 * 3_600_000, Date.parse("2026-01-01T12:00:00Z")]) {
        const args = { ...options, now: at }
        assert.deepEqual(buildBriefing(entries, args), oracleBuildBriefing(entries, args))
      }
    }
  }
})

test("selectBriefing does not build the briefing while disabled", () => {
  let calls = 0
  const spy = (...args) => {
    calls += 1
    return buildBriefing(...args)
  }
  const entries = generated[0]
  const disabled = selectBriefing(false, entries, { now }, spy)
  assert.equal(calls, 0)
  assert.deepEqual(disabled, { entries: [], recentCount: 0, sourceCount: 0, unreadCount: 0 })
  // Repeated renders while disabled (e.g. mark-read-on-scroll batches) stay free.
  selectBriefing(false, [...entries], { now }, spy)
  assert.equal(calls, 0)
})

test("selectBriefing matches buildBriefing when enabled", () => {
  let calls = 0
  const spy = (...args) => {
    calls += 1
    return buildBriefing(...args)
  }
  const options = { now, preferences: { 2: 1 } }
  const enabled = selectBriefing(true, generated[0], options, spy)
  assert.equal(calls, 1)
  assert.deepEqual(enabled, oracleBuildBriefing(generated[0], options))
  assert.ok(enabled.entries.length > 0)
})
