import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import test from "node:test"

import { parse } from "yaml"

// quality-workflow.test.js holds the general rules (read-only, pinned, no skipped gate); this file
// holds what makes the shards add up.
const source = readFileSync(new URL("../.github/workflows/e2e.yaml", import.meta.url), "utf8")
const { jobs } = parse(source)
// The check that carries the verdict, and the sharded job it adds up.
const SUITES = [
  { merge: "e2e", shards: "e2e_shards", name: "Playwright scenarios" },
  {
    merge: "e2e_ranking_on",
    shards: "e2e_ranking_on_shards",
    name: "e2e (chromium, ranking on)",
  },
]

const uses = (job, action) => job.steps.filter((step) => step.uses?.startsWith(`${action}@`))

test("each suite runs every shard of one split, and no shard hides another", () => {
  for (const { shards } of SUITES) {
    const { strategy, steps } = jobs[shards]
    const list = strategy.matrix.shard

    assert.deepEqual(
      list,
      list.map((_, at) => at + 1),
      "shards are numbered from 1 without gaps",
    )
    assert.deepEqual(Object.keys(strategy.matrix), ["shard"], "job-total is the number of shards")
    assert.equal(strategy["fail-fast"], false)

    const runs = steps.filter((step) => step.run?.startsWith("pnpm test:e2e"))
    assert.ok(runs.length > 0)
    for (const step of runs) {
      assert.equal(step.env.E2E_SHARD, "${{ matrix.shard }}/${{ strategy.job-total }}")
    }
  }
})

test("the merge checks keep their names and always judge the shards", () => {
  for (const { merge, shards, name } of SUITES) {
    const job = jobs[merge]

    assert.equal(job.name, name)
    assert.equal(job.needs, shards)
    assert.equal(job.if, "${{ !cancelled() }}", "a failed shard must not skip the verdict")

    const verdict = job.steps.at(-1)
    assert.match(verdict.run, /^node scripts\/merge-e2e-shards\.js test-results\/e2e-shards /)
    assert.match(verdict.run, /--jobs-result "\$SHARD_JOBS_RESULT"$/)
    assert.equal(verdict.env.SHARD_JOBS_RESULT, `\${{ needs.${shards}.result }}`)
  }
})

test("each merge downloads the receipts of its own suite only", () => {
  const prefixes = SUITES.map(({ merge, shards }) => {
    const receipt = uses(jobs[shards], "actions/upload-artifact")[0]
    const [download] = uses(jobs[merge], "actions/download-artifact")
    const prefix = download.with.pattern.replace(/\*$/, "")

    assert.equal(receipt.with.name, `${prefix}\${{ matrix.shard }}`)
    assert.equal(receipt.with.overwrite, true, "a shard that runs again replaces its receipt")
    assert.equal(receipt.if, "${{ !cancelled() }}")
    return prefix
  })

  assert.equal(new Set(prefixes).size, SUITES.length)
  for (const prefix of prefixes) {
    assert.equal(prefixes.filter((other) => other.startsWith(prefix)).length, 1)
  }
})
