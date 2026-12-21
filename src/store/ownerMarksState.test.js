/* eslint-disable import/extensions -- node --test needs the explicit extension */
import assert from "node:assert/strict"
import { existsSync } from "node:fs"
import { registerHooks } from "node:module"
import path from "node:path"
import test from "node:test"
import { fileURLToPath, pathToFileURL } from "node:url"

const sourceRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith("@/")) {
      const target = path.resolve(sourceRoot, specifier.slice(2))
      if (existsSync(target)) {
        return nextResolve(pathToFileURL(target).href, context)
      }
    }
    return nextResolve(specifier, context)
  },
})

// In-memory localStorage, seeded with the LEGACY pre-owner-marks feedback before the module loads.
const storage = new Map([
  ["feed-triage:not-clickbait-entries", JSON.stringify([11, 12])],
  ["feed-triage:dismissed:7", "4"],
  ["feed-triage:dismissed:8", "2"],
])

// Installs a swappable in-memory localStorage; `hooks` can make writes throw (quota) or corrupt
// them, make a single getItem throw, or make key enumeration throw, and every mutating call is
// recorded as [op, key] in the returned array.
const installStorage = (map, hooks = {}) => {
  const calls = []
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
      getItem: (key) => {
        if (hooks.throwOnGet === key) {
          throw new Error("SecurityError")
        }
        return map.has(key) ? map.get(key) : null
      },
      removeItem: (key) => {
        calls.push(["removeItem", key])
        map.delete(key)
      },
      setItem: (key, value) => {
        calls.push(["setItem", key])
        if (hooks.throwOnSet) {
          throw new Error("QuotaExceededError")
        }
        map.set(key, hooks.corrupt ? "not-json{" : String(value))
      },
      get length() {
        if (hooks.throwOnEnumerate) {
          throw new Error("SecurityError")
        }
        return map.size
      },
      key: (index) => {
        if (hooks.throwOnEnumerate) {
          throw new Error("SecurityError")
        }
        return [...map.keys()][index] ?? null
      },
    },
  })
  return calls
}
installStorage(storage)

// Reset the installed storage before every test: the `?query` module-instance tests below swap
// in their own mock and must not leak it into the next test.
test.beforeEach(() => {
  installStorage(storage)
})

const {
  OWNER_MARKS_CAP,
  OWNER_MARKS_KEY,
  clearOwnerMark,
  dismissedClickbaitEntriesState,
  feedMarkCountsState,
  getOwnerMark,
  ownerMarksState,
  restoreOwnerMarks,
  setOwnerMark,
  snapshotOwnerMarks,
} = await import("./ownerMarksState.js")
const { deriveFeedThreshold } = await import("@/utils/feed-triage/clickbait.js")

const storedMarks = () => JSON.parse(storage.get(OWNER_MARKS_KEY)).marks

test("migrates the legacy not-clickbait set and dismiss counters into the versioned map", () => {
  const state = ownerMarksState.get()
  assert.equal(state.marks["11"].mark, "not-clickbait")
  assert.equal(state.marks["12"].mark, "not-clickbait")
  // Their feed is unknown, so the threshold learning survives as a legacy base instead.
  assert.equal(state.marks["11"].feedId, null)
  assert.deepEqual(state.legacyDismissals, { 7: 4, 8: 2 })
  // The versioned key is written and the read-and-included legacy keys are gone.
  assert.ok(storage.has(OWNER_MARKS_KEY))
  assert.equal(JSON.parse(storage.get(OWNER_MARKS_KEY)).version, 1)
  assert.equal(storage.has("feed-triage:not-clickbait-entries"), false)
  assert.equal(storage.has("feed-triage:dismissed:7"), false)
  assert.deepEqual([...dismissedClickbaitEntriesState.get()].toSorted(), [11, 12])
  assert.equal(feedMarkCountsState.get()["7"].notClickbait, 4)
  assert.equal(feedMarkCountsState.get()["8"].notClickbait, 2)
})

test("set, change, clear and undo a mark; every write persists and bumps the revision", () => {
  const revisionBefore = ownerMarksState.get().revision
  assert.equal(setOwnerMark(1, "clickbait", 7), true)
  assert.equal(getOwnerMark(1), "clickbait")
  assert.equal(setOwnerMark(1, "clickbait", 7), false, "a repeated identical mark is a no-op")
  assert.equal(setOwnerMark(1, "not-clickbait", 7), true, "changing the mark commits")
  assert.equal(getOwnerMark(1), "not-clickbait")
  assert.equal(clearOwnerMark(1), true)
  assert.equal(getOwnerMark(1), null)
  assert.equal(clearOwnerMark(1), false, "clearing an unmarked entry is a no-op")
  assert.ok(ownerMarksState.get().revision > revisionBefore)
  assert.equal(storedMarks()["1"], undefined)
  // Undo restores the whole-map snapshot taken before the operation.
  const before2 = snapshotOwnerMarks()
  setOwnerMark(2, "clickbait", 7)
  setOwnerMark(3, "clickbait", 7)
  setOwnerMark(3, "not-clickbait", 7)
  restoreOwnerMarks(before2)
  assert.equal(getOwnerMark(2), null)
  assert.equal(getOwnerMark(3), null)
  assert.deepEqual(ownerMarksState.get().marks, before2)
  assert.deepEqual(storedMarks(), before2)
})

test("thresholds derive from the current marks, so clearing a mark reverses its contribution", () => {
  for (const id of [101, 102, 103]) {
    setOwnerMark(id, "clickbait", 7)
  }
  const counts = feedMarkCountsState.get()["7"]
  assert.deepEqual(counts, { clickbait: 3, notClickbait: 4 })
  assert.ok(Math.abs(deriveFeedThreshold(0.57, counts) - 0.62) < 1e-12)
  // Clearing one mark drops the clickbait step again (floor(2/3) = 0): full reversal.
  clearOwnerMark(103)
  const afterClear = feedMarkCountsState.get()["7"]
  assert.deepEqual(afterClear, { clickbait: 2, notClickbait: 4 })
  assert.ok(Math.abs(deriveFeedThreshold(0.57, afterClear) - 0.67) < 1e-12)
  // Changing a mark to the other kind reverses it too.
  setOwnerMark(101, "not-clickbait", 7)
  const afterChange = feedMarkCountsState.get()["7"]
  assert.deepEqual(afterChange, { clickbait: 1, notClickbait: 5 })
  assert.ok(Math.abs(deriveFeedThreshold(0.57, afterChange) - 0.67) < 1e-12)
  for (const id of [101, 102]) {
    clearOwnerMark(id)
  }
})

test(`the map is capped at the newest ${OWNER_MARKS_CAP} marks by time`, () => {
  const first = 1000
  const total = OWNER_MARKS_CAP + 5
  for (let id = first; id < first + total; id += 1) {
    setOwnerMark(id, "clickbait", 9)
  }
  const { marks } = ownerMarksState.get()
  assert.equal(Object.keys(marks).length, OWNER_MARKS_CAP)
  // The oldest marks (the migrated at=0 ones and the first inserts) are evicted, the newest kept.
  assert.equal(marks["11"], undefined)
  assert.equal(getOwnerMark(first), null)
  assert.equal(getOwnerMark(first + total - 1), "clickbait")
  assert.equal(Object.keys(storedMarks()).length, OWNER_MARKS_CAP)
})

// --- migration safety: fresh module instances against a swappable storage ---------------
// Each `./ownerMarksState.js?<tag>` import is a distinct module that runs load() once against
// the currently installed globalThis.localStorage.

test("a failed versioned write (quota) keeps the legacy keys and retries on the next load", async () => {
  const map = new Map([
    ["feed-triage:not-clickbait-entries", JSON.stringify([21, 22, 23])],
    ["feed-triage:dismissed:5", "3"],
  ])
  const calls = installStorage(map, { throwOnSet: true })
  const mod = await import("./ownerMarksState.js?quota")
  const state = mod.ownerMarksState.get()
  // The session runs from the in-memory migrated map...
  assert.equal(state.marks["21"].mark, "not-clickbait")
  assert.equal(state.marks["23"].feedId, null)
  assert.deepEqual(state.legacyDismissals, { 5: 3 })
  assert.equal(mod.feedMarkCountsState.get()["5"].notClickbait, 3)
  // ...but nothing legacy was deleted and no versioned key survived the failed write.
  assert.equal(map.has("feed-triage:not-clickbait-entries"), true)
  assert.equal(map.has("feed-triage:dismissed:5"), true)
  assert.equal(map.has(mod.OWNER_MARKS_KEY), false)
  assert.equal(
    calls.some(([op, key]) => op === "removeItem" && key !== mod.OWNER_MARKS_KEY),
    false,
    "no legacy key was removed",
  )
  // The next load (working storage, legacy keys still there) migrates and cleans up.
  installStorage(map)
  const retried = await import("./ownerMarksState.js?retry")
  assert.ok(map.has(retried.OWNER_MARKS_KEY))
  assert.equal(map.has("feed-triage:not-clickbait-entries"), false)
  assert.equal(map.has("feed-triage:dismissed:5"), false)
  assert.equal(retried.getOwnerMark(21), "not-clickbait")
})

test("a failed read-back verification keeps the legacy keys untouched", async () => {
  const map = new Map([["feed-triage:not-clickbait-entries", JSON.stringify([31])]])
  installStorage(map, { corrupt: true }) // setItem stores garbage, so the read-back mismatches
  const mod = await import("./ownerMarksState.js?corrupt")
  assert.equal(
    mod.ownerMarksState.get().marks["31"].mark,
    "not-clickbait",
    "in-memory map still migrated",
  )
  assert.equal(map.has("feed-triage:not-clickbait-entries"), true, "legacy key kept")
  assert.equal(map.has(mod.OWNER_MARKS_KEY), false, "corrupt versioned key removed for the retry")
})

test("migration writes the versioned key before deleting any legacy key", async () => {
  const map = new Map([
    ["feed-triage:not-clickbait-entries", JSON.stringify([41, 42])],
    ["feed-triage:dismissed:6", "1"],
  ])
  const calls = installStorage(map)
  const mod = await import("./ownerMarksState.js?order")
  const writeIndex = calls.findIndex(([op, key]) => op === "setItem" && key === mod.OWNER_MARKS_KEY)
  assert.ok(writeIndex !== -1, "the versioned key was written")
  const legacyRemovals = calls
    .map(([op, key], index) => ({ op, key, index }))
    .filter(({ op, key }) => op === "removeItem" && key !== mod.OWNER_MARKS_KEY)
  assert.ok(legacyRemovals.length >= 2, "the read-and-included legacy keys were deleted")
  for (const { index } of legacyRemovals) {
    assert.ok(index > writeIndex, "every legacy delete happens after the verified write")
  }
  assert.equal(map.has(mod.OWNER_MARKS_KEY), true)
})

test("a throwing legacy read aborts the whole migration: nothing written, nothing deleted", async () => {
  const map = new Map([
    ["feed-triage:not-clickbait-entries", JSON.stringify([61, 62])],
    ["feed-triage:dismissed:5", "3"], // getItem throws on this one
    ["feed-triage:dismissed:6", "1"],
  ])
  const calls = installStorage(map, { throwOnGet: "feed-triage:dismissed:5" })
  const mod = await import("./ownerMarksState.js?abort-read")
  // The session keeps running on the legacy data read before the throw...
  assert.equal(mod.ownerMarksState.get().marks["61"].mark, "not-clickbait")
  // ...but no versioned key was written and no key at all was deleted.
  assert.equal(map.has(mod.OWNER_MARKS_KEY), false)
  assert.deepEqual([...map.keys()].toSorted(), [
    "feed-triage:dismissed:5",
    "feed-triage:dismissed:6",
    "feed-triage:not-clickbait-entries",
  ])
  assert.equal(
    calls.some(([op]) => op === "removeItem"),
    false,
  )
  // The next load with working reads migrates and cleans up.
  installStorage(map)
  const retried = await import("./ownerMarksState.js?abort-read-retry")
  assert.ok(map.has(retried.OWNER_MARKS_KEY))
  assert.equal(map.has("feed-triage:not-clickbait-entries"), false)
  assert.equal(map.has("feed-triage:dismissed:5"), false)
})

test("a throwing legacy enumeration aborts the whole migration: nothing written, nothing deleted", async () => {
  const map = new Map([
    ["feed-triage:not-clickbait-entries", JSON.stringify([71])],
    ["feed-triage:dismissed:5", "3"],
  ])
  const calls = installStorage(map, { throwOnEnumerate: true })
  const mod = await import("./ownerMarksState.js?abort-enumerate")
  assert.equal(map.has(mod.OWNER_MARKS_KEY), false, "nothing written")
  assert.deepEqual(
    [...map.keys()].toSorted(),
    ["feed-triage:dismissed:5", "feed-triage:not-clickbait-entries"],
    "nothing deleted",
  )
  assert.equal(
    calls.some(([op]) => op === "removeItem" || op === "setItem"),
    false,
  )
})

test("migration caps the legacy set at the newest OWNER_MARKS_CAP ids", async () => {
  const ids = Array.from({ length: OWNER_MARKS_CAP + 500 }, (_, index) => 1000 + index)
  const map = new Map([["feed-triage:not-clickbait-entries", JSON.stringify(ids)]])
  installStorage(map)
  const mod = await import("./ownerMarksState.js?capmigration")
  const { marks } = mod.ownerMarksState.get()
  assert.equal(Object.keys(marks).length, OWNER_MARKS_CAP)
  // The array was append-ordered (oldest first): the newest OWNER_MARKS_CAP ids are kept.
  assert.equal(marks["1000"], undefined)
  assert.equal(marks["1499"], undefined)
  assert.equal(marks["1500"].mark, "not-clickbait")
  assert.equal(marks[String(1000 + OWNER_MARKS_CAP + 499)].mark, "not-clickbait")
  assert.equal(Object.keys(JSON.parse(map.get(mod.OWNER_MARKS_KEY)).marks).length, OWNER_MARKS_CAP)
})

test("undo restores the exact snapshot, including migrated feedId-null records", async () => {
  const map = new Map([["feed-triage:not-clickbait-entries", JSON.stringify([51])]])
  installStorage(map)
  const mod = await import("./ownerMarksState.js?undo")
  const { deriveFeedThreshold: derive } = await import("@/utils/feed-triage/clickbait.js")
  const before = mod.ownerMarksState.get().marks["51"]
  assert.deepEqual(before, { mark: "not-clickbait", feedId: null, at: 0 })
  const countsBefore = mod.feedMarkCountsState.get()
  const thresholdBefore = derive(0.57, countsBefore["7"] ?? {})
  const snapshot = mod.snapshotOwnerMarks()
  mod.setOwnerMark(51, "clickbait", 7)
  assert.notEqual(mod.feedMarkCountsState.get()["7"]?.clickbait, countsBefore["7"]?.clickbait)
  mod.restoreOwnerMarks(snapshot)
  assert.deepEqual(mod.ownerMarksState.get().marks["51"], before, "record restored verbatim")
  assert.deepEqual(mod.feedMarkCountsState.get(), countsBefore)
  assert.equal(derive(0.57, mod.feedMarkCountsState.get()["7"] ?? {}), thresholdBefore)
  // And the persisted copy matches too.
  assert.deepEqual(JSON.parse(map.get(mod.OWNER_MARKS_KEY)).marks["51"], before)
})

test(`undo with eviction: ${OWNER_MARKS_CAP} marks + 1 new -> Undo -> exactly the original records`, async () => {
  const map = new Map()
  installStorage(map)
  const mod = await import("./ownerMarksState.js?evict")
  for (let id = 1; id <= OWNER_MARKS_CAP; id += 1) {
    mod.setOwnerMark(id, "clickbait", 9)
  }
  const before = mod.snapshotOwnerMarks()
  assert.equal(Object.keys(before).length, OWNER_MARKS_CAP)
  // One more mark overflows the cap and evicts the oldest record (id 1).
  mod.setOwnerMark(OWNER_MARKS_CAP + 1, "clickbait", 9)
  assert.equal(Object.keys(mod.ownerMarksState.get().marks).length, OWNER_MARKS_CAP)
  assert.equal(mod.getOwnerMark(1), null, "id 1 was evicted")
  mod.restoreOwnerMarks(before)
  assert.deepEqual(mod.ownerMarksState.get().marks, before)
  assert.deepEqual(JSON.parse(map.get(mod.OWNER_MARKS_KEY)).marks, before)
  assert.equal(mod.getOwnerMark(1), "clickbait", "the evicted record is back")
  assert.equal(mod.getOwnerMark(OWNER_MARKS_CAP + 1), null, "the new mark is gone")
})

test("batch undo restores the whole-map snapshot even when a batch target evicts a later target", async () => {
  const map = new Map()
  installStorage(map)
  const mod = await import("./ownerMarksState.js?batchundo")
  for (let id = 1; id <= OWNER_MARKS_CAP; id += 1) {
    mod.setOwnerMark(id, "clickbait", 9)
  }
  const before = mod.snapshotOwnerMarks()
  // The batch's first commit evicts record 1, which is itself a later target: per-target
  // previous records would lose it. The whole-map snapshot must not.
  mod.setOwnerMark(OWNER_MARKS_CAP + 1, "clickbait", 9) // evicts id 1
  mod.setOwnerMark(1, "not-clickbait", 9) // id 1 was already evicted here
  mod.setOwnerMark(OWNER_MARKS_CAP + 2, "clickbait", 9) // evicts id 2
  assert.equal(mod.getOwnerMark(1), "not-clickbait")
  mod.restoreOwnerMarks(before)
  assert.deepEqual(mod.ownerMarksState.get().marks, before, "exactly the original 2000 records")
  assert.deepEqual(JSON.parse(map.get(mod.OWNER_MARKS_KEY)).marks, before)
  assert.equal(mod.getOwnerMark(1), "clickbait")
  assert.equal(mod.getOwnerMark(2), "clickbait")
})

test("an aborted migration never loses legacy data across sessions (pending status)", async () => {
  const map = new Map([
    ["feed-triage:not-clickbait-entries", JSON.stringify([42, 43])],
    ["feed-triage:dismissed:5", "2"], // getItem throws on this one -> the migration aborts
  ])
  installStorage(map, { throwOnGet: "feed-triage:dismissed:5" })
  const mod1 = await import("./ownerMarksState.js?pending1")
  // Aborted: nothing written, nothing deleted, the session runs on the legacy data read so far.
  assert.equal(map.has(mod1.OWNER_MARKS_KEY), false)
  assert.equal(mod1.getOwnerMark(42), "not-clickbait")
  assert.equal(map.has("feed-triage:not-clickbait-entries"), true)
  // New marks in the same aborted session persist the map as "pending"; legacy is kept.
  mod1.setOwnerMark(99, "clickbait", 9)
  mod1.setOwnerMark(42, "clickbait", 7) // changes a legacy id in-session
  const persisted = JSON.parse(map.get(mod1.OWNER_MARKS_KEY))
  assert.equal(persisted.migration, "pending", "writes during an aborted session are pending")
  assert.equal(
    map.has("feed-triage:not-clickbait-entries"),
    true,
    "legacy never deleted while pending",
  )
  assert.equal(map.has("feed-triage:dismissed:5"), true)
  // Next load (working reads): the pending versioned key triggers a re-run that MERGES the
  // legacy data into the versioned map — existing versioned records win per id — verifies,
  // marks itself complete, and only then deletes the read-and-included legacy keys.
  installStorage(map)
  const mod2 = await import("./ownerMarksState.js?pending2")
  const { marks, legacyDismissals } = mod2.ownerMarksState.get()
  assert.equal(marks["42"].mark, "clickbait", "the versioned record wins over legacy for id 42")
  assert.equal(marks["43"].mark, "not-clickbait", "article 43's legacy mark is merged in")
  assert.equal(marks["99"].mark, "clickbait")
  assert.deepEqual(legacyDismissals, { 5: 2 }, "the legacy counter is merged exactly once")
  assert.equal(JSON.parse(map.get(mod2.OWNER_MARKS_KEY)).migration, "complete")
  assert.equal(
    map.has("feed-triage:not-clickbait-entries"),
    false,
    "legacy deleted only once complete",
  )
  assert.equal(map.has("feed-triage:dismissed:5"), false)
})

test("a failed write during a pending re-run keeps the earlier pending map", async () => {
  const pending = {
    version: 1,
    migration: "pending",
    revision: 3,
    legacyDismissals: {},
    marks: { 99: { mark: "clickbait", feedId: 7, at: 1000 } },
  }
  const map = new Map([
    ["feed-triage:not-clickbait-entries", JSON.stringify([41])],
    ["owner-marks:v1", JSON.stringify(pending)],
  ])
  installStorage(map, { throwOnSet: true }) // quota: the previous value stays as it was
  const mod = await import("./ownerMarksState.js?pending-quota")
  assert.equal(mod.getOwnerMark(99), "clickbait")
  const kept = JSON.parse(map.get(mod.OWNER_MARKS_KEY) ?? "null")
  assert.equal(
    kept?.marks?.["99"]?.mark,
    "clickbait",
    "the pending map must survive a failed write",
  )
  assert.equal(map.has("feed-triage:not-clickbait-entries"), true)
})
