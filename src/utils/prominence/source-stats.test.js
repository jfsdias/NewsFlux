import test from "node:test"
import assert from "node:assert/strict"
import {
  updateSourceStats,
  wordStats,
  medianGapHours,
  percentile70,
  loadSourceStats,
} from "./source-stats.js"
test("rolling window and robust statistics", () => {
  const s = updateSourceStats(
    undefined,
    Array.from({ length: 101 }, (_, id) => ({
      id,
      score: id,
      content: "a b",
      published_at: new Date(id * 3600000).toISOString(),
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
