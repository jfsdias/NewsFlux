/* eslint-disable import/extensions -- Direct Node ESM tests require relative paths with extensions. */
import assert from "node:assert/strict"
import test from "node:test"

import {
  loadSourceStats,
  medianGapHours,
  percentile70,
  plainWordCount,
  saveSourceStats,
  updateSourceStats,
  wordStats,
} from "./source-stats.js"
test("rolling window and robust statistics", () => {
  const s = updateSourceStats(
    undefined,
    Array.from({ length: 101 }, (_, id) => ({
      id,
      score: id,
      content: "a b",
      published_at: new Date(id * 3_600_000).toISOString(),
    })),
  )
  assert.equal(s.seen.length, 100)
  assert.deepEqual(updateSourceStats(s, [{ id: 100 }]), s)
  assert.deepEqual(wordStats({ words: [100, 100, 100, 400] }), { median: 100, mad: 0, samples: 4 })
  assert.equal(medianGapHours(s), 1)
  assert.equal(medianGapHours({ publishedAt: [1, 2] }), null)
  assert.equal(percentile70({ scores: [1, 2, 3, 4, 5, 6, 7, 8, 9] }), null)
  assert.equal(percentile70({ scores: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] }, 10), 7)
  assert.deepEqual(loadSourceStats({ getItem: () => "{" }), new Map())
})

test("strips markup and keeps only 300 sources", () => {
  assert.equal(plainWordCount("<p>one two</p><script>three</script>"), 2)
  const data = new Map()
  const storage = { getItem: (k) => data.get(k), setItem: (k, v) => data.set(k, v) }
  saveSourceStats(
    new Map(Array.from({ length: 301 }, (_, i) => [String(i), updateSourceStats(undefined, [])])),
    storage,
  )
  const restored = loadSourceStats(storage)
  assert.equal(restored.size, 300)
  assert.equal(restored.has("0"), false)
})

test("keeps the newest 100 when newest-first pages arrive oldest last", () => {
  const base = Date.parse("2026-12-20T00:00:00Z")
  // ids 119..0, newest first, in 6 pages of 20, as a newest-first list loads them.
  const entries = Array.from({ length: 120 }, (_, index) => ({
    id: 119 - index,
    content: "word",
    published_at: new Date(base + (119 - index) * 3_600_000).toISOString(),
  }))
  let stats
  for (let page = 0; page < 6; page++) {
    stats = updateSourceStats(stats, entries.slice(page * 20, page * 20 + 20).toReversed())
  }
  assert.equal(stats.seen.length, 100)
  assert.ok(stats.seen.includes("119"))
  assert.ok(!stats.seen.includes("19"))
  assert.equal(stats.seen.at(-1), "119")
})
