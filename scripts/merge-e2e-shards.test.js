import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import process from "node:process"
import test from "node:test"
import { fileURLToPath } from "node:url"

// eslint-disable-next-line import/no-relative-parent-imports -- the merge gate checks the frozen contract.
import { E2E_SCENARIO_CONTRACT_VERSION, EXPECTED_SCENARIOS } from "#e2e/scenario-contract.js"

import { countStates } from "./e2e-stability.js"
import { mergeShardReceipts, readShardReceipts } from "./merge-e2e-shards.js"

const SHA = "a".repeat(40)
const TOTAL = 6

const receipt = ({ index, total = TOTAL, run = 1, scenarios, provenance = {}, summary = {} }) => {
  const rows = scenarios.map(({ id, state }) => ({
    id,
    title: `${id}: sharded`,
    file: "sharded.spec.js",
    durationMs: 1,
    state,
    note: "",
  }))
  const runId = `run-${index}-${run}`
  return {
    name: `shard-${index}-${run}`,
    summary: {
      version: 3,
      runId,
      shard: { index, total },
      exitCode: 0,
      signal: null,
      verified: true,
      validationErrors: [],
      provenance: {
        gate: "PASS",
        runId,
        sourceSha: SHA,
        sourceTreeSha: "b".repeat(40),
        testSourceSha: SHA,
        buildSourceSha: SHA,
        buildIntegrityDigest: `sha256:${"c".repeat(64)}`,
        buildFileCount: 200,
        runtime: { nodeVersion: "v22.22.0" },
        ...provenance,
      },
      ...summary,
    },
    inventory: {
      version: E2E_SCENARIO_CONTRACT_VERSION,
      runId,
      counts: countStates(rows),
      scenarios: rows,
      contractProblems: [],
    },
  }
}

const scenariosOf = (index) => EXPECTED_SCENARIOS.filter((_, at) => at % TOTAL === index - 1)
const wholeSuite = (run = 1) =>
  Array.from({ length: TOTAL }, (_, at) =>
    receipt({ index: at + 1, run, scenarios: scenariosOf(at + 1) }),
  )
const merge = (receipts, options) =>
  mergeShardReceipts({ receipts, expectedSourceSha: SHA, ...options })
const assertRejected = (result, pattern) => {
  assert.equal(result.verified, false)
  assert.ok(
    result.problems.some((problem) => pattern.test(problem)),
    result.problems.slice(0, 5).join("\n"),
  )
}

test("shards that add up to the whole contract on one build are accepted", () => {
  const result = merge(wholeSuite())

  assert.deepEqual(result.problems, [])
  assert.equal(result.verified, true)
  assert.equal(result.shards, TOTAL)
  assert.deepEqual(result.counts, countStates(EXPECTED_SCENARIOS))
})

test("no receipts, or a missing shard, is never a pass", () => {
  assertRejected(merge([]), /no shard receipts/)

  for (let missing = 0; missing < TOTAL; missing += 1) {
    const result = merge(wholeSuite().toSpliced(missing, 1))
    assertRejected(result, new RegExp(`shard ${missing + 1}/${TOTAL}: expected 1 runs, got 0`))
    assertRejected(result, /missing expected scenario/)
  }
})

test("a scenario that no shard ran is reported by name", () => {
  const receipts = wholeSuite()
  const [{ id }, ...rest] = scenariosOf(3)
  receipts[2] = receipt({ index: 3, scenarios: rest })

  assert.deepEqual(merge(receipts).problems, [`merged run 1: ${id}: missing expected scenario`])
})

test("a scenario or a shard that ran twice is rejected", () => {
  const twice = wholeSuite()
  twice[1] = receipt({ index: 2, scenarios: [...scenariosOf(2), scenariosOf(1)[0]] })
  assertRejected(merge(twice), /duplicate scenario ID/)

  const repeated = [...wholeSuite(), receipt({ index: 4, run: 2, scenarios: scenariosOf(4) })]
  assertRejected(merge(repeated), /shard 4\/6: expected 1 runs, got 2/)

  const copied = wholeSuite()
  assertRejected(merge([...copied, copied[0]]), /duplicate run identifier/)
})

test("a failed scenario or an unverified shard is rejected with its reason", () => {
  const failing = wholeSuite()
  const [first, ...rest] = scenariosOf(5)
  failing[4] = receipt({ index: 5, scenarios: [{ ...first, state: "FAILED" }, ...rest] })
  assertRejected(merge(failing), /FAILED is not an accepted outcome/)

  const unverified = wholeSuite()
  unverified[0] = receipt({
    index: 1,
    scenarios: scenariosOf(1),
    summary: { verified: false, exitCode: 1, validationErrors: ["the browser went away"] },
  })
  assertRejected(merge(unverified), /shard-1-1: the browser went away/)

  const blocked = wholeSuite()
  blocked[0].inventory = null
  blocked[0].summary.verified = false
  assertRejected(merge(blocked), /shard-1-1: inventory must be an object/)
})

test("shards from another commit, build, runtime or split are rejected", () => {
  const cases = [
    [{ provenance: { sourceSha: "d".repeat(40) } }, /tested d+, expected a+/],
    [
      { provenance: { buildIntegrityDigest: `sha256:${"e".repeat(64)}` } },
      /buildIntegrityDigest differs/,
    ],
    [{ provenance: { buildFileCount: 199 } }, /buildFileCount differs/],
    [{ provenance: { runtime: { nodeVersion: "v24.0.0" } } }, /runtime differs/],
    [{ provenance: { gate: "FAIL" } }, /provenance is required/],
    [{ total: 7 }, /belongs to a split in 7, not 6/],
    [{ summary: { shard: null } }, /does not say which shard it is/],
    [{ summary: { version: 2 } }, /summary version must be 3/],
  ]
  for (const [change, pattern] of cases) {
    const receipts = wholeSuite()
    receipts[3] = receipt({ index: 4, scenarios: scenariosOf(4), ...change })
    assertRejected(merge(receipts), pattern)
  }

  assertRejected(merge(wholeSuite(), { expectedSourceSha: "f".repeat(40) }), /expected f+/)
})

test("the stability dispatch needs the whole contract in each of the three runs", () => {
  const three = [1, 2, 3].flatMap((run) => wholeSuite(run))
  assert.deepEqual(merge(three, { requiredRuns: 3 }).problems, [])

  assertRejected(merge(wholeSuite(), { requiredRuns: 3 }), /shard 1\/6: expected 3 runs, got 1/)
  const [{ id }, ...rest] = scenariosOf(1)
  const incomplete = three.with(12, receipt({ index: 1, run: 3, scenarios: rest }))
  assert.deepEqual(merge(incomplete, { requiredRuns: 3 }).problems, [
    `merged run 3: ${id}: missing expected scenario`,
  ])
})

test("receipts are read from the downloaded artifact folders", () => {
  const root = mkdtempSync(path.join(tmpdir(), "newsflux-e2e-shards-"))
  try {
    for (const { name, summary, inventory } of wholeSuite()) {
      const directory = path.join(root, `e2e-receipt-default-${name}`, "run-abc123")
      mkdirSync(directory, { recursive: true })
      writeFileSync(path.join(directory, "summary.json"), JSON.stringify(summary))
      writeFileSync(path.join(directory, "inventory.json"), JSON.stringify(inventory))
    }
    assert.deepEqual(merge(readShardReceipts(root)).problems, [])

    // The command compares with the commit of this checkout, which these receipts do not carry.
    const script = fileURLToPath(new URL("merge-e2e-shards.js", import.meta.url))
    const run = (...args) => spawnSync(process.execPath, [script, ...args], { encoding: "utf8" })
    const otherCommit = run(root)
    assert.equal(otherCommit.status, 1)
    assert.match(otherCommit.stderr, /E2E MERGE PROBLEM: .*tested a+/)
    const failedJobs = run(root, "--jobs-result", "failure")
    assert.match(failedJobs.stderr, /the shard jobs ended as failure/)
    assert.equal(run(path.join(root, "nothing-here")).status, 1)
    assert.equal(run(root, "--runs", "0").status, 1)
    assert.equal(run().status, 1)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
