/*
 * Local-only story grouping check against your own feeds. It reads a JSON file you keep OUTSIDE
 * this repository and prints to the terminal; it never writes a file and never sends anything.
 *
 *   node scripts/story-calibration-local.js ~/story-check/entries.json
 *
 * The file is an array of entries (a saved Miniflux `/v1/entries` response's `entries` also works):
 *   { "id": 1, "feed_id": 3, "published_at": "2026-03-02T09:00:00Z", "title": "...", "story": "a" }
 * Without `story` labels it lists the groups Home would form, the linked pairs and the near misses,
 * for you to label. With labels on every entry it prints precision and recall at each threshold of
 * the sweep, and how many of Home's groups mix two stories.
 * Do not commit the input or paste real titles into issues: they are your reading data.
 */
import { readFileSync, realpathSync } from "node:fs"
import path from "node:path"
import process from "node:process"
import { fileURLToPath } from "node:url"

const { HEADLINE_LINK_THRESHOLD, groupHomeStories } = await import(
  new URL("../src/utils/home-editorial-intelligence.js", import.meta.url)
)
const { headlineSignature, headlineSimilarity } = await import(
  new URL("../src/utils/story-headline-match.js", import.meta.url)
)

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const WINDOW_MS = 24 * 3_600_000
const SWEEP = [0.3, 0.35, 0.4, 0.45, 0.5, 0.55, 0.6, 0.65, 0.7]
const NEAR_MISS = 0.25

export const isInsideRepo = (file, root = REPO_ROOT) => {
  const relative = path.relative(root, file)
  return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative))
}

const sourceOf = (entry) => String(entry.feed_id ?? entry.feed?.id ?? "")

// Scored pairs Home could group: different sources within 24 hours.
export const scorePairs = (entries) => {
  const items = entries.map((entry) => ({
    entry,
    signature: headlineSignature(entry.title),
    time: Date.parse(entry.published_at),
  }))
  const pairs = []
  for (const [index, left] of items.entries()) {
    for (const right of items.slice(index + 1)) {
      if (
        sourceOf(left.entry) !== sourceOf(right.entry) &&
        Math.abs(left.time - right.time) <= WINDOW_MS
      ) {
        const score = headlineSimilarity(left.signature, right.signature)
        pairs.push({ left: left.entry, right: right.entry, score })
      }
    }
  }
  return pairs
}

export const sweep = (pairs) =>
  SWEEP.map((threshold) => {
    let truePairs = 0
    let predicted = 0
    let correct = 0
    for (const { left, right, score } of pairs) {
      const same = left.story === right.story
      const linked = score >= threshold
      truePairs += Number(same)
      predicted += Number(linked)
      correct += Number(same && linked)
    }
    return {
      threshold,
      precision: predicted === 0 ? 1 : correct / predicted,
      recall: truePairs === 0 ? 1 : correct / truePairs,
    }
  })

// The groups Home forms from these entries (story window, same-source rule, no chaining).
export const homeGroups = (entries) => groupHomeStories(entries).map((group) => group.entries)

const describe = ({ left, right, score }) =>
  `${score.toFixed(2)}  [${left.id}] ${left.title}  |  [${right.id}] ${right.title}`

const main = (argv) => {
  const [input] = argv
  if (!input) {
    console.error("Usage: node scripts/story-calibration-local.js <entries.json outside the repo>")
    return 2
  }
  const file = realpathSync(path.resolve(input))
  if (isInsideRepo(file, realpathSync(REPO_ROOT))) {
    console.error("Refusing: keep real reading data outside the repository.")
    return 2
  }
  const parsed = JSON.parse(readFileSync(file, "utf8"))
  const entries = Array.isArray(parsed) ? parsed : (parsed.entries ?? [])
  const pairs = scorePairs(entries)
  if (entries.length > 0 && entries.every((entry) => entry.story != null)) {
    console.log(`Current threshold ${HEADLINE_LINK_THRESHOLD}; ${pairs.length} comparable pairs`)
    for (const { threshold, precision, recall } of sweep(pairs)) {
      console.log(
        `${threshold.toFixed(2)}  precision ${precision.toFixed(3)}  recall ${recall.toFixed(3)}`,
      )
    }
    const groups = homeGroups(entries)
    const mixed = groups.filter((members) => new Set(members.map(({ story }) => story)).size > 1)
    console.log(`Home groups: ${groups.length}, mixing two stories: ${mixed.length}`)
    return 0
  }
  console.log("Groups Home would form:")
  for (const members of homeGroups(entries)) {
    console.log(members.map(({ id, title }) => `[${id}] ${title}`).join("  |  "))
  }
  const ordered = pairs.toSorted((left, right) => right.score - left.score)
  console.log(`Linked at ${HEADLINE_LINK_THRESHOLD} (label wrong ones with different "story"):`)
  for (const pair of ordered.filter(({ score }) => score >= HEADLINE_LINK_THRESHOLD)) {
    console.log(describe(pair))
  }
  console.log(
    `Near misses ${NEAR_MISS}-${HEADLINE_LINK_THRESHOLD} (label true ones with one "story"):`,
  )
  for (const pair of ordered.filter(
    ({ score }) => score >= NEAR_MISS && score < HEADLINE_LINK_THRESHOLD,
  )) {
    console.log(describe(pair))
  }
  return 0
}

if (process.argv[1] && fileURLToPath(import.meta.url) === realpathSync(process.argv[1])) {
  process.exitCode = main(process.argv.slice(2))
}
