import assert from "node:assert/strict"
import test from "node:test"

// Node requires explicit extensions for this offline test.
import { evaluate, fixtures } from "./nf0402-characterization.mjs"

test("synthetic story audit is repeatable and does not mutate fixtures", () => {
  const before = structuredClone(fixtures)
  const first = evaluate()
  assert.deepEqual(evaluate(), first)
  assert.deepEqual(fixtures, before)
  assert.equal(new Set(first.map(({ id }) => id)).size, fixtures.length)
  assert.ok(first.every(({ related }) => typeof related === "boolean"))
  // Do not freeze any disputed grouping or turn synthetic labels into a quality claim.
})
