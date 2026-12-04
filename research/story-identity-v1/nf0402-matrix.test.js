import assert from "node:assert/strict"
import test from "node:test"

import { characterizePermutations, evaluate, fixtures, summarize } from "./nf0402-matrix.mjs"

test("stratified synthetic audit is deterministic and leaves fixtures intact", () => {
  const before = structuredClone(fixtures)
  const rows = evaluate()
  assert.deepEqual(evaluate(), rows)
  assert.deepEqual(fixtures, before)
  assert.equal(new Set(rows.map(({ id }) => id)).size, rows.length)
  assert.ok(rows.every(({ premise, related }) => premise && typeof related === "boolean"))
  const summary = summarize(rows)
  assert.equal(summary.cases, fixtures.length)
  assert.equal(summary.eligibleSame, 7)
  assert.equal(summary.eligibleRelated, 4)
  assert.equal(summary.eligibleDifferent, 3)
  assert.equal(summary.exactTitle, 2)
  // Quality results are intentionally not asserted; they may improve without changing this test.
})

test("permutation probe covers each order without prescribing a partition", () => {
  const permutations = characterizePermutations()
  assert.equal(permutations.length, 6)
  assert.equal(new Set(permutations.map(({ order }) => order.join(","))).size, 6)
  assert.deepEqual(characterizePermutations(), permutations)
})
