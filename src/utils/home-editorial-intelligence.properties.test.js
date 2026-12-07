import assert from "node:assert/strict"
import { test } from "node:test"

import {
  buildBriefing,
  groupHomeStories,
  selectBriefing,
  // eslint-disable-next-line import/extensions
} from "./home-editorial-intelligence.js"

// Invariants of the Home story grouping and the Essentials briefing over varied synthetic corpora.
const sourceId = (entry) => entry.feed_id ?? entry.feed?.id
const WINDOW_MS = 86_400_000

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

const shuffled = (entries, salt) =>
  entries
    .map((entry, index) => ({ entry, key: (index * 7919 + salt * 104_729) % 1_000_003 }))
    .toSorted((left, right) => left.key - right.key)
    .map(({ entry }) => entry)
const ids = (groups) => groups.map((group) => group.entries.map(({ id }) => id))

test("story groups are bounded, direct and independent of input order", () => {
  const formed = { duplicate: 0, headline: 0 }
  for (const entries of [...handwritten, ...generated]) {
    for (const duplicateOption of ["none", "url", "hash", "title"]) {
      const before = structuredClone(entries)
      const groups = groupHomeStories(entries, { duplicateOption })
      assert.deepEqual(entries, before)
      const members = groups.flatMap((group) => group.entries.map(({ id }) => id))
      assert.equal(new Set(members).size, members.length)
      for (const group of groups) {
        formed[group.reason] += 1
        assert.ok(group.entries.length >= 2 && group.entries.length <= 10)
        assert.ok(["duplicate", "headline"].includes(group.reason))
        for (const [index, left] of group.entries.entries()) {
          for (const right of group.entries.slice(index + 1)) {
            const sameArticle =
              duplicateOption !== "none" &&
              typeof left[duplicateOption] === "string" &&
              left[duplicateOption] === right[duplicateOption]
            if (!sameArticle) {
              // A headline match always needs two known, different sources inside the window.
              assert.equal(group.reason, "headline")
              assert.notEqual(sourceId(left), undefined)
              assert.notEqual(String(sourceId(left)), String(sourceId(right)))
              const gap = Math.abs(Date.parse(left.published_at) - Date.parse(right.published_at))
              assert.ok(gap <= WINDOW_MS)
            }
          }
        }
      }
      for (const salt of [1, 2, 3]) {
        assert.deepEqual(
          ids(groupHomeStories(shuffled(entries, salt), { duplicateOption })),
          ids(groups),
        )
      }
    }
  }
  // The corpora exercise both kinds of evidence, not only the empty case.
  assert.ok(formed.duplicate > 0 && formed.headline > 0, JSON.stringify(formed))
})

test("the briefing holds at most five stories, one per story, one per source when it can, from the window", () => {
  const optionSets = [
    {},
    { preferences: { 3: 2, 5: -1 }, categoryPreferences: { 2: 1, 4: -1 } },
    { preferences: { 1: 5 } },
  ]
  for (const entries of [...handwritten, ...generated]) {
    const groups = groupHomeStories(entries, { duplicateOption: "url" })
    const storyOf = new Map(
      groups.flatMap((group, index) => group.entries.map((entry) => [entry.id, index])),
    )
    for (const options of optionSets) {
      for (const at of [now, now - 6 * 3_600_000, Date.parse("2026-01-01T12:00:00Z")]) {
        const args = { ...options, groups, now: at }
        const before = structuredClone(entries)
        const result = buildBriefing(entries, args)
        assert.deepEqual(buildBriefing(entries, args), result)
        assert.deepEqual(entries, before)
        assert.ok(result.entries.length <= 5)
        const sources = result.entries.map((entry) => sourceId(entry)).filter((id) => id != null)
        const stories = result.entries.map(({ id }) => storyOf.get(id)).filter((id) => id != null)
        assert.equal(new Set(stories).size, stories.length)
        if (new Set(sources).size < sources.length) {
          // A source repeats only once no entry from a new source (and new story) is left.
          const usedSources = new Set(sources.map(String))
          const usedStories = new Set(stories)
          const missed = entries.filter((entry) => {
            const age = at - Date.parse(entry.published_at)
            return (
              age >= 0 &&
              age <= WINDOW_MS &&
              sourceId(entry) != null &&
              !usedSources.has(String(sourceId(entry))) &&
              !usedStories.has(storyOf.get(entry.id) ?? `entry-${entry.id}`)
            )
          })
          assert.deepEqual(missed, [])
          // Every distinct source comes first; repeats only fill the rest.
          const firstRepeat = sources.findIndex((id, index) => sources.indexOf(id) !== index)
          assert.equal(
            new Set(sources.slice(firstRepeat)).isSubsetOf(new Set(sources.slice(0, firstRepeat))),
            true,
          )
        }
        for (const entry of result.entries) {
          const age = at - Date.parse(entry.published_at)
          assert.ok(age >= -15 * 60_000 && age <= WINDOW_MS)
        }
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
  assert.deepEqual(enabled, buildBriefing(generated[0], options))
  assert.ok(enabled.entries.length > 0)
})
