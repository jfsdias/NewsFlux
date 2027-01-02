import assert from "node:assert/strict"
import { existsSync, readdirSync, readFileSync } from "node:fs"
import test from "node:test"

import { parse } from "yaml"

// eslint-disable-next-line import/no-relative-parent-imports -- verify the actual config object consumed by Playwright.
import playwrightConfig from "../playwright.config.js"

import {
  EXPECTED_INVENTORY_REPORTER_PATH,
  validateInventoryReporterBinding,
} from "./e2e-config-contract.js"
import validatePackageScripts from "./package-script-contract.js"

const WORKFLOW_PATH = new URL("../.github/workflows/quality.yaml", import.meta.url)
const E2E_WORKFLOW_PATH = new URL("../.github/workflows/e2e.yaml", import.meta.url)
const LIBRARY_AUDIT_PATH = new URL("../.github/workflows/library-audit.yaml", import.meta.url)
const LIBRARY_AUDIT_TOOL_PATH = new URL(
  "../.github/workflows/library-audit-python-requirements.txt",
  import.meta.url,
)
const LIBRARY_AUDIT_EXCEPTIONS_PATH = new URL(
  "../.github/workflows/library-audit-python-exceptions.txt",
  import.meta.url,
)
const SERVICES_PATH = new URL("../services/", import.meta.url)
const PACKAGE_PATH = new URL("../package.json", import.meta.url)
const PINNED_ACTION = /^[\w.-]+\/[\w.-]+@[\da-f]{40}$/
const SUPPORTED_NODE_VERSIONS = ["22", "24"]
// Aggregate status job: it has no checkout or Node setup, runs even when a gate fails, and depends
// on every other quality job. It is the only job allowed to use `needs` or `if`.
const AGGREGATE_JOB = "ci-ok"
// The browser suites run in shards. Each merge job is the verdict on its shards: it runs even when
// one of them fails, and scripts/e2e-workflow.test.js holds the rest of its contract.
const E2E_MERGE_JOBS = { e2e: "e2e_shards", e2e_ranking_on: "e2e_ranking_on_shards" }
const isE2eMergeJob = (file, name) =>
  file === ".github/workflows/e2e.yaml" && name in E2E_MERGE_JOBS

const readWorkflow = () => {
  assert.ok(existsSync(WORKFLOW_PATH), ".github/workflows/quality.yaml must exist")
  const source = readFileSync(WORKFLOW_PATH, "utf8")
  return { source, workflow: parse(source) }
}

const stepsOf = (job) => job.steps ?? []
const runCommands = (job) => stepsOf(job).flatMap((step) => (step.run ? [step.run.trim()] : []))
const nodeVersionsOf = (job) => (job.strategy?.matrix?.["node-version"] ?? []).map(String)

test("the quality workflow runs on pull requests to main and on pushes to main", () => {
  const { workflow } = readWorkflow()

  assert.deepEqual(workflow.on.pull_request.branches, ["main"])
  assert.deepEqual(workflow.on.push.branches, ["main"])
})

test("the quality workflow is read-only and carries no secrets or repository guard", () => {
  const { source, workflow } = readWorkflow()

  assert.deepEqual(workflow.permissions, { contents: "read" })
  for (const job of Object.values(workflow.jobs)) {
    assert.equal(job.permissions, undefined, "jobs must not widen the read-only permissions")
    assert.equal(job["continue-on-error"], undefined, "jobs must not ignore failures")
    for (const step of stepsOf(job)) {
      assert.notEqual(step["continue-on-error"], true, "steps must not ignore failures")
    }
  }
  assert.doesNotMatch(source, /secrets\./, "the quality workflow must not use secrets")
  assert.doesNotMatch(source, /github\.repository\s*==/, "the workflow must run in forks")
})

test("every action is pinned to a full commit SHA", () => {
  const { workflow } = readWorkflow()
  const uses = Object.values(workflow.jobs).flatMap((job) =>
    stepsOf(job).flatMap((step) => (step.uses ? [step.uses.split(" ", 1)[0]] : [])),
  )

  assert.ok(uses.length > 0)
  for (const reference of uses) {
    assert.match(reference, PINNED_ACTION, `${reference} must be pinned by SHA`)
  }
})

test("static checks run ESLint, the type gate and Prettier, in that order", () => {
  const { workflow } = readWorkflow()
  const commands = runCommands(workflow.jobs.static)

  assert.ok(commands.includes("pnpm lint"))
  assert.ok(commands.includes("pnpm types:check"), "the Static checks job runs the type gate")
  assert.ok(commands.includes("pnpm format:check"))
  assert.ok(
    commands.indexOf("pnpm lint") < commands.indexOf("pnpm types:check"),
    "types:check runs after ESLint",
  )
  assert.ok(
    commands.indexOf("pnpm types:check") < commands.indexOf("pnpm format:check"),
    "Prettier runs last",
  )
})

test("source and script tests run on every supported Node version", () => {
  const { workflow } = readWorkflow()
  const job = workflow.jobs.test
  const commands = runCommands(job)

  assert.deepEqual(nodeVersionsOf(job), SUPPORTED_NODE_VERSIONS)
  assert.equal(job.strategy["fail-fast"], false)
  assert.ok(commands.includes("pnpm test:src"))
  assert.ok(commands.includes("pnpm test:scripts"))
  assert.ok(commands.includes("pnpm test:ops"))
  assert.ok(commands.includes("pnpm test:research"))
})

test("the production build runs on every supported Node version", () => {
  const { workflow } = readWorkflow()
  const job = workflow.jobs.build

  assert.deepEqual(nodeVersionsOf(job), SUPPORTED_NODE_VERSIONS)
  assert.ok(runCommands(job).includes("pnpm run build"))
})

test("knip runs as a gate against the accepted baseline", () => {
  const { workflow } = readWorkflow()

  assert.ok(runCommands(workflow.jobs.knip).includes("pnpm knip:check"))
})

test("the Python suite runs independently on the supported interpreter", () => {
  const { workflow } = readWorkflow()
  const job = workflow.jobs.python
  const pythonSetups = stepsOf(job).filter((step) => step.uses?.startsWith("actions/setup-python@"))
  const nodeSetups = stepsOf(job).filter((step) => step.uses?.startsWith("actions/setup-node@"))

  assert.equal(job["runs-on"], "ubuntu-latest")
  assert.equal(pythonSetups.length, 1)
  assert.equal(String(pythonSetups[0].with["python-version"]), "3.12")
  assert.equal(nodeSetups.length, 0)
  assert.deepEqual(runCommands(job), [
    "python3 -m pip install --disable-pip-version-check --requirement services/article_intel_summary/requirements.txt",
    "PYTHONDONTWRITEBYTECODE=1 python3 -m unittest discover -s services/article_intel_auth/tests -p 'test_*.py' -v",
    "PYTHONDONTWRITEBYTECODE=1 python3 -m unittest discover -s services/article_intel_summary/tests -p 'test_*.py' -v",
    "PYTHONDONTWRITEBYTECODE=1 python3 -m unittest discover -s services/content_fallback/tests -p 'test_*.py' -v",
    "PYTHONDONTWRITEBYTECODE=1 python3 -W error::ResourceWarning -m unittest discover -s services/reading_signals/tests -p 'test_*.py' -v",
    "python3 -m pip install --disable-pip-version-check --require-hashes --requirement services/web_push/requirements.txt",
    "PYTHONDONTWRITEBYTECODE=1 python3 -W error::ResourceWarning -m unittest discover -s services/web_push/tests -p 'test_*.py' -v",
    "PYTHONDONTWRITEBYTECODE=1 python3 -W error::ResourceWarning -m unittest discover -s services/discover_headlines/tests -p 'test_*.py' -v",
    "python3 -m pip install --disable-pip-version-check --require-hashes --requirement services/news_mcp/requirements.txt",
    "PYTHONDONTWRITEBYTECODE=1 python3 -W error::ResourceWarning -m unittest discover -s services/news_mcp/tests -p 'test_*.py' -v",
  ])
})

test("each Node job installs from the frozen lockfile", () => {
  const { workflow } = readWorkflow()

  for (const [name, job] of Object.entries(workflow.jobs)) {
    if (name === "python" || name === AGGREGATE_JOB) {
      continue
    }
    assert.ok(
      runCommands(job).includes("pnpm install --frozen-lockfile"),
      `Node job ${name} must use pnpm install --frozen-lockfile`,
    )
  }
})

test("package scripts cover every source and script test file", () => {
  const { scripts } = JSON.parse(readFileSync(PACKAGE_PATH, "utf8"))

  assert.equal(scripts["test:src"], 'node --test "src/**/*.test.js"')
  assert.equal(scripts["test:scripts"], 'node --test "scripts/*.test.js"')
  assert.equal(scripts["test:ops"], 'node --test "ops/scripts/*.test.js"')
  assert.equal(scripts["test:research"], 'node --test "research/*/*.test.js"')
  assert.equal(
    scripts.test,
    "pnpm run test:src && pnpm run test:scripts && pnpm run test:ops && pnpm run test:research",
  )
  assert.equal(scripts["knip:check"], "node scripts/check-knip-baseline.js")
  assert.equal(scripts["types:check"], "node scripts/check-types.js")
})

test("package scripts invoked by CI retain effective verification commands", () => {
  const { scripts } = JSON.parse(readFileSync(PACKAGE_PATH, "utf8"))
  assert.deepEqual(validatePackageScripts(scripts), [])
})

test("no-op and swallowed-error package script mutations are rejected", () => {
  const { scripts } = JSON.parse(readFileSync(PACKAGE_PATH, "utf8"))
  const gatedScripts = [
    "lint",
    "format:check",
    "test:src",
    "test:scripts",
    "test:ops",
    "test:research",
    "build",
    "knip:check",
    "types:check",
    "test:e2e",
    "test:e2e:run",
  ]

  for (const name of gatedScripts) {
    const noOp = { ...scripts, [name]: "echo fake" }
    assert.ok(
      validatePackageScripts(noOp).some((problem) => problem.includes(name)),
      `${name} no-op must be rejected`,
    )
  }

  assert.ok(
    validatePackageScripts({ ...scripts, "test:src": "node --test src/**/*.test.js" }).some(
      (problem) => problem.includes("test:src"),
    ),
    "source test globs must stay quoted so the shell cannot expand them before Node",
  )

  for (const [name, bypass] of [
    ["lint", "eslint || true"],
    ["format:check", "prettier --check .; exit 0"],
    ["build", "vite build >/dev/null || true"],
    ["test:e2e", "pnpm run build && playwright test || true"],
  ]) {
    const mutated = { ...scripts, [name]: bypass }
    assert.ok(
      validatePackageScripts(mutated).some((problem) => problem.includes(name)),
      `${name} bypass must be rejected`,
    )
  }
})

const readE2eWorkflow = () => {
  assert.ok(existsSync(E2E_WORKFLOW_PATH), ".github/workflows/e2e.yaml must exist")
  const source = readFileSync(E2E_WORKFLOW_PATH, "utf8")
  return { source, workflow: parse(source) }
}

test("the e2e workflow is read-only, runs in forks and pins its actions", () => {
  const { source, workflow } = readE2eWorkflow()

  assert.deepEqual(workflow.on.pull_request.branches, ["main"])
  assert.deepEqual(workflow.permissions, { contents: "read" })
  assert.doesNotMatch(source, /secrets\./)
  assert.doesNotMatch(source, /github\.repository\s*==/)
  assert.doesNotMatch(source, /continue-on-error/)
  for (const job of Object.values(workflow.jobs)) {
    for (const step of stepsOf(job)) {
      if (step.uses) {
        assert.match(step.uses.split(" ", 1)[0], PINNED_ACTION)
      }
    }
  }
})

test("the e2e workflow installs the pinned browser and runs one verified pass or the stability check", () => {
  const { workflow } = readE2eWorkflow()
  const commands = new Set(runCommands(workflow.jobs.e2e_shards))
  const { devDependencies } = JSON.parse(readFileSync(PACKAGE_PATH, "utf8"))
  const browserVerification = stepsOf(workflow.jobs.e2e_shards).find(
    (step) => step.name === "Verify pinned Playwright browser image",
  )

  assert.ok(commands.has("pnpm install --frozen-lockfile"))
  assert.equal(devDependencies["@playwright/test"], "1.63.0")
  assert.equal(
    workflow.jobs.e2e_shards.container.image,
    "mcr.microsoft.com/playwright:v1.63.0-noble@sha256:eff16c30e6f3f4af0a03fa4b706120d5e9b0891c344a27d64559aff5900a4a27",
  )
  assert.ok(browserVerification, "the pinned image browser must be verified before tests run")
  assert.match(browserVerification.run, /ldd/u)
  assert.match(browserVerification.run, /CHROMIUM_DEPENDENCIES=FAIL/u)
  assert.ok(!commands.has("pnpm exec playwright install --with-deps chromium"))
  const e2eSteps = stepsOf(workflow.jobs.e2e_shards)
  const singleRunStep = e2eSteps.find((step) => step.run?.trim() === "pnpm test:e2e")
  const stabilityStep = e2eSteps.find((step) => step.run?.trim() === "pnpm test:e2e:stability")
  assert.ok(singleRunStep, "pull requests must run the verified suite once")
  assert.match(singleRunStep.if ?? "", /github\.event_name != 'workflow_dispatch'/u)
  assert.ok(stabilityStep, "manual dispatch must keep the three-run stability check")
  assert.match(stabilityStep.if ?? "", /github\.event_name == 'workflow_dispatch'/u)
})

test("the Article Intelligence Reader job builds both flag states before serving the production bundle", () => {
  const { workflow } = readE2eWorkflow()
  const steps = stepsOf(workflow.jobs.article_intelligence_reader)
  const defaultBuildIndex = steps.findIndex(
    (step) =>
      step.name === "Build Reader with AI disabled by default" && step.run?.trim() === "pnpm build",
  )
  const enabledBuildIndex = steps.findIndex(
    (step) =>
      step.name === "Build Reader with explicit AI enablement" && step.run?.trim() === "pnpm build",
  )
  const defaultTestIndex = steps.findIndex(
    (step) => step.name === "Run Article Intelligence Reader scenarios",
  )
  const enabledTestIndex = steps.findIndex(
    (step) => step.name === "Run AI-enabled Reader scenarios",
  )
  const playwrightConfig = readFileSync(
    new URL("../tests/aux/playwright/playwright.article-intelligence.config.js", import.meta.url),
    "utf8",
  )

  assert.notEqual(defaultBuildIndex, -1, "the default-off Reader bundle must be built")
  assert.notEqual(enabledBuildIndex, -1, "the explicitly enabled Reader bundle must be built")
  assert.notEqual(defaultTestIndex, -1, "the default-off Reader scenarios must run")
  assert.notEqual(enabledTestIndex, -1, "the AI-enabled Reader scenarios must run")
  assert.equal(steps[enabledBuildIndex].env?.VITE_ARTICLE_INTELLIGENCE_ENABLED, "1")
  assert.equal(steps[enabledTestIndex].env?.VITE_ARTICLE_INTELLIGENCE_ENABLED, "1")
  assert.ok(defaultBuildIndex < defaultTestIndex)
  assert.ok(defaultTestIndex < enabledBuildIndex)
  assert.ok(enabledBuildIndex < enabledTestIndex)
  assert.match(playwrightConfig, /pnpm exec vite --host 127\.0\.0\.1 --port/u)
  assert.doesNotMatch(playwrightConfig, /start-app-server\.js/u)
})

test("failed E2E runs upload only their invocation-scoped diagnostics", () => {
  const { workflow } = readE2eWorkflow()
  const steps = stepsOf(workflow.jobs.e2e_shards)
  const upload = steps.find((step) => step.name === "Upload synthetic E2E diagnostics")

  assert.ok(upload, "the failed run must preserve diagnostic evidence")
  assert.equal(upload.if, "${{ failure() }}")
  assert.equal(upload.uses, "actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9")
  assert.deepEqual(upload.with, {
    name: "synthetic-e2e-diagnostics-${{ matrix.shard }}-${{ github.run_id }}-${{ github.run_attempt }}",
    path: "test-results/verified-e2e/",
    "if-no-files-found": "ignore",
    "retention-days": 3,
  })
  assert.equal(upload["continue-on-error"], undefined)
})

test("the e2e scripts exist and Playwright stays pinned", () => {
  const { scripts, devDependencies } = JSON.parse(readFileSync(PACKAGE_PATH, "utf8"))

  assert.equal(scripts["test:e2e"], "node scripts/build-and-run-e2e.js")
  assert.equal(scripts["test:e2e:run"], "node scripts/run-verified-e2e.js")
  assert.equal(scripts["test:e2e:stability"], "node scripts/build-and-run-e2e.js --stability")
  assert.match(devDependencies["@playwright/test"], /^\d+\.\d+\.\d+$/, "pin an exact version")
})

test("the loaded Playwright config binds the inventory reporter implementation exactly once", () => {
  assert.deepEqual(
    validateInventoryReporterBinding(playwrightConfig, EXPECTED_INVENTORY_REPORTER_PATH),
    [],
  )
})

test("disabling the active reporter is rejected even when its filename remains as a comment", () => {
  const withoutReporter = {
    ...playwrightConfig,
    reporter: playwrightConfig.reporter.filter((reporter) => {
      const target = Array.isArray(reporter) ? reporter[0] : reporter
      return target !== EXPECTED_INVENTORY_REPORTER_PATH
    }),
    comment: EXPECTED_INVENTORY_REPORTER_PATH,
  }

  assert.match(
    validateInventoryReporterBinding(withoutReporter, EXPECTED_INVENTORY_REPORTER_PATH).join("\n"),
    /bind the inventory reporter exactly once/,
  )
})

const WORKFLOW_FILES = [
  [".github/workflows/quality.yaml", readWorkflow],
  [".github/workflows/e2e.yaml", readE2eWorkflow],
]
const ALLOWED_TRIGGERS = new Set(["pull_request", "push"])
const FORBIDDEN_TRIGGER_FILTERS = [
  "paths",
  "paths-ignore",
  "branches-ignore",
  "tags",
  "tags-ignore",
]
const FORBIDDEN_COMMAND_PATTERNS = [/\|\|\s*true/, /;\s*true\b/, /set\s+\+e/, /\bexit\s+0\b/]
const FORBIDDEN_SOURCE_PATTERNS = [
  [/\bsecrets\b/, "secrets"],
  [/github\.repository/, "a repository guard or repository context"],
  [/pull_request_target/, "pull_request_target"],
]

const withoutComments = (source) => source.replaceAll(/(^|\s)#.*$/gm, "")

const jobsAndSteps = (workflow) =>
  Object.entries(workflow.jobs).flatMap(([name, job]) => [
    [`job ${name}`, job],
    ...stepsOf(job).map((step, index) => [`job ${name} step ${index + 1}`, step]),
  ])

// The two scenario gates are mutually exclusive by event: pull requests run the single verified
// pass and manual dispatch runs the three-run stability check. Exactly one of them runs per event.
const SCENARIO_GATE_CONDITIONS = {
  "Run the e2e scenarios (single verified run)": "${{ github.event_name != 'workflow_dispatch' }}",
  "Run the e2e scenarios (three-run stability)": "${{ github.event_name == 'workflow_dispatch' }}",
}

for (const [file, read] of WORKFLOW_FILES) {
  test(`${file}: no gate can be skipped or ignored; only E2E diagnostics may be conditional`, () => {
    const { workflow } = read()

    for (const [where, node] of jobsAndSteps(workflow)) {
      const allowedDiagnosticUpload =
        file === ".github/workflows/e2e.yaml" &&
        [
          "Upload synthetic E2E diagnostics",
          "Upload Article Intelligence Reader diagnostics",
        ].includes(node.name)
      const scenarioGate =
        file === ".github/workflows/e2e.yaml" && node.name in SCENARIO_GATE_CONDITIONS
      const shardReceipt =
        file === ".github/workflows/e2e.yaml" && node.name === "Upload the shard receipt"
      const mergeJob = Object.keys(E2E_MERGE_JOBS).some(
        (name) => isE2eMergeJob(file, name) && where === `job ${name}`,
      )
      const aggregateJob =
        file === ".github/workflows/quality.yaml" && where === `job ${AGGREGATE_JOB}`
      if (allowedDiagnosticUpload) {
        assert.equal(node.if, "${{ failure() }}", `${where} must upload only after a failure`)
      } else if (scenarioGate) {
        assert.equal(
          node.if,
          SCENARIO_GATE_CONDITIONS[node.name],
          `${where} must run only for its event`,
        )
      } else if (shardReceipt || mergeJob) {
        assert.equal(node.if, "${{ !cancelled() }}", `${where} must run even when a shard fails`)
      } else if (aggregateJob) {
        assert.equal(node.if, "always()", `${where} must run even when a gate fails`)
      } else {
        assert.ok(!("if" in node), `${where} must not be conditional`)
      }
      assert.ok(!("continue-on-error" in node), `${where} must not set continue-on-error`)
    }
    for (const [name, job] of Object.entries(workflow.jobs)) {
      if (file === ".github/workflows/quality.yaml" && name === AGGREGATE_JOB) {
        const gated = Object.keys(workflow.jobs).filter((other) => other !== AGGREGATE_JOB)
        assert.deepEqual(
          job.needs.toSorted(),
          gated.toSorted(),
          `job ${AGGREGATE_JOB} must depend on every other quality job`,
        )
      } else if (isE2eMergeJob(file, name)) {
        assert.equal(job.needs, E2E_MERGE_JOBS[name], `job ${name} judges its own shards only`)
      } else {
        assert.ok(!("needs" in job), `job ${name} must not depend on another job`)
      }
      for (const command of runCommands(job)) {
        for (const pattern of FORBIDDEN_COMMAND_PATTERNS) {
          assert.doesNotMatch(command, pattern, `job ${name} must not swallow failures`)
        }
      }
    }
  })

  test(`${file}: only pull request and push triggers, without path or tag filters`, () => {
    const { workflow } = read()
    const allowedTriggers =
      file === ".github/workflows/e2e.yaml"
        ? new Set([...ALLOWED_TRIGGERS, "workflow_dispatch"])
        : ALLOWED_TRIGGERS

    for (const trigger of Object.keys(workflow.on)) {
      assert.ok(allowedTriggers.has(trigger), `unexpected trigger ${trigger}`)
      for (const filter of FORBIDDEN_TRIGGER_FILTERS) {
        assert.ok(!(filter in (workflow.on[trigger] ?? {})), `${trigger} must not use ${filter}`)
      }
    }
    if (file === ".github/workflows/e2e.yaml") {
      assert.equal(workflow.on.workflow_dispatch.inputs.source_sha.required, true)
      for (const [name, job] of Object.entries(workflow.jobs)) {
        const checkout = stepsOf(job).find((step) => step.name === "Checkout code")
        assert.equal(checkout.with.ref, "${{ inputs.source_sha || github.sha }}")
        // Only a container sees the checkout as another user's directory.
        assert.equal(
          stepsOf(job).some((step) => step.name === "Trust this ephemeral checkout for hook setup"),
          !isE2eMergeJob(file, name),
        )
      }
    }
  })

  test(`${file}: no secrets, repository guards or privileged triggers anywhere in the source`, () => {
    const code = withoutComments(read().source)

    for (const [pattern, label] of FORBIDDEN_SOURCE_PATTERNS) {
      assert.doesNotMatch(code, pattern, `the workflow must not reference ${label}`)
    }
  })

  test(`${file}: the Node version of every job is the one that is declared`, () => {
    const { workflow } = read()

    for (const [name, job] of Object.entries(workflow.jobs)) {
      const matrix = job.strategy?.matrix
      const sharded = file === ".github/workflows/e2e.yaml" && matrix !== undefined
      if (matrix) {
        assert.deepEqual(
          Object.keys(matrix),
          [sharded ? "shard" : "node-version"],
          `job ${name}: no exclude/include`,
        )
      }
      const setups = stepsOf(job).filter((step) => step.uses?.startsWith("actions/setup-node@"))
      if (
        name === "python" ||
        (file === ".github/workflows/quality.yaml" && name === AGGREGATE_JOB)
      ) {
        assert.equal(setups.length, 0, `job ${name} must not set up Node`)
        continue
      }
      assert.equal(setups.length, 1, `job ${name} must set up Node once`)
      const expected = matrix && !sharded ? "${{ matrix.node-version }}" : "22"
      assert.equal(String(setups[0].with["node-version"]), expected, `job ${name} Node version`)
    }
  })
}

const readLibraryAudit = () => {
  assert.ok(existsSync(LIBRARY_AUDIT_PATH), ".github/workflows/library-audit.yaml must exist")
  const source = readFileSync(LIBRARY_AUDIT_PATH, "utf8")
  return { source, workflow: parse(source) }
}

// Every requirements file of a service that ships, i.e. of a folder under services/ that has a
// Dockerfile. The audit-python job must list each of them.
const REQUIREMENTS_FILE_NAME = /^requirements[^/]*\.(txt|lock)$/
const isPinLine = (line) => /^[a-zA-Z0-9_.-]+==/.test(line)
const shippedRequirementsFiles = () => {
  const files = []
  for (const entry of readdirSync(SERVICES_PATH, { withFileTypes: true })) {
    if (!entry.isDirectory()) {
      continue
    }
    const dir = new URL(`../services/${entry.name}/`, import.meta.url)
    if (!existsSync(new URL("Dockerfile", dir))) {
      continue
    }
    for (const name of readdirSync(dir)) {
      if (REQUIREMENTS_FILE_NAME.test(name)) {
        files.push(`services/${entry.name}/${name}`)
      }
    }
  }
  return files.toSorted()
}

test("the weekly library audit is read-only, pinned and fails on a serious notice in both halves", () => {
  const { source, workflow } = readLibraryAudit()
  const npmJob = workflow.jobs.audit
  const pythonJob = workflow.jobs["audit-python"]

  assert.equal(workflow.on.schedule.length, 1)
  assert.ok(workflow.on.pull_request.paths.includes("pnpm-lock.yaml"))
  assert.ok(workflow.on.pull_request.paths.includes("services/**/requirements*.txt"))
  assert.deepEqual(workflow.permissions, { contents: "read" })
  assert.doesNotMatch(source, /secrets\.|continue-on-error|\|\| true/)
  for (const job of [npmJob, pythonJob]) {
    assert.equal(job.permissions, undefined)
    assert.ok([job, ...stepsOf(job)].every((node) => node.if === undefined))
    for (const step of stepsOf(job).filter((step) => step.uses)) {
      assert.match(step.uses, PINNED_ACTION)
    }
  }
  // The npm half is unchanged: one command that fails on a high or critical notice.
  assert.deepEqual(runCommands(npmJob), ["pnpm audit --prod --audit-level high"])
  // The Python half audits each requirements file of a shipping service with the pinned tool.
  assert.ok(pythonJob, "library-audit.yaml must have an audit-python job")
  assert.deepEqual(runCommands(pythonJob), [
    "python -m pip install --disable-pip-version-check --require-hashes --requirement .github/workflows/library-audit-python-requirements.txt",
    [
      "ignore_args=()",
      'while IFS= read -r line || [[ -n "$line" ]]; do',
      "  case \"$line\" in ''|'#'*) continue ;; esac",
      '  last_day="${line##* }"',
      '  if [[ "$(date -u -d "$last_day" +%F)" != "$last_day" ]]; then echo "No valid last day: $line"; exit 1; fi',
      '  if [[ "$last_day" < "$(date -u +%F)" ]]; then echo "Expired: $line"; continue; fi',
      '  ignore_args+=(--ignore-vuln "${line%% *}")',
      "done < .github/workflows/library-audit-python-exceptions.txt",
      'sed \'s/+cpu//\' "${{ matrix.file }}" > "$RUNNER_TEMP/requirements.txt"',
      "for attempt in 1 2 3; do",
      "  answer=0",
      '  python -m pip_audit --progress-spinner off --strict --disable-pip --no-deps --requirement "$RUNNER_TEMP/requirements.txt" "${ignore_args[@]}" 2> "$RUNNER_TEMP/audit-errors.txt" || answer=$?',
      '  cat "$RUNNER_TEMP/audit-errors.txt" >&2',
      '  if [[ "$attempt" == 3 ]] || ! grep -q \'^Traceback\' "$RUNNER_TEMP/audit-errors.txt"; then break; fi',
      "  sleep $((attempt * 10))",
      "done",
      'exit "$answer"',
    ].join("\n"),
  ])
})

test("the Python half of the weekly audit lists every requirements file of a shipping service", () => {
  const { workflow } = readLibraryAudit()
  const job = workflow.jobs["audit-python"]

  assert.ok(job, "library-audit.yaml must have an audit-python job")
  assert.equal(job.strategy["fail-fast"], false, "one flawed file must not cancel the others")
  const audited = job.strategy.matrix.file.toSorted()
  assert.deepEqual(audited, shippedRequirementsFiles())
})

test("the Python audit tool is hash-pinned and its exceptions carry an id, a reason and a date", () => {
  const toolLines = readFileSync(LIBRARY_AUDIT_TOOL_PATH, "utf8").split("\n")
  const pins = toolLines.filter((line) => isPinLine(line))

  assert.ok(
    pins.some((line) => line.startsWith("pip-audit==")),
    "pip-audit itself must be pinned",
  )
  for (const [index, pin] of pins.entries()) {
    const next = pins[index + 1]
    const block = toolLines.slice(
      toolLines.indexOf(pin) + 1,
      next === undefined ? undefined : toolLines.indexOf(next),
    )
    assert.ok(
      block.some((line) => line.includes("--hash=sha256:")),
      `${pin} must carry at least one --hash=sha256: line`,
    )
  }

  const exceptions = readFileSync(LIBRARY_AUDIT_EXCEPTIONS_PATH, "utf8")
  for (const line of exceptions.split("\n")) {
    if (!line || line.startsWith("#")) {
      continue
    }
    assert.match(
      line,
      /^(GHSA|CVE|PYSEC)-\S+ .+ \d{4}-\d{2}-\d{2}$/,
      `an exception is one line with the advisory id, the reason and a date: ${line}`,
    )
  }
})
