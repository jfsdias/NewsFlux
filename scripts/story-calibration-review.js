/*
 * Local-only terminal review of Home story grouping on real news. It reads ONE JSON file you
 * keep OUTSIDE this repository (the array `scripts/story-calibration-export.sql` prints), asks
 * "same story? y/n" for at most 60 groups and near misses, and prints a block of numbers with no
 * titles, sources or ids at the end. It writes only `<entries file>.answers.json` (mode 0600,
 * item keys and verdicts only) beside the input, and it never sends anything.
 *
 *   node scripts/story-calibration-review.js ~/story-check/entries.json
 *
 * After the matcher changes:
 *   --replay            asks nothing: what the current matcher does with the items already
 *                       answered (good groups kept, wrong ones split), in numbers only;
 *   --skip <answers>    a new round that leaves out every entry judged in an earlier answers
 *                       file (repeat it for more files), so the matcher is never graded on the
 *                       examples it was fixed with;
 *   --wide              asks only about groups with three or more outlets, the ones the Home
 *                       panorama band (NF-0906) shows and the only ones the gate judges.
 *
 * Do not commit the input or paste real titles into issues: they are your reading data.
 */
import { createHash } from "node:crypto"
import { chmodSync, readFileSync, realpathSync, renameSync, writeFileSync } from "node:fs"
import path from "node:path"
import process from "node:process"
import readline from "node:readline"
import { fileURLToPath } from "node:url"
import { parseArgs } from "node:util"

import { homeGroups, isInsideRepo } from "./story-calibration-local.js"

const { HEADLINE_LINK_THRESHOLD } = await import(
  new URL("../src/utils/home-editorial-intelligence.js", import.meta.url)
)
const { headlineSignature, headlineSimilarity } = await import(
  new URL("../src/utils/story-headline-match.js", import.meta.url)
)
// The same outlet rule the Home panorama band uses, so the review judges what the band shows.
const { countOutlets, outletOf } = await import(
  new URL("../src/utils/story-outlets.js", import.meta.url)
)

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const DAY_MS = 24 * 3_600_000
const WINDOW_MS = DAY_MS
const NEAR_MISS_MIN = 0.25
const CAPS = { wide: 25, pairs2: 20, missed: 15 }
const WIDE_MIN_OUTLETS = 3
// The owner's limit for the panorama band (2026-12-22): of 25 groups with three or more outlets, at
// most one may mix stories.
const GATE_GROUPS = 25
const GATE_MAX_WRONG = 1

const sourceOf = (entry) => String(entry.feed_id ?? entry.feed?.id ?? "")
const sourceLabel = (entry) => entry.source ?? entry.feed?.title ?? sourceOf(entry)
const siteOf = (entry) => entry.site ?? entry.feed?.site_url ?? null
const compareIds = (left, right) => {
  const leftNumber = Number(left)
  const rightNumber = Number(right)
  if (Number.isFinite(leftNumber) && Number.isFinite(rightNumber) && leftNumber !== rightNumber) {
    return leftNumber - rightNumber
  }
  return String(left).localeCompare(String(right))
}
// Terminal control characters (C0, DEL and C1, ESC included) never reach the screen.
export const stripControl = (text) =>
  // eslint-disable-next-line no-control-regex -- control characters are exactly what is stripped
  String(text ?? "").replaceAll(/[\u0000-\u001F\u007F-\u009F]/gu, "")

const idsKey = (members) =>
  members
    .map(({ id }) => String(id))
    .toSorted(compareIds)
    .join(",")
const itemKey = (kind, members) => `${kind}:${idsKey(members)}`
const itemOf = (kind, members) => ({
  kind,
  key: itemKey(kind, members),
  members: sortedMembers(members),
})
const hashOf = (text) => createHash("sha256").update(text).digest("hex")
const sortedMembers = (members) =>
  [...members].toSorted((left, right) => compareIds(left.id, right.id))
const feedCount = (members) => new Set(members.map((entry) => sourceOf(entry))).size

// Two feeds of one site are one outlet; a feed without a site is its own. The members are the
// `{ siteUrl, feedId }` shape `outletOf` reads.
const outletOfEntry = (entry) => outletOf({ siteUrl: siteOf(entry), feedId: sourceOf(entry) })
const outletCount = (members) =>
  countOutlets(members.map((entry) => ({ siteUrl: siteOf(entry), feedId: sourceOf(entry) })))
const isWide = (members) => outletCount(members) >= WIDE_MIN_OUTLETS

// Entries without an id, a string title or a valid date are dropped and counted. Oldest first,
// then id, then title: every result below is independent of the input order; one entry per id.
const isValid = (entry) =>
  entry != null &&
  entry.id != null &&
  typeof entry.title === "string" &&
  Number.isFinite(Date.parse(entry.published_at))

const canonicalOrder = (entries) =>
  [...entries].toSorted((left, right) => {
    const byTime = Date.parse(left.published_at) - Date.parse(right.published_at)
    if (byTime !== 0) {
      return byTime
    }
    const byId = compareIds(left.id, right.id)
    return byId === 0 ? String(left.title).localeCompare(String(right.title)) : byId
  })

// Near misses: pairs from different feeds within 24 h, both not in the same Home group, with
// similarity in [0.25, HEADLINE_LINK_THRESHOLD). An inverted index on signature tokens of
// weight > 0.25 (two shared tokens required) keeps this far from comparing all pairs.
const nearMissPairs = (entries, groupOf) => {
  const signatures = entries.map((entry) => headlineSignature(entry.title))
  const index = new Map()
  for (const [position, entry] of entries.entries()) {
    for (const [token, weight] of signatures[position].tokens) {
      if (weight > 0.25) {
        const postings = index.get(token) ?? []
        postings.push(position)
        index.set(token, postings)
      }
    }
  }
  const pairs = []
  for (const [position, entry] of entries.entries()) {
    const shared = new Map()
    for (const [token, weight] of signatures[position].tokens) {
      if (weight > 0.25) {
        for (const other of index.get(token) ?? []) {
          if (other > position) {
            shared.set(other, (shared.get(other) ?? 0) + 1)
          }
        }
      }
    }
    for (const [other, count] of shared) {
      if (count < 2) {
        continue
      }
      const candidate = entries[other]
      const group = groupOf.get(String(entry.id))
      if (
        sourceOf(entry) === sourceOf(candidate) ||
        Math.abs(Date.parse(entry.published_at) - Date.parse(candidate.published_at)) > WINDOW_MS ||
        (group !== undefined && group === groupOf.get(String(candidate.id)))
      ) {
        continue
      }
      const score = headlineSimilarity(signatures[position], signatures[other])
      if (score >= NEAR_MISS_MIN && score < HEADLINE_LINK_THRESHOLD) {
        pairs.push([entry, candidate])
      }
    }
  }
  return pairs
}

// The valid entries, one per id, in canonical order.
const readEntries = (entries) => {
  const list = Array.isArray(entries) ? entries : (entries?.entries ?? [])
  const valid = canonicalOrder(list.filter((entry) => isValid(entry)))
  const unique = [...new Map(valid.map((entry) => [String(entry.id), entry])).values()]
  return { unique, dropped: list.length - valid.length }
}

const groupIndexOf = (groups) =>
  new Map(
    groups.flatMap((members, groupIndex) => members.map(({ id }) => [String(id), groupIndex])),
  )

const idsOfKey = (key) => key.slice(key.indexOf(":") + 1).split(",")

/** The ids of every entry in an answered item of an earlier round. */
export const judgedIds = (answers) => new Set(Object.keys(answers).flatMap((key) => idsOfKey(key)))

/**
 * The review of one exported set of entries: summary counts over all the data plus the items to
 * judge, each `{ kind, key, members }` with the key `kind` + sorted member ids. No item has an
 * entry in `skip` (ids judged before); `wideOnly` keeps just the groups the gate judges. Pure and
 * deterministic: independent of the input order.
 */
export const buildReview = (entries, { skip = new Set(), wideOnly = false } = {}) => {
  const { unique, dropped } = readEntries(entries)
  const isNew = (members) => !members.some(({ id }) => skip.has(String(id)))

  const groups = homeGroups(unique)
  const multi = groups.filter((members) => feedCount(members) >= 2)
  const groupOf = groupIndexOf(groups)
  // Deterministic pseudo-random sample: order by a sha256 of the sorted member ids.
  const sample = (candidates, kind) =>
    candidates
      .map((members) => ({ ids: idsKey(members), members }))
      .toSorted((left, right) => hashOf(left.ids).localeCompare(hashOf(right.ids)))
      .slice(0, CAPS[kind])
      .map(({ members }) => itemOf(kind, members))
  const wideGroups = multi.filter((members) => isWide(members))
  const wide = wideGroups
    .filter((members) => isNew(members))
    .toSorted(
      (left, right) =>
        outletCount(right) - outletCount(left) ||
        right.length - left.length ||
        compareIds(sortedMembers(left)[0].id, sortedMembers(right)[0].id),
    )
    .slice(0, CAPS.wide)
    .map((members) => itemOf("wide", members))
  const pairs = sample(
    multi.filter((members) => !isWide(members) && isNew(members)),
    "pairs2",
  )
  // Hash-ordered near-miss sample; an entry may appear in at most one sampled pair.
  const used = new Set()
  const missed = []
  const nearMisses = nearMissPairs(unique, groupOf)
    .filter((pair) => isNew(pair))
    .map((pair) => ({ ids: idsKey(pair), pair }))
    .toSorted((left, right) => hashOf(left.ids).localeCompare(hashOf(right.ids)))
  for (const { pair } of nearMisses) {
    if (missed.length >= CAPS.missed) {
      break
    }
    const ids = pair.map(({ id }) => String(id)).toSorted(compareIds)
    if (ids.some((id) => used.has(id))) {
      continue
    }
    for (const id of ids) {
      used.add(id)
    }
    missed.push(itemOf("missed", pair))
  }

  const times = unique.map((entry) => Date.parse(entry.published_at))
  // Time span in days, at least 1 when there is any entry (a 7-day export spans 7 x 24 h).
  const days =
    times.length === 0
      ? 0
      : Math.max(1, Math.ceil((Math.max(...times) - Math.min(...times)) / DAY_MS))
  return {
    entries: unique.length,
    feeds: new Set(unique.map((entry) => sourceOf(entry))).size,
    days,
    dropped,
    skipped: unique.filter(({ id }) => skip.has(String(id))).length,
    groupsTotal: multi.length,
    groups3Plus: wideGroups.length,
    largestGroupSources:
      multi.length === 0 ? 0 : Math.max(...multi.map((members) => outletCount(members))),
    sameSiteGroups: multi.filter((members) => {
      // Only real site URLs count: an outlet that fell back to "feed:<id>" is not a shared site.
      const outlets = members.map((member) => outletOfEntry(member))
      return outlets.every((outlet) => !outlet.startsWith("feed:")) && new Set(outlets).size === 1
    }).length,
    groupsPerDay3plus: days > 0 ? wideGroups.length / days : 0,
    items: wideOnly ? wide : [...wide, ...pairs, ...missed],
  }
}

/**
 * The verdict gate, over groups with three or more outlets only: more wrong ones than the owner's
 * limit fail; fewer than 25 answers, an unfinished run, or answers "not sure" that could pass the
 * limit are insufficient. Smaller groups and near misses are counted but never change the gate.
 */
export const gate = ({ wideJudged, wideWrong, wideUnsure, complete }) => {
  if (wideWrong > GATE_MAX_WRONG) {
    return "FAIL"
  }
  return complete &&
    wideJudged + wideUnsure >= GATE_GROUPS &&
    wideWrong + wideUnsure <= GATE_MAX_WRONG
    ? "PASS"
    : "INSUFFICIENT"
}

/** The final block of numbers (no titles, sources or ids) plus the counts behind it. */
export const summarize = (review, answers) => {
  const tally = {
    wide: { judged: 0, wrong: 0, unsure: 0 },
    pairs2: { judged: 0, wrong: 0, unsure: 0 },
    missed: { judged: 0, same: 0, unsure: 0 },
  }
  for (const item of review.items) {
    const verdict = answers[item.key]
    if (verdict === "yes" || verdict === "no") {
      tally[item.kind].judged += 1
    } else if (verdict === "unsure") {
      tally[item.kind].unsure += 1
    }
    if (item.kind === "missed" && verdict === "yes") {
      tally.missed.same += 1
    }
    if (item.kind !== "missed" && verdict === "no") {
      tally[item.kind].wrong += 1
    }
  }
  const complete = review.items.every((item) => answers[item.key] != null)
  const gateValue = gate({
    wideJudged: tally.wide.judged,
    wideWrong: tally.wide.wrong,
    wideUnsure: tally.wide.unsure,
    complete,
  })
  const counts = {
    ENTRIES: review.entries,
    FEEDS: review.feeds,
    DAYS: review.days,
    DROPPED: review.dropped,
    SKIPPED: review.skipped,
    THRESHOLD: HEADLINE_LINK_THRESHOLD,
    GROUPS_TOTAL: review.groupsTotal,
    GROUPS_3PLUS: review.groups3Plus,
    LARGEST_GROUP_SOURCES: review.largestGroupSources,
    SAME_SITE_GROUPS: review.sameSiteGroups,
    GROUPS_PER_DAY_3PLUS: review.groupsPerDay3plus.toFixed(1),
    WIDE_JUDGED: tally.wide.judged,
    WIDE_WRONG: tally.wide.wrong,
    WIDE_UNSURE: tally.wide.unsure,
    WIDE_WRONG_MAX: GATE_MAX_WRONG,
    PAIRS_JUDGED: tally.pairs2.judged,
    PAIRS_WRONG: tally.pairs2.wrong,
    PAIRS_UNSURE: tally.pairs2.unsure,
    MISSED_JUDGED: tally.missed.judged,
    MISSED_SAME: tally.missed.same,
    MISSED_UNSURE: tally.missed.unsure,
    COMPLETE: complete ? "yes" : "no",
    GATE: gateValue,
  }
  const lines = [
    "GROUPING_REVIEW=v3",
    ...Object.entries(counts).map(([key, value]) => `${key}=${value}`),
  ]
  return { lines, complete, gate: gateValue, tally }
}

/**
 * What the current matcher does with the items answered before, in numbers only. A good group is
 * kept when its entries are still together; a wrong one is split when no two of them, from
 * different sources, are. Items not sure, or with an entry missing from the export, are left out.
 */
export const replay = (entries, answers) => {
  const { unique } = readEntries(entries)
  const byId = new Map(unique.map((entry) => [String(entry.id), entry]))
  const groupOf = groupIndexOf(homeGroups(unique))
  // An entry that no group holds stands alone, apart from every other one.
  const placeOf = ({ id }) => groupOf.get(String(id)) ?? `alone:${id}`
  const counts = {
    GOOD_GROUPS: 0,
    GOOD_KEPT: 0,
    GOOD_PARTLY_KEPT: 0,
    WRONG_GROUPS: 0,
    WRONG_SPLIT: 0,
    WRONG_PARTLY_SPLIT: 0,
    MISSED_PAIRS: 0,
    MISSED_NOW_JOINED: 0,
    DIFFERENT_PAIRS: 0,
    DIFFERENT_NOW_JOINED: 0,
    LEFT_OUT: 0,
  }
  for (const [key, verdict] of Object.entries(answers)) {
    const members = idsOfKey(key).map((id) => byId.get(id))
    if (!members.every(Boolean) || !["yes", "no"].includes(verdict)) {
      counts.LEFT_OUT += 1
      continue
    }
    const places = [...new Set(members.map((member) => placeOf(member)))]
    const isWhole = places.length === 1
    const isPartly =
      !isWhole &&
      places.some((place) => feedCount(members.filter((member) => placeOf(member) === place)) > 1)
    if (key.startsWith("missed:")) {
      const name = verdict === "yes" ? "MISSED" : "DIFFERENT"
      counts[`${name}_PAIRS`] += 1
      counts[`${name}_NOW_JOINED`] += Number(isWhole)
    } else if (verdict === "yes") {
      counts.GOOD_GROUPS += 1
      counts.GOOD_KEPT += Number(isWhole)
      counts.GOOD_PARTLY_KEPT += Number(isPartly)
    } else {
      counts.WRONG_GROUPS += 1
      counts.WRONG_SPLIT += Number(!isWhole && !isPartly)
      counts.WRONG_PARTLY_SPLIT += Number(isPartly)
    }
  }
  return [
    "GROUPING_REPLAY=v1",
    `THRESHOLD=${HEADLINE_LINK_THRESHOLD}`,
    ...Object.entries(counts).map(([name, value]) => `${name}=${value}`),
  ]
}

export const answersPathOf = (file) => `${file}.answers.json`

const loadAnswers = (file) => {
  try {
    const parsed = JSON.parse(readFileSync(file, "utf8"))
    return parsed != null && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {}
  } catch {
    return {}
  }
}

// Only item keys and verdicts, never titles or sources; written to a temporary file (mode 0600)
// then renamed over the answers file.
const saveAnswers = (file, answers) => {
  const target = answersPathOf(file)
  const temporary = `${target}.tmp`
  writeFileSync(temporary, `${JSON.stringify(answers, null, 2)}\n`, { mode: 0o600 })
  renameSync(temporary, target)
  chmodSync(target, 0o600)
}

const CLEAR_SCREEN = "\u001B[2J\u001B[H"
// An empty line asks the same item again; only "?" means not sure.
const VERDICTS = { y: "yes", s: "yes", n: "no", "?": "unsure" }

const showItem = (item, index, total) => {
  const lines = [`${index + 1}/${total}`]
  for (const member of item.members) {
    lines.push(`${stripControl(sourceLabel(member))}: ${stripControl(member.title)}`)
  }
  lines.push(
    item.kind === "missed" ? "Are these two the same story?" : "Are ALL of these the same story?",
  )
  process.stdout.write(`${CLEAR_SCREEN}${lines.join("\n")}\nAnswer [y/n/?/b/q]: `)
}

// Lines are queued, so piped input that arrives all at once is not lost; null means EOF.
const lineReader = (rl) => {
  const lines = []
  const waiters = []
  let closed = false
  rl.on("line", (line) => {
    if (waiters.length > 0) {
      waiters.shift()(line)
    } else {
      lines.push(line)
    }
  })
  rl.on("close", () => {
    closed = true
    while (waiters.length > 0) {
      waiters.shift()(null)
    }
  })
  return () =>
    new Promise((resolve) => {
      if (lines.length > 0) {
        resolve(lines.shift())
      } else if (closed) {
        resolve(null)
      } else {
        waiters.push(resolve)
      }
    })
}

const USAGE =
  "Usage: node scripts/story-calibration-review.js <entries.json outside the repo> " +
  "[--replay | [--wide] [--skip <earlier answers.json>] ...]"

const readArguments = (argv) => {
  try {
    const { values, positionals } = parseArgs({
      args: argv,
      allowPositionals: true,
      options: {
        replay: { type: "boolean", default: false },
        skip: { type: "string", multiple: true, default: [] },
        wide: { type: "boolean", default: false },
      },
    })
    return positionals.length === 1 && !(values.replay && (values.wide || values.skip.length > 0))
      ? { input: positionals[0], ...values }
      : null
  } catch {
    return null
  }
}

const main = async (argv) => {
  const options = readArguments(argv)
  if (!options) {
    console.error(USAGE)
    return 2
  }
  const { input } = options
  let file
  try {
    file = realpathSync(path.resolve(input))
  } catch {
    console.error(`Cannot read ${input}`)
    return 2
  }
  if (isInsideRepo(file, realpathSync(REPO_ROOT))) {
    console.error("Refusing: keep real reading data outside the repository.")
    return 2
  }
  let parsed
  try {
    parsed = JSON.parse(readFileSync(file, "utf8"))
  } catch {
    parsed = undefined
  }
  // Only an array, or an object with an `entries` array, is a valid input.
  const list = Array.isArray(parsed)
    ? parsed
    : parsed != null && typeof parsed === "object"
      ? parsed.entries
      : undefined
  if (!Array.isArray(list)) {
    console.error("Invalid JSON in the input file.")
    return 2
  }
  const answers = loadAnswers(answersPathOf(file))
  if (options.replay) {
    process.stdout.write(`${replay(list, answers).join("\n")}\n`)
    return 0
  }
  const earlier = options.skip.map((answersFile) => loadAnswers(answersFile))
  if (earlier.some((round) => Object.keys(round).length === 0)) {
    console.error("No earlier answers in a --skip file.")
    return 2
  }
  if (options.skip.some((answersFile) => realpathSync(answersFile) === answersPathOf(file))) {
    console.error("--skip needs the answers of another round: copy the export to a new file first.")
    return 2
  }
  const review = buildReview(list, {
    skip: judgedIds(Object.assign({}, ...earlier)),
    wideOnly: options.wide,
  })
  const { items } = review
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout })
  const nextLine = lineReader(rl)
  let index = items.findIndex((item) => answers[item.key] == null)
  if (index === -1) {
    index = items.length
  }
  while (index < items.length) {
    const item = items[index]
    showItem(item, index, items.length)
    const answer = await nextLine()
    const key = answer === null ? "q" : answer.trim().toLowerCase()
    if (key === "q") {
      break
    }
    if (key === "b") {
      index = Math.max(0, index - 1)
      continue
    }
    const verdict = Object.hasOwn(VERDICTS, key) ? VERDICTS[key] : undefined
    if (!verdict) {
      continue
    }
    answers[item.key] = verdict
    saveAnswers(file, answers)
    index += 1
  }
  rl.close()
  const { lines } = summarize(review, answers)
  process.stdout.write(`${CLEAR_SCREEN}${lines.join("\n")}\n`)
  return 0
}

if (process.argv[1] && fileURLToPath(import.meta.url) === realpathSync(process.argv[1])) {
  process.exitCode = await main(process.argv.slice(2))
}
