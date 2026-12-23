import { spawnSync } from "node:child_process"
import { existsSync, readFileSync, writeFileSync } from "node:fs"
import path from "node:path"
import process from "node:process"
import { fileURLToPath } from "node:url"

import { compareToBaseline, parseTscErrors, planBaselineUpdate } from "./types-baseline.js"

const ROOT = fileURLToPath(new URL("../", import.meta.url))
const BASELINE_PATH = new URL("../types-baseline.json", import.meta.url)
const TSCONFIG = "tsconfig.types.json"

const printAll = (prefix, files) => {
  for (const file of files) {
    console.error(`${prefix}: ${file}`)
  }
}

/** The files with errors. Throws when tsc did not really check them. */
const runTsc = () => {
  const run = spawnSync("pnpm", ["exec", "tsc", "-p", TSCONFIG, "--noEmit", "--pretty", "false"], {
    cwd: ROOT,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  })

  // tsc exits 2 when it reports errors, 0 when clean; anything else means it did not run.
  if (run.status !== 0 && run.status !== 2) {
    throw new Error(run.stderr || run.stdout || "tsc did not run")
  }

  const files = parseTscErrors(`${run.stdout ?? ""}\n${run.stderr ?? ""}`)
  if (run.status === 2 && files.length === 0) {
    throw new Error("tsc reported errors but named no file")
  }
  return files
}

const readBaseline = () => {
  const baseline = JSON.parse(readFileSync(BASELINE_PATH, "utf8"))
  if (!Array.isArray(baseline)) {
    throw new TypeError("types-baseline.json must be a sorted array of file paths")
  }
  return baseline
}

const exists = (file) => existsSync(path.join(ROOT, file))

const check = (filesWithErrors, baseline) => {
  const result = compareToBaseline(filesWithErrors, baseline, exists)

  if (result.ok) {
    console.log(`types: ${baseline.length} files on the accepted list, none new, none stale.`)
    return 0
  }

  printAll("NEW errors in a file not on types-baseline.json", result.added)
  printAll("STALE baseline entry (the file checks cleanly or is gone; remove it)", result.stale)
  console.error(
    "Fix the errors, or review them and run: node scripts/check-types.js --update (shrink only) / --accept-new (also record new files)",
  )
  return 1
}

const update = (filesWithErrors, baseline, acceptNew) => {
  const plan = planBaselineUpdate(filesWithErrors, baseline, { acceptNew })

  if (!plan.ok) {
    printAll("REFUSING to add a file that was not on the list (use --accept-new)", plan.refused)
    return 1
  }

  writeFileSync(BASELINE_PATH, `${JSON.stringify(plan.list, null, 2)}\n`)
  console.log(`Recorded ${plan.list.length} files on the types list (was ${baseline.length}).`)
  return 0
}

const main = () => {
  const args = new Set(process.argv.slice(2))
  const filesWithErrors = runTsc()
  const baseline = readBaseline()

  if (args.has("--accept-new")) {
    return update(filesWithErrors, baseline, true)
  }
  if (args.has("--update")) {
    return update(filesWithErrors, baseline, false)
  }
  return check(filesWithErrors, baseline)
}

process.exitCode = main()
