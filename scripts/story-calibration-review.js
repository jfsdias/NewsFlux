/*
 * Local-only terminal review of Home story grouping on real news. It reads ONE JSON file you
 * keep OUTSIDE this repository (the array `scripts/story-calibration-export.sql` prints), asks
 * "same story? y/n" for at most 60 groups and near misses, and prints a block of numbers with no
 * titles, sources or ids at the end. It writes only `<entries file>.answers.json` (mode 0600,
 * item keys and verdicts only) beside the input, and it never sends anything.
 *
 *   node scripts/story-calibration-review.js ~/story-check/entries.json
 *
 * Do not commit the input or paste real titles into issues: they are your reading data.
 */
import { createHash } from "node:crypto"
import { chmodSync, readFileSync, realpathSync, renameSync, writeFileSync } from "node:fs"
import path from "node:path"
import process from "node:process"
import readline from "node:readline"
import { fileURLToPath } from "node:url"

import { homeGroups, isInsideRepo } from "./story-calibration-local.js"

const { HEADLINE_LINK_THRESHOLD } = await import(
  new URL("../src/utils/home-editorial-intelligence.js", import.meta.url)
)
const { headlineSignature, headlineSimilarity } = await import(
  new URL("../src/utils/story-headline-match.js", import.meta.url)
)

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const DAY_MS = 24 * 3_600_000
const WINDOW_MS = DAY_MS
const NEAR_MISS_MIN = 0.25
const CAPS = { wide: 25, pairs2: 20, missed: 15 }
const MIN_JUDGED_FOR_GATE = 30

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

const hostnameOf = (site) => {
  if (typeof site !== "string" || !site.trim()) {
    return null
  }
  try {
    return new URL(site).hostname.replace(/^www\./iu, "")
  } catch {
    return null
  }
}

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

/**
 * The review of one exported set of entries: summary counts over all the data plus the items to
 * judge, each `{ kind, key, members }` with the key `kind` + sorted member ids. Pure and
 * deterministic: independent of the input order.
 */
export const buildReview = (entries) => {
  const list = Array.isArray(entries) ? entries : (entries?.entries ?? [])
  const valid = canonicalOrder(list.filter((entry) => isValid(entry)))
  // One entry per id, in canonical order.
  const unique = [...new Map(valid.map((entry) => [String(entry.id), entry])).values()]

  const groups = homeGroups(unique)
  const multi = groups.filter((members) => feedCount(members) >= 2)
  const groupOf = new Map()
  for (const [groupIndex, members] of groups.entries()) {
    for (const member of members) {
      groupOf.set(String(member.id), groupIndex)
    }
  }
  // Deterministic pseudo-random sample: order by a sha256 of the sorted member ids.
  const sample = (candidates, kind) =>
    candidates
      .map((members) => ({ ids: idsKey(members), members }))
      .toSorted((left, right) => hashOf(left.ids).localeCompare(hashOf(right.ids)))
      .slice(0, CAPS[kind])
      .map(({ members }) => itemOf(kind, members))
  const wideGroups = multi.filter((members) => feedCount(members) >= 3)
  const wide = wideGroups
    .toSorted(
      (left, right) =>
        feedCount(right) - feedCount(left) ||
        right.length - left.length ||
        compareIds(sortedMembers(left)[0].id, sortedMembers(right)[0].id),
    )
    .slice(0, CAPS.wide)
    .map((members) => itemOf("wide", members))
  const pairs = sample(
    multi.filter((members) => feedCount(members) === 2),
    "pairs2",
  )
  // Hash-ordered near-miss sample; an entry may appear in at most one sampled pair.
  const used = new Set()
  const missed = []
  const nearMisses = nearMissPairs(unique, groupOf)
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
    dropped: list.length - valid.length,
    groupsTotal: multi.length,
    groups3Plus: wideGroups.length,
    largestGroupSources:
      multi.length === 0 ? 0 : Math.max(...multi.map((members) => feedCount(members))),
    sameSiteGroups: multi.filter((members) => {
      const hosts = members.map((member) => hostnameOf(siteOf(member)))
      return hosts.every(Boolean) && new Set(hosts).size === 1
    }).length,
    groupsPerDay3plus: days > 0 ? wideGroups.length / days : 0,
    items: [...wide, ...pairs, ...missed],
  }
}

/**
 * The verdict gate: any judged group that mixes stories fails; too few judgements or an
 * unfinished run are insufficient. Near misses never change the gate.
 */
export const gate = ({ wideJudged, wideWrong, pairsJudged, pairsWrong, complete }) => {
  if (wideWrong + pairsWrong > 0) {
    return "FAIL"
  }
  if (wideJudged + pairsJudged < MIN_JUDGED_FOR_GATE || !complete) {
    return "INSUFFICIENT"
  }
  return "PASS"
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
    pairsJudged: tally.pairs2.judged,
    pairsWrong: tally.pairs2.wrong,
    complete,
  })
  const counts = {
    ENTRIES: review.entries,
    FEEDS: review.feeds,
    DAYS: review.days,
    DROPPED: review.dropped,
    GROUPS_TOTAL: review.groupsTotal,
    GROUPS_3PLUS: review.groups3Plus,
    LARGEST_GROUP_SOURCES: review.largestGroupSources,
    SAME_SITE_GROUPS: review.sameSiteGroups,
    GROUPS_PER_DAY_3PLUS: review.groupsPerDay3plus.toFixed(1),
    WIDE_JUDGED: tally.wide.judged,
    WIDE_WRONG: tally.wide.wrong,
    WIDE_UNSURE: tally.wide.unsure,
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
    "GROUPING_REVIEW=v1",
    ...Object.entries(counts).map(([key, value]) => `${key}=${value}`),
  ]
  return { lines, complete, gate: gateValue, tally }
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

const main = async (argv) => {
  const [input] = argv
  if (!input) {
    console.error("Usage: node scripts/story-calibration-review.js <entries.json outside the repo>")
    return 2
  }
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
  const review = buildReview(list)
  const answers = loadAnswers(answersPathOf(file))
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
