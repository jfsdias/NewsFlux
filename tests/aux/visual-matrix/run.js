import { execFileSync, spawn } from "node:child_process"
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync } from "node:fs"
import { createRequire } from "node:module"
import os from "node:os"
import path from "node:path"
import process from "node:process"
import { fileURLToPath } from "node:url"
import { stripVTControlCharacters } from "node:util"

import { MATRIX_ROWS } from "./matrix.js"

const here = path.dirname(fileURLToPath(import.meta.url))
const repoRoot = path.resolve(here, "../../..")
const configPath = path.join(here, "playwright.config.js")
const resultsRoot = path.join(repoRoot, "test-results/visual-matrix")
const reportRoot = path.join(repoRoot, "playwright-report/visual-matrix")
const jsonReportPath = path.join(resultsRoot, "results.json")

const parseArgs = (argv) => {
  const options = {
    base: process.env.VISUAL_MATRIX_BASE ?? null,
    port: process.env.VISUAL_MATRIX_PORT ?? "4700",
  }
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]
    if (arg === "--base" && argv[index + 1]) {
      options.base = argv[index + 1]
      index += 1
    } else if (arg === "--port" && argv[index + 1]) {
      options.port = argv[index + 1]
      index += 1
    } else {
      throw new Error(`Unknown option: ${arg}`)
    }
  }
  return options
}

const git = (args, cwd = repoRoot) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim()

const resolveBaseCommit = (explicitBase) => {
  if (explicitBase) {
    return git(["rev-parse", "--verify", `${explicitBase}^{commit}`])
  }
  try {
    return git(["merge-base", "HEAD", "origin/main"])
  } catch {
    throw new Error("There is no origin/main to compare with. Name the base: --base <git-ref>")
  }
}

// A signal stops the step under way; the temporary worktree is then removed as after any failure.
// Each step has a process group of its own and only ever gets SIGINT: the one signal on which
// Playwright takes its servers down, whatever reached this process and its group.
let runningChild = null
let stoppedBy = null
const stopChild = () => {
  try {
    process.kill(-runningChild.pid, "SIGINT")
  } catch {
    // It has ended, or never started.
  }
}
for (const signal of ["SIGHUP", "SIGINT", "SIGTERM"]) {
  process.on(signal, () => {
    stoppedBy ??= signal
    if (runningChild) {
      stopChild()
    }
  })
}

const runStep = async (
  command,
  args,
  { cwd = repoRoot, env = process.env, allowFailure = false } = {},
) => {
  const started = Date.now()
  const status = await new Promise((resolve, reject) => {
    runningChild = spawn(command, args, { cwd, detached: true, env, stdio: "inherit" })
    runningChild.on("error", reject)
    runningChild.on("exit", (code) => resolve(code ?? 1))
    if (stoppedBy) {
      stopChild()
    }
  })
  runningChild = null
  if (stoppedBy) {
    throw new Error(`Stopped by ${stoppedBy}`)
  }
  if (!allowFailure && status !== 0) {
    throw new Error(`${command} ${args.join(" ")} exited with code ${status}`)
  }
  return { status, durationMs: Date.now() - started }
}

const buildApp = (cwd) =>
  runStep("npm", ["run", "-s", "build"], {
    cwd,
    env: { ...process.env, VITE_DISCOVER: "1" },
  })

const runPlaywright = ({ buildDir, port, updateSnapshots }) => {
  const cli = createRequire(import.meta.url).resolve("@playwright/test/cli")
  const args = [cli, "test", `--config=${configPath}`, "--project=chromium"]
  if (updateSnapshots) {
    args.push("--update-snapshots")
  }
  return runStep(process.execPath, args, {
    allowFailure: !updateSnapshots,
    env: { ...process.env, E2E_BUILD_DIR: buildDir, VISUAL_MATRIX_PORT: port },
  })
}

// Playwright numbers a second comparison of the same shot: "home.png", "home-1.png".
const getShotName = (name) => name.replace(/(?:-\d+)?(?:-(?:actual|diff))?\.png$/, "")

const readComparison = () => {
  const report = JSON.parse(readFileSync(jsonReportPath, "utf8"))
  const changedShots = new Set()
  const cutShort = []
  let passed = 0
  let total = 0

  const visitSuite = (suite) => {
    for (const { tests, title } of suite.specs ?? []) {
      const result = tests.at(-1)?.results.at(-1)
      total += 1
      passed += Number(result?.status === "passed")
      for (const { name } of result?.attachments ?? []) {
        if (/-(?:actual|diff)\.png$/.test(name)) {
          changedShots.add(getShotName(name))
        }
      }
      // Any other failure ends the row: the shots after it were not compared.
      const failure = (result?.errors ?? []).find(
        ({ message }) => !/toHaveScreenshot/.test(message),
      )
      if (failure || !["failed", "passed"].includes(result?.status)) {
        const reason = failure
          ? stripVTControlCharacters(failure.message).split("\n", 1)[0]
          : (result?.status ?? "not run")
        cutShort.push(`${title}: ${reason}`)
      }
    }
    for (const child of suite.suites ?? []) {
      visitSuite(child)
    }
  }
  for (const suite of report.suites ?? []) {
    visitSuite(suite)
  }
  if (total !== MATRIX_ROWS.length) {
    const reason = stripVTControlCharacters(report.errors?.[0]?.message ?? "no reason given")
    throw new Error(`The comparison did not run: ${total} rows reported. ${reason}`)
  }
  return { changedShots: [...changedShots].toSorted(), cutShort, passed, total }
}

const removeWorktree = (worktreeDir) => {
  if (!worktreeDir) {
    return
  }
  try {
    execFileSync("git", ["worktree", "remove", "--force", worktreeDir], {
      cwd: repoRoot,
      stdio: "ignore",
    })
  } catch {
    // Fallback removal below if git worktree metadata is already gone.
  }
  rmSync(worktreeDir, { force: true, recursive: true })
}

const captureBase = async (baseCommit, port) => {
  const worktree = mkdtempSync(path.join(os.tmpdir(), "nf-visual-base-"))
  try {
    console.log(`\n[visual-matrix] Base ${baseCommit.slice(0, 8)} in ${worktree}`)
    git(["worktree", "add", "--detach", worktree, baseCommit])
    symlinkSync(
      realpathSync(path.join(repoRoot, "node_modules")),
      path.join(worktree, "node_modules"),
    )
    console.log("[visual-matrix] Building the base...")
    const build = await buildApp(worktree)
    console.log("[visual-matrix] Taking the base shots...")
    const shots = await runPlaywright({
      buildDir: path.join(worktree, "build"),
      port,
      updateSnapshots: true,
    })
    return { buildMs: build.durationMs, shotsMs: shots.durationMs }
  } finally {
    removeWorktree(worktree)
  }
}

const compareCurrent = async (port) => {
  console.log("\n[visual-matrix] Building this worktree...")
  const build = await buildApp(repoRoot)
  // The report of the base shots must not stand in for the comparison.
  rmSync(jsonReportPath, { force: true })
  console.log("[visual-matrix] Comparing this worktree with the base...")
  const shots = await runPlaywright({
    buildDir: path.join(repoRoot, "build"),
    port,
    updateSnapshots: false,
  })
  if (!existsSync(jsonReportPath)) {
    throw new Error("The comparison did not run: Playwright left no report")
  }
  return { buildMs: build.durationMs, shotsMs: shots.durationMs, status: shots.status }
}

const formatTime = (ms) => `${(ms / 1000).toFixed(1)}s`

const main = async () => {
  const started = Date.now()
  const { base: explicitBase, port } = parseArgs(process.argv.slice(2))
  const baseCommit = resolveBaseCommit(explicitBase)
  await runStep(process.execPath, ["--test", path.join(here, "matrix.test.js")])
  rmSync(resultsRoot, { force: true, recursive: true })
  rmSync(reportRoot, { force: true, recursive: true })

  const base = await captureBase(baseCommit, port)
  const current = await compareCurrent(port)
  const { changedShots, cutShort, passed, total } = readComparison()

  console.log("\n[visual-matrix] Summary")
  console.log(`  Base commit:    ${baseCommit}`)
  console.log(
    `  Timings:        base build ${formatTime(base.buildMs)}, base shots ${formatTime(base.shotsMs)}, current build ${formatTime(current.buildMs)}, compare shots ${formatTime(current.shotsMs)}, total ${formatTime(Date.now() - started)}`,
  )
  console.log(`  Matrix rows:    ${passed}/${total} passed`)
  console.log(`  Changed shots:  ${changedShots.length}`)
  for (const shot of changedShots) {
    console.log(`    - ${shot}`)
  }
  if (cutShort.length > 0) {
    console.log(`  Rows cut short, not fully compared: ${cutShort.length}`)
    for (const row of cutShort) {
      console.log(`    - ${row}`)
    }
  }
  console.log(`  Base shots:     ${path.join(resultsRoot, "snapshots")}`)
  console.log(`  HTML report:    ${path.join(reportRoot, "index.html")}`)
  process.exitCode = current.status
}

try {
  await main()
} catch (error) {
  console.error(`\n[visual-matrix] ${error.message}`)
  process.exitCode = stoppedBy ? 128 + os.constants.signals[stoppedBy] : 1
}
