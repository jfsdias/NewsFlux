import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import test from "node:test"
import { fileURLToPath } from "node:url"

import {
  answersPathOf,
  buildReview,
  gate,
  judgedIds,
  replay,
  stripControl,
  summarize,
} from "./story-calibration-review.js"

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const SCRIPT = path.join(ROOT, "scripts", "story-calibration-review.js")
const AT = "2026-03-02T09:00:00Z"

// Invented headlines and sources only: this repository is public.
const entry = (id, feedId, title, time = AT, extra = {}) => ({
  id,
  feed_id: feedId,
  published_at: time,
  title,
  source: `Example Source ${feedId}`,
  site: `https://example${feedId}.test`,
  ...extra,
})
// Identical inside a group, unrelated across groups.
const story = (n) => `Zorb${n} quix${n} meld${n} report`
// A near-miss pair: same name and one event word, different filler (similarity ~0.32).
const nearMiss = (n, side) =>
  side === "a"
    ? `Daily Zorbx${n} alpha w${n}a w${n}b w${n}c w${n}d`
    : `Daily alpha Zorbx${n} v${n}a v${n}b v${n}c v${n}d`

const shuffled = (list, seed = 7) => {
  const arr = [...list]
  let state = seed
  for (let i = arr.length - 1; i > 0; i -= 1) {
    state = (state * 1_103_515_245 + 12_345) % 2_147_483_648
    const j = state % (i + 1)
    const temporary = arr[i]
    arr[i] = arr[j]
    arr[j] = temporary
  }
  return arr
}

const keysOf = (review) => review.items.map((item) => item.key)
const run = (args, input) =>
  spawnSync(process.execPath, [SCRIPT, ...args], { input, encoding: "utf8" })

const wideEntries = () => [
  ...[30, 31, 32].map((id) => entry(id, (id % 3) + 1, story(1))),
  ...[5, 6, 7, 8].map((id) => entry(id, (id % 4) + 1, story(2))),
  ...[1, 2, 3, 4].map((id) => entry(id, (id % 3) + 1, story(3))),
  ...[10, 11, 12].map((id) => entry(id, (id % 3) + 1, story(4))),
]
const manyWideEntries = () =>
  Array.from({ length: 30 }, (_, g) =>
    [0, 1, 2].map((k) => entry(1000 + g * 3 + k, k + 1, story(50 + g))),
  ).flat()
const manyPairsEntries = () =>
  Array.from({ length: 25 }, (_, g) =>
    [0, 1].map((k) => entry(2000 + g * 2 + k, k + 1, story(100 + g))),
  ).flat()
const manyMissedEntries = () =>
  Array.from({ length: 17 }, (_, g) => [
    entry(3000 + g * 2, 1, nearMiss(g, "a")),
    entry(3001 + g * 2, 2, nearMiss(g, "b")),
  ]).flat()
const runEntries = () => [
  entry(10, 1, story(500)),
  entry(11, 2, story(500)),
  entry(12, 3, story(500)),
  entry(20, 1, story(501)),
  entry(21, 2, story(501)),
  entry(30, 1, `${nearMiss(7, "a")}\u001B[31m`),
  entry(31, 2, nearMiss(7, "b")),
]

test("wide items are ordered by most sources, then most members, then lowest id", () => {
  const review = buildReview(wideEntries())
  assert.deepEqual(keysOf(review), [
    "wide:5,6,7,8",
    "wide:1,2,3,4",
    "wide:10,11,12",
    "wide:30,31,32",
  ])
  assert.equal(review.groupsTotal, 4)
  assert.equal(review.groups3Plus, 4)
  assert.equal(review.largestGroupSources, 4)
})

test("the wide cap is 25, the pairs2 cap is 20 and the missed cap is 15", () => {
  assert.equal(buildReview(manyWideEntries()).items.length, 25)
  const pairs = buildReview([
    ...manyPairsEntries(),
    entry(900, 1, story(200)),
    entry(901, 1, story(200)),
  ])
  assert.equal(pairs.items.length, 20)
  assert.ok(pairs.items.every((item) => item.kind === "pairs2"))
  // A group whose members all come from one feed is not judged.
  assert.equal(pairs.groupsTotal, 25)
  assert.ok(!keysOf(pairs).some((key) => key.includes("900") || key.includes("901")))
  assert.equal(buildReview(manyMissedEntries()).items.length, 15)
})

test("pairs2 groups have exactly two distinct feeds and every member spans them", () => {
  const review = buildReview(manyPairsEntries())
  for (const item of review.items) {
    assert.equal(new Set(item.members.map((member) => member.feed_id)).size, 2)
  }
})

test("buildReview is deterministic under shuffled input", () => {
  const entries = [
    ...wideEntries(),
    ...manyPairsEntries().slice(0, 6),
    entry(3000, 1, nearMiss(1, "a")),
    entry(3001, 2, nearMiss(1, "b")),
    entry(5000, 1, story(300)),
    entry(5001, 2, story(300)),
    entry(900, 1, story(200)),
    entry(901, 1, story(200)),
    { id: 9999, feed_id: 1, published_at: "not a date", title: "dropped" },
    { id: 9998, feed_id: 1, published_at: AT, title: 42 },
    { feed_id: 1, published_at: AT, title: "no id" },
  ]
  const before = buildReview(entries)
  const after = buildReview(shuffled(entries, 42))
  assert.deepEqual(after, before)
  assert.equal(before.dropped, 3)
  assert.equal(before.entries, entries.length - 3)
  assert.deepEqual(
    keysOf(before).filter((key) => key.startsWith("missed")),
    ["missed:3000,3001"],
  )
})

test("near misses need different feeds, a 24 h window and no shared Home group", () => {
  const entries = [
    entry(3000, 1, nearMiss(1, "a")),
    entry(3001, 2, nearMiss(1, "b")),
    // Same pair 25 h apart: outside the window.
    entry(3002, 1, nearMiss(2, "a")),
    entry(3003, 2, nearMiss(2, "b"), "2026-03-03T10:00:00Z"),
    // Same feed: never a cross-source near miss.
    entry(3004, 1, nearMiss(3, "a")),
    entry(3005, 1, nearMiss(3, "b")),
    // Linked (same Home group): excluded even though the score is high.
    entry(5000, 1, story(300)),
    entry(5001, 2, story(300)),
  ]
  const keys = keysOf(buildReview(entries))
  assert.deepEqual(
    keys.filter((key) => key.startsWith("missed")),
    ["missed:3000,3001"],
  )
})

test("an entry appears in at most one sampled near-miss pair", () => {
  const entries = [
    entry(4000, 1, nearMiss(900, "a")),
    entry(4001, 2, nearMiss(900, "b")),
    entry(4002, 3, `Daily alpha Zorbx900 x900a x900b x900c x900d`),
  ]
  const missed = buildReview(entries).items.filter((item) => item.kind === "missed")
  assert.equal(missed.length, 1)
  assert.equal(missed[0].members.length, 2)
})

test("same-site groups share one hostname without www", () => {
  const review = buildReview([
    entry(6000, 1, story(400), AT, { site: "https://www.example.test" }),
    entry(6001, 2, story(400), AT, { site: "https://example.test" }),
    entry(6002, 3, story(401), AT, { site: "https://other.test" }),
    entry(6003, 4, story(401), AT, { site: "https://third.test" }),
  ])
  assert.equal(review.groupsTotal, 2)
  assert.equal(review.groups3Plus, 0)
  assert.equal(review.largestGroupSources, 2)
  assert.equal(review.sameSiteGroups, 1)
  assert.equal(review.groupsPerDay3plus, 0)
  assert.equal(review.days, 1)
})

test("the gate table", () => {
  const base = { wideJudged: 25, wideWrong: 0, wideUnsure: 0, complete: true }
  assert.equal(gate(base), "PASS")
  assert.equal(gate({ ...base, wideWrong: 1 }), "PASS")
  assert.equal(gate({ ...base, wideWrong: 2 }), "FAIL")
  assert.equal(gate({ ...base, wideJudged: 24 }), "INSUFFICIENT")
  assert.equal(gate({ ...base, complete: false }), "INSUFFICIENT")
  // A group the owner is not sure of counts as one that may be wrong.
  assert.equal(gate({ ...base, wideJudged: 24, wideUnsure: 1 }), "PASS")
  assert.equal(gate({ ...base, wideJudged: 24, wideWrong: 1, wideUnsure: 1 }), "INSUFFICIENT")
  assert.equal(gate({ ...base, wideJudged: 23, wideUnsure: 2 }), "INSUFFICIENT")
  // Wrong beats insufficient.
  assert.equal(gate({ ...base, wideJudged: 3, wideWrong: 2, complete: false }), "FAIL")
})

test("two feeds of one site are one outlet, and a feed without a site is its own", () => {
  const sites = ["https://www.example.test/world", "https://example.test/tech", "https://b.test"]
  const twoOutlets = sites.map((site, k) => entry(6100 + k, k + 1, story(410), AT, { site }))
  const review = buildReview([
    ...twoOutlets,
    ...[4, 5, 6].map((feed) => entry(6200 + feed, feed, story(411), AT, { site: null })),
  ])
  assert.deepEqual(keysOf(review), ["wide:6204,6205,6206", "pairs2:6100,6101,6102"])
  assert.equal(review.groups3Plus, 1)
  assert.equal(review.largestGroupSources, 3)
})

test("wideOnly keeps just the groups the gate judges", () => {
  const entries = [...manyWideEntries(), ...manyPairsEntries(), ...manyMissedEntries()]
  const review = buildReview(entries, { wideOnly: true })
  assert.equal(review.items.length, 25)
  assert.ok(review.items.every((item) => item.kind === "wide"))
  assert.equal(review.groupsTotal, buildReview(entries).groupsTotal)
  const answers = Object.fromEntries(keysOf(review).map((key) => [key, "yes"]))
  assert.equal(summarize(review, answers).gate, "PASS")
  answers[review.items[0].key] = "no"
  assert.equal(summarize(review, answers).gate, "PASS")
  answers[review.items[1].key] = "no"
  assert.equal(summarize(review, answers).gate, "FAIL")
})

test("unsure counts as answered but not as judged; missed never changes the gate", () => {
  const review = {
    entries: 60,
    feeds: 5,
    days: 7,
    dropped: 0,
    skipped: 0,
    groupsTotal: 40,
    groups3Plus: 4,
    largestGroupSources: 5,
    sameSiteGroups: 2,
    groupsPerDay3plus: 4 / 7,
    items: [
      ...Array.from({ length: 30 }, (_, i) => ({ kind: "wide", key: `wide:${i}`, members: [] })),
      { kind: "missed", key: "missed:1,2", members: [] },
    ],
  }
  const answers = Object.fromEntries([
    ...Array.from({ length: 28 }, (_, i) => [`wide:${i}`, "yes"]),
    ["wide:28", "unsure"],
    ["wide:29", "unsure"],
    ["missed:1,2", "yes"],
  ])
  const { lines, complete, gate: gateValue, tally } = summarize(review, answers)
  assert.equal(complete, true)
  assert.equal(tally.wide.judged, 28)
  assert.equal(tally.wide.unsure, 2)
  assert.equal(tally.missed.same, 1)
  assert.equal(gateValue, "INSUFFICIENT")
  assert.equal(lines[0], "GROUPING_REVIEW=v3")
  assert.equal(lines.length, 24)
  assert.ok(lines.every((line) => /^[A-Z_0-9]+=/.test(line)))
  assert.ok(lines.includes("GROUPS_PER_DAY_3PLUS=0.6"))
  assert.ok(lines.includes("COMPLETE=yes"))
  assert.ok(lines.includes("GATE=INSUFFICIENT"))
})

test("terminal control characters are stripped from titles and sources", () => {
  assert.equal(stripControl("a\u001Bb\u0007c\u007Fd\u0085e\u009Bf"), "abcdef")
  assert.equal(stripControl(), "")
})

test("a full piped run judges every item, saves the answers and prints only the block", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "nf-review-"))
  const file = path.join(dir, "entries.json")
  writeFileSync(file, JSON.stringify(runEntries()))
  const result = run([file], "y\nn\ny\n")
  assert.equal(result.status, 0, result.stderr)
  assert.ok(result.stdout.includes("1/3"))
  assert.ok(result.stdout.includes("Are ALL of these the same story?"))
  assert.ok(result.stdout.includes("Are these two the same story?"))
  assert.ok(result.stdout.includes("Example Source 1:"))
  // The control character in the title never reaches the terminal.
  assert.ok(!result.stdout.includes("\u001B[31m"))
  const block = result.stdout.split("\u001B[2J\u001B[H").pop()
  const lines = block.trim().split("\n")
  assert.equal(lines[0], "GROUPING_REVIEW=v3")
  assert.equal(lines.length, 24)
  assert.ok(lines.includes("ENTRIES=7"))
  assert.ok(lines.includes("DROPPED=0"))
  assert.ok(lines.includes("GROUPS_TOTAL=2"))
  assert.ok(lines.includes("GROUPS_3PLUS=1"))
  assert.ok(lines.includes("WIDE_JUDGED=1"))
  assert.ok(lines.includes("PAIRS_JUDGED=1"))
  assert.ok(lines.includes("PAIRS_WRONG=1"))
  assert.ok(lines.includes("MISSED_JUDGED=1"))
  assert.ok(lines.includes("MISSED_SAME=1"))
  assert.ok(lines.includes("COMPLETE=yes"))
  // One group with three outlets is too few, and the wrong pair does not count.
  assert.ok(lines.includes("GATE=INSUFFICIENT"))
  // The block carries no titles, sources or ids.
  for (const member of runEntries()) {
    assert.ok(!block.includes(String(member.title)))
    assert.ok(!block.includes(member.source))
  }
  // The answers file holds item keys and verdicts only, with mode 0600.
  const answersFile = answersPathOf(file)
  const answers = JSON.parse(readFileSync(answersFile, "utf8"))
  assert.deepEqual(answers, {
    "wide:10,11,12": "yes",
    "pairs2:20,21": "no",
    "missed:30,31": "yes",
  })
  assert.equal(statSync(answersFile).mode & 0o777, 0o600)
  assert.ok(!readFileSync(answersFile, "utf8").includes("Zorb"))
})

test("a run resumes at the first unanswered item, EOF quits and b goes back one item", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "nf-review-"))
  const file = path.join(dir, "entries.json")
  writeFileSync(file, JSON.stringify(runEntries()))
  // EOF after one answer behaves like q.
  const first = run([file], "y\n")
  assert.equal(first.status, 0, first.stderr)
  assert.ok(first.stdout.includes("COMPLETE=no"))
  assert.ok(first.stdout.includes("GATE=INSUFFICIENT"))
  assert.deepEqual(JSON.parse(readFileSync(answersPathOf(file), "utf8")), {
    "wide:10,11,12": "yes",
  })
  // Resume at the second item; b goes back and overwrites the first answer.
  const second = run([file], "b\nn\nq\n")
  assert.equal(second.status, 0, second.stderr)
  assert.deepEqual(JSON.parse(readFileSync(answersPathOf(file), "utf8")), { "wide:10,11,12": "no" })
  // Resume again and finish: unsure counts as answered.
  const third = run([file], "s\n?\n")
  assert.equal(third.status, 0, third.stderr)
  assert.ok(third.stdout.includes("COMPLETE=yes"))
  assert.ok(third.stdout.includes("WIDE_WRONG=1\n"))
  assert.ok(third.stdout.includes("GATE=INSUFFICIENT"))
  assert.deepEqual(JSON.parse(readFileSync(answersPathOf(file), "utf8")), {
    "wide:10,11,12": "no",
    "pairs2:20,21": "yes",
    "missed:30,31": "unsure",
  })
})

test("an empty line or an unknown key re-asks the same item and saves nothing", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "nf-review-"))
  const file = path.join(dir, "entries.json")
  writeFileSync(file, JSON.stringify(runEntries()))
  // "" and "constructor" are not verdicts: the first item is asked again, only "y" is saved.
  const result = run([file], "\nconstructor\ny\nq\n")
  assert.equal(result.status, 0, result.stderr)
  assert.ok(result.stdout.includes("2/3"))
  assert.deepEqual(JSON.parse(readFileSync(answersPathOf(file), "utf8")), {
    "wide:10,11,12": "yes",
  })
})

test("DAYS is the time span in days, at least 1 when there is any entry", () => {
  const base = Date.parse(AT)
  const span = (hours) => new Date(base + hours * 3_600_000).toISOString()
  const week = buildReview([entry(1, 1, story(600), AT), entry(2, 2, story(601), span(7 * 24))])
  assert.equal(week.days, 7)
  // One wide group at one end, another entry 7 x 24 h later: GROUPS_PER_DAY_3PLUS is 1/7.
  const wideWeek = buildReview([
    entry(1, 1, story(602), AT),
    entry(2, 2, story(602), AT),
    entry(3, 3, story(602), AT),
    entry(4, 4, story(603), span(7 * 24)),
  ])
  assert.equal(wideWeek.days, 7)
  assert.equal(wideWeek.groups3Plus, 1)
  assert.ok(summarize(wideWeek, { "wide:1,2,3": "yes" }).lines.includes("GROUPS_PER_DAY_3PLUS=0.1"))
  assert.equal(buildReview([entry(1, 1, story(603))]).days, 1)
  assert.equal(buildReview([]).days, 0)
})

test("a new round leaves out every entry judged before", () => {
  const entries = [...manyWideEntries(), ...manyPairsEntries(), ...manyMissedEntries()]
  const first = buildReview(entries)
  const answers = Object.fromEntries(keysOf(first).map((key) => [key, "yes"]))
  const judged = judgedIds(answers)
  const second = buildReview(entries, { skip: judged })
  // 30 wide groups, 25 pairs and 17 near misses, less the 25, 20 and 15 judged.
  assert.equal(second.items.length, 12)
  assert.ok(second.items.every(({ members }) => members.every(({ id }) => !judged.has(String(id)))))
  assert.equal(second.skipped, 25 * 3 + 20 * 2 + 15 * 2)
  assert.equal(second.groupsTotal, first.groupsTotal)
})

test("a replay counts what the current matcher does with the answered items", () => {
  const entries = [
    ...[1, 2, 3].map((id) => entry(id, id, story(1))),
    ...[4, 5].map((id) => entry(id, id, story(2))),
    entry(6, 6, story(3)),
    ...[7, 8].map((id) => entry(id, id, story(4))),
    // Three entries that no group holds: split from each other, not together.
    ...[21, 22, 23].map((id) => entry(id, id, story(id))),
  ]
  const lines = replay(entries, {
    "wide:1,2,3": "yes",
    "wide:4,5,6": "yes",
    "pairs2:3,6": "yes",
    "wide:4,5,7": "no",
    "pairs2:1,4": "no",
    "pairs2:1,2": "no",
    "missed:7,8": "yes",
    "missed:6,7": "yes",
    "missed:4,5": "no",
    "missed:1,8": "no",
    "wide:21,22,23": "no",
    "missed:21,22": "yes",
    "missed:22,23": "no",
    "wide:1,2,99": "yes",
    "wide:1,2,4": "unsure",
  })
  assert.deepEqual(lines, [
    "GROUPING_REPLAY=v1",
    "THRESHOLD=0.5",
    "GOOD_GROUPS=3",
    "GOOD_KEPT=1",
    "GOOD_PARTLY_KEPT=1",
    "WRONG_GROUPS=4",
    "WRONG_SPLIT=2",
    "WRONG_PARTLY_SPLIT=1",
    "MISSED_PAIRS=3",
    "MISSED_NOW_JOINED=1",
    "DIFFERENT_PAIRS=3",
    "DIFFERENT_NOW_JOINED=1",
    "LEFT_OUT=2",
  ])
})

test("--replay and --skip on the command line", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "nf-review-"))
  const file = path.join(dir, "entries.json")
  writeFileSync(file, JSON.stringify(runEntries()))
  assert.equal(run([file], "y\nn\ny\n").status, 0)
  const answersFile = answersPathOf(file)
  const saved = readFileSync(answersFile, "utf8")

  const replayed = run([file, "--replay"], "")
  assert.equal(replayed.status, 0, replayed.stderr)
  assert.match(replayed.stdout, /^GROUPING_REPLAY=v1\n/)
  assert.ok(replayed.stdout.includes("GOOD_KEPT=1\n"))
  assert.equal(readFileSync(answersFile, "utf8"), saved)

  const next = path.join(dir, "next.json")
  writeFileSync(next, JSON.stringify([...runEntries(), ...wideEntries().slice(3, 7)]))
  const round = run([next, "--skip", answersFile], "y\n")
  assert.equal(round.status, 0, round.stderr)
  assert.ok(round.stdout.includes("1/1"))
  assert.ok(round.stdout.includes("SKIPPED=7\n"))
  assert.deepEqual(JSON.parse(readFileSync(answersPathOf(next), "utf8")), { "wide:5,6,7,8": "yes" })

  // A third round leaves out both earlier ones.
  const third = path.join(dir, "third.json")
  writeFileSync(third, JSON.stringify([...runEntries(), ...wideEntries()]))
  const skips = ["--skip", answersFile, "--skip", answersPathOf(next)]
  const last = run([third, ...skips], "y\ny\n")
  assert.equal(last.status, 0, last.stderr)
  assert.ok(last.stdout.includes("SKIPPED=11\n"))
  for (const key of ["wide:10,11,12", "wide:5,6,7,8"]) {
    assert.ok(!Object.hasOwn(JSON.parse(readFileSync(answersPathOf(third), "utf8")), key))
  }

  // --wide leaves the pair and the near miss out.
  const wide = path.join(dir, "wide.json")
  writeFileSync(wide, JSON.stringify(runEntries()))
  const wideRun = run([wide, "--wide"], "y\n")
  assert.equal(wideRun.status, 0, wideRun.stderr)
  assert.ok(wideRun.stdout.includes("1/1"))
  assert.ok(wideRun.stdout.includes("COMPLETE=yes"))

  for (const args of [
    [file, "--replay", "--wide"],
    [file, "--skip", answersFile],
    [file, "--skip", answersFile, "--skip", path.join(dir, "missing.json")],
    [file, "--skip", path.join(dir, "missing.json")],
    [file, "--replay", "--skip", answersFile],
    [file, "--unknown"],
  ]) {
    const refused = run(args, "")
    assert.equal(refused.status, 2, args.join(" "))
    assert.equal(refused.stderr.trim().split("\n").length, 1)
  }
  assert.equal(readFileSync(answersFile, "utf8"), saved)
})

test("usage, refusal inside the repository and invalid JSON exit 2 with one line", () => {
  const usage = run([], "")
  assert.equal(usage.status, 2)
  assert.match(usage.stderr, /Usage: node scripts\/story-calibration-review\.js/)

  const refusal = run([path.join(ROOT, "package.json")], "")
  assert.equal(refusal.status, 2)
  assert.match(refusal.stderr, /Refusing: keep real reading data outside the repository\./)

  const dir = mkdtempSync(path.join(tmpdir(), "nf-review-"))
  const bad = path.join(dir, "bad.json")
  writeFileSync(bad, "{ definitely not json")
  const invalid = run([bad], "")
  assert.equal(invalid.status, 2)
  assert.equal(invalid.stderr.trim().split("\n").length, 1)
  assert.ok(!invalid.stderr.includes("definitely"))
  // Valid JSON that is not an array or an object with an entries array: same one-line error.
  for (const [name, content] of [
    ["null", "null"],
    ["empty-object", "{}"],
    ["number", "5"],
    ["string", '"entries"'],
    ["bad-entries", '{"entries": 5}'],
  ]) {
    const file = path.join(dir, `${name}.json`)
    writeFileSync(file, content)
    const result = run([file], "")
    assert.equal(result.status, 2, `${name}: ${result.stderr}`)
    assert.equal(result.stderr.trim(), "Invalid JSON in the input file.")
  }
})
