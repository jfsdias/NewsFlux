import { atom } from "nanostores"

import { NOT_NEWS_KINDS } from "@/utils/not-news/rules"
import { answerOnce, detectOnce, listedKind } from "@/utils/not-news/verdict"

// The owner's own word on stories: "clickbait" means "not news" and "not-clickbait" means "this is
// news" (the stored values are older than the wording on the screen). One local map
// entryId -> { mark, feedId, at, kind, was, from, sample }: `kind` is what the owner said a story is,
// `was` what the rules had taken it for, `from` the kind its list had placed it by until then, and
// `sample` the few words the app can learn from (title, address, labels, author), kept for the newest
// OWNER_SAMPLES_CAP marks. The map is in localStorage under a
// versioned key, capped to the newest OWNER_MARKS_CAP marks by time. It is never sent to any server:
// utils/not-news/verdict.js reads it on the device.
//
// Migration (from the previous local feedback: `feed-triage:not-clickbait-entries`, a bare id
// set, and the per-feed `feed-triage:dismissed:<feedId>` counters): the versioned key is written
// FIRST, read back and verified, and only then are the legacy keys deleted — and only the keys
// whose values were read and included in the verified map. If enumerating the legacy keys or
// reading ANY legacy value throws, the whole migration is aborted: nothing is written, nothing
// is deleted, the session keeps running on the legacy data read so far, and the next load
// retries. A failed write (quota) or failed verification likewise leaves the legacy keys
// untouched and runs from the in-memory migrated map. The versioned record carries a
// `migration` status: writes during a session whose migration aborted persist as "pending", and
// on the next load a missing or "pending" versioned key re-runs the migration MERGING the legacy
// data into the versioned map (existing versioned records win per id), verifies, marks itself
// "complete" and only then deletes the read-and-included legacy keys — legacy keys are never
// deleted while the status is "pending", so an aborted migration can never lose legacy data.
// The old ids become "not-clickbait" marks
// (feedId unknown, oldest timestamps so the cap evicts them first, and the newest
// OWNER_MARKS_CAP of them are kept), and the old counters stay in the record as `legacyDismissals`.

export const OWNER_MARKS_KEY = "owner-marks:v1"
export const OWNER_MARKS_CAP = 2000
export const OWNER_SAMPLES_CAP = 300
const OWNER_MARK_NOT_NEWS = "clickbait"
export const OWNER_MARK_NEWS = "not-clickbait"

const LEGACY_ENTRIES_KEY = "feed-triage:not-clickbait-entries"
const LEGACY_DISMISS_PREFIX = "feed-triage:dismissed:"

const isOwnerMark = (value) => value === OWNER_MARK_NOT_NEWS || value === OWNER_MARK_NEWS

const toText = (value, max) => (typeof value === "string" ? value.slice(0, max) : "")

/** The few words of a story that the app can learn from. */
export const toSample = ({ title, url, tags, author }) => ({
  title: toText(title, 240),
  url: toText(url, 300),
  tags: Array.isArray(tags) ? tags.slice(0, 8).map((tag) => toText(tag, 60)) : [],
  author: toText(author, 60),
})

const toRecord = ({ mark, feedId, at, kind, was, from, sample }) => ({
  mark,
  feedId: feedId === null || feedId === undefined ? null : String(feedId),
  at: Number.isFinite(at) ? at : 0,
  ...(mark === OWNER_MARK_NOT_NEWS && NOT_NEWS_KINDS.includes(kind) ? { kind } : {}),
  ...(NOT_NEWS_KINDS.includes(was) ? { was } : {}),
  ...(NOT_NEWS_KINDS.includes(from) ? { from } : {}),
  ...(sample && typeof sample === "object" ? { sample: toSample(sample) } : {}),
})

// { revision, legacyDismissals: { [feedId]: number }, marks: { [id]: record } }
export const ownerMarksState = atom({ revision: 0, legacyDismissals: {}, marks: {} })

const storage = () => {
  try {
    return globalThis.localStorage ?? null
  } catch {
    return null
  }
}

const readJSON = (key) => {
  try {
    const raw = storage()?.getItem(key)
    return raw ? JSON.parse(raw) : null
  } catch {
    return null
  }
}

const writeJSON = (key, value) => {
  try {
    storage()?.setItem(key, JSON.stringify(value))
  } catch {
    // Best-effort local state (private mode, full quota): the in-memory atom still updates.
  }
}

const removeKey = (key) => {
  try {
    storage()?.removeItem(key)
  } catch {
    // Best-effort cleanup.
  }
}

const sanitizeMarks = (raw) => {
  const marks = {}
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return marks
  }
  for (const [id, value] of Object.entries(raw)) {
    const numericId = Number(id)
    if (!Number.isFinite(numericId) || !value || !isOwnerMark(value.mark)) {
      continue
    }
    marks[String(numericId)] = toRecord(value)
  }
  return marks
}

// Reads the legacy keys WITHOUT removing anything. Any throw while enumerating the keys or
// reading a value aborts the whole migration (`aborted: true`): the caller then writes nothing and
// deletes nothing. Each key records whether its value was read and included in the migrated map,
// so only read-and-included keys are ever deleted.
/**
 * @typedef {Object} LegacyCollection
 * @property {boolean} aborted
 * @property {{ raw: string | null, read: boolean, included: boolean } | null} entries
 * @property {{ key: string | null, read: boolean, included: boolean }[]} dismissals
 * @property {Record<string, number>} legacyDismissals
 */
const collectLegacy = () => {
  const collected = /** @type {LegacyCollection} */ ({
    aborted: false,
    entries: null,
    dismissals: [],
    legacyDismissals: {},
  })
  try {
    const store = storage()
    if (!store) {
      collected.aborted = true
      return collected
    }
    const keys = []
    for (let index = 0; index < store.length; index += 1) {
      keys.push(store.key(index))
    }
    for (const key of keys) {
      if (key === LEGACY_ENTRIES_KEY) {
        const raw = store.getItem(key)
        collected.entries = { raw, read: true, included: false }
        continue
      }
      if (key?.startsWith(LEGACY_DISMISS_PREFIX)) {
        const raw = store.getItem(key)
        const feedId = key.slice(LEGACY_DISMISS_PREFIX.length)
        const count = Number(raw)
        const included = Boolean(feedId) && Number.isFinite(count) && count > 0
        collected.dismissals.push({ key, read: true, included })
        if (included) {
          collected.legacyDismissals[feedId] = Math.floor(count)
        }
      }
    }
  } catch {
    collected.aborted = true
  }
  return collected
}

// Marks only count as included when the entries value parsed to an array (its ids are in the map).
const markEntriesIncluded = (legacy) => {
  if (!legacy.entries?.read) {
    return
  }
  let parsed = /** @type {unknown} */ (null)
  try {
    parsed = legacy.entries.raw ? JSON.parse(legacy.entries.raw) : null
  } catch {
    parsed = null
  }
  legacy.entries.included = Array.isArray(parsed)
}

// The old entries set was append-ordered (oldest first): keep the newest OWNER_MARKS_CAP of it.
const legacyMarksFrom = (raw) => {
  let parsed = /** @type {unknown} */ (null)
  try {
    parsed = raw ? JSON.parse(raw) : null
  } catch {
    parsed = null
  }
  const ids = Array.isArray(parsed)
    ? parsed.map(Number).filter((value) => Number.isFinite(value))
    : []
  const marks = {}
  for (const id of ids.slice(-OWNER_MARKS_CAP)) {
    // Oldest timestamps: the runtime cap evicts the migrated marks first.
    marks[String(id)] = { mark: OWNER_MARK_NEWS, feedId: null, at: 0 }
  }
  return marks
}

// Writes the versioned key, reads it back and verifies the record survived; only a verified
// write may delete the legacy keys.
const persistVerified = (state, migration) => {
  const payload = { version: 1, migration, ...state }
  try {
    const store = storage()
    if (!store) {
      return false
    }
    store.setItem(OWNER_MARKS_KEY, JSON.stringify(payload))
    const raw = store.getItem(OWNER_MARKS_KEY)
    const readBack = raw ? JSON.parse(raw) : null
    if (!readBack || readBack.version !== 1 || typeof readBack.marks !== "object") {
      return false
    }
    return (
      readBack.migration === migration &&
      JSON.stringify(readBack.marks) === JSON.stringify(state.marks) &&
      JSON.stringify(readBack.legacyDismissals ?? {}) === JSON.stringify(state.legacyDismissals)
    )
  } catch {
    return false
  }
}

const isValidStored = (stored) =>
  Boolean(stored && stored.version === 1 && stored.marks && typeof stored.marks === "object")

const deleteReadAndIncluded = (legacy) => {
  if (legacy.entries?.included) {
    removeKey(LEGACY_ENTRIES_KEY)
  }
  for (const dismissal of legacy.dismissals) {
    if (dismissal.included) {
      removeKey(dismissal.key)
    }
  }
}

// Whether the versioned record still has legacy data to merge on the next load. While true,
// every persisted write carries migration: "pending" and no legacy key is ever deleted.
let migrationPending = false

const storedLegacyDismissals = (stored) =>
  isValidStored(stored) && stored.legacyDismissals && typeof stored.legacyDismissals === "object"
    ? stored.legacyDismissals
    : {}

const load = () => {
  const stored = readJSON(OWNER_MARKS_KEY)
  if (isValidStored(stored) && stored.migration === "complete") {
    migrationPending = false
    ownerMarksState.set({
      revision: Number.isFinite(stored.revision) ? stored.revision : 0,
      legacyDismissals: { ...storedLegacyDismissals(stored) },
      marks: sanitizeMarks(stored.marks),
    })
    // The versioned key verified on read, so any legacy leftovers (a crash between the write
    // and the delete) were already folded into it: drop the ones that could be read now.
    const legacy = collectLegacy()
    markEntriesIncluded(legacy)
    if (!legacy.aborted) {
      deleteReadAndIncluded(legacy)
    }
    return
  }
  // Migration path (versioned key missing or "pending"): build the in-memory map by MERGING
  // the legacy keys into the existing versioned records (versioned records win per id), write +
  // verify the versioned key as "complete", and only then delete the legacy keys whose values
  // were read and included. On any failure (aborted collection, quota, failed verification)
  // nothing is deleted and the next load retries; writes in the meantime persist as "pending".
  const legacy = collectLegacy()
  markEntriesIncluded(legacy)
  const marks = legacyMarksFrom(legacy.entries?.raw ?? null)
  for (const [id, record] of Object.entries(
    sanitizeMarks(isValidStored(stored) ? stored.marks : null),
  )) {
    marks[id] = record // existing versioned records win over legacy for the same id
  }
  const state = {
    revision: isValidStored(stored) && Number.isFinite(stored.revision) ? stored.revision : 1,
    legacyDismissals: { ...legacy.legacyDismissals, ...storedLegacyDismissals(stored) },
    marks,
  }
  ownerMarksState.set(state)
  if (legacy.aborted) {
    migrationPending = true
    return
  }
  if (persistVerified(state, "complete")) {
    migrationPending = false
    deleteReadAndIncluded(legacy)
  } else {
    migrationPending = true
    // A failed write (quota) leaves the previous value in place: keep it, it may hold "pending"
    // marks from an earlier session. Only a garbage read-back is removed, so it can't block the retry.
    if (!isValidStored(readJSON(OWNER_MARKS_KEY))) {
      removeKey(OWNER_MARKS_KEY)
    }
  }
}
load()

const persist = (state) => {
  writeJSON(OWNER_MARKS_KEY, {
    version: 1,
    migration: migrationPending ? "pending" : "complete",
    ...state,
  })
}

const newest = (rows, cap) =>
  rows
    .toSorted((a, b) => a[1].at - b[1].at || Number(a[0]) - Number(b[0]))
    .slice(Math.max(0, rows.length - cap))

// Keeps the newest OWNER_MARKS_CAP marks by time (ties broken by id), the samples of the newest
// OWNER_SAMPLES_CAP of them, and bumps the revision so subscribers can react.
const commit = (marks, legacyDismissals) => {
  const state = ownerMarksState.get()
  const rows = Object.entries(marks)
  let next = marks
  if (rows.length > OWNER_MARKS_CAP) {
    next = Object.fromEntries(newest(rows, OWNER_MARKS_CAP))
  }
  const sampled = Object.entries(next).filter(([, record]) => record.sample)
  if (sampled.length > OWNER_SAMPLES_CAP) {
    const kept = new Set(newest(sampled, OWNER_SAMPLES_CAP).map(([id]) => id))
    next = Object.fromEntries(
      Object.entries(next).map(([id, record]) => {
        const { sample, ...rest } = record
        return [id, sample && !kept.has(id) ? rest : record]
      }),
    )
  }
  const nextState = { revision: state.revision + 1, legacyDismissals, marks: next }
  ownerMarksState.set(nextState)
  persist(nextState)
}

/**
 * The reader's word on what some stories are: one of the kinds, or null for news. A story the app
 * already sees that way, by the rules and by what it learned (`learned`, see learn.js), needs no mark,
 * so an opposite one is only taken back, unless that would move the story on the screen (its list was
 * loaded at `loadedAt`). Returns true when something changed. Callers take a `snapshotOwnerMarks()`
 * first and offer it as the Undo.
 *
 * @param {any[]} entries
 * @param {string | null} kind
 * @param {{
 *   isLearning?: boolean,
 *   learned?: import("@/utils/not-news/learn").Learned | null,
 *   loadedAt?: number | null,
 * }} [options] `isLearning: false` keeps no words of the stories to learn from.
 */
export const setStoriesKind = (
  entries,
  kind,
  { isLearning = true, learned = null, loadedAt = null } = {},
) => {
  const state = ownerMarksState.get()
  const marks = { ...state.marks }
  const mark = kind ? OWNER_MARK_NOT_NEWS : OWNER_MARK_NEWS
  let changed = false
  for (const entry of entries) {
    const id = String(entry.id)
    const previous = marks[id]
    const was = detectOnce(entry)?.kind ?? null
    const from = listedKind(entry, previous, { learned, loadedAt })
    const isKnown = kind === was && kind === (answerOnce(entry, learned)?.kind ?? null)
    if (isKnown && from === kind) {
      changed ||= Boolean(previous)
      delete marks[id]
      continue
    }
    if (previous?.mark === mark && (previous.kind ?? null) === kind) {
      continue
    }
    changed = true
    const feedId = entry.feed?.id ?? entry.feed_id
    marks[id] = toRecord({
      mark,
      feedId,
      at: Date.now(),
      kind,
      was,
      from,
      // The app had it right, or no source to learn it for: nothing to learn.
      sample: isKnown || !isLearning || !feedId ? null : entry,
    })
  }
  if (changed) {
    commit(marks, state.legacyDismissals)
  }
  return changed
}

/**
 * One snapshot of the whole marks map (at most OWNER_MARKS_CAP records, cheap), taken before a
 * mark/clear operation (single or batch). Undo restores it wholesale, so records the cap evicted
 * mid-batch are restored too.
 */
export const snapshotOwnerMarks = () => {
  const copy = {}
  for (const [id, record] of Object.entries(ownerMarksState.get().marks)) {
    copy[id] = { ...record }
  }
  return copy
}

/** Drops what the app can learn from; each story keeps the type the reader gave it. Returns its Undo. */
export const forgetOwnerSamples = () => {
  const before = snapshotOwnerMarks()
  const state = ownerMarksState.get()
  const marks = Object.fromEntries(
    Object.entries(state.marks).map(([id, { sample: _sample, ...rest }]) => [id, rest]),
  )
  commit(marks, state.legacyDismissals)
  return () => restoreOwnerMarks(before)
}

/** Undo: restores the snapshotted map wholesale (and persists it). */
export const restoreOwnerMarks = (snapshot) => {
  if (!snapshot || typeof snapshot !== "object" || Array.isArray(snapshot)) {
    return
  }
  const state = ownerMarksState.get()
  commit(snapshotOwnerMarksShape(snapshot), state.legacyDismissals)
}

const snapshotOwnerMarksShape = (snapshot) => {
  const marks = {}
  for (const [id, record] of Object.entries(snapshot)) {
    marks[String(id)] = toRecord(record)
  }
  return marks
}
