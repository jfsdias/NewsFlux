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
      const target = `${path.resolve(sourceRoot, specifier.slice(2)).replace(/\.js$/, "")}.js`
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
  OWNER_SAMPLES_CAP,
  ownerMarksState,
  restoreOwnerMarks,
  setStoriesKind,
  snapshotOwnerMarks,
} = await import("./ownerMarksState.js")

// The rules take the first for news and the second for a shop offer.
const news = (id, feedId = 7) => ({
  id,
  title: `The harbour reopens after ${id} days`,
  url: `https://site.example/city/${id}`,
  feed: { id: feedId },
})
const offer = (id, feedId = 7) => ({
  ...news(id, feedId),
  title: "Wireless earbuds are 45% off today only",
})
const markOf = (id, state = ownerMarksState) => state.get().marks[String(id)]?.mark ?? null

const storedMarks = () => JSON.parse(storage.get(OWNER_MARKS_KEY)).marks

test("migrates the legacy not-clickbait set and dismiss counters into the versioned map", () => {
  const state = ownerMarksState.get()
  assert.equal(state.marks["11"].mark, "not-clickbait")
  assert.equal(state.marks["12"].mark, "not-clickbait")
  // Their feed is unknown.
  assert.equal(state.marks["11"].feedId, null)
  assert.deepEqual(state.legacyDismissals, { 7: 4, 8: 2 })
  // The versioned key is written and the read-and-included legacy keys are gone.
  assert.ok(storage.has(OWNER_MARKS_KEY))
  assert.equal(JSON.parse(storage.get(OWNER_MARKS_KEY)).version, 1)
  assert.equal(storage.has("feed-triage:not-clickbait-entries"), false)
  assert.equal(storage.has("feed-triage:dismissed:7"), false)
})

test("the reader's word: a kind, another kind, news, and Undo; every change persists", () => {
  const revisionBefore = ownerMarksState.get().revision
  assert.equal(setStoriesKind([news(1)], "lottery"), true)
  const { at, sample, ...record } = ownerMarksState.get().marks["1"]
  assert.deepEqual(record, { mark: "clickbait", feedId: "7", kind: "lottery" })
  assert.ok(at > 0)
  assert.equal(sample.title, news(1).title)
  assert.equal(setStoriesKind([news(1)], "lottery"), false, "the same word again changes nothing")

  assert.equal(setStoriesKind([news(1)], "guide"), true)
  assert.equal(ownerMarksState.get().marks["1"].kind, "guide")
  // The rules already take it for news: no mark is needed to say so.
  assert.equal(setStoriesKind([news(1)], null), true)
  assert.equal(storedMarks()["1"], undefined)
  assert.equal(setStoriesKind([news(1)], null), false)
  assert.ok(ownerMarksState.get().revision > revisionBefore)

  const before = snapshotOwnerMarks()
  setStoriesKind([news(2), news(3), offer(4)], "sponsored")
  assert.equal(Object.keys(storedMarks()).length, Object.keys(before).length + 3)
  restoreOwnerMarks(before)
  assert.deepEqual(ownerMarksState.get().marks, before)
  assert.deepEqual(storedMarks(), before)
})

test("a correction remembers what the rules had said, and agreeing with them takes it back", () => {
  const before = snapshotOwnerMarks()
  setStoriesKind([offer(5)], "guide")
  assert.equal(storedMarks()["5"].kind, "guide")
  assert.equal(storedMarks()["5"].was, "deal")
  setStoriesKind([offer(5)], "deal")
  assert.equal(storedMarks()["5"], undefined)
  restoreOwnerMarks(before)
})

test("a story back in the list stays there when the reader takes it for what the rules had said", () => {
  const before = snapshotOwnerMarks()
  setStoriesKind([offer(5)], null)
  assert.equal(markOf(5), "not-clickbait")
  assert.equal(storedMarks()["5"].was, "deal")
  assert.equal(storedMarks()["5"].kind, undefined)
  assert.ok(storedMarks()["5"].sample)
  setStoriesKind([offer(5)], "deal")
  const { at, ...record } = storedMarks()["5"]
  assert.ok(at > 0)
  // It says nothing the rules did not say: there is nothing to learn from it.
  assert.deepEqual(record, { mark: "clickbait", feedId: "7", kind: "deal", was: "deal" })
  restoreOwnerMarks(before)
})

test("a story whose source is not known keeps no words: there is no source to learn for", () => {
  const before = snapshotOwnerMarks()
  const { feed, feed_id: feedId, ...sourceless } = offer(5)
  assert.ok(feed?.id ?? feedId)
  setStoriesKind([sourceless], null)
  assert.equal(markOf(5), "not-clickbait")
  assert.equal(storedMarks()["5"].sample, undefined)
  restoreOwnerMarks(before)
})

test("only the newest marks keep the words to learn from, and those are few", () => {
  const before = snapshotOwnerMarks()
  const long = {
    ...offer(6),
    title: `45% off ${"x".repeat(999)}`,
    tags: Array.from({ length: 20 }, () => "Deals"),
  }
  setStoriesKind([long], null)
  const { sample } = storedMarks()["6"]
  assert.equal(sample.title.length, 240)
  assert.equal(sample.tags.length, 8)
  assert.equal(sample.author, "")
  const later = Array.from({ length: OWNER_SAMPLES_CAP }, (_, index) => news(5000 + index))
  setStoriesKind(later, "clickbait")
  assert.equal(storedMarks()["6"].sample, undefined)
  assert.equal(storedMarks()["6"].was, "deal")
  assert.equal(
    Object.values(storedMarks()).filter((record) => record.sample).length,
    OWNER_SAMPLES_CAP,
  )
  restoreOwnerMarks(before)
})

test(`the map is capped at the newest ${OWNER_MARKS_CAP} marks by time`, () => {
  const first = 1000
  const total = OWNER_MARKS_CAP + 5
  setStoriesKind(
    Array.from({ length: total }, (_, index) => news(first + index)),
    "clickbait",
  )
  const { marks } = ownerMarksState.get()
  assert.equal(Object.keys(marks).length, OWNER_MARKS_CAP)
  // The oldest marks (the migrated at=0 ones and the first inserts) are evicted, the newest kept.
  assert.equal(marks["11"], undefined)
  assert.equal(markOf(first), null)
  assert.equal(markOf(first + total - 1), "clickbait")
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
  assert.equal(markOf(21, retried.ownerMarksState), "not-clickbait")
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
  const before = mod.ownerMarksState.get().marks["51"]
  assert.deepEqual(before, { mark: "not-clickbait", feedId: null, at: 0 })
  const snapshot = mod.snapshotOwnerMarks()
  mod.setStoriesKind([news(51)], "clickbait")
  assert.equal(markOf(51, mod.ownerMarksState), "clickbait")
  mod.restoreOwnerMarks(snapshot)
  assert.deepEqual(mod.ownerMarksState.get().marks["51"], before, "record restored verbatim")
  // And the persisted copy matches too.
  assert.deepEqual(JSON.parse(map.get(mod.OWNER_MARKS_KEY)).marks["51"], before)
})

test(`undo with eviction: ${OWNER_MARKS_CAP} marks + 1 new -> Undo -> exactly the original records`, async () => {
  const map = new Map()
  installStorage(map)
  const mod = await import("./ownerMarksState.js?evict")
  mod.setStoriesKind(
    Array.from({ length: OWNER_MARKS_CAP }, (_, index) => news(index + 1)),
    "clickbait",
  )
  const before = mod.snapshotOwnerMarks()
  assert.equal(Object.keys(before).length, OWNER_MARKS_CAP)
  // One more mark overflows the cap and evicts the oldest record (id 1).
  mod.setStoriesKind([news(OWNER_MARKS_CAP + 1)], "clickbait")
  assert.equal(Object.keys(mod.ownerMarksState.get().marks).length, OWNER_MARKS_CAP)
  assert.equal(markOf(1, mod.ownerMarksState), null, "id 1 was evicted")
  mod.restoreOwnerMarks(before)
  assert.deepEqual(mod.ownerMarksState.get().marks, before)
  assert.deepEqual(JSON.parse(map.get(mod.OWNER_MARKS_KEY)).marks, before)
  assert.equal(markOf(1, mod.ownerMarksState), "clickbait", "the evicted record is back")
  assert.equal(markOf(OWNER_MARKS_CAP + 1, mod.ownerMarksState), null, "the new mark is gone")
})

test("batch undo restores the whole-map snapshot even when a batch target evicts a later target", async () => {
  const map = new Map()
  installStorage(map)
  const mod = await import("./ownerMarksState.js?batchundo")
  mod.setStoriesKind(
    Array.from({ length: OWNER_MARKS_CAP }, (_, index) => news(index + 1)),
    "clickbait",
  )
  const before = mod.snapshotOwnerMarks()
  // The batch's first commit evicts record 1, which is itself a later target: per-target
  // previous records would lose it. The whole-map snapshot must not.
  mod.setStoriesKind([news(OWNER_MARKS_CAP + 1)], "clickbait") // evicts id 1
  mod.setStoriesKind([offer(1)], null) // id 1 was already evicted here
  mod.setStoriesKind([news(OWNER_MARKS_CAP + 2)], "clickbait") // evicts id 2
  assert.equal(markOf(1, mod.ownerMarksState), "not-clickbait")
  mod.restoreOwnerMarks(before)
  assert.deepEqual(mod.ownerMarksState.get().marks, before, "exactly the original 2000 records")
  assert.deepEqual(JSON.parse(map.get(mod.OWNER_MARKS_KEY)).marks, before)
  assert.equal(markOf(1, mod.ownerMarksState), "clickbait")
  assert.equal(markOf(2, mod.ownerMarksState), "clickbait")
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
  assert.equal(markOf(42, mod1.ownerMarksState), "not-clickbait")
  assert.equal(map.has("feed-triage:not-clickbait-entries"), true)
  // New marks in the same aborted session persist the map as "pending"; legacy is kept.
  mod1.setStoriesKind([news(99)], "clickbait")
  mod1.setStoriesKind([news(42)], "clickbait") // changes a legacy id in-session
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
  assert.equal(markOf(99, mod.ownerMarksState), "clickbait")
  const kept = JSON.parse(map.get(mod.OWNER_MARKS_KEY) ?? "null")
  assert.equal(
    kept?.marks?.["99"]?.mark,
    "clickbait",
    "the pending map must survive a failed write",
  )
  assert.equal(map.has("feed-triage:not-clickbait-entries"), true)
})
