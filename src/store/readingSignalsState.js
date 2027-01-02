import { persistentAtom } from "@nanostores/persistent"
import { atom } from "nanostores"

import { resetReadingSignalsOnServer, sendReadingSignals } from "@/apis/reading-signals"
import { homeIdentityState } from "@/store/homePageState"
import { settingsState, updateSettings } from "@/store/settingsState"
import { continuityFingerprint } from "@/utils/continuity-fingerprint"
import { getHomeIdentityKey } from "@/utils/home-page"
import { selectStore } from "@/utils/nanostores"
import {
  addRejected,
  createSignalStorage,
  dropExpiredRows,
  EMPTY_REJECTED,
  mergeSignalStorage,
  recordSignal,
  sanitizeRejected,
  sanitizeSignalStorage,
} from "@/utils/reading-signals"
import { createDebouncedWriter, getBackoffMs, runFlush } from "@/utils/reading-signals-flush"

// NF-0903 (ADR 0002): opt-in, off by default. While off, nothing is recorded and no request is made.
//
// Account binding (NF-0903c): the stored buffer, and the batch frozen for sending, carry the account
// digest (Miniflux server + user) they were recorded under. A buffer of another account is discarded,
// never sent: counters are tiny, and sending them under the wrong key would corrupt that account's
// learning. A flush also re-checks the identity right before the request.
const FLUSH_DELAY_MS = 30_000
const STORAGE_KEY = "reading-signals-v1"
const FLUSH_LOCK = "newsflux-reading-signals-flush"
const EMPTY = createSignalStorage(null)

// Running total of rows the service skipped, for Settings → Your reading. Counts only; cleared with the
// buffer whenever learning is turned on or off or reset.
export const readingSignalsRejectedState = persistentAtom(
  "reading-signals-rejected-v1",
  EMPTY_REJECTED,
  {
    encode: (value) => JSON.stringify(sanitizeRejected(value)),
    decode: (value) => {
      try {
        return sanitizeRejected(JSON.parse(value))
      } catch {
        return EMPTY_REJECTED
      }
    },
  },
)

export const learnFromReadingState = selectStore(
  settingsState,
  ({ learnFromReading }) => learnFromReading === true,
)

// The last affinity answer, { sessionKey, payload }, in memory only. Cleared with the buffer (learning
// turned on or off, reset, sign-out). Each clear sets a new empty object: a request that started
// before it sees a different value and does not write its old answer back (useReadingAffinity).
export const lastReadingAffinityState = atom(
  /** @type {{ sessionKey?: string, payload?: unknown }} */ ({}),
)

// The buffer lives in memory and reaches localStorage ~2 s after the last change (immediately when
// the page is hidden or a batch is frozen/acknowledged), instead of on every impression.
let memory = null
let dirty = false

// Serialized value this tab last loaded from or wrote to disk. If the disk differs at write time,
// another tab changed it, and this tab's changes are merged onto it instead of overwriting it.
let baseRaw = null

const readDisk = () => {
  try {
    baseRaw = globalThis.localStorage?.getItem(STORAGE_KEY) ?? null
    return baseRaw ? JSON.parse(baseRaw) : EMPTY
  } catch {
    return EMPTY
  }
}

const parseRaw = (raw, account) => {
  try {
    return sanitizeSignalStorage(raw ? JSON.parse(raw) : null, account)
  } catch {
    return createSignalStorage(account)
  }
}

const mergeWithDisk = (local) => {
  const account = local?.account
  if (!account) {
    return local // cleared: nothing to merge
  }
  const diskRaw = globalThis.localStorage?.getItem(STORAGE_KEY) ?? null
  if (diskRaw === baseRaw) {
    return local
  }
  return mergeSignalStorage(parseRaw(diskRaw, account), parseRaw(baseRaw, account), local, {
    ownPending: flushing,
  })
}

const writeDisk = () => {
  if (!dirty) {
    return
  }
  try {
    memory = mergeWithDisk(memory ?? EMPTY)
    const raw = JSON.stringify(memory)
    globalThis.localStorage?.setItem(STORAGE_KEY, raw)
    baseRaw = raw
    dirty = false
  } catch {
    // Storage full or blocked: the in-memory buffer still serves this session.
  }
}

const persistence = createDebouncedWriter(writeDisk)

const getStoredSignals = () => {
  memory ??= readDisk()
  return memory
}

const setStoredSignals = (value, { immediate = false } = {}) => {
  memory = value
  dirty = true
  if (immediate) {
    persistence.flush()
  } else {
    persistence.schedule()
  }
}

let cachedAccount = { key: "", digest: null }
let flushTimer = null
let flushing = false
let lifecycleInstalled = false
let failures = 0
let nextAttemptAt = 0

const isEnabled = () => settingsState.get().learnFromReading === true

const resolveAccount = async () => {
  const key = getHomeIdentityKey(homeIdentityState.get())
  if (!key) {
    return null
  }
  if (cachedAccount.key !== key) {
    cachedAccount = { key, digest: await continuityFingerprint(key) }
  }
  return cachedAccount.key === key ? cachedAccount.digest : null
}

const clearFlushTimer = () => {
  if (flushTimer !== null) {
    globalThis.clearTimeout(flushTimer)
    flushTimer = null
  }
}

const scheduleFlush = (delayMs = FLUSH_DELAY_MS) => {
  if (flushTimer === null) {
    const wait = Math.max(delayMs, nextAttemptAt - Date.now())
    flushTimer = globalThis.setTimeout(() => void flushReadingSignals(), wait)
  }
}

// One tab flushes at a time; without Web Locks every tab flushes on its own.
const withFlushLock = (task) => {
  const locks = globalThis.navigator?.locks
  if (typeof locks?.request !== "function") {
    return task()
  }
  return locks.request(FLUSH_LOCK, { ifAvailable: true }, (lock) => (lock ? task() : undefined))
}

const flushForAccount = async (account, keepalive) => {
  if (!dirty) {
    memory = null // another tab may have changed the buffer: start from disk
  }
  const identityKey = cachedAccount.key
  const readForAccount = () =>
    dropExpiredRows(sanitizeSignalStorage(getStoredSignals(), account), Date.now())
  const { failed } = await runFlush({
    read: readForAccount,
    write: setStoredSignals,
    send: async (batch) => {
      const result = await sendReadingSignals(batch, {
        keepalive,
        canSend: () =>
          getHomeIdentityKey(homeIdentityState.get()) === identityKey &&
          cachedAccount.digest === account,
      })
      readingSignalsRejectedState.set(addRejected(readingSignalsRejectedState.get(), result))
      return result
    },
    now: Date.now,
    isEnabled,
  })
  if (failed) {
    failures += 1
    nextAttemptAt = Date.now() + getBackoffMs(failures)
    scheduleFlush(0)
  } else {
    failures = 0
    nextAttemptAt = 0
  }
}

const flushReadingSignals = async ({ keepalive = false } = {}) => {
  if (flushing || !isEnabled() || Date.now() < nextAttemptAt) {
    return // a retry timer is already pending while backing off
  }
  clearFlushTimer()
  flushing = true
  try {
    const account = await resolveAccount()
    if (account) {
      await withFlushLock(() => flushForAccount(account, keepalive))
    }
  } catch {
    // Kept locally for a later attempt (at most seven days); learning never blocks reading.
    failures += 1
    nextAttemptAt = Date.now() + getBackoffMs(failures)
    scheduleFlush(0)
  } finally {
    flushing = false
  }
}

const installLifecycleFlush = () => {
  if (lifecycleInstalled || typeof document === "undefined") {
    return
  }
  lifecycleInstalled = true
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") {
      persistence.flush()
      void flushReadingSignals({ keepalive: true })
    }
  })
  globalThis.addEventListener?.("pagehide", () => persistence.flush())
  // Another tab flushed or recorded: reload instead of overwriting its changes with a stale copy.
  globalThis.addEventListener?.("storage", (event) => {
    if (event.key === STORAGE_KEY && !dirty) {
      memory = null
    }
  })
}

const entryIds = (entry) => ({
  entryId: Number(entry?.id),
  feedId: Number(entry?.feed?.id ?? entry?.feed_id),
})

export const recordReadingSignal = async (kind, entry) => {
  if (!isEnabled()) {
    return
  }
  const { entryId, feedId } = entryIds(entry)
  const account = await resolveAccount()
  if (!account || !isEnabled()) {
    return
  }
  const current = sanitizeSignalStorage(getStoredSignals(), account)
  const next = recordSignal(current, { account, kind, entryId, feedId, nowMs: Date.now() })
  if (next !== current) {
    installLifecycleFlush()
    setStoredSignals(next)
    scheduleFlush()
  }
}

// Also used on sign-out, so unsent counters never outlive the session that recorded them.
export const clearLocalReadingSignals = () => {
  clearFlushTimer()
  readingSignalsRejectedState.set(EMPTY_REJECTED)
  lastReadingAffinityState.set({})
  failures = 0
  nextAttemptAt = 0
  setStoredSignals(EMPTY, { immediate: true })
}

// Turning learning on starts from a clean local state; turning it off discards unsent counters.
export const setLearnFromReading = (enabled) => {
  clearLocalReadingSignals()
  updateSettings({ learnFromReading: enabled === true })
}

export const resetReadingSignals = async () => {
  clearLocalReadingSignals()
  return resetReadingSignalsOnServer()
}
