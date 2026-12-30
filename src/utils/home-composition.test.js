import assert from "node:assert/strict"
import test from "node:test"

/* eslint-disable import/extensions */
import {
  composeHomeSections,
  createEssentialsSnapshot,
  liveSnapshotKey,
  snapshotEntriesFor,
  withHiddenOthers,
  withRecentReadEntries,
} from "./home-composition.js"
import { createStoryIndex, projectStoryGroups } from "./home-editorial-intelligence.js"
import { buildEssentialItems } from "./home-essentials.js"
/* eslint-enable import/extensions */

const NOW = Date.parse("2026-03-02T12:00:00Z")
const entry = (id, extra = {}) => ({
  id,
  feed_id: id,
  feed: { id, category: { id: 1, title: "News" } },
  status: "unread",
  title: `Report ${id}`,
  url: `https://example.com/${id}`,
  published_at: new Date(NOW - id * 60_000).toISOString(),
  ...extra,
})
const projection = (highlightIds, latestIds, categoryLanes = []) => ({
  highlightIds,
  latestIds,
  categoryLanes,
})
const group = (...entries) => ({ entries, reason: "headline" })

test("the Essentials snapshot keeps the loaded entries, the time and the read state of its commit", () => {
  const entries = [entry(1), entry(2, { status: "read" }), entry(3)]
  const snapshot = createEssentialsSnapshot({ entries, now: NOW, limit: 2 })
  assert.deepEqual(
    snapshot.entries.map(({ id }) => id),
    [1, 2],
  )
  assert.equal(snapshot.now, NOW)
  assert.deepEqual([...snapshot.readEntryIds], [2])
  // Reading entry 1 later (a new object in the store) changes nothing in the snapshot.
  entries[0] = { ...entries[0], status: "read" }
  assert.deepEqual([...snapshot.readEntryIds], [2])
  assert.equal(snapshot.entries[0].status, "unread")
})

test("entries read in the window join the snapshot as read candidates, each once", () => {
  const entries = [entry(1), entry(2, { status: "read" })]
  const readEntries = [
    entry(7, { status: "read" }),
    entry(2, { status: "read" }),
    entry(7, { status: "read" }),
    entry(8, { status: "unread" }),
    entry(9, { status: "read" }),
  ]
  const snapshot = createEssentialsSnapshot({ entries, now: NOW, readEntries })
  assert.deepEqual(
    snapshot.entries.map(({ id }) => id),
    [1, 2, 7, 9],
  )
  assert.deepEqual(
    snapshot.readEntries.map(({ id }) => id),
    [7, 9],
  )
  assert.deepEqual([...snapshot.readEntryIds], [2, 7, 9])
  // Without read entries (the request failed or timed out) the snapshot is the loaded entries.
  const unreadOnly = createEssentialsSnapshot({ entries, now: NOW })
  assert.deepEqual(
    unreadOnly.entries.map(({ id }) => id),
    [1, 2],
  )
  assert.deepEqual(unreadOnly.readEntries, [])
})

test("Essentials sees the snapshot's read entries that are not loaded", () => {
  const entries = [entry(1), entry(2)]
  assert.equal(withRecentReadEntries(entries, []), entries)
  const readEntries = [entry(2, { status: "read" }), entry(7, { status: "read" })]
  assert.deepEqual(
    withRecentReadEntries(entries, readEntries).map(({ id }) => id),
    [1, 2, 7],
  )
  assert.equal(withRecentReadEntries(entries, [entry(2, { status: "read" })]), entries)
})

test("the live key drops snapshot entries no longer visible and ignores status changes", () => {
  const snapshot = createEssentialsSnapshot({ entries: [entry(1), entry(2), entry(3)], now: NOW })
  const key = liveSnapshotKey(snapshot, [entry(1), entry(2), entry(3), entry(9)])
  assert.equal(liveSnapshotKey(snapshot, [entry(3, { status: "read" }), entry(2), entry(1)]), key)
  const muted = liveSnapshotKey(snapshot, [entry(1), entry(3)])
  assert.notEqual(muted, key)
  assert.deepEqual(
    snapshotEntriesFor(snapshot, muted).map(({ id }) => id),
    [1, 3],
  )
  assert.deepEqual(
    snapshotEntriesFor(snapshot, key).map(({ id }) => id),
    [1, 2, 3],
  )
})

test("without Essentials, story groups or duplicates the composition is the session projection", () => {
  const entries = [1, 2, 3, 4, 5, 6].map((id) => entry(id))
  const lanes = [{ categoryId: 1, categoryTitle: "News", entryIds: [4, 5] }]
  const input = projection([1, 2, 3], [6], lanes)
  const before = structuredClone(input)
  const result = composeHomeSections({
    projection: input,
    entries,
    groups: [],
    duplicateOption: "none",
    essentialsIds: [],
  })
  assert.deepEqual(result.highlightIds, [1, 2, 3])
  assert.deepEqual(result.categoryLanes, lanes)
  assert.deepEqual(result.latestIds, [6])
  assert.deepEqual(result.readerRecentIds, [4, 5, 6])
  assert.equal(result.othersById.size, 0)
  assert.deepEqual(input, before)
})

test("a story shown in Essentials appears nowhere else, with its other sources and copies", () => {
  const copy = entry(7, { url: "https://example.com/1" })
  const entries = [...[1, 2, 3, 4, 5, 6].map((id) => entry(id)), copy]
  const result = composeHomeSections({
    projection: projection(
      [1, 2, 3],
      [6, 7],
      [{ categoryId: 1, categoryTitle: "News", entryIds: [4, 5] }],
    ),
    entries,
    groups: [group(entries[0], entries[4])],
    duplicateOption: "url",
    essentialsIds: [1],
  })
  const shown = [...result.highlightIds, ...result.readerRecentIds]
  for (const id of [1, 5, 7]) {
    assert.ok(!shown.includes(id), `entry ${id} repeats Essentials`)
  }
  assert.equal(new Set(shown).size, shown.length)
})

test("Highlights left short by Essentials are refilled from Recent, which then drops them", () => {
  const entries = [1, 2, 3, 4, 5, 6].map((id) => entry(id))
  const result = composeHomeSections({
    projection: projection([1, 2, 3], [4, 5, 6]),
    entries,
    groups: [],
    duplicateOption: "url",
    essentialsIds: [1, 2],
  })
  assert.deepEqual(result.highlightIds, [3, 4, 5])
  assert.deepEqual(result.latestIds, [6])
  assert.deepEqual(result.readerRecentIds, [6])
})

test("a story that took a free place in Highlights keeps it once read", () => {
  const input = {
    projection: projection([1, 2, 3], [4, 5, 6]),
    groups: [],
    duplicateOption: "url",
    essentialsIds: [1, 2],
    editionEntryIds: [1, 2, 3, 4, 5, 6],
  }
  const entries = [1, 2, 3, 4, 5, 6].map((id) => entry(id))
  const before = composeHomeSections({ ...input, entries })
  assert.deepEqual(before.highlightIds, [3, 4, 5])

  for (const read of [[4], [3, 4, 5], [1, 2, 3, 4, 5, 6]]) {
    const after = composeHomeSections({
      ...input,
      entries: entries.map((item) => (read.includes(item.id) ? { ...item, status: "read" } : item)),
    })
    assert.deepEqual(after.highlightIds, before.highlightIds)
    assert.deepEqual(after.readerRecentIds, before.readerRecentIds)
  }
})

test("a story that came after the order was made refills no Highlight", () => {
  const entries = [1, 2, 3, 4, 5, 6].map((id) => entry(id))
  const input = { entries, groups: [], duplicateOption: "url", essentialsIds: [1, 2] }
  const result = composeHomeSections({
    ...input,
    projection: projection([1, 2, 3], [6, 5, 4]),
    editionEntryIds: [1, 2, 3, 5],
  })
  assert.deepEqual(result.highlightIds, [3, 5])
  assert.deepEqual(result.latestIds, [6, 4])
})

test("refilled Highlights prefer a new source, then the newest", () => {
  const sameSource = (id) => entry(id, { feed_id: 3, feed: { id: 3, category: { id: 1 } } })
  const entries = [entry(1), entry(2), entry(3), sameSource(4), entry(5)]
  entries[2] = sameSource(3)
  const result = composeHomeSections({
    projection: projection([1, 2, 3], [4, 5]),
    entries,
    groups: [],
    duplicateOption: "none",
    essentialsIds: [1],
  })
  assert.deepEqual(result.highlightIds, [2, 3, 5])
  assert.deepEqual(result.latestIds, [4])
})

test("copies of one link collapse into the first one shown, which lists the others", () => {
  const wire = "https://example.com/wire"
  const entries = [entry(1, { url: wire }), entry(2), entry(3, { url: wire }), entry(4)]
  const result = composeHomeSections({
    projection: projection([1, 2], [3, 4]),
    entries,
    groups: [],
    duplicateOption: "url",
    essentialsIds: [],
  })
  assert.deepEqual(result.highlightIds, [1, 2])
  assert.deepEqual(result.latestIds, [4])
  assert.deepEqual(
    result.othersById.get(1).map(({ id }) => id),
    [3],
  )
  // Under "none" the copies stay apart, as in the lists.
  const apart = composeHomeSections({
    projection: projection([1, 2], [3, 4]),
    entries,
    groups: [],
    duplicateOption: "none",
    essentialsIds: [],
  })
  assert.deepEqual(apart.latestIds, [3, 4])
})

test("one story from several sources is one item in Highlights, lanes and Recent", () => {
  const entries = [1, 2, 3, 4, 5].map((id) => entry(id))
  const result = composeHomeSections({
    projection: projection(
      [1, 2],
      [5],
      [{ categoryId: 1, categoryTitle: "News", entryIds: [4, 3] }],
    ),
    entries,
    groups: [group(entries[1], entries[3]), group(entries[2], entries[4])],
    duplicateOption: "url",
    essentialsIds: [],
  })
  assert.deepEqual(result.highlightIds, [1, 2])
  // 4 joins 2 (a Highlight); 3 leads its lane and absorbs 5 from Recent.
  assert.deepEqual(result.categoryLanes, [{ categoryId: 1, categoryTitle: "News", entryIds: [3] }])
  assert.deepEqual(result.latestIds, [])
  assert.deepEqual(
    result.othersById.get(2).map(({ id }) => id),
    [4],
  )
  assert.deepEqual(
    result.othersById.get(3).map(({ id }) => id),
    [5],
  )
})

test("a Highlight id with no loaded entry stays a vacant slot and is never refilled", () => {
  const entries = [2, 3, 4].map((id) => entry(id))
  const result = composeHomeSections({
    projection: projection([1, 2, 3], [4]),
    entries,
    groups: [],
    duplicateOption: "url",
    essentialsIds: [],
  })
  assert.deepEqual(result.highlightIds, [1, 2, 3])
  assert.deepEqual(result.latestIds, [4])
})

test("only unread entries refill Highlights", () => {
  const entries = [entry(1), entry(2), entry(3, { status: "read" }), entry(4)]
  const result = composeHomeSections({
    projection: projection([1, 2], [3, 4]),
    entries,
    groups: [],
    duplicateOption: "url",
    essentialsIds: [1],
  })
  assert.deepEqual(result.highlightIds, [2, 4])
  assert.deepEqual(result.latestIds, [3])
})

const createRandom = (seed) => {
  let state = seed
  return () => {
    state = (state * 1_103_515_245 + 12_345) % 2_147_483_648
    return state / 2_147_483_648
  }
}

test("on generated accounts nothing is shown twice and nothing is silently lost", () => {
  for (let seed = 1; seed <= 200; seed += 1) {
    const random = createRandom(seed)
    const count = 6 + Math.floor(random() * 30)
    const entries = Array.from({ length: count }, (_, index) =>
      entry(index + 1, {
        feed_id: 1 + Math.floor(random() * 5),
        url: `https://example.com/${Math.floor(random() * count)}`,
        status: random() < 0.2 ? "read" : "unread",
      }),
    )
    const ids = entries.map(({ id }) => id)
    const groups = []
    for (let index = 0; index + 1 < count; index += 4) {
      if (random() < 0.5) {
        groups.push(group(entries[index], entries[index + 1]))
      }
    }
    const input = projection(ids.slice(0, 3), ids.slice(5), [
      { categoryId: 1, categoryTitle: "News", entryIds: ids.slice(3, 5) },
    ])
    const essentialsIds = ids.filter(() => random() < 0.15).slice(0, 5)
    const result = composeHomeSections({
      projection: input,
      entries,
      groups,
      duplicateOption: "url",
      essentialsIds,
    })
    const shown = [...result.highlightIds, ...result.readerRecentIds]
    assert.equal(new Set(shown).size, shown.length, `seed ${seed}`)
    assert.ok(result.highlightIds.length <= 3, `seed ${seed}`)
    for (const id of shown) {
      assert.ok(!essentialsIds.includes(id), `seed ${seed}: Essential ${id} repeated`)
    }
    // Shown copies never share a link or a story.
    const byId = new Map(entries.map((item) => [item.id, item]))
    const urls = shown.map((id) => byId.get(id).url)
    assert.equal(new Set(urls).size, urls.length, `seed ${seed}: one link twice`)
    // Every section entry is shown (as an Essential too) or listed under a shown entry that shares
    // its link or story: nothing hidden is unreachable from Home.
    const visible = new Set([...essentialsIds, ...shown])
    const listedUnder = new Map()
    for (const [owner, others] of result.othersById) {
      assert.ok(visible.has(owner), `seed ${seed}: listed under hidden ${owner}`)
      for (const { id } of others) {
        assert.ok(!listedUnder.has(id), `seed ${seed}: ${id} listed twice`)
        listedUnder.set(id, owner)
      }
    }
    for (const id of ids) {
      assert.ok(visible.has(id) || listedUnder.has(id), `seed ${seed}: entry ${id} lost`)
    }
  }
})

test("copies hidden under an Essential are listed under it, with or without story grouping", () => {
  const wire = "https://example.com/wire"
  // Grouping off: no story groups, yet the duplicate setting hides the copies of the Essential.
  const entries = [
    entry(1, { url: wire }),
    entry(2),
    entry(3, { url: wire, feed_id: 1, feed: { id: 1, category: { id: 1 } } }),
    entry(4, { url: wire }),
  ]
  const result = composeHomeSections({
    projection: projection([2], [3, 4]),
    entries,
    groups: [],
    duplicateOption: "url",
    essentialsIds: [1],
  })
  assert.deepEqual(result.latestIds, [])
  assert.deepEqual(
    result.othersById.get(1).map(({ id }) => id),
    [3, 4],
  )
  const items = withHiddenOthers(buildEssentialItems([entries[0]], []), result.othersById)
  assert.deepEqual(
    items[0].others.map(({ id }) => id),
    [3, 4],
  )
  assert.equal(items[0].reason, "duplicate")
  // Already listed members are not added twice, and items without hidden copies stay as they are.
  const grouped = buildEssentialItems([entries[0]], [{ entries, reason: "duplicate" }])
  assert.equal(withHiddenOthers(grouped, result.othersById), grouped)
})

const headline = (id, feedId, title, minutesAgo, extra = {}) =>
  entry(id, {
    feed_id: feedId,
    feed: { id: feedId, category: { id: 1, title: "News" } },
    title,
    published_at: new Date(NOW - minutesAgo * 60_000).toISOString(),
    ...extra,
  })

test("a story arriving after the Essentials snapshot or on load-more is never shown twice", () => {
  const essential = headline(1, 10, "Kessel council approves new harbor budget", 30)
  const snapshotEntries = [
    essential,
    headline(2, 11, "Storm warning issued for Northport coast", 40),
    headline(3, 12, "Orbit unveils its first foldable phone", 50),
  ]
  const snapshot = createEssentialsSnapshot({ entries: snapshotEntries, now: NOW })
  const index = createStoryIndex(snapshot.entries, { duplicateOption: "url" })
  // After the snapshot: another source runs the Essential's story, then load-more brings two
  // copies of a Recent story and the same headline again from the Essential's own source.
  const later = [
    headline(4, 13, "Harbor budget approved by Kessel council", 10),
    headline(5, 14, "Northport coast under storm warning", 20),
    headline(6, 10, "Kessel council approves new harbor budget", 5),
    headline(7, 15, "Orbit's first foldable phone is here", 60, { url: "https://example.com/3" }),
  ]
  const entries = [...snapshotEntries, ...later]
  const groups = projectStoryGroups(index, entries)
  const result = composeHomeSections({
    projection: projection([2], [4, 5, 3, 6, 7]),
    entries,
    groups,
    duplicateOption: "url",
    essentialsIds: [1],
  })
  assert.deepEqual(result.highlightIds, [2])
  assert.deepEqual(result.latestIds, [3])
  assert.deepEqual(
    result.othersById.get(2).map(({ id }) => id),
    [5],
  )
  assert.deepEqual(
    result.othersById.get(3).map(({ id }) => id),
    [7],
  )
  const items = withHiddenOthers(buildEssentialItems([essential], groups), result.othersById)
  assert.deepEqual(items[0].others.map(({ id }) => id).toSorted(), [4, 6])
  // Essentials' own story groups stay those of the snapshot.
  assert.deepEqual(projectStoryGroups(index, snapshot.entries), [])
})

test("the panorama band claims its stories after Essentials: members leave the sections below and stay reachable", () => {
  const copy = entry(7, { url: "https://example.com/2" }) // a copy of the story's representative
  const entries = [...[1, 2, 3, 4, 5, 6].map((id) => entry(id)), copy]
  const result = composeHomeSections({
    projection: projection(
      [2, 3],
      [4, 5, 7],
      [{ categoryId: 1, categoryTitle: "News", entryIds: [2, 6] }],
    ),
    entries,
    groups: [],
    duplicateOption: "url",
    essentialsIds: [1],
    panoramaStories: [{ id: 2, entryIds: [2, 5, 6, 999] }], // 999 is not loaded
  })
  const shown = new Set([...result.highlightIds, ...result.readerRecentIds])
  for (const id of [2, 5, 6, 7]) {
    assert.ok(!shown.has(id), `panorama member ${id} repeats below the band`)
  }
  assert.ok(shown.has(3) && shown.has(4))
  // The story's loaded members and the hidden copy are listed under the story's id, so the band row
  // can add them to its articles and nothing becomes unreachable.
  assert.deepEqual((result.othersById.get(2) ?? []).map(({ id }) => id).toSorted(), [5, 6, 7])
  // Highlights left short by the band are refilled by the existing rule.
  assert.equal(result.highlightIds.length, 2)
})

test("without panorama stories the output is unchanged", () => {
  const entries = [1, 2, 3, 4, 5, 6].map((id) => entry(id))
  const args = {
    projection: projection([1, 2, 3], [4, 5, 6]),
    entries,
    groups: [],
    duplicateOption: "url",
    essentialsIds: [1],
  }
  assert.deepEqual(composeHomeSections({ ...args, panoramaStories: [] }), composeHomeSections(args))
})

test("a story the Essentials already shows is not claimed by the band", () => {
  const entries = [1, 2, 3, 4].map((id) => entry(id))
  const result = composeHomeSections({
    projection: projection([1, 2], [3, 4]),
    entries,
    groups: [],
    duplicateOption: "url",
    essentialsIds: [1],
    panoramaStories: [{ id: 2, entryIds: [2] }],
  })
  // 1 stays with Essentials; 2 is claimed by the band and leaves Highlights; 3, 4 refill.
  assert.deepEqual(result.highlightIds, [3, 4])
  assert.deepEqual(result.latestIds, [])
  assert.equal(result.othersById.size, 0) // the representative is the row's own entry
})

test("a labelled story is no Highlight: it goes to its hour in Latest, and the next news takes the place", () => {
  const offer = entry(1, { title: "Offer" })
  const entries = [offer, ...[2, 3, 4, 5, 6].map((id) => entry(id))]
  const composed = composeHomeSections({
    projection: projection([1, 2, 3], [4, 5, 6]),
    entries,
    groups: entries.map((item) => group(item)),
    duplicateOption: "none",
    essentialsIds: [],
    standsOut: (item) => item !== offer,
  })
  assert.deepEqual(composed.highlightIds, [2, 3, 4])
  assert.deepEqual(composed.latestIds, [1, 5, 6])
  assert.deepEqual(composed.readerRecentIds, [1, 5, 6])
})

test("the refill passes over what is not news, and never leaves it out of Latest", () => {
  const offer = entry(4)
  const entries = [entry(1), entry(2), entry(3), offer, entry(5)]
  const composed = composeHomeSections({
    projection: projection([1, 2, 3], [4, 5]),
    entries,
    groups: entries.map((item) => group(item)),
    duplicateOption: "none",
    essentialsIds: [1],
    standsOut: (item) => item !== offer,
  })
  assert.deepEqual(composed.highlightIds, [2, 3, 5])
  assert.deepEqual(composed.latestIds, [4])
})

test("a Highlight gathered at the end gives its place away; a muted one still leaves it vacant", () => {
  const entries = [2, 3, 4, 5].map((id) => entry(id))
  const compose = (gatheredIds) =>
    composeHomeSections({
      projection: projection([1, 2, 3], [4, 5]),
      entries,
      groups: entries.map((item) => group(item)),
      duplicateOption: "none",
      essentialsIds: [],
      gatheredIds,
    })
  assert.deepEqual(compose(new Set(["1"])).highlightIds, [2, 3, 4])
  assert.deepEqual(compose(new Set()).highlightIds, [1, 2, 3])
})
