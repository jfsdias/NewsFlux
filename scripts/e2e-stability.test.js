import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import process from "node:process"
import test from "node:test"
import { fileURLToPath } from "node:url"

// eslint-disable-next-line import/no-relative-parent-imports -- these tests exercise E2E package modules through the import map.
import InventoryReporter from "#e2e/reporters/inventory-reporter.js"
// eslint-disable-next-line import/no-relative-parent-imports -- these tests exercise E2E package modules through the import map.
import { E2E_SCENARIO_CONTRACT_VERSION, EXPECTED_SCENARIOS } from "#e2e/scenario-contract.js"

import { compareRuns, evaluateRuns, parseShard, validateInventory } from "./e2e-stability.js"

const scenario = (id, state) => ({ id, state })
const SMALL_CONTRACT = [
  { id: "A", state: "PASSED" },
  { id: "B", state: "KNOWN_DEFECT" },
]
let inventorySequence = 0
const inventory = (scenarios, runId = `unit-run-${++inventorySequence}`) => {
  const rows = scenarios.map(({ id, state }) => ({
    id,
    title: `${id}: simulated scenario`,
    file: "simulated.spec.js",
    durationMs: 0,
    state,
    note: "",
  }))
  const counts = {}
  for (const { state } of rows) {
    counts[state] = (counts[state] ?? 0) + 1
  }
  return {
    version: E2E_SCENARIO_CONTRACT_VERSION,
    runId,
    counts,
    scenarios: rows,
    contractProblems: [],
  }
}
const run = (scenarios) => inventory(scenarios)
const completeSmallInventory = (runId) =>
  inventory([scenario("A", "PASSED"), scenario("B", "KNOWN_DEFECT")], runId)
const executionRun = (
  index,
  { runId = `run-${index}`, inventoryPath = `/tmp/${runId}.json`, exitCode = 0 } = {},
) => {
  const sourceSha = "a".repeat(40)
  const buildIntegrityDigest = `sha256:${"b".repeat(64)}`
  const buildFileCount = 2
  const runtime = {
    nodeVersion: "v22.22.0",
    pnpmVersion: "11.21.0",
    playwrightVersion: "1.63.0",
    chromiumVersionOrRevision: "Chromium 153.0.8010.12",
  }
  const appServer = { runId, sourceSha, buildIntegrityDigest, buildFileCount }

  return {
    verified: true,
    runId,
    inventoryPath,
    summaryPath: `/tmp/${runId}-summary.json`,
    exitCode,
    signal: null,
    spawnError: undefined,
    inventory: completeSmallInventory(runId),
    provenance: {
      gate: "PASS",
      runId,
      sourceSha,
      sourceTreeSha: "c".repeat(40),
      testSourceSha: sourceSha,
      buildSourceSha: sourceSha,
      buildIntegrityDigest,
      buildFileCount,
      runtime,
      appServer,
    },
  }
}
const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")

const withoutReporterOutput = (action) => {
  const { error, log } = console
  console.error = () => {}
  console.log = () => {}
  try {
    return action()
  } finally {
    console.error = error
    console.log = log
  }
}

test("identical runs without failures are stable", () => {
  const result = compareRuns(
    [
      run([scenario("A", "PASSED"), scenario("B", "KNOWN_DEFECT")]),
      run([scenario("A", "PASSED"), scenario("B", "KNOWN_DEFECT")]),
      run([scenario("A", "PASSED"), scenario("B", "KNOWN_DEFECT")]),
    ],
    SMALL_CONTRACT,
  )

  assert.equal(result.stable, true)
  assert.deepEqual(result.problems, [])
})

test("a scenario that changes state between runs is flaky", () => {
  const result = compareRuns(
    [
      run([scenario("A", "PASSED")]),
      run([scenario("A", "FAILED")]),
      run([scenario("A", "PASSED")]),
    ],
    [{ id: "A", state: "PASSED" }],
  )

  assert.equal(result.stable, false)
  assert.match(result.problems.join("\n"), /A.*PASSED.*FAILED/)
})

test("a scenario that fails in every run is reported as failing, not stable", () => {
  const result = compareRuns(
    [
      run([scenario("A", "FAILED")]),
      run([scenario("A", "FAILED")]),
      run([scenario("A", "FAILED")]),
    ],
    [{ id: "A", state: "PASSED" }],
  )

  assert.equal(result.stable, false)
  assert.match(result.problems.join("\n"), /A.*FAILED/)
})

test("a scenario missing from one run is reported", () => {
  const result = compareRuns(
    [
      run([scenario("A", "PASSED"), scenario("B", "PASSED")]),
      run([scenario("A", "PASSED")]),
      run([scenario("A", "PASSED"), scenario("B", "PASSED")]),
    ],
    [
      { id: "A", state: "PASSED" },
      { id: "B", state: "PASSED" },
    ],
  )

  assert.equal(result.stable, false)
  assert.match(result.problems.join("\n"), /B.*missing/)
})

test("fewer than three runs cannot establish stability", () => {
  const result = compareRuns(
    [run([scenario("A", "PASSED")]), run([scenario("A", "PASSED")])],
    [{ id: "A", state: "PASSED" }],
  )

  assert.equal(result.stable, false)
  assert.match(result.problems.join("\n"), /at least 3 runs/)
})

test("contract preserves the 69 baseline identities and unique reviewed additions", () => {
  assert.equal(
    EXPECTED_SCENARIOS.filter(
      ({ id }) =>
        !/^NF-E0[235]-[0-9]+B?$/u.test(id) &&
        !/^CARD-QUICK-ACTIONS-01-1[678]$/u.test(id) &&
        !id.startsWith("NF-FETCH-") &&
        !id.startsWith("NF-DISCOVERY-3-") &&
        !id.startsWith("NF-READING-3-") &&
        id !== "NF-DOI-1" &&
        id !== "NF-PWA-FOREGROUND-1" &&
        id !== "BULK-01C-9" &&
        id !== "BULK-01C-10" &&
        !id.startsWith("NF-E01-") &&
        !id.startsWith("NF-0301-") &&
        !id.startsWith("NF-0903-") &&
        !id.startsWith("NF-0904-") &&
        !id.startsWith("NF-0905-") &&
        !id.startsWith("NF-VISUAL-") &&
        !id.startsWith("MOBILE-LIST-") &&
        !id.startsWith("NF-R4-") &&
        !id.startsWith("NF-READER-BAR-") &&
        !id.startsWith("NF-RTHEME-") &&
        !id.startsWith("NF-READER-EXTRAS-") &&
        !id.startsWith("NF-0402-LOADED-") &&
        !id.startsWith("HOME-ESS-") &&
        !id.startsWith("MOBILE-SETTINGS-") &&
        !id.startsWith("MOBILE-SOURCES-") &&
        !id.startsWith("MOBILE-RESTYLE-") &&
        !id.startsWith("NF-STORY-") &&
        !id.startsWith("NF-0402-COVERAGE-") &&
        !id.startsWith("NF-0403-") &&
        !id.startsWith("WIDE-SPLIT-") &&
        !id.startsWith("DUO-BOOK-") &&
        !id.startsWith("DUO-SPLIT-") &&
        !id.startsWith("WIDE-SOURCES-") &&
        !id.startsWith("NF-MUTE-") &&
        !id.startsWith("READ-SCROLL-") &&
        !id.startsWith("FOLD-PLACE-") &&
        !id.startsWith("READER-STRIP-") &&
        !id.startsWith("EDITORIAL-") &&
        !id.startsWith("PROMINENCE-") &&
        !id.startsWith("PROMINENCE-SRV-") &&
        !id.startsWith("PROMINENCE-AFF-") &&
        !id.startsWith("AI-TAP-") &&
        !id.startsWith("SKIP-LINK-") &&
        !id.startsWith("DUP-GRID-") &&
        !id.startsWith("SAME-STORY-") &&
        !id.startsWith("SAME-SERVER-") &&
        !id.startsWith("SAME-READ-") &&
        !id.startsWith("STATUS-LABELS-") &&
        !id.startsWith("MORNING-") &&
        !id.startsWith("MAGAZINE-") &&
        !id.startsWith("READER-HOLD-") &&
        !id.startsWith("READER-SUMMARIZE-") &&
        !id.startsWith("CATCH-UP-") &&
        !id.startsWith("MODERN-LIST-") &&
        !id.startsWith("IMMERSIVE-") &&
        !id.startsWith("DISCOVER-") &&
        !id.startsWith("ON-DEVICE-") &&
        !id.startsWith("WORDS-") &&
        !id.startsWith("READ-GESTURE-") &&
        !id.startsWith("LIST-SCROLL-") &&
        !id.startsWith("AUDIT-FIX-") &&
        !id.startsWith("AUDIT-READER-") &&
        !id.startsWith("AUDIT-SET-") &&
        !id.startsWith("LISTS-FINAL-") &&
        !id.startsWith("AUDIT-R2-") &&
        !id.startsWith("FULL-HEADLINES-") &&
        !id.startsWith("SETTINGS-TABS-") &&
        !id.startsWith("SETTINGS-PANES-") &&
        !id.startsWith("LIST-ROOM-") &&
        !id.startsWith("LIST-META-") &&
        !id.startsWith("SIM-PROFILE-") &&
        !id.startsWith("DUO-NAV-") &&
        !id.startsWith("RESILIENT-") &&
        !id.startsWith("NF-0503-") &&
        !id.startsWith("FEED-TRIAGE-") &&
        !id.startsWith("NF-0601-") &&
        !id.startsWith("BAR-PILL-") &&
        !id.startsWith("BAR-PICK-") &&
        !id.startsWith("NF-0907-") &&
        !id.startsWith("NF-0702-") &&
        !id.startsWith("NF-0502-") &&
        !id.startsWith("LIST-DATE-") &&
        !id.startsWith("PANORAMA-SCOPE-") &&
        !id.startsWith("WHOLE-NAME-") &&
        !id.startsWith("OFFLINE-OFF-") &&
        !id.startsWith("OFFLINE-REOPEN-") &&
        !id.startsWith("OFFLINE-WEAK-") &&
        !id.startsWith("READER-MEDIA-") &&
        !id.startsWith("READER-PHOTO-") &&
        !id.startsWith("BACK-CLOSES-") &&
        !id.startsWith("READER-VIDEO-") &&
        !id.startsWith("SECURITY-HEADERS-") &&
        !id.startsWith("AT-REST-") &&
        !id.startsWith("TOUCH-SIZE-") &&
        !id.startsWith("SHARE-SELECTED-") &&
        !id.startsWith("VISUAL-CLOSE-") &&
        !id.startsWith("NOT-NEWS-") &&
        !id.startsWith("READER-FIT-") &&
        !id.startsWith("READER-STYLE-") &&
        !id.startsWith("CLOCK-BAND-") &&
        !id.startsWith("LIST-COVER-") &&
        !id.startsWith("FEED-MAG-") &&
        !id.startsWith("HOME-SKEL-") &&
        !id.startsWith("HOME-RANK-RETRY-") &&
        !id.startsWith("READER-TRACKING-") &&
        !id.startsWith("LARGE-TEXT-") &&
        !id.startsWith("HIGHLIGHT-") &&
        !id.startsWith("READER-CHIPS-") &&
        !id.startsWith("FLICK-TAP-") &&
        !id.startsWith("DUO-HOME-") &&
        !id.startsWith("DUO-CATCH-") &&
        !id.startsWith("DUO-STRIP-") &&
        !id.startsWith("HOME-LEAD-") &&
        !id.startsWith("HOME-REFRESH-") &&
        !id.startsWith("NEXT-SOURCE-") &&
        !id.startsWith("LIST-EXCERPT-") &&
        !id.startsWith("LIST-WIDE-") &&
        !id.startsWith("LIST-NAME-") &&
        !id.startsWith("UNDO-STAY-") &&
        !id.startsWith("AUDIT-LISTS-") &&
        !id.startsWith("OPEN-AT-ONCE-") &&
        !id.startsWith("SOURCES-FIRST-") &&
        !id.startsWith("STORY-PAGE-") &&
        !id.startsWith("OPEN-DUO-") &&
        !id.startsWith("LEFTOVERS-") &&
        id !== "MAGAZINE-PHOTO-1" &&
        !id.startsWith("AUDIT-REST-") &&
        !id.startsWith("LIST-WORDS-") &&
        !id.startsWith("MEASURED-") &&
        !id.startsWith("CHOICES-"),
    ).length,
    69,
  )
  assert.equal(new Set(EXPECTED_SCENARIOS.map(({ id }) => id)).size, EXPECTED_SCENARIOS.length)
  assert.ok(EXPECTED_SCENARIOS.every(({ id, state }) => id && state))
})

test("BULK-01C increments the scenario contract with all approved scenarios passing", () => {
  const states = {}
  for (const { state } of EXPECTED_SCENARIOS) {
    states[state] = (states[state] ?? 0) + 1
  }

  assert.equal(E2E_SCENARIO_CONTRACT_VERSION, 191)
  assert.equal(EXPECTED_SCENARIOS.filter(({ id }) => id.startsWith("CHOICES-")).length, 11)
  assert.equal(EXPECTED_SCENARIOS.filter(({ id }) => id.startsWith("MEASURED-")).length, 2)
  assert.equal(EXPECTED_SCENARIOS.filter(({ id }) => id.startsWith("AUDIT-REST-")).length, 39)
  assert.equal(EXPECTED_SCENARIOS.filter(({ id }) => id.startsWith("LIST-WORDS-")).length, 3)
  assert.equal(EXPECTED_SCENARIOS.filter(({ id }) => id.startsWith("RESILIENT-")).length, 3)
  assert.equal(EXPECTED_SCENARIOS.filter(({ id }) => id.startsWith("STORY-PAGE-")).length, 38)
  assert.equal(
    EXPECTED_SCENARIOS.filter(
      ({ id }) =>
        id.startsWith("PROMINENCE-") &&
        !id.startsWith("PROMINENCE-SRV-") &&
        !id.startsWith("PROMINENCE-AFF-"),
    ).length,
    8,
  )
  assert.equal(EXPECTED_SCENARIOS.filter(({ id }) => id.startsWith("PROMINENCE-SRV-")).length, 5)
  for (const id of [
    "PROMINENCE-SRV-1",
    "PROMINENCE-SRV-2",
    "PROMINENCE-SRV-3",
    "PROMINENCE-SRV-4",
    "PROMINENCE-SRV-5",
  ]) {
    assert.equal(EXPECTED_SCENARIOS.find((scenario) => scenario.id === id)?.state, "PASSED")
  }
  assert.equal(EXPECTED_SCENARIOS.filter(({ id }) => id.startsWith("PROMINENCE-AFF-")).length, 4)
  for (const id of [
    "PROMINENCE-AFF-1",
    "PROMINENCE-AFF-2",
    "PROMINENCE-AFF-3",
    "PROMINENCE-AFF-4",
  ]) {
    assert.equal(EXPECTED_SCENARIOS.find((scenario) => scenario.id === id)?.state, "PASSED")
  }
  assert.equal(EXPECTED_SCENARIOS.filter(({ id }) => id.startsWith("NF-0503-")).length, 4)
  assert.equal(EXPECTED_SCENARIOS.find(({ id }) => id === "NF-0503-DUO-OPEN-FOLD")?.state, "PASSED")
  for (const id of ["NF-FETCH-1", "NF-FETCH-2"]) {
    assert.equal(EXPECTED_SCENARIOS.find((scenario) => scenario.id === id)?.state, "PASSED")
  }
  for (const id of ["NF-READING-3-466", "NF-READING-3-884"]) {
    assert.equal(EXPECTED_SCENARIOS.find((scenario) => scenario.id === id)?.state, "PASSED")
  }
  assert.equal(EXPECTED_SCENARIOS.find((scenario) => scenario.id === "NF-DOI-1")?.state, "PASSED")
  assert.equal(
    EXPECTED_SCENARIOS.find((scenario) => scenario.id === "NF-PWA-FOREGROUND-1")?.state,
    "PASSED",
  )
  assert.equal(EXPECTED_SCENARIOS.filter(({ id }) => id.startsWith("NF-E01-")).length, 15)
  assert.equal(EXPECTED_SCENARIOS.filter(({ id }) => id.startsWith("NF-0301-")).length, 4)
  assert.equal(EXPECTED_SCENARIOS.filter(({ id }) => id.startsWith("NF-0903-")).length, 5)
  assert.equal(EXPECTED_SCENARIOS.filter(({ id }) => id.startsWith("NF-0904-")).length, 8)
  assert.equal(EXPECTED_SCENARIOS.filter(({ id }) => id.startsWith("NF-VISUAL-")).length, 7)
  assert.equal(EXPECTED_SCENARIOS.filter(({ id }) => id.startsWith("MOBILE-LIST-")).length, 28)
  assert.equal(EXPECTED_SCENARIOS.filter(({ id }) => id.startsWith("NF-R4-")).length, 4)
  assert.equal(EXPECTED_SCENARIOS.filter(({ id }) => id.startsWith("NF-READER-BAR-")).length, 2)
  assert.equal(EXPECTED_SCENARIOS.filter(({ id }) => id.startsWith("NF-RTHEME-")).length, 3)
  assert.equal(EXPECTED_SCENARIOS.filter(({ id }) => id.startsWith("NF-READER-EXTRAS-")).length, 2)
  assert.equal(EXPECTED_SCENARIOS.filter(({ id }) => id.startsWith("HOME-ESS-")).length, 11)
  assert.equal(EXPECTED_SCENARIOS.filter(({ id }) => id.startsWith("MOBILE-SETTINGS-")).length, 7)
  assert.equal(EXPECTED_SCENARIOS.filter(({ id }) => id.startsWith("MOBILE-SOURCES-")).length, 15)
  assert.equal(EXPECTED_SCENARIOS.filter(({ id }) => id.startsWith("SOURCES-FIRST-")).length, 25)
  assert.equal(EXPECTED_SCENARIOS.filter(({ id }) => id.startsWith("WIDE-SPLIT-")).length, 6)
  assert.equal(EXPECTED_SCENARIOS.filter(({ id }) => id.startsWith("DUO-BOOK-")).length, 18)
  assert.equal(EXPECTED_SCENARIOS.filter(({ id }) => id.startsWith("DUO-SPLIT-")).length, 3)
  assert.equal(EXPECTED_SCENARIOS.filter(({ id }) => id.startsWith("WIDE-SOURCES-")).length, 1)
  assert.equal(EXPECTED_SCENARIOS.filter(({ id }) => id.startsWith("NF-MUTE-")).length, 6)
  assert.equal(EXPECTED_SCENARIOS.filter(({ id }) => id.startsWith("FOLD-PLACE-")).length, 5)
  assert.equal(EXPECTED_SCENARIOS.filter(({ id }) => id.startsWith("READ-SCROLL-")).length, 9)
  assert.equal(EXPECTED_SCENARIOS.filter(({ id }) => id.startsWith("EDITORIAL-")).length, 5)
  assert.equal(EXPECTED_SCENARIOS.filter(({ id }) => id.startsWith("AI-TAP-")).length, 1)
  assert.equal(EXPECTED_SCENARIOS.filter(({ id }) => id.startsWith("DUP-GRID-")).length, 1)
  assert.equal(EXPECTED_SCENARIOS.filter(({ id }) => id.startsWith("SAME-STORY-")).length, 6)
  assert.equal(EXPECTED_SCENARIOS.filter(({ id }) => id.startsWith("SAME-SERVER-")).length, 5)
  assert.equal(EXPECTED_SCENARIOS.filter(({ id }) => id.startsWith("SAME-READ-")).length, 4)
  assert.equal(EXPECTED_SCENARIOS.filter(({ id }) => id.startsWith("MORNING-")).length, 8)
  assert.equal(EXPECTED_SCENARIOS.filter(({ id }) => id.startsWith("MAGAZINE-")).length, 20)
  assert.equal(EXPECTED_SCENARIOS.filter(({ id }) => id.startsWith("MORNING-DESK-")).length, 8)
  assert.equal(EXPECTED_SCENARIOS.filter(({ id }) => id.startsWith("HIGHLIGHT-")).length, 13)
  assert.equal(EXPECTED_SCENARIOS.filter(({ id }) => id.startsWith("READER-CHIPS-")).length, 10)
  assert.equal(EXPECTED_SCENARIOS.filter(({ id }) => id.startsWith("FLICK-TAP-")).length, 4)
  assert.equal(EXPECTED_SCENARIOS.filter(({ id }) => id.startsWith("DUO-HOME-")).length, 9)
  assert.equal(EXPECTED_SCENARIOS.filter(({ id }) => id.startsWith("DUO-CATCH-")).length, 5)
  assert.equal(EXPECTED_SCENARIOS.filter(({ id }) => id.startsWith("DUO-STRIP-")).length, 12)
  assert.equal(EXPECTED_SCENARIOS.filter(({ id }) => id.startsWith("CLOCK-BAND-")).length, 11)
  assert.equal(EXPECTED_SCENARIOS.filter(({ id }) => id.startsWith("LIST-COVER-")).length, 13)
  assert.equal(EXPECTED_SCENARIOS.filter(({ id }) => id.startsWith("FEED-MAG-")).length, 28)
  assert.equal(EXPECTED_SCENARIOS.filter(({ id }) => id.startsWith("READER-HOLD-")).length, 17)
  assert.equal(EXPECTED_SCENARIOS.filter(({ id }) => id.startsWith("READER-SUMMARIZE-")).length, 9)
  assert.equal(EXPECTED_SCENARIOS.filter(({ id }) => id.startsWith("CATCH-UP-")).length, 1)
  assert.equal(EXPECTED_SCENARIOS.filter(({ id }) => id.startsWith("MODERN-LIST-")).length, 15)
  assert.equal(EXPECTED_SCENARIOS.filter(({ id }) => id.startsWith("IMMERSIVE-")).length, 22)
  assert.equal(EXPECTED_SCENARIOS.filter(({ id }) => id.startsWith("DISCOVER-")).length, 18)
  assert.equal(EXPECTED_SCENARIOS.filter(({ id }) => id.startsWith("ON-DEVICE-")).length, 6)
  assert.equal(EXPECTED_SCENARIOS.filter(({ id }) => id.startsWith("READ-GESTURE-")).length, 9)
  assert.equal(EXPECTED_SCENARIOS.filter(({ id }) => id.startsWith("WORDS-")).length, 3)
  assert.equal(EXPECTED_SCENARIOS.filter(({ id }) => id.startsWith("LIST-SCROLL-")).length, 6)
  assert.equal(EXPECTED_SCENARIOS.filter(({ id }) => id.startsWith("AUDIT-FIX-")).length, 4)
  assert.equal(EXPECTED_SCENARIOS.filter(({ id }) => id.startsWith("AUDIT-READER-")).length, 39)
  assert.equal(EXPECTED_SCENARIOS.filter(({ id }) => id.startsWith("AUDIT-SET-")).length, 14)
  assert.equal(EXPECTED_SCENARIOS.filter(({ id }) => id.startsWith("LISTS-FINAL-")).length, 6)
  assert.equal(EXPECTED_SCENARIOS.filter(({ id }) => id.startsWith("LIST-ROOM-")).length, 40)
  assert.equal(EXPECTED_SCENARIOS.filter(({ id }) => id.startsWith("LIST-ROOM-3-")).length, 12)
  assert.equal(EXPECTED_SCENARIOS.filter(({ id }) => id.startsWith("LIST-ROOM-4-")).length, 18)
  assert.equal(EXPECTED_SCENARIOS.filter(({ id }) => id.startsWith("LIST-ROOM-5-")).length, 2)
  assert.equal(EXPECTED_SCENARIOS.filter(({ id }) => id.startsWith("AUDIT-R2-")).length, 17)
  assert.equal(EXPECTED_SCENARIOS.filter(({ id }) => id.startsWith("SIM-PROFILE-")).length, 12)
  assert.equal(EXPECTED_SCENARIOS.filter(({ id }) => id.startsWith("FULL-HEADLINES-")).length, 25)
  assert.equal(EXPECTED_SCENARIOS.filter(({ id }) => id.startsWith("SETTINGS-TABS-")).length, 1)
  assert.equal(EXPECTED_SCENARIOS.filter(({ id }) => id.startsWith("SETTINGS-PANES-")).length, 8)
  assert.equal(EXPECTED_SCENARIOS.filter(({ id }) => id.startsWith("LIST-META-")).length, 4)
  assert.equal(EXPECTED_SCENARIOS.filter(({ id }) => id.startsWith("DUO-NAV-")).length, 18)
  assert.equal(EXPECTED_SCENARIOS.filter(({ id }) => id.startsWith("FEED-TRIAGE-")).length, 14)
  assert.equal(EXPECTED_SCENARIOS.filter(({ id }) => id.startsWith("NF-0601-")).length, 6)
  assert.equal(EXPECTED_SCENARIOS.filter(({ id }) => id.startsWith("BAR-PILL-")).length, 9)
  for (const id of [
    "BAR-PILL-1-390",
    "BAR-PILL-2",
    "BAR-PILL-3",
    "BAR-PILL-4-reduced-motion",
    "BAR-PILL-5-black-greys",
    "BAR-PILL-6-label-contrast",
    "BAR-PILL-7-programmatic-scroll",
    "BAR-PILL-8-history-no-pill",
    "BAR-PILL-9-touch-momentum",
  ]) {
    assert.equal(EXPECTED_SCENARIOS.find((scenario) => scenario.id === id)?.state, "PASSED")
  }
  assert.equal(EXPECTED_SCENARIOS.filter(({ id }) => id.startsWith("BAR-PICK-")).length, 10)
  for (const id of [
    "BAR-PICK-1-390",
    "BAR-PICK-2-344",
    "BAR-PICK-3",
    "BAR-PICK-4-limit",
    "BAR-PICK-5-minimum-344",
    "BAR-PICK-6-hidden-active",
    "BAR-PICK-7-corrupt-344",
    "BAR-PICK-8-reach-344",
    "BAR-PICK-9-reach-420",
    "BAR-PICK-10-all-default",
  ]) {
    assert.equal(EXPECTED_SCENARIOS.find((scenario) => scenario.id === id)?.state, "PASSED")
  }
  assert.equal(EXPECTED_SCENARIOS.filter(({ id }) => id.startsWith("NF-0907-")).length, 5)
  for (const id of ["NF-0907-1", "NF-0907-2-420", "NF-0907-3", "NF-0907-4-951", "NF-0907-5"]) {
    assert.equal(EXPECTED_SCENARIOS.find((scenario) => scenario.id === id)?.state, "PASSED")
  }
  assert.equal(EXPECTED_SCENARIOS.filter(({ id }) => id.startsWith("NF-0702-")).length, 5)
  for (const id of [
    "NF-0702-1-420",
    "NF-0702-1-466",
    "NF-0702-1-951",
    "NF-0702-2",
    "NF-0702-3-416",
  ]) {
    assert.equal(EXPECTED_SCENARIOS.find((scenario) => scenario.id === id)?.state, "PASSED")
  }
  assert.equal(EXPECTED_SCENARIOS.filter(({ id }) => id.startsWith("NF-0502-")).length, 6)
  for (const id of [
    "NF-0502-1-420",
    "NF-0502-1-466",
    "NF-0502-1-951",
    "NF-0502-2",
    "NF-0502-3",
    "NF-0502-4",
  ]) {
    assert.equal(EXPECTED_SCENARIOS.find((scenario) => scenario.id === id)?.state, "PASSED")
  }
  assert.equal(EXPECTED_SCENARIOS.filter(({ id }) => id.startsWith("LIST-DATE-")).length, 7)
  for (const id of [
    "LIST-DATE-1-420",
    "LIST-DATE-2-420",
    "LIST-DATE-3-951",
    "LIST-DATE-4-420",
    "LIST-DATE-5-420",
    "LIST-DATE-6-884",
    "LIST-DATE-7-884",
  ]) {
    assert.equal(EXPECTED_SCENARIOS.find((scenario) => scenario.id === id)?.state, "PASSED")
  }
  assert.equal(EXPECTED_SCENARIOS.filter(({ id }) => id.startsWith("PANORAMA-SCOPE-")).length, 3)
  for (const id of ["PANORAMA-SCOPE-1-420", "PANORAMA-SCOPE-2-416", "PANORAMA-SCOPE-3-951"]) {
    assert.equal(EXPECTED_SCENARIOS.find((scenario) => scenario.id === id)?.state, "PASSED")
  }
  assert.equal(EXPECTED_SCENARIOS.filter(({ id }) => id.startsWith("WHOLE-NAME-")).length, 4)
  assert.equal(EXPECTED_SCENARIOS.filter(({ id }) => id.startsWith("OFFLINE-OFF-")).length, 1)
  assert.equal(EXPECTED_SCENARIOS.filter(({ id }) => id.startsWith("OFFLINE-REOPEN-")).length, 6)
  assert.equal(EXPECTED_SCENARIOS.filter(({ id }) => id.startsWith("OFFLINE-WEAK-")).length, 4)
  assert.equal(EXPECTED_SCENARIOS.filter(({ id }) => id.startsWith("READER-MEDIA-")).length, 8)
  assert.equal(EXPECTED_SCENARIOS.filter(({ id }) => id.startsWith("READER-PHOTO-")).length, 9)
  assert.equal(EXPECTED_SCENARIOS.filter(({ id }) => id.startsWith("BACK-CLOSES-")).length, 10)
  assert.equal(EXPECTED_SCENARIOS.filter(({ id }) => id.startsWith("READER-STYLE-")).length, 5)
  assert.equal(EXPECTED_SCENARIOS.filter(({ id }) => id.startsWith("READER-VIDEO-")).length, 2)
  assert.equal(EXPECTED_SCENARIOS.filter(({ id }) => id.startsWith("SECURITY-HEADERS-")).length, 2)
  assert.equal(EXPECTED_SCENARIOS.filter(({ id }) => id.startsWith("AT-REST-")).length, 2)
  assert.equal(EXPECTED_SCENARIOS.filter(({ id }) => id.startsWith("TOUCH-SIZE-")).length, 2)
  assert.equal(EXPECTED_SCENARIOS.filter(({ id }) => id.startsWith("SHARE-SELECTED-")).length, 8)
  assert.equal(EXPECTED_SCENARIOS.filter(({ id }) => id.startsWith("VISUAL-CLOSE-")).length, 7)
  for (const id of [
    "WHOLE-NAME-1-420",
    "WHOLE-NAME-2-420",
    "WHOLE-NAME-3-420",
    "WHOLE-NAME-4-420",
  ]) {
    assert.equal(EXPECTED_SCENARIOS.find((scenario) => scenario.id === id)?.state, "PASSED")
  }
  assert.equal(EXPECTED_SCENARIOS.filter(({ id }) => id.startsWith("HOME-SKEL-")).length, 3)
  assert.equal(EXPECTED_SCENARIOS.filter(({ id }) => id.startsWith("HOME-LEAD-")).length, 7)
  assert.equal(EXPECTED_SCENARIOS.filter(({ id }) => id.startsWith("HOME-REFRESH-")).length, 17)
  assert.equal(EXPECTED_SCENARIOS.filter(({ id }) => id.startsWith("NEXT-SOURCE-")).length, 9)
  assert.equal(EXPECTED_SCENARIOS.filter(({ id }) => id.startsWith("LIST-EXCERPT-")).length, 2)
  assert.equal(EXPECTED_SCENARIOS.filter(({ id }) => id.startsWith("LIST-WIDE-")).length, 3)
  assert.equal(EXPECTED_SCENARIOS.filter(({ id }) => id.startsWith("UNDO-STAY-")).length, 5)
  for (const id of ["HOME-SKEL-1-420", "HOME-SKEL-2-951", "HOME-SKEL-3-616"]) {
    assert.equal(EXPECTED_SCENARIOS.find((scenario) => scenario.id === id)?.state, "PASSED")
  }
  assert.equal(
    EXPECTED_SCENARIOS.find((scenario) => scenario.id === "READER-TRACKING-1-420")?.state,
    "PASSED",
  )
  assert.equal(EXPECTED_SCENARIOS.filter(({ id }) => id.startsWith("LARGE-TEXT-")).length, 3)
  for (const id of ["LARGE-TEXT-1-420", "LARGE-TEXT-2-951", "LARGE-TEXT-3-420"]) {
    assert.equal(EXPECTED_SCENARIOS.find((scenario) => scenario.id === id)?.state, "PASSED")
  }
  assert.equal(EXPECTED_SCENARIOS.filter(({ id }) => id.startsWith("NOT-NEWS-")).length, 18)
  for (const id of [
    "NF-0601-BRIEFING-DUO-CLOSED",
    "NF-0601-AI-OFF",
    "NF-0601-MODEL-UNAVAILABLE",
    "NF-0601-ORIGINAL-LINKS",
    "NF-0601-NO-WRITES",
    "NF-0601-DUO-OPEN-FOLD",
  ]) {
    assert.equal(EXPECTED_SCENARIOS.find((scenario) => scenario.id === id)?.state, "PASSED")
  }
  assert.equal(EXPECTED_SCENARIOS.filter(({ id }) => id.startsWith("NF-0402-COVERAGE-")).length, 1)
  assert.equal(EXPECTED_SCENARIOS.filter(({ id }) => id.startsWith("NF-0403-")).length, 5)
  assert.equal(
    EXPECTED_SCENARIOS.find((scenario) => scenario.id === "SETTINGS-TABS-TOUCH-1")?.state,
    "PASSED",
  )
  assert.deepEqual(states, { PASSED: EXPECTED_SCENARIOS.length })
  for (const id of ["F02-2", "F04-1", "F04-3", "QA-001-884", "QA-001-939"]) {
    assert.equal(EXPECTED_SCENARIOS.find((scenario) => scenario.id === id)?.state, "PASSED")
  }
  assert.equal(EXPECTED_SCENARIOS.find((scenario) => scenario.id === "F06-3")?.state, "PASSED")
  assert.equal(EXPECTED_SCENARIOS.find((scenario) => scenario.id === "F12-10b")?.state, "PASSED")
  assert.equal(EXPECTED_SCENARIOS.find((scenario) => scenario.id === "F15-4")?.state, "PASSED")
  assert.equal(EXPECTED_SCENARIOS.find((scenario) => scenario.id === "NF-E05-1")?.state, "PASSED")
  assert.equal(EXPECTED_SCENARIOS.find((scenario) => scenario.id === "NF-E05-2")?.state, "PASSED")
  assert.equal(EXPECTED_SCENARIOS.find((scenario) => scenario.id === "NF-E03-1")?.state, "PASSED")
  assert.equal(EXPECTED_SCENARIOS.find((scenario) => scenario.id === "NF-E03-2")?.state, "PASSED")
  assert.equal(EXPECTED_SCENARIOS.find((scenario) => scenario.id === "NF-E03-3")?.state, "PASSED")
  assert.equal(EXPECTED_SCENARIOS.find((scenario) => scenario.id === "NF-E03-4")?.state, "PASSED")
  assert.equal(EXPECTED_SCENARIOS.find((scenario) => scenario.id === "NF-E03-5")?.state, "PASSED")
  for (const id of [
    "CARD-QUICK-ACTIONS-01-1",
    "CARD-QUICK-ACTIONS-01-2",
    "CARD-QUICK-ACTIONS-01-3",
    "CARD-QUICK-ACTIONS-01-4",
    "CARD-QUICK-ACTIONS-01-5",
    "CARD-QUICK-ACTIONS-01-6",
    "CARD-QUICK-ACTIONS-01-7",
    "CARD-QUICK-ACTIONS-01-8",
    "CARD-QUICK-ACTIONS-01-9",
    "CARD-QUICK-ACTIONS-01-10",
    "CARD-QUICK-ACTIONS-01-11",
    "CARD-QUICK-ACTIONS-01-12",
    "CARD-QUICK-ACTIONS-01-13",
    "CARD-QUICK-ACTIONS-01-14",
    "CARD-QUICK-ACTIONS-01-15",
    "CARD-QUICK-ACTIONS-01-16",
    "CARD-QUICK-ACTIONS-01-17",
    "CARD-QUICK-ACTIONS-01-18",
  ]) {
    assert.equal(EXPECTED_SCENARIOS.find((scenario) => scenario.id === id)?.state, "PASSED")
  }
  for (const id of [
    "BULK-01C-1",
    "BULK-01C-2",
    "BULK-01C-3",
    "BULK-01C-4",
    "BULK-01C-5",
    "BULK-01C-6",
    "BULK-01C-7",
    "BULK-01C-8",
    "BULK-01C-9",
  ]) {
    assert.equal(EXPECTED_SCENARIOS.find((scenario) => scenario.id === id)?.state, "PASSED")
  }
})

test("empty, skipped, missing, duplicate, unexpected and misclassified scenarios fail closed", () => {
  const cases = [
    ["empty", inventory([]), /missing expected scenario/],
    [
      "all skipped",
      inventory([scenario("A", "SKIPPED"), scenario("B", "SKIPPED")]),
      /unexpected state|SKIPPED/,
    ],
    ["missing", inventory([scenario("A", "PASSED")]), /B.*missing/],
    [
      "duplicate",
      inventory([scenario("A", "PASSED"), scenario("A", "PASSED"), scenario("B", "KNOWN_DEFECT")]),
      /duplicate scenario ID A/,
    ],
    [
      "unexpected identity",
      inventory([scenario("A", "PASSED"), scenario("B", "KNOWN_DEFECT"), scenario("X", "PASSED")]),
      /unexpected scenario ID X/,
    ],
    [
      "unrecognized classification",
      inventory([scenario("A", "PASSED"), scenario("B", "MAYBE")]),
      /unrecognized state MAYBE/,
    ],
    [
      "incorrect known-defect classification",
      inventory([scenario("A", "KNOWN_DEFECT"), scenario("B", "KNOWN_DEFECT")]),
      /A.*expected PASSED.*got KNOWN_DEFECT/,
    ],
    [
      "incorrect pending classification",
      inventory([scenario("A", "PASSED"), scenario("B", "REQUIREMENT_PENDING")]),
      /B.*expected KNOWN_DEFECT.*got REQUIREMENT_PENDING/,
    ],
  ]

  for (const [label, result, expectedProblem] of cases) {
    const validation = validateInventory(result, SMALL_CONTRACT)
    assert.ok(
      validation.problems.some((problem) => expectedProblem.test(problem)),
      label,
    )
    assert.equal(
      compareRuns(
        [run(result.scenarios), run(result.scenarios), run(result.scenarios)],
        SMALL_CONTRACT,
      ).stable,
      false,
      `${label} stability`,
    )
  }
})

const partial = (scenarios) =>
  validateInventory(inventory(scenarios), SMALL_CONTRACT, { partial: true }).problems.join("\n")

test("a shard may leave scenarios to the others, and nothing else", () => {
  assert.equal(partial([scenario("A", "PASSED")]), "")
  assert.match(partial([]), /no executed scenarios/)
  assert.match(partial([scenario("A", "FAILED")]), /FAILED is not an accepted outcome/)
  assert.match(partial([scenario("A", "SKIPPED")]), /SKIPPED is not an accepted outcome/)
  assert.match(partial([scenario("X", "PASSED")]), /unexpected scenario ID X/)
  assert.match(partial([scenario("A", "PASSED"), scenario("A", "PASSED")]), /duplicate/)
})

test("a shard is written as 2/6, and a broken value is an error instead of a full run", () => {
  assert.equal(parseShard(), null)
  assert.deepEqual(parseShard("2/6"), { index: 2, total: 6 })
  for (const value of ["", "/", "0/6", "7/6", "2", "2/", "2/6/8", " 2/6", "a/b"]) {
    assert.throws(() => parseShard(value), /E2E_SHARD must look like 2\/6/, JSON.stringify(value))
  }
})

const shardRun = (index, shard) => {
  const result = { ...executionRun(index), shard }
  result.inventory = inventory([scenario("A", "PASSED")], result.runId)
  return result
}

test("three runs of one shard are stable, but not three different shards", () => {
  const same = [1, 2, 3].map((index) => shardRun(index, { index: 2, total: 6 }))
  assert.deepEqual(evaluateRuns(same, SMALL_CONTRACT).problems, [])

  const mixed = [1, 2, 3].map((index) => shardRun(index, { index, total: 6 }))
  assert.match(evaluateRuns(mixed, SMALL_CONTRACT).problems.join("\n"), /different shards/)

  const whole = [1, 2, 3].map((index) => shardRun(index, null))
  assert.match(evaluateRuns(whole, SMALL_CONTRACT).problems.join("\n"), /B: missing expected/)
})

test("three complete identical runs are eligible for PASS", () => {
  const valid = completeSmallInventory()
  const result = compareRuns(
    [run(valid.scenarios), run(valid.scenarios), run(valid.scenarios)],
    SMALL_CONTRACT,
  )

  assert.equal(result.stable, true)
  assert.deepEqual(result.problems, [])
})

test("non-zero Playwright exit codes prevent a stability PASS", () => {
  const result = evaluateRuns(
    [executionRun(1), executionRun(2), executionRun(3, { exitCode: 1 })],
    SMALL_CONTRACT,
  )

  assert.equal(result.stable, false)
  assert.match(result.problems.join("\n"), /non-zero exit code 1/)
})

test("three-run stability rejects reused execution identifiers or artifacts", () => {
  const duplicateRunId = evaluateRuns(
    [executionRun(1), executionRun(2, { runId: "run-1" }), executionRun(3)],
    SMALL_CONTRACT,
  )
  const duplicateArtifact = evaluateRuns(
    [executionRun(1), executionRun(2, { inventoryPath: "/tmp/run-1.json" }), executionRun(3)],
    SMALL_CONTRACT,
  )

  assert.equal(duplicateRunId.stable, false)
  assert.match(duplicateRunId.problems.join("\n"), /duplicate execution run identifier/)
  assert.equal(duplicateArtifact.stable, false)
  assert.match(duplicateArtifact.problems.join("\n"), /duplicate inventory artifact path/)
})

test("three-run stability rejects build or server receipts from another source/run", () => {
  const mismatchedBuild = executionRun(2)
  mismatchedBuild.provenance.buildIntegrityDigest = `sha256:${"d".repeat(64)}`
  const mismatchedServerRun = executionRun(3)
  mismatchedServerRun.provenance.appServer.runId = "previous-run"

  const result = evaluateRuns(
    [executionRun(1), mismatchedBuild, mismatchedServerRun],
    SMALL_CONTRACT,
  )

  assert.equal(result.stable, false)
  assert.match(
    result.problems.join("\n"),
    /buildIntegrityDigest differs across stability executions/,
  )
  assert.match(
    result.problems.join("\n"),
    /provenance receipts do not match the execution run identifier/,
  )
})

test("the actual Playwright reporter fails the run when zero scenarios execute", () => {
  const directory = mkdtempSync(path.join(tmpdir(), "newsflux-e2e-empty-"))
  const outputFile = path.join(directory, "inventory.json")

  try {
    const reporter = new InventoryReporter({ outputFile, runId: "empty-run" })
    const result = withoutReporterOutput(() => reporter.onEnd({ status: "passed" }))
    const recorded = JSON.parse(readFileSync(outputFile, "utf8"))

    assert.deepEqual(result, { status: "failed" })
    assert.equal(recorded.scenarios.length, 0)
    assert.ok(recorded.contractProblems.length > 0)
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
})

test("the actual Playwright reporter returns failed when it cannot publish inventory", () => {
  const directory = mkdtempSync(path.join(tmpdir(), "newsflux-e2e-reporter-write-failure-"))
  const blockingFile = path.join(directory, "not-a-directory")

  try {
    writeFileSync(blockingFile, "file")
    const reporter = new InventoryReporter({
      outputFile: path.join(blockingFile, "inventory.json"),
      runId: "write-failure-run",
    })
    const result = withoutReporterOutput(() => reporter.onEnd())

    assert.deepEqual(result, { status: "failed" })
    assert.equal(existsSync(path.join(blockingFile, "inventory.json")), false)
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
})

test("the actual Playwright reporter fails when invoked without a fresh output contract", () => {
  const reporter = new InventoryReporter({})
  const result = withoutReporterOutput(() => reporter.onEnd())

  assert.deepEqual(result, { status: "failed" })
})

test("the actual Playwright reporter rejects an all-skipped scenario run", () => {
  const directory = mkdtempSync(path.join(tmpdir(), "newsflux-e2e-skipped-"))
  const outputFile = path.join(directory, "inventory.json")

  try {
    const reporter = new InventoryReporter({ outputFile, runId: "skipped-run" })
    for (const { id } of EXPECTED_SCENARIOS) {
      reporter.onTestEnd(
        {
          title: `${id}: simulated scenario`,
          location: { file: "e2e/simulated.spec.js" },
          annotations: [],
        },
        { status: "skipped", duration: 0 },
      )
    }
    const result = withoutReporterOutput(() => reporter.onEnd({ status: "passed" }))

    assert.deepEqual(result, { status: "failed" })
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
})

test("the actual Playwright reporter accepts the complete reviewed scenario contract", () => {
  const directory = mkdtempSync(path.join(tmpdir(), "newsflux-e2e-complete-"))
  const outputFile = path.join(directory, "inventory.json")

  try {
    const reporter = new InventoryReporter({ outputFile, runId: "complete-run" })
    for (const { id, state } of EXPECTED_SCENARIOS) {
      const annotations =
        state === "KNOWN_DEFECT"
          ? [{ type: "known-defect", description: `${id}: reviewed known defect` }]
          : state === "REQUIREMENT_PENDING"
            ? [{ type: "requirement-pending", description: `${id}: pending requirement` }]
            : []
      reporter.onTestEnd(
        {
          title: `${id}: simulated scenario`,
          location: { file: "e2e/simulated.spec.js" },
          annotations: [],
        },
        { status: "passed", duration: 0, annotations },
      )
    }
    const result = withoutReporterOutput(() => reporter.onEnd({ status: "passed" }))
    const recorded = JSON.parse(readFileSync(outputFile, "utf8"))

    assert.equal(result, undefined)
    assert.equal(recorded.scenarios.length, EXPECTED_SCENARIOS.length)
    assert.deepEqual(recorded.contractProblems, [])
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
})

test("the actual Playwright reporter accepts an incomplete run only for a real shard", () => {
  const directory = mkdtempSync(path.join(tmpdir(), "newsflux-e2e-shard-"))
  const { id } = EXPECTED_SCENARIOS.find(({ state }) => state === "PASSED")
  const report = (shard) => {
    const reporter = new InventoryReporter({
      outputFile: path.join(directory, "inventory.json"),
      runId: "shard-run",
    })
    reporter.onBegin({ shard })
    reporter.onTestEnd(
      { title: `${id}: one`, location: { file: "e2e/one.spec.js" }, annotations: [] },
      { status: "passed", duration: 0 },
    )
    return withoutReporterOutput(() => reporter.onEnd({ status: "passed" }))
  }

  try {
    assert.equal(report({ current: 2, total: 6 }), undefined)
    assert.deepEqual(report(null), { status: "failed" })
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
})

test("Playwright exits non-zero when its complete run is replaced by skipped work", () => {
  const directory = mkdtempSync(path.join(tmpdir(), "newsflux-e2e-playwright-skipped-"))
  const testsDirectory = path.join(directory, "tests")
  const outputFile = path.join(directory, "inventory.json")
  const reporterPath = path.join(repositoryRoot, "e2e/reporters/inventory-reporter.js")
  const playwrightCli = realpathSync(
    path.join(repositoryRoot, "node_modules/@playwright/test/cli.js"),
  )
  const configPath = path.join(directory, "playwright.config.mjs")

  try {
    mkdirSync(testsDirectory, { recursive: true })
    writeFileSync(path.join(directory, "package.json"), JSON.stringify({ type: "module" }))
    symlinkSync(
      path.join(repositoryRoot, "node_modules"),
      path.join(directory, "node_modules"),
      "dir",
    )
    writeFileSync(
      configPath,
      `import { defineConfig } from "@playwright/test";\nexport default defineConfig({ testDir: ${JSON.stringify(testsDirectory)}, reporter: [[${JSON.stringify(reporterPath)}, { outputFile: ${JSON.stringify(outputFile)} }]] });\n`,
    )
    const testPath = path.join(testsDirectory, "only-skipped.spec.js")
    writeFileSync(
      testPath,
      'import { test } from "@playwright/test";\ntest.skip("F01-1: intentionally skipped counterexample", () => {});\n',
    )

    const result = spawnSync(process.execPath, [playwrightCli, "test", "--config", configPath], {
      cwd: directory,
      encoding: "utf8",
      timeout: 30_000,
    })

    assert.equal(result.error, undefined, result.error?.message)
    assert.notEqual(result.status, 0, `${result.stdout}\n${result.stderr}`)
    assert.ok(existsSync(outputFile), `${result.stdout}\n${result.stderr}`)
    const recorded = JSON.parse(readFileSync(outputFile, "utf8"))
    assert.deepEqual(recorded.counts, { SKIPPED: 1 })
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
})

test("the frozen scenario inventory exactly matches discovered Playwright test identities", () => {
  const directory = mkdtempSync(path.join(tmpdir(), "newsflux-e2e-discovery-"))
  const inventoryPath = path.join(directory, "inventory.json")
  const playwrightCli = realpathSync(
    path.join(repositoryRoot, "node_modules/@playwright/test/cli.js"),
  )
  const configPath = path.join(repositoryRoot, "playwright.config.js")

  try {
    const result = spawnSync(
      process.execPath,
      [playwrightCli, "test", "--list", "--config", configPath],
      {
        cwd: repositoryRoot,
        encoding: "utf8",
        env: {
          ...process.env,
          E2E_INVENTORY_PATH: inventoryPath,
          E2E_RUN_ID: "all-skipped-playwright-run",
        },
        timeout: 30_000,
      },
    )
    const discovered = result.stdout
      .split("\n")
      .filter((line) => /^\s*\[(?:chromium|webkit)\].*\.spec\.js:\d+:\d+/.test(line))
      .map((line) => ({
        id: line.split("›").at(-1).trim().split(":", 1)[0],
        webkit: line.includes("[webkit]"),
      }))
    const discoveredIds = discovered.map(({ id }) => id).toSorted()
    const expectedIds = EXPECTED_SCENARIOS.map(({ id }) => id).toSorted()

    assert.equal(result.error, undefined, result.error?.message)
    assert.notEqual(result.status, 0, "list-only runs execute no scenario and must not be green")
    assert.deepEqual(discoveredIds, expectedIds)
    assert.deepEqual(
      discovered
        .filter(({ webkit }) => webkit)
        .map(({ id }) => id)
        .toSorted(),
      [
        "CARD-QUICK-ACTIONS-01-18",
        "HIGHLIGHT-9",
        "HIGHLIGHT-10",
        "MAGAZINE-SPREAD-STORY",
        ...[390, 951, 467, 1280].map((width) => `FULL-HEADLINES-${width}-catch-up-webkit`),
        ...["844x390", "390x844", "1280x800"].flatMap((size) =>
          ["drag", "keys"].flatMap((kind) =>
            [3, 4].map((round) => `LIST-ROOM-${round}-${kind}-${size}-webkit`),
          ),
        ),
        ...["844x390", "390x844", "1280x800"].map((size) => `LIST-ROOM-4-held-${size}-webkit`),
        "LIST-ROOM-5-tooltip-1280x800-webkit",
        "NF-0601-DUO-OPEN-FOLD",
        "READER-CHIPS-5-951",
        "READER-CHIPS-7",
        "WORDS-3",
      ].toSorted(),
    )
    assert.equal(new Set(discoveredIds).size, expectedIds.length)
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
})

test("Smart Views scenarios are required to pass", () => {
  const smart = EXPECTED_SCENARIOS.filter(({ id }) => /^NF-E02-[0-9]+$/u.test(id))
  assert.deepEqual(
    smart,
    [1, 2, 3, 4, 5].map((n) => ({ id: `NF-E02-${n}`, state: "PASSED" })),
  )
})
