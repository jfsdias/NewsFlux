import { atom, computed } from "nanostores"

// The owner's own marks on stories: "clickbait" (clickbait/propaganda) or "not-clickbait".
// One local map entryId -> { mark, feedId, at }, kept in localStorage under a versioned key and
// capped to the newest OWNER_MARKS_CAP marks by time. It is never sent to any server: it feeds
// the prominence score's `ownerMark` input and the per-feed clickbait threshold learning, all
// on-device.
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
// OWNER_MARKS_CAP of them are kept), and the old counters become `legacyDismissals`, a one-way
// base added to the feed's derived "not clickbait" count (their entry ids cannot be attributed
// to a feed anymore, so they are kept as a base).

export const OWNER_MARKS_KEY = "owner-marks:v1"
export const OWNER_MARKS_CAP = 2000
export const OWNER_MARK_CLICKBAIT = "clickbait"
export const OWNER_MARK_NOT_CLICKBAIT = "not-clickbait"

const LEGACY_ENTRIES_KEY = "feed-triage:not-clickbait-entries"
const LEGACY_DISMISS_PREFIX = "feed-triage:dismissed:"

const isOwnerMark = (value) => value === OWNER_MARK_CLICKBAIT || value === OWNER_MARK_NOT_CLICKBAIT

// { revision: number, legacyDismissals: { [feedId]: number }, marks: { [id]: { mark, feedId, at } } }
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
    marks[String(numericId)] = {
      mark: value.mark,
      feedId: value.feedId === null || value.feedId === undefined ? null : String(value.feedId),
      at: Number.isFinite(value.at) ? value.at : 0,
    }
  }
  return marks
}

// Reads the legacy keys WITHOUT removing anything. Any throw while enumerating the keys or
// reading a value aborts the whole migration (`aborted: true`): the caller then writes nothing and
// deletes nothing. Each key records whether its value was read and included in the migrated map,
// so only read-and-included keys are ever deleted.
const collectLegacy = () => {
  const collected = { aborted: false, entries: null, dismissals: [], legacyDismissals: {} }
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
  let parsed = null
  try {
    parsed = legacy.entries.raw ? JSON.parse(legacy.entries.raw) : null
  } catch {
    parsed = null
  }
  legacy.entries.included = Array.isArray(parsed)
}

// The old entries set was append-ordered (oldest first): keep the newest OWNER_MARKS_CAP of it.
const legacyMarksFrom = (raw) => {
  let parsed = null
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
    // Oldest timestamps: the runtime cap evicts the migrated marks first, and their feed
    // learning is preserved through legacyDismissals instead.
    marks[String(id)] = { mark: OWNER_MARK_NOT_CLICKBAIT, feedId: null, at: 0 }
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

// Keeps the newest OWNER_MARKS_CAP marks by time (ties broken by id) and bumps the revision so
// subscribers (prominence scope, triage projection) can react.
const commit = (marks, legacyDismissals) => {
  const state = ownerMarksState.get()
  const rows = Object.entries(marks)
  let next = marks
  if (rows.length > OWNER_MARKS_CAP) {
    rows.sort((a, b) => a[1].at - b[1].at || Number(a[0]) - Number(b[0]))
    next = Object.fromEntries(rows.slice(rows.length - OWNER_MARKS_CAP))
  }
  const nextState = { revision: state.revision + 1, legacyDismissals, marks: next }
  ownerMarksState.set(nextState)
  persist(nextState)
}

export const getOwnerMark = (entryId) => ownerMarksState.get().marks[String(entryId)]?.mark ?? null

/**
 * Sets (or changes) the owner mark on one entry. Returns true when a write happened, false when
 * nothing changed (invalid mark, or a repeated identical mark). Callers take a whole-map
 * `snapshotOwnerMarks()` before the operation and offer it as the Undo.
 */
export const setOwnerMark = (entryId, mark, feedId = null) => {
  if (!isOwnerMark(mark)) {
    return false
  }
  const id = String(entryId)
  const state = ownerMarksState.get()
  const current = state.marks[id]
  if (current && current.mark === mark) {
    return false
  }
  commit(
    {
      ...state.marks,
      [id]: {
        mark,
        feedId: feedId === null || feedId === undefined ? null : String(feedId),
        at: Date.now(),
      },
    },
    state.legacyDismissals,
  )
  return true
}

/** Clears the owner mark on one entry. Returns true when a write happened. */
export const clearOwnerMark = (entryId) => {
  const id = String(entryId)
  const state = ownerMarksState.get()
  if (!state.marks[id]) {
    return false
  }
  const marks = { ...state.marks }
  delete marks[id]
  commit(marks, state.legacyDismissals)
  return true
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
    marks[String(id)] = {
      mark: record.mark,
      feedId: record.feedId === null || record.feedId === undefined ? null : String(record.feedId),
      at: Number.isFinite(record.at) ? record.at : 0,
    }
  }
  return marks
}

/** entryId (number) -> "clickbait" | "not-clickbait"; the `ownerMark` input of the prominence score. */
export const ownerMarkByIdState = computed(ownerMarksState, ({ marks }) => {
  const byId = new Map()
  for (const [id, value] of Object.entries(marks)) {
    byId.set(Number(id), value.mark)
  }
  return byId
})

/** Entry ids the owner marked "not clickbait" (local only); they lose the badge immediately. */
export const dismissedClickbaitEntriesState = computed(ownerMarksState, ({ marks }) => {
  const ids = new Set()
  for (const [id, value] of Object.entries(marks)) {
    if (value.mark === OWNER_MARK_NOT_CLICKBAIT) {
      ids.add(Number(id))
    }
  }
  return ids
})

/**
 * Per-feed mark counts: { [feedId]: { clickbait, notClickbait } }. Thresholds are derived from
 * these current counts (not incremental counters), so changing or clearing a mark reverses its
 * contribution. `legacyDismissals` (migrated pre-owner-marks counters) add a one-way base to
 * notClickbait, documented above.
 */
export const feedMarkCountsState = computed(ownerMarksState, ({ marks, legacyDismissals }) => {
  const counts = {}
  for (const { mark, feedId } of Object.values(marks)) {
    if (feedId === null) {
      continue
    }
    counts[feedId] ??= { clickbait: 0, notClickbait: 0 }
    if (mark === OWNER_MARK_CLICKBAIT) {
      counts[feedId].clickbait += 1
    } else {
      counts[feedId].notClickbait += 1
    }
  }
  for (const [feedId, count] of Object.entries(legacyDismissals ?? {})) {
    counts[feedId] ??= { clickbait: 0, notClickbait: 0 }
    counts[feedId].notClickbait += count
  }
  return counts
})
