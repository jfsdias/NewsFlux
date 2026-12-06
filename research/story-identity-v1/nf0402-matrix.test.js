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
  assert.equal(summary.eligibleSame, 6)
  assert.equal(summary.eligibleRelated, 2)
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

const byId = (id) => fixtures.find((item) => item.id === id)

test("comparable labeled pairs stay within the current source and 24-hour scope", () => {
  const labels = new Set(["SAME_EVENT", "RELATED_TOPIC", "DIFFERENT_EVENT"])
  for (const fixture of fixtures.filter(
    ({ comparable, label }) => comparable && labels.has(label),
  )) {
    const [left, right] = fixture.entries
    assert.notEqual(left.feed_id, right.feed_id, fixture.id)
    const difference = Math.abs(Date.parse(left.published_at) - Date.parse(right.published_at))
    assert.ok(Number.isFinite(difference) && difference <= 86_400_000, fixture.id)
  }
  assert.equal(byId("r02").entries[1].published_at.slice(0, 4), "2027")
  assert.equal(byId("r03").entries[1].published_at.slice(0, 7), "2026-04")
  assert.equal(
    Date.parse(byId("s06").entries[1].published_at) -
      Date.parse(byId("s06").entries[0].published_at),
    86_400_000,
  )
  assert.equal(
    Date.parse(byId("s07").entries[1].published_at) -
      Date.parse(byId("s07").entries[0].published_at),
    86_400_001,
  )
  for (const id of ["s07", "r02", "r03"]) {
    const fixture = fixtures.find((item) => item.id === id)
    assert.equal(fixture.comparable, false, id)
    assert.ok(
      Math.abs(
        Date.parse(fixture.entries[0].published_at) - Date.parse(fixture.entries[1].published_at),
      ) > 86_400_000,
      id,
    )
  }
})
