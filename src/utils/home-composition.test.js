import assert from "node:assert/strict"
import test from "node:test"

/* eslint-disable import/extensions */
import {
  composeHomeSections,
  createEssentialsSnapshot,
  liveSnapshotKey,
  snapshotEntriesFor,
} from "./home-composition.js"
/* eslint-enable import/extensions */

const NOW = Date.parse("2026-03-02T12:00:00Z")
const entry = (id, extra = {}) => ({
  id,
  feed_id: id,
  feed: { id, category: { id: 1, title: "News" } },
  status: "unread",
  title: `Story ${id}`,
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

const linked = (byId, groups, left, right) =>
  byId.get(left).url === byId.get(right).url ||
  groups.some(({ entries: members }) =>
    [left, right].every((member) => members.some((item) => item.id === member)),
  )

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
    // Every section entry is shown, listed under the entry that kept its story, or linked to an
    // Essential through shared links and stories.
    const listed = new Set([...result.othersById.values()].flat().map(({ id }) => id))
    const reachable = new Set(essentialsIds)
    for (let grew = true; grew;) {
      grew = false
      for (const id of ids) {
        if (!reachable.has(id) && [...reachable].some((other) => linked(byId, groups, id, other))) {
          reachable.add(id)
          grew = true
        }
      }
    }
    for (const id of ids) {
      const accounted = shown.includes(id) || listed.has(id)
      const essentialCopy = reachable.has(id)
      assert.ok(accounted || essentialCopy, `seed ${seed}: entry ${id} lost`)
    }
  }
})
