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

test("fixture labels distinguish identical titles from proven copies", () => {
  const identical = fixtures.find(({ id }) => id === "exact-title")
  assert.equal(identical.label, "EXACT_TITLE")
  assert.match(identical.premise, /identity are unknown/)
  assert.ok(
    fixtures
      .filter(({ label }) => label === "SAME_EVENT")
      .every(({ premise }) => typeof premise === "string" && premise.length > 0),
  )
})
