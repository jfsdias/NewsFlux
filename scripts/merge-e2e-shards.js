import { readdirSync, readFileSync } from "node:fs"
import path from "node:path"
import process from "node:process"
import { fileURLToPath, pathToFileURL } from "node:url"
import { parseArgs } from "node:util"

// eslint-disable-next-line import/no-relative-parent-imports -- the shared scenario contract is exposed through the package import map.
import { E2E_SCENARIO_CONTRACT_VERSION, EXPECTED_SCENARIOS } from "#e2e/scenario-contract.js"

import { readSourceSnapshot } from "./e2e-provenance.js"
import { countStates, validateInventory } from "./e2e-stability.js"

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")

// Every shard builds the app for itself, so equal digests are what proves one build was tested.
const SHARED_PROVENANCE_FIELDS = [
  "sourceSha",
  "sourceTreeSha",
  "testSourceSha",
  "buildSourceSha",
  "buildIntegrityDigest",
  "buildFileCount",
  "runtime",
]

const readInventory = (file) => {
  try {
    return JSON.parse(readFileSync(file, "utf8"))
  } catch {
    // A shard that stopped before Playwright has no inventory; its summary says why.
    return null
  }
}

/** Reads every `summary.json` below the directory together with the inventory beside it. */
export const readShardReceipts = (directory) =>
  readdirSync(directory, { recursive: true })
    .filter((file) => path.basename(file) === "summary.json")
    .toSorted((left, right) => left.localeCompare(right))
    .map((file) => ({
      name: path.dirname(file),
      summary: JSON.parse(readFileSync(path.join(directory, file), "utf8")),
      inventory: readInventory(path.join(directory, path.dirname(file), "inventory.json")),
    }))

const receiptProblems = (
  { summary, inventory },
  { first, expectedSourceSha, expectedScenarios },
) => {
  const { provenance } = summary
  const validation = validateInventory(inventory, expectedScenarios, {
    expectedRunId: summary.runId,
    partial: true,
  })
  const problems = [...validation.problems]

  if (summary.version !== 3) {
    problems.push(`summary version must be 3, got ${String(summary.version)}`)
  }
  if (summary.verified !== true || summary.exitCode !== 0 || summary.signal !== null) {
    problems.push("the shard did not finish as a verified run", ...(summary.validationErrors ?? []))
  }
  if (provenance?.gate !== "PASS" || provenance?.runId !== summary.runId) {
    problems.push("verified source/build provenance is required")
  }
  if (provenance?.sourceSha !== expectedSourceSha) {
    problems.push(`tested ${String(provenance?.sourceSha)}, expected ${expectedSourceSha}`)
  }
  for (const field of SHARED_PROVENANCE_FIELDS) {
    if (JSON.stringify(provenance?.[field]) !== JSON.stringify(first.summary.provenance?.[field])) {
      problems.push(`${field} differs from ${first.name}`)
    }
  }
  return problems
}

/**
 * Joins the receipts of all shards and accepts them only as complete verified runs of one build:
 * every shard present, `requiredRuns` times, and together exactly the frozen scenario contract.
 */
export const mergeShardReceipts = ({
  receipts,
  expectedSourceSha,
  requiredRuns = 1,
  expectedScenarios = EXPECTED_SCENARIOS,
}) => {
  if (receipts.length === 0) {
    return { verified: false, problems: ["no shard receipts were found"], shards: 0, counts: {} }
  }

  const problems = []
  const runIds = new Set()
  const byShard = new Map()
  const [first] = receipts
  const total = first.summary.shard?.total

  for (const receipt of receipts) {
    const { name, summary } = receipt
    const { shard } = summary
    const found = receiptProblems(receipt, { first, expectedSourceSha, expectedScenarios })
    if (runIds.has(summary.runId)) {
      found.push(`duplicate run identifier ${summary.runId}`)
    }
    runIds.add(summary.runId)
    if (Number.isSafeInteger(shard?.index) && Number.isSafeInteger(shard?.total)) {
      byShard.set(shard.index, [...(byShard.get(shard.index) ?? []), receipt])
      if (shard.total !== total) {
        found.push(`belongs to a split in ${shard.total}, not ${total}`)
      }
    } else {
      found.push("the receipt does not say which shard it is")
    }
    problems.push(...found.map((problem) => `${name}: ${problem}`))
  }

  for (let index = 1; index <= (total ?? 0); index += 1) {
    const found = byShard.get(index)?.length ?? 0
    if (found !== requiredRuns) {
      problems.push(`shard ${index}/${total}: expected ${requiredRuns} runs, got ${found}`)
    }
  }

  // Any pairing of the shards' runs is good: each round has to be the whole contract on its own.
  let counts = {}
  for (let round = 0; round < requiredRuns; round += 1) {
    const scenarios = [...byShard.values()].flatMap(
      (runs) => runs[round]?.inventory?.scenarios ?? [],
    )
    counts = countStates(scenarios)
    const merged = validateInventory(
      {
        version: E2E_SCENARIO_CONTRACT_VERSION,
        runId: `merged-${round + 1}`,
        counts,
        scenarios,
        contractProblems: [],
      },
      expectedScenarios,
    )
    problems.push(...merged.problems.map((problem) => `merged run ${round + 1}: ${problem}`))
  }

  return {
    verified: problems.length === 0,
    problems: [...new Set(problems)],
    shards: total ?? 0,
    counts,
  }
}

const main = () => {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: { "jobs-result": { type: "string" }, runs: { type: "string", default: "1" } },
  })
  const [directory] = positionals
  const requiredRuns = Number(values.runs)
  if (!directory || !Number.isSafeInteger(requiredRuns) || requiredRuns < 1) {
    console.error(
      "Usage: node scripts/merge-e2e-shards.js <directory> [--runs 1] [--jobs-result success]",
    )
    return 1
  }

  let result
  try {
    result = mergeShardReceipts({
      receipts: readShardReceipts(directory),
      expectedSourceSha: readSourceSnapshot(repositoryRoot).sha,
      requiredRuns,
    })
  } catch (error) {
    console.error(`E2E shard receipts could not be read: ${error.message}`)
    return 1
  }

  // The workflow passes the outcome of the shard jobs: a job can also fail outside the test run.
  const jobsResult = values["jobs-result"] ?? "success"
  const problems =
    jobsResult === "success"
      ? result.problems
      : [`the shard jobs ended as ${jobsResult}`, ...result.problems]
  for (const problem of problems) {
    console.error(`E2E MERGE PROBLEM: ${problem}`)
  }
  console.log(
    `Merged E2E run: ${JSON.stringify({
      verified: problems.length === 0,
      shards: result.shards,
      runs: requiredRuns,
      counts: result.counts,
    })}`,
  )
  if (result.counts.KNOWN_DEFECT || result.counts.REQUIREMENT_PENDING) {
    console.log("GREEN WITH KNOWN DEFECTS / PENDING REQUIREMENTS: see docs/qa/FINDINGS_REGISTER.md")
  }
  return problems.length === 0 ? 0 : 1
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  process.exitCode = main()
}
