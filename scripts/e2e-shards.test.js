import assert from "node:assert/strict"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import test from "node:test"

import {
  countListedTests,
  readLogSeconds,
  readSpecSeconds,
  shareSpecs,
  specPattern,
} from "./e2e-shards.js"

const TESTS = { "a.spec.js": 2, "b.spec.js": 1, "c.spec.js": 8, "d.spec.js": 3, "e.spec.js": 1 }
const SECONDS = {
  "a.spec.js": 90,
  "b.spec.js": 60,
  "c.spec.js": 40,
  "d.spec.js": 30,
  "e.spec.js": 20,
}

const filesOf = (parts) => parts.map(({ files }) => files)

test("the longest spec goes first, each to the lightest part", () => {
  const parts = shareSpecs(TESTS, SECONDS, 2)

  assert.deepEqual(filesOf(parts), [
    ["a.spec.js", "d.spec.js"],
    ["b.spec.js", "c.spec.js", "e.spec.js"],
  ])
  assert.deepEqual(
    parts.map(({ seconds }) => seconds),
    [120, 120],
  )
})

test("the same input gives the same parts, whatever the order it is listed in", () => {
  const turnedRound = Object.fromEntries(Object.entries(TESTS).toReversed())

  assert.deepEqual(shareSpecs(turnedRound, SECONDS, 3), shareSpecs(TESTS, SECONDS, 3))
  // 0.1 + 0.2 + 0.3 is not 0.3 + 0.2 + 0.1, which moved a spec without a number to another part.
  const tenths = { "a.spec.js": 0.1, "b.spec.js": 0.2, "c.spec.js": 0.3 }
  assert.deepEqual(
    shareSpecs({ "c.spec.js": 1, "b.spec.js": 1, "a.spec.js": 1, "new.spec.js": 1 }, tenths, 3),
    shareSpecs({ "a.spec.js": 1, "b.spec.js": 1, "c.spec.js": 1, "new.spec.js": 1 }, tenths, 3),
  )
  // Equal times: by name.
  assert.deepEqual(filesOf(shareSpecs({ "z.spec.js": 1, "a.spec.js": 1 }, {}, 2)), [
    ["a.spec.js"],
    ["z.spec.js"],
  ])
})

test("every spec is in exactly one part, a new one too, and one that is gone is not", () => {
  const listed = { ...TESTS, "new.spec.js": 4 }
  for (const total of [1, 2, 3, 6]) {
    const files = filesOf(shareSpecs(listed, { ...SECONDS, "gone.spec.js": 500 }, total)).flat()

    assert.deepEqual(files.toSorted(), Object.keys(listed).toSorted(), `${total} parts`)
  }
})

test("a spec without a number counts as its tests times the average test", () => {
  // 240 s in 15 tests: 16 s each, so four tests are 64 s, between b (60) and a (90).
  const [first, second] = shareSpecs({ ...TESTS, "new.spec.js": 4 }, SECONDS, 2)

  assert.deepEqual(first.files, ["a.spec.js", "c.spec.js", "e.spec.js"])
  assert.deepEqual(second.files, ["new.spec.js", "b.spec.js", "d.spec.js"])
  assert.equal(second.seconds, 154)
})

test("without the file of seconds the parts go by the number of tests", () => {
  const directory = mkdtempSync(path.join(tmpdir(), "newsflux-spec-seconds-"))
  try {
    const file = path.join(directory, "spec-seconds.json")
    assert.deepEqual(readSpecSeconds(file), {})
    assert.deepEqual(
      shareSpecs(TESTS, readSpecSeconds(file), 2).map(({ seconds }) => seconds),
      [8, 7],
    )

    writeFileSync(file, '{ "a.spec.js": 1.5 }')
    assert.deepEqual(readSpecSeconds(file), { "a.spec.js": 1.5 })
    // A damaged file is not the same as no file.
    writeFileSync(file, "not JSON")
    assert.throws(() => readSpecSeconds(file), SyntaxError)
  } finally {
    rmSync(directory, { force: true, recursive: true })
  }
})

test("the tests of each spec file are counted from Playwright's list", () => {
  const report = {
    suites: [
      {
        specs: [{ file: "a.spec.js", tests: [{}] }],
        suites: [{ specs: [{ file: "a.spec.js", tests: [{}, {}] }] }],
      },
      { specs: [{ file: "b.spec.js", tests: [{}] }] },
    ],
  }

  assert.deepEqual(countListedTests(report), { "a.spec.js": 3, "b.spec.js": 1 })
})

test("a file argument takes its own spec and no other", () => {
  const pattern = new RegExp(specPattern("words.spec.js"))

  assert.match("/work/e2e/words.spec.js", pattern)
  assert.doesNotMatch("/work/e2e/list-words.spec.js", pattern)
  assert.doesNotMatch("/work/e2e/words-spec-js", pattern)
})

const line = (mark, file, time) =>
  `2027-01-01T00:00:00Z   ${mark}  7 [chromium] › e2e/${file}:12:3 › Title (PART) › a name (${time})`

test("the seconds come from the passed lines of the job logs", () => {
  const log = [
    line("\u001B[32m✓\u001B[39m", "a.spec.js", "900ms"),
    line("✓", "a.spec.js", "2.5s"),
    line("✓", "b.spec.js", "1.5m"),
    line("✘", "b.spec.js", "5.3m"),
    "  3 passed (4.0m)",
  ].join("\n")

  assert.deepEqual(readLogSeconds([log]), { "a.spec.js": 3.4, "b.spec.js": 90 })
  // The same spec in two passes: their mean.
  assert.deepEqual(readLogSeconds([log, line("✓", "a.spec.js", "5.4s")]), {
    "a.spec.js": 4.4,
    "b.spec.js": 90,
  })
  // The same file's tests of the other browser, run by another job: they add up.
  assert.deepEqual(
    readLogSeconds([log, line("✓", "a.spec.js", "5s").replace("chromium", "webkit")]),
    {
      "a.spec.js": 8.4,
      "b.spec.js": 90,
    },
  )
})
