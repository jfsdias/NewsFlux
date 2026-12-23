/* eslint-disable import/extensions -- Native Node ESM tests import these modules directly. */
import assert from "node:assert/strict"
import test from "node:test"

import {
  keepPanoramaCandidates,
  mergePanoramaRows,
  PANORAMA_CANDIDATES,
  PANORAMA_MAX_STORIES,
  PANORAMA_MIN_OUTLETS,
  PANORAMA_ROW_LIMIT,
  PANORAMA_SCOPE_CANDIDATES,
  PANORAMA_SCOPE_STORIES,
  PANORAMA_WINDOW_MS,
  panoramaRow,
  pickPanorama,
  pickRepresentative,
  selectPanoramaCandidates,
  withUnreadIds,
} from "./home-panorama.js"
import { HOME_STORY_WINDOW_MS } from "./home-story-window.js"

// Invented headlines and sources only: this repository is public.
const NOW = Date.parse("2026-03-02T12:00:00Z")
const at = (minutesAgo) => new Date(NOW - minutesAgo * 60_000).toISOString()
const row = (id, feedId, title, minutesAgo = 5, status = "unread") => ({
  id,
  feed_id: feedId,
  title,
  url: `https://x.invalid/${id}`,
  published_at: at(minutesAgo),
  status,
})
// Distinct outlets: every feed its own site. With sharedSite, feeds 1 and 2 share one site.
const feedsById = (count, { sharedSite = false } = {}) =>
  new Map(
    Array.from({ length: count }, (_, index) => {
      const id = index + 1
      const site = sharedSite && id <= 2 ? "https://shared.test" : `https://site${id}.test`
      return [String(id), { id, site_url: site }]
    }),
  )
// One event reported by `feeds` outlets, a minute apart; the first id is the newest.
const storyRows = (baseId, feeds, title, minutesAgo = 5) =>
  feeds.map((feed, index) => row(baseId + index, feed, title, minutesAgo + index))
const story = (n) => `Zorb${n} quix${n} meld${n} report`

test("the band constants", () => {
  assert.equal(PANORAMA_WINDOW_MS, HOME_STORY_WINDOW_MS)
  assert.equal(PANORAMA_MIN_OUTLETS, 3)
  assert.equal(PANORAMA_MAX_STORIES, 5)
  assert.equal(PANORAMA_CANDIDATES, 15)
  assert.equal(PANORAMA_ROW_LIMIT, 2500)
  assert.equal(PANORAMA_SCOPE_STORIES, 3)
  assert.equal(PANORAMA_SCOPE_CANDIDATES, 9)
})

test("panoramaRow keeps only the headline fields", () => {
  assert.deepEqual(
    panoramaRow({
      id: 7,
      feed_id: 3,
      title: "t",
      url: "https://x.invalid/7",
      published_at: at(1),
      status: "unread",
      content: "<p>never stored</p>",
      feed: { id: 3 },
    }),
    {
      id: 7,
      feed_id: 3,
      title: "t",
      url: "https://x.invalid/7",
      published_at: at(1),
      status: "unread",
    },
  )
  // The feed id falls back to the embedded feed, as everywhere on Home.
  assert.equal(panoramaRow({ id: 8, feed: { id: 4 } }).feed_id, 4)
})

test("mergePanoramaRows: one row per id, incoming wins, newest first, tie higher id", () => {
  const existing = [row(1, 1, story(1), 30), row(2, 1, story(2), 20), row(3, 1, story(3), 20)]
  const incoming = [
    row(2, 2, `${story(2)} updated`, 20), // same id: wins
    row(4, 1, story(4), 10),
  ]
  const merged = mergePanoramaRows(existing, incoming, { now: NOW })
  // 4 is newest; 2 and 3 share a minute, so the higher id comes first.
  assert.deepEqual(
    merged.map(({ id }) => id),
    [4, 3, 2, 1],
  )
  const updated = merged.find(({ id }) => id === 2)
  assert.equal(updated.title, `${story(2)} updated`)
  assert.equal(updated.feed_id, 2)
})

const edgeRow = (id, date) => ({
  id,
  feed_id: 1,
  title: story(9),
  url: "https://x.invalid",
  published_at: date,
  status: "unread",
})

test("mergePanoramaRows: window edges, invalid rows and the row limit", () => {
  const merged = mergePanoramaRows(
    [
      edgeRow(0, new Date(NOW - PANORAMA_WINDOW_MS).toISOString()), // exactly now - window: kept
      edgeRow(1, new Date(NOW - PANORAMA_WINDOW_MS - 1).toISOString()), // one ms older: dropped
      edgeRow(2, new Date(NOW + 15 * 60_000).toISOString()), // exactly now + 15 min: kept
      edgeRow(3, new Date(NOW + 15 * 60_000 + 1).toISOString()), // one ms ahead: dropped
      edgeRow(4, "not a date"), // invalid date: dropped
      { ...edgeRow(5, at(1)), title: 42 }, // not a string title: dropped
      { ...edgeRow(6, at(1)), id: null }, // no id: dropped
    ],
    [],
    { now: NOW },
  )
  assert.deepEqual(
    merged.map(({ id }) => id),
    [2, 0],
  )
  // The limit keeps the newest rows (spaced by seconds, so all are inside the window).
  const many = Array.from({ length: PANORAMA_ROW_LIMIT + 10 }, (_, index) => ({
    id: 10_000 + index,
    feed_id: 1,
    title: story(20 + index),
    url: "https://x.invalid",
    published_at: new Date(NOW - index * 1000).toISOString(),
    status: "unread",
  }))
  const limited = mergePanoramaRows([], many, { now: NOW })
  assert.equal(limited.length, PANORAMA_ROW_LIMIT)
  assert.equal(limited[0].id, 10_000) // newest
  assert.equal(limited.at(-1).id, 10_000 + PANORAMA_ROW_LIMIT - 1)
})

test("withUnreadIds sets the read state and returns the same array when nothing changes", () => {
  const rows = [row(1, 1, story(1), 5, "unread"), row(2, 1, story(2), 6, "read")]
  const same = withUnreadIds(rows, new Set([1]))
  assert.equal(same, rows) // identity: nothing changed
  const changed = withUnreadIds(rows, new Set([1, "2"]))
  assert.notEqual(changed, rows)
  assert.deepEqual(
    changed.map(({ id, status }) => [id, status]),
    [
      [1, "unread"],
      [2, "unread"],
    ],
  )
  assert.equal(changed[0], rows[0]) // a row that does not change keeps its object
  const read = withUnreadIds(changed, new Set())
  assert.deepEqual(
    read.map(({ status }) => status),
    ["read", "read"],
  )
})

test("selectPanoramaCandidates: three outlets make a story, fewer do not", () => {
  const rows = [...storyRows(100, [1, 2, 3], story(30)), ...storyRows(200, [4, 5], story(31))]
  const candidates = selectPanoramaCandidates(rows, { feedsById: feedsById(5), now: NOW })
  assert.equal(candidates.length, 1)
  assert.equal(candidates[0].outlets, 3)
  assert.equal(candidates[0].id, 100) // the newest member
  assert.deepEqual(
    candidates[0].entries.map(({ id }) => id),
    [100, 101, 102], // representative first, then newest first
  )
  assert.equal(candidates[0].reason, "headline")
})

test("selectPanoramaCandidates: rows of a feed that is not in feedsById are dropped", () => {
  const rows = [...storyRows(100, [1, 2, 3], story(30)), row(300, 99, story(30), 1)]
  const candidates = selectPanoramaCandidates(rows, { feedsById: feedsById(3), now: NOW })
  assert.equal(candidates.length, 1)
  assert.ok(candidates[0].entries.every(({ feed_id }) => feed_id !== 99))
})

test("selectPanoramaCandidates: two feeds of one site are one outlet", () => {
  // Feeds 1 and 2 share a site, so the group of feeds 1, 2, 3 has only two outlets.
  const rows = storyRows(100, [1, 2, 3], story(30))
  assert.equal(
    selectPanoramaCandidates(rows, { feedsById: feedsById(3, { sharedSite: true }), now: NOW })
      .length,
    0,
  )
  assert.equal(selectPanoramaCandidates(rows, { feedsById: feedsById(3), now: NOW }).length, 1)
})

test("selectPanoramaCandidates: thin headlines never become a story", () => {
  // A group of only thin headlines is dropped (thin headlines share no event words, so the
  // matcher never links them either).
  const rows = storyRows(100, [1, 2, 3], "Resumo do dia")
  assert.equal(selectPanoramaCandidates(rows, { feedsById: feedsById(3), now: NOW }).length, 0)
})

test("pickRepresentative: the newest member whose headline is not thin, tie higher id, null when all thin", () => {
  // The newest member has a thin headline, so the representative is the next one.
  const members = [
    row(103, 1, "Resumo do dia", 1),
    row(102, 2, story(31), 2),
    row(101, 3, story(32), 3),
  ]
  assert.equal(pickRepresentative(members).id, 102)
  // A tie on the instant goes to the higher id.
  assert.equal(pickRepresentative([row(104, 1, story(33), 2), row(105, 2, story(34), 2)]).id, 105)
  // Every headline thin: no representative, so no story.
  assert.equal(
    pickRepresentative([row(106, 1, "Resumo do dia", 1), row(107, 2, "Boletim", 2)]),
    null,
  )
  assert.equal(pickRepresentative([]), null)
})

test("selectPanoramaCandidates: representative tie goes to the higher id", () => {
  const rows = [row(100, 1, story(30), 3), row(101, 2, story(30), 2), row(102, 3, story(30), 2)]
  const [candidate] = selectPanoramaCandidates(rows, { feedsById: feedsById(3), now: NOW })
  assert.equal(candidate.id, 102)
  assert.deepEqual(
    candidate.entries.map(({ id }) => id),
    [102, 101, 100],
  )
})

test("selectPanoramaCandidates: order is outlets, then newest member, then id", () => {
  const rows = [
    ...storyRows(100, [1, 2, 3], story(30), 50), // 3 outlets, older
    ...storyRows(200, [4, 5, 6, 7], story(31), 40), // 4 outlets
    ...storyRows(300, [8, 9, 10], story(32), 30), // 3 outlets, newer
  ]
  const candidates = selectPanoramaCandidates(rows, { feedsById: feedsById(10), now: NOW })
  assert.deepEqual(
    candidates.map(({ id }) => id),
    [200, 300, 100], // 4 outlets first, then the newer of the 3-outlet stories
  )
})

test("selectPanoramaCandidates: one event in two groups keeps the first, never merges", () => {
  // Twelve outlets report one event: the matcher caps a group at ten, so the event forms two
  // groups whose members are headline-linked across.
  const rows = storyRows(
    100,
    Array.from({ length: 12 }, (_, index) => index + 1),
    story(33),
  )
  const candidates = selectPanoramaCandidates(rows, { feedsById: feedsById(12), now: NOW })
  assert.equal(candidates.length, 1)
  assert.equal(candidates[0].entries.length, 10)
  assert.equal(candidates[0].outlets, 10)
})

test("selectPanoramaCandidates: at most PANORAMA_CANDIDATES stories", () => {
  const rows = Array.from({ length: 16 }, (_, event) =>
    storyRows(1000 + event * 10, [event * 3 + 1, event * 3 + 2, event * 3 + 3], story(100 + event)),
  ).flat()
  const feeds = new Map()
  for (const entry of rows) {
    feeds.set(String(entry.feed_id), {
      id: entry.feed_id,
      site_url: `https://s${entry.feed_id}.test`,
    })
  }
  const candidates = selectPanoramaCandidates(rows, { feedsById: feeds, now: NOW })
  assert.equal(candidates.length, PANORAMA_CANDIDATES)
})

test("pickPanorama: a story the Essentials already shows is not repeated, by id or by headline", () => {
  const rows = [...storyRows(100, [1, 2, 3], story(30)), ...storyRows(200, [4, 5, 6], story(31))]
  const candidates = selectPanoramaCandidates(rows, { feedsById: feedsById(6), now: NOW })
  assert.equal(candidates.length, 2)
  // By id: an Essential holds entry 100 itself.
  const byId = pickPanorama(candidates, { shownEntries: [{ id: 100, title: story(30) }] })
  assert.deepEqual(
    byId.map(({ id }) => id),
    [200],
  )
  // By headline only: the Essential is another article with the same headline.
  const byHeadline = pickPanorama(candidates, { shownEntries: [{ id: 999, title: story(30) }] })
  assert.deepEqual(
    byHeadline.map(({ id }) => id),
    [200],
  )
  // Nothing shown: both stay.
  assert.equal(pickPanorama(candidates, { shownEntries: [] }).length, 2)
})

test("pickPanorama: a split member leaves its story, the representative never does, the place stays", () => {
  const rows = [...storyRows(100, [1, 2, 3], story(30)), ...storyRows(200, [4, 5, 6], story(31))]
  const candidates = selectPanoramaCandidates(rows, { feedsById: feedsById(6), now: NOW })
  // Both stories have three outlets and the same newest minute; the higher id leads.
  assert.deepEqual(
    candidates.map(({ id }) => id),
    [200, 100],
  )
  const picked = pickPanorama(candidates, {
    shownEntries: [],
    excludedEntryIds: new Set(["102", 100]), // 102 is a member, 100 the representative
  })
  assert.equal(picked.length, 2)
  assert.deepEqual(
    picked[0].entries.map(({ id }) => id),
    [200, 201, 202],
  )
  assert.deepEqual(
    picked[1].entries.map(({ id }) => id),
    [100, 101], // 102 left the story; the representative 100 never does
  )
  // The limit applies to the picked stories.
  const limited = pickPanorama(candidates, { shownEntries: [], limit: 1 })
  assert.equal(limited.length, 1)
  assert.equal(limited[0].id, 200)
})

test("pickPanorama: without scopes, the first five candidates in their order", () => {
  const rows = Array.from({ length: 7 }, (_, n) =>
    storyRows(1000 + n * 10, [1, 2, 3], story(n), 5 + n * 10),
  ).flat()
  const candidates = selectPanoramaCandidates(rows, { feedsById: feedsById(3), now: NOW })
  assert.equal(candidates.length, 7)
  assert.deepEqual(
    pickPanorama(candidates).map(({ id }) => id),
    [1000, 1010, 1020, 1030, 1040],
  )
})

// Feeds 1-3 local, 4-6 national, 7-9 world, 10-12 in an unmarked folder.
const SCOPE_BY_FEED = new Map(
  ["local", "national", "world"].flatMap((scope, group) =>
    [1, 2, 3].map((n) => [String(group * 3 + n), scope]),
  ),
)
const scopedCandidates = (rows) =>
  selectPanoramaCandidates(rows, {
    feedsById: feedsById(12),
    now: NOW,
    scopeByFeed: SCOPE_BY_FEED,
  })
const scopesOf = (stories) => stories.map(({ id, scope }) => [id, scope])

test("marked folders: each candidate has the scope of most of its outlets", () => {
  const rows = [
    ...storyRows(100, [7, 8, 9, 1], story(1)),
    ...storyRows(200, [1, 2, 7], story(2)),
    ...storyRows(300, [4, 5, 10], story(3), 20),
    ...storyRows(400, [10, 11, 12], story(4), 40),
  ]
  // The story of unmarked folders only is left out; the others keep their order.
  assert.deepEqual(scopesOf(scopedCandidates(rows)), [
    [100, "world"],
    [200, "local"],
    [300, "national"],
  ])
  // Nothing marked: no scope at all, and the fourth story is there.
  const plain = selectPanoramaCandidates(rows, { feedsById: feedsById(12), now: NOW })
  assert.equal(plain.length, 4)
  assert.ok(plain.every((candidate) => !("scope" in candidate)))
})

test("marked folders: a crowded scope does not take the places of the others", () => {
  const rows = [
    ...Array.from({ length: 12 }, (_, n) => storyRows(1000 + n * 10, [7, 8, 9, 4], story(n))),
    storyRows(5000, [1, 2, 3], story(50), 300),
  ].flat()
  const candidates = scopedCandidates(rows)
  assert.equal(
    candidates.filter(({ scope }) => scope === "world").length,
    PANORAMA_SCOPE_CANDIDATES,
  )
  assert.equal(candidates.at(-1).scope, "local")
  const picked = pickPanorama(candidates)
  // The nearer scope first, up to three stories in each.
  assert.deepEqual(
    picked.map(({ scope }) => scope),
    ["local", "world", "world", "world"],
  )
  assert.equal(picked[0].id, 5000)
})

test("marked folders: one event in two groups of outlets shows in one scope only", () => {
  const title = "Harbor authority closes the main port after the storm surge"
  const early = storyRows(100, [7, 8, 9, 6], title, 5)
  // The same headline a day apart is another group for the grouping, still the same event here.
  const candidates = [
    { id: 100, entries: early, outlets: 4, reason: "headline", scope: "world" },
    {
      id: 200,
      entries: storyRows(200, [1, 2, 3], title, 900),
      outlets: 3,
      reason: "headline",
      scope: "local",
    },
  ]
  const kept = keepPanoramaCandidates(candidates, {
    feedsById: feedsById(12),
    scopeByFeed: SCOPE_BY_FEED,
  })
  assert.deepEqual(scopesOf(kept), [[100, "world"]])
})
