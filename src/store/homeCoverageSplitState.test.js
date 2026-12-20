import assert from "node:assert/strict"
import { existsSync } from "node:fs"
import { registerHooks } from "node:module"
import path from "node:path"
import { test } from "node:test"
import { fileURLToPath, pathToFileURL } from "node:url"

const sourceRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")

registerHooks({
  resolve(specifier, context, nextResolve) {
    let target = null
    if (specifier.startsWith("@/")) {
      target = path.resolve(sourceRoot, specifier.slice(2))
    } else if (
      (specifier.startsWith("./") || specifier.startsWith("../")) &&
      context.parentURL?.startsWith("file:") &&
      !path.extname(specifier)
    ) {
      target = path.resolve(path.dirname(fileURLToPath(context.parentURL)), specifier)
    }

    if (target) {
      if (!path.extname(target)) {
        target += ".js"
      }
      if (existsSync(target)) {
        return nextResolve(pathToFileURL(target).href, context)
      }
    }

    return nextResolve(specifier, context)
  },
})

const {
  homeCoverageExcludedEntryIds,
  homeCoverageSplitState,
  resetHomeCoverageSplits,
  splitHomeCoverageEntry,
  unsplitHomeCoverageEntry,
} = await import(pathToFileURL(path.join(sourceRoot, "store/homeCoverageSplitState.js")).href)
const { groupHomeStories } = await import(
  pathToFileURL(path.join(sourceRoot, "utils/home-editorial-intelligence.js")).href
)
const { splitHomeCoverage } = await import(
  pathToFileURL(path.join(sourceRoot, "utils/home-coverage.js")).href
)

const entry = (id, feedId, title, extra = {}) => ({
  id,
  feed_id: feedId,
  feed: { id: feedId, title: `Feed ${feedId}` },
  title,
  published_at: "2026-01-01T00:00:00Z",
  status: "unread",
  ...extra,
})

test("split exclusions are session-only and reset when the Home snapshot changes", () => {
  // The model calls resetHomeCoverageSplits on every new session key, the moment the snapshot
  // refreshes; the atom starts a clean session for it.
  resetHomeCoverageSplits("session-1")
  assert.deepEqual([...homeCoverageExcludedEntryIds("session-1")], [])

  splitHomeCoverageEntry(2)
  splitHomeCoverageEntry(2) // idempotent
  splitHomeCoverageEntry(4)
  assert.deepEqual([...homeCoverageExcludedEntryIds("session-1")].toSorted(), ["2", "4"])

  // A refresh starts a new snapshot: the old splits no longer apply, even before the reset runs...
  assert.deepEqual([...homeCoverageExcludedEntryIds("session-2")], [])
  // ...and the reset the model runs on the new session key clears the stored set.
  resetHomeCoverageSplits("session-2")
  assert.deepEqual([...homeCoverageExcludedEntryIds("session-2")], [])
  assert.deepEqual([...homeCoverageSplitState.get().entryIds], [])

  // Undo removes just its own entry within the session.
  splitHomeCoverageEntry(3)
  splitHomeCoverageEntry(5)
  unsplitHomeCoverageEntry(3)
  unsplitHomeCoverageEntry(99) // unknown id: no-op
  assert.deepEqual([...homeCoverageExcludedEntryIds("session-2")], ["5"])

  // The reset of the same session with splits drops them (the snapshot refreshed).
  resetHomeCoverageSplits("session-2")
  assert.deepEqual([...homeCoverageExcludedEntryIds("session-2")], [])
})

test("the exclusion atom drives the split projection but never persists", () => {
  resetHomeCoverageSplits("session-9")
  const a = entry(1, 10, "Harbor storm closes main port terminal")
  const b = entry(2, 11, "Harbor storm closes main port terminal tonight")
  const groups = groupHomeStories([a, b], { duplicateOption: "url" })
  assert.equal(groups.length, 1)

  // No exclusions: the groups pass through unchanged.
  assert.deepEqual(splitHomeCoverage(groups, homeCoverageExcludedEntryIds("session-9")), groups)

  splitHomeCoverageEntry(2)
  const split = splitHomeCoverage(groups, homeCoverageExcludedEntryIds("session-9"))
  assert.deepEqual(
    split.map((group) => group.entries.map((item) => item.id)),
    [[1], [2]],
  )

  // A new snapshot: the atom's set does not apply and the reset clears it, so the group is whole
  // again — the undo of a whole split session.
  assert.deepEqual(splitHomeCoverage(groups, homeCoverageExcludedEntryIds("session-10")), groups)
  resetHomeCoverageSplits("session-10")
  assert.deepEqual(splitHomeCoverage(groups, homeCoverageExcludedEntryIds("session-10")), groups)
})
