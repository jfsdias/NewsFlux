import { execFileSync, spawnSync } from "node:child_process"
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import process from "node:process"
import { fileURLToPath } from "node:url"

const here = path.dirname(fileURLToPath(import.meta.url))
const repoRoot = path.resolve(here, "../../..")
const configPath = path.join(here, "playwright.config.js")
const resultsRoot = path.join(repoRoot, "test-results/visual-matrix")
const reportRoot = path.join(repoRoot, "playwright-report/visual-matrix")
const jsonReportPath = path.join(resultsRoot, "results.json")

const parseArgs = (argv) => {
  const options = {
    apiPort: Number(process.env.E2E_API_PORT ?? 4700),
    appPort: Number(process.env.E2E_APP_PORT ?? 4701),
    base: process.env.VISUAL_MATRIX_BASE ?? null,
    skipBaseBuild: false,
    skipCurrentBuild: false,
  }
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]
    if (arg === "--base" && argv[index + 1]) {
      options.base = argv[index + 1]
      index += 1
    } else if (arg === "--api-port" && argv[index + 1]) {
      options.apiPort = Number(argv[index + 1])
      index += 1
    } else if (arg === "--app-port" && argv[index + 1]) {
      options.appPort = Number(argv[index + 1])
      index += 1
    } else if (arg === "--skip-current-build") {
      options.skipCurrentBuild = true
    } else if (arg === "--skip-base-build") {
      options.skipBaseBuild = true
    } else {
      throw new Error(`Unknown option: ${arg}`)
    }
  }
  return options
}

const git = (args, cwd = repoRoot) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim()

const resolveBaseCommit = (explicitBase) => {
  if (explicitBase) {
    return git(["rev-parse", "--verify", explicitBase])
  }
  try {
    return git(["merge-base", "HEAD", "origin/main"])
  } catch {
    return git(["rev-parse", "HEAD"])
  }
}

const runStep = (
  command,
  args,
  { cwd = repoRoot, env = process.env, allowFailure = false } = {},
) => {
  const started = Date.now()
  const result = spawnSync(command, args, {
    cwd,
    env,
    stdio: "inherit",
  })
  const durationMs = Date.now() - started
  if (!allowFailure && result.status !== 0) {
    throw new Error(`${command} ${args.join(" ")} exited with code ${result.status ?? 1}`)
  }
  return { status: result.status ?? 1, durationMs }
}

const buildApp = (cwd) =>
  runStep("npm", ["run", "-s", "build"], {
    cwd,
    env: { ...process.env, VITE_DISCOVER: "1" },
  })

const runPlaywright = ({ buildDir, updateSnapshots, apiPort, appPort }) => {
  const args = ["playwright", "test", `--config=${configPath}`, "--project=chromium"]
  if (updateSnapshots) {
    args.push("--update-snapshots")
  }
  return runStep("npx", args, {
    allowFailure: !updateSnapshots,
    cwd: repoRoot,
    env: {
      ...process.env,
      E2E_API_PORT: String(apiPort),
      E2E_APP_PORT: String(appPort),
      E2E_BUILD_DIR: buildDir,
    },
  })
}

const collectComparisonSummary = () => {
  if (!existsSync(jsonReportPath)) {
    return { totalTests: 0, passedTests: 0, failedTests: 0, changedShots: [] }
  }
  const report = JSON.parse(readFileSync(jsonReportPath, "utf8"))
  const changedShots = new Set()
  let totalTests = 0
  let passedTests = 0
  let failedTests = 0

  const visitSuite = (suite) => {
    for (const spec of suite.specs ?? []) {
      for (const testEntry of spec.tests ?? []) {
        totalTests += 1
        const lastResult = testEntry.results?.at(-1)
        if (lastResult?.status === "passed") {
          passedTests += 1
        } else {
          failedTests += 1
        }
        for (const result of testEntry.results ?? []) {
          for (const attachment of result.attachments ?? []) {
            if (
              attachment.name?.endsWith("-diff.png") ||
              attachment.name?.endsWith("-actual.png")
            ) {
              const shot = attachment.name.replace(/-(?:diff|actual)\.png$/, ".png")
              changedShots.add(shot)
            }
          }
          for (const error of result.errors ?? []) {
            const match = String(error.message ?? "").match(/([\w.-]+\.png)/)
            if (match) {
              changedShots.add(match[1])
            }
          }
        }
      }
    }
    for (const child of suite.suites ?? []) {
      visitSuite(child)
    }
  }

  for (const suite of report.suites ?? []) {
    visitSuite(suite)
  }

  return {
    totalTests,
    passedTests,
    failedTests,
    changedShots: [...changedShots].toSorted(),
  }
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

const options = parseArgs(process.argv.slice(2))
const totalStarted = Date.now()

runStep("node", ["--test", path.join(here, "matrix.test.js")])

rmSync(resultsRoot, { force: true, recursive: true })
rmSync(reportRoot, { force: true, recursive: true })

const baseCommit = resolveBaseCommit(options.base)
let baseWorktree = null
let baseBuildMs = 0
let baseRunMs = 0
let currentBuildMs = 0
let currentRunMs = 0
let comparisonResult

const cleanup = () => {
  removeWorktree(baseWorktree)
  baseWorktree = null
}

process.on("SIGINT", () => {
  cleanup()
  process.exitCode = 130
})
process.on("SIGTERM", () => {
  cleanup()
  process.exitCode = 143
})

try {
  baseWorktree = mkdtempSync(path.join(os.tmpdir(), "nf-visual-base-"))
  console.log(
    `\n[visual-matrix] Creating temporary base worktree at ${baseWorktree} (${baseCommit.slice(0, 8)})`,
  )
  git(["worktree", "add", "--detach", baseWorktree, baseCommit])

  const nodeModulesPath = path.join(repoRoot, "node_modules")
  const resolvedNodeModules = realpathSync(nodeModulesPath)
  symlinkSync(resolvedNodeModules, path.join(baseWorktree, "node_modules"))

  if (!options.skipBaseBuild) {
    console.log("[visual-matrix] Building base commit...")
    baseBuildMs = buildApp(baseWorktree).durationMs
  }

  console.log("[visual-matrix] Capturing base screenshots...")
  baseRunMs = runPlaywright({
    apiPort: options.apiPort,
    appPort: options.appPort,
    buildDir: path.join(baseWorktree, "build"),
    updateSnapshots: true,
  }).durationMs
} finally {
  cleanup()
}

if (!options.skipCurrentBuild) {
  console.log("\n[visual-matrix] Building current worktree...")
  currentBuildMs = buildApp(repoRoot).durationMs
}

console.log("[visual-matrix] Comparing current worktree against base snapshots...")
const compareRun = runPlaywright({
  apiPort: options.apiPort,
  appPort: options.appPort,
  buildDir: path.join(repoRoot, "build"),
  updateSnapshots: false,
})
currentRunMs = compareRun.durationMs
comparisonResult = collectComparisonSummary()

const totalMs = Date.now() - totalStarted
const fmt = (ms) => `${(ms / 1000).toFixed(1)}s`

console.log("\n[visual-matrix] Summary")
console.log(`  Base commit:    ${baseCommit}`)
console.log(
  `  Timings:        base build ${fmt(baseBuildMs)}, base shots ${fmt(baseRunMs)}, current build ${fmt(currentBuildMs)}, compare shots ${fmt(currentRunMs)}, total ${fmt(totalMs)}`,
)
console.log(
  `  Matrix rows:    ${comparisonResult.passedTests}/${comparisonResult.totalTests} passed`,
)
console.log(`  Changed shots:  ${comparisonResult.changedShots.length}`)
for (const shot of comparisonResult.changedShots) {
  console.log(`    - ${shot}`)
}
console.log(`  Snapshots dir:  ${path.join(resultsRoot, "snapshots")}`)
console.log(`  HTML report:    ${path.join(reportRoot, "index.html")}`)

if (compareRun.status !== 0) {
  process.exitCode = compareRun.status
}
