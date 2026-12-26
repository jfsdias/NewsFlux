import assert from "node:assert/strict"
import test from "node:test"

import {
  ACCENTS,
  LANGUAGES,
  MATRIX_ROWS,
  SIZES,
  SURFACES,
  THEMES,
  verifyPairwiseCoverage,
} from "./matrix.js"

test("visual matrix table has at most 16 combinations and covers every pair across dimensions", () => {
  assert.equal(SIZES.length, 4)
  assert.equal(THEMES.length, 3)
  assert.equal(ACCENTS.length, 4)
  assert.equal(LANGUAGES.length, 2)
  assert.equal(SURFACES.length, 8)
  assert.ok(MATRIX_ROWS.length <= 16, `expected <= 16 rows, got ${MATRIX_ROWS.length}`)

  const coverage = verifyPairwiseCoverage(MATRIX_ROWS)
  assert.deepEqual(coverage, { ok: true, missing: [] })

  const slugs = new Set(MATRIX_ROWS.map((row) => row.slug))
  assert.equal(slugs.size, MATRIX_ROWS.length, "row slugs must be unique")
})
