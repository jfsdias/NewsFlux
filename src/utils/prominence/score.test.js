/* eslint-disable import/extensions -- Node ESM tests require file extensions. */
import assert from "node:assert/strict"
import test from "node:test"

import { scoreProminence } from "./score.js"
const score = (entry, ctx) => scoreProminence(entry, { now: 0, ...ctx })
test("bounds, sparse data, freshness and overrides", () => {
  for (const entry of [{}, { published_at: "bad" }, { published_at: "2030-01-01" }]) {
    const result = score(entry)
    assert.ok(Object.values(result.components).every((x) => x >= 0 && x <= 1))
    assert.ok(Number.isFinite(result.score))
  }
  assert.equal(score({ published_at: "2030-01-01" }).components.freshness, 1)
  assert.equal(
    score({ content: "a b" }, { stats: { words: Array.from({ length: 10 }, () => 1) } }).components
      .substance,
    1,
  )
  assert.equal(score({}, { crossFeed: { otherSources: 4 } }).score - score({}).score, 1)
  const clickbait = { isClickbait: true, score: 0.95 }
  assert.ok(score({}, { clickbait }).disqualified)
  assert.ok(score({}, { ownerMark: "clickbait" }).disqualified)
  assert.equal(score({}, { clickbait, ownerMark: "not-clickbait" }).disqualified, false)
})
