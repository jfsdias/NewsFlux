import assert from "node:assert/strict"
import test from "node:test"

import { compareToBaseline, parseTscErrors, planBaselineUpdate } from "./types-baseline.js"

const everythingExists = () => true

test("parseTscErrors collects the sorted files with errors and ignores other lines", () => {
  const output = [
    "src/b.js(12,3): error TS2339: Property 'x' does not exist on type 'never'.",
    "src/a.jsx(1,1): error TS2307: Cannot find module './missing.css'.",
    "",
    "Found 2 errors in 2 files.",
    "src/b.js(40,7): error TS18047: 'y' is possibly 'null'.",
    "some crash banner without a diagnostic",
  ].join("\n")

  assert.deepEqual(parseTscErrors(output), ["src/a.jsx", "src/b.js"])
  assert.deepEqual(parseTscErrors(""), [])
  assert.throws(() => parseTscErrors(null), /must be a string/)
})

test("parseTscErrors refuses a run whose configuration failed", () => {
  assert.throws(
    () => parseTscErrors("error TS5102: Option 'baseUrl' has been removed.\n"),
    /could not check the files: error TS5102/,
  )
})

const notGone = (file) => file !== "src/gone.js"

test("compareToBaseline fails on a new file with errors and on a stale entry", () => {
  const result = compareToBaseline(["src/a.js", "src/new.js"], ["src/a.js", "src/gone.js"], notGone)

  assert.equal(result.ok, false)
  assert.deepEqual(result.added, ["src/new.js"])
  assert.deepEqual(result.stale, ["src/gone.js"], "a listed file that no longer exists is stale")
})

test("compareToBaseline treats a listed file that now checks cleanly as stale", () => {
  const result = compareToBaseline([], ["src/fixed.js"])

  assert.equal(result.ok, false)
  assert.deepEqual(result.added, [])
  assert.deepEqual(result.stale, ["src/fixed.js"])
})

test("compareToBaseline passes when the run matches the baseline exactly", () => {
  const result = compareToBaseline(
    ["src/a.js", "src/b.js"],
    ["src/a.js", "src/b.js"],
    everythingExists,
  )

  assert.deepEqual(result, { ok: true, added: [], stale: [] })
})

test("compareToBaseline rejects malformed baselines instead of guessing", () => {
  assert.throws(() => compareToBaseline([], "src/a.js"), /baseline must be/)
  assert.throws(() => compareToBaseline([], ["src/a.js", "src/a.js"]), /baseline must be/)
  assert.throws(() => compareToBaseline([], ["src/b.js", "src/a.js"]), /baseline must be/)
  assert.throws(() => compareToBaseline([], [""]), /baseline must be/)
  assert.throws(() => compareToBaseline(null, []), /must be a sorted list/)
})

test("planBaselineUpdate rewrites the list from the run and drops stale entries", () => {
  const plan = planBaselineUpdate(["src/a.js"], ["src/a.js", "src/stale.js"])

  assert.equal(plan.ok, true)
  assert.deepEqual(plan.list, ["src/a.js"])
})

test("planBaselineUpdate refuses to add a file that was not on the list", () => {
  const plan = planBaselineUpdate(["src/a.js", "src/new.js"], ["src/a.js"])

  assert.equal(plan.ok, false)
  assert.deepEqual(plan.refused, ["src/new.js"])
  assert.equal(plan.list, null)
})

test("planBaselineUpdate with acceptNew records new files deliberately", () => {
  const plan = planBaselineUpdate(["src/a.js", "src/new.js"], ["src/a.js"], { acceptNew: true })

  assert.equal(plan.ok, true)
  assert.deepEqual(plan.list, ["src/a.js", "src/new.js"])
})
