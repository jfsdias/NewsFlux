import assert from "node:assert/strict"
import test from "node:test"

/* eslint-disable import/extensions */
import { composeHomeSections } from "./home-composition.js"
import {
  createStoryIndex,
  groupHomeStories,
  projectStoryGroups,
} from "./home-editorial-intelligence.js"
/* eslint-enable import/extensions */

// Home story grouping and composition at account sizes Home can load (post-release audit B7).
// Before the inverted index, grouping compared every pair: about 0.9 s for 1,000 entries and 3 s
// for 2,000 on a desktop, on the main thread, and again on every mute. Deterministic synthetic
// headlines: stories of one to four rewrites from different sources over two days.
const NOW = Date.parse("2026-03-02T12:00:00Z")
const SYLLABLES = "ka lo mi ra te su no vi da pe ro ma li sa to ne ku ba re di".split(" ")

const makeEntries = (count) => {
  let seed = 20_261_207
  const random = () => {
    seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648
    return seed / 2_147_483_648
  }
  const pick = (list) => list[Math.floor(random() * list.length)]
  const vocabulary = Array.from(
    { length: 600 },
    () => `${pick(SYLLABLES)}${pick(SYLLABLES)}${pick(SYLLABLES)}`,
  )
  const entries = []
  for (let story = 0; entries.length < count; story += 1) {
    const words = Array.from({ length: 6 }, () => pick(vocabulary))
    const time = NOW - random() * 48 * 3_600_000
    const size = 1 + Math.floor(random() * 4)
    for (let copy = 0; copy < size && entries.length < count; copy += 1) {
      const feedId = 1 + Math.floor(random() * 60)
      entries.push({
        id: entries.length + 1,
        feed_id: feedId,
        feed: { id: feedId, category: { id: 1 + (feedId % 8) } },
        status: "unread",
        title: words.filter((_, index) => index !== copy % 6).join(" "),
        url: `https://example.com/${story}/${copy % 2}`,
        published_at: new Date(time - copy * 600_000).toISOString(),
      })
    }
  }
  return entries
}

const timed = (run) => {
  const start = performance.now()
  const result = run()
  return { result, ms: performance.now() - start }
}

test("2,000 entries group in a small fraction of the old all-pairs time", () => {
  const entries = makeEntries(2000)
  const { result: groups, ms } = timed(() => groupHomeStories(entries, { duplicateOption: "url" }))
  const grouped = groups.reduce((sum, group) => sum + group.entries.length, 0)
  console.log(`grouping 2000 entries: ${ms.toFixed(1)} ms, ${groups.length} groups`)
  assert.ok(groups.length > 400 && grouped > 1000, `${groups.length} groups, ${grouped} entries`)
  assert.ok(ms < 500, `grouping took ${ms} ms`)
})

test("load-more and read states reuse the snapshot's stories instead of regrouping", () => {
  const entries = makeEntries(2000)
  const index = createStoryIndex(entries.slice(0, 250), { duplicateOption: "url" })
  const { result: first, ms } = timed(() => projectStoryGroups(index, entries))
  const read = entries.map((entry) => ({ ...entry, status: "read" }))
  const { result: again, ms: cached } = timed(() => projectStoryGroups(index, read))
  console.log(`load-more of 1750 entries: ${ms.toFixed(1)} ms; read-state change: ${cached} ms`)
  assert.equal(again, first)
  assert.ok(ms < 500, `extension took ${ms} ms`)
})

test("composing Home for 1,500 entries with Highlights to refill stays within a frame budget", () => {
  const entries = makeEntries(1500)
  const ids = entries.map(({ id }) => id)
  const groups = groupHomeStories(entries, { duplicateOption: "url" })
  const projection = {
    highlightIds: ids.slice(0, 6),
    categoryLanes: [{ categoryId: 1, categoryTitle: "News", entryIds: ids.slice(6, 30) }],
    latestIds: ids.slice(30),
  }
  const compose = () =>
    composeHomeSections({
      projection,
      entries,
      groups,
      duplicateOption: "url",
      essentialsIds: ids.slice(0, 5),
    })
  compose()
  const { result, ms } = timed(compose)
  console.log(`composition of 1500 entries: ${ms.toFixed(1)} ms`)
  assert.equal(result.highlightIds.length, 6)
  assert.ok(ms < 100, `composition took ${ms} ms`)
})
