// Which spec files each part of the browser suite runs: shared out by the time each one took, so the
// parts end together. Playwright's own --shard goes by the number of tests.
//
// To refresh e2e/spec-seconds.json, download the logs of all the jobs of one pass
// (gh api repos/<owner>/<repo>/actions/jobs/<id>/logs > part-1.log) and run
// node scripts/e2e-shards.js part-*.log
import { readFileSync, writeFileSync } from "node:fs"
import path from "node:path"
import process from "node:process"
import { fileURLToPath, pathToFileURL, URL } from "node:url"
import { stripVTControlCharacters } from "node:util"

export const SPEC_SECONDS_PATH = fileURLToPath(new URL("../e2e/spec-seconds.json", import.meta.url))

// A passed line of the list reporter: "✓ 12 [chromium] › e2e/a.spec.js:3:1 › title (1.2s)".
const PASSED_LINE =
  /✓\s+\d+ \[(?<browser>[^\]]+)\] › e2e\/(?<file>\S+?\.spec\.js):\d+:\d+ .*\((?<value>\d+(?:\.\d+)?)(?<unit>ms|s|m)\)/
const SECONDS_PER = { ms: 0.001, s: 1, m: 60 }

/** The seconds of each spec file; none without the file, and then every spec counts by its tests. */
export const readSpecSeconds = (file = SPEC_SECONDS_PATH) => {
  try {
    return JSON.parse(readFileSync(file, "utf8"))
  } catch (error) {
    if (error.code === "ENOENT") {
      return {}
    }
    throw error
  }
}

/** The tests of each spec file, as `playwright test --list --reporter=json` reports them. */
export const countListedTests = (report) => {
  const counts = {}
  const visit = (suite) => {
    for (const spec of suite.specs ?? []) {
      counts[spec.file] = (counts[spec.file] ?? 0) + spec.tests.length
    }
    for (const child of suite.suites ?? []) {
      visit(child)
    }
  }
  for (const suite of report.suites ?? []) {
    visit(suite)
  }
  return counts
}

/**
 * Whole spec files in `total` parts: the longest first, each to the lightest part. A spec without
 * a number counts as its tests times the average test. The same input gives the same parts on every
 * machine.
 */
export const shareSpecs = (testsByFile, seconds, total) => {
  // In one order: sums of fractions differ with it, and Playwright lists by the machine's locale.
  const files = Object.keys(testsByFile).toSorted()
  const timed = files.filter((file) => seconds[file] > 0)
  const timedTests = timed.reduce((sum, file) => sum + testsByFile[file], 0)
  const average = timedTests ? timed.reduce((sum, file) => sum + seconds[file], 0) / timedTests : 1
  const weighed = files
    .map((file) => ({
      file,
      seconds: seconds[file] > 0 ? seconds[file] : testsByFile[file] * average,
    }))
    // By code unit, not by the locale of the machine.
    .toSorted((a, b) => b.seconds - a.seconds || (a.file < b.file ? -1 : 1))
  const parts = Array.from({ length: total }, () => ({ files: [], seconds: 0 }))
  for (const spec of weighed) {
    // Equal parts keep their order.
    const [lightest] = parts.toSorted((a, b) => a.seconds - b.seconds)
    lightest.files.push(spec.file)
    lightest.seconds += spec.seconds
  }
  return parts
}

/** Playwright takes file arguments as patterns of the whole path: this one takes only `file`. */
export const specPattern = (file) =>
  `/e2e/${file.replaceAll(/[$()*+.?[\\\]^{|}]/g, String.raw`\$&`)}$`

/**
 * The seconds of each spec in the job logs. A file's tests in the two browsers can be in the logs of
 * two jobs, which add up; logs of two passes give their mean.
 */
export const readLogSeconds = (logs) => {
  const runs = new Map()
  for (const log of logs) {
    const inLog = new Map()
    for (const line of stripVTControlCharacters(log).split("\n")) {
      const { browser, file, value, unit } = PASSED_LINE.exec(line)?.groups ?? {}
      if (file) {
        const key = `${file} ${browser}`
        inLog.set(key, (inLog.get(key) ?? 0) + Number(value) * SECONDS_PER[unit])
      }
    }
    for (const [key, total] of inLog) {
      runs.set(key, [...(runs.get(key) ?? []), total])
    }
  }
  const seconds = new Map()
  // By code unit, not by the locale of the machine.
  for (const [key, values] of [...runs].toSorted(([a], [b]) => (a < b ? -1 : 1))) {
    const [file] = key.split(" ")
    const mean = values.reduce((sum, value) => sum + value, 0) / values.length
    seconds.set(file, (seconds.get(file) ?? 0) + mean)
  }
  return Object.fromEntries(
    Array.from(seconds, ([file, total]) => [file, Math.round(total * 10) / 10]),
  )
}

const main = () => {
  const logs = process.argv.slice(2)
  const seconds = readLogSeconds(logs.map((file) => readFileSync(file, "utf8")))
  const count = Object.keys(seconds).length
  if (count === 0) {
    console.error("Usage: node scripts/e2e-shards.js <job log>... (no passed test was found)")
    return 1
  }
  writeFileSync(SPEC_SECONDS_PATH, `${JSON.stringify(seconds, null, 2)}\n`)
  console.log(`${count} spec files written to ${path.relative(process.cwd(), SPEC_SECONDS_PATH)}`)
  return 0
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  process.exitCode = main()
}
