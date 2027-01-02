// NF-0903 reading signals (ADR 0002): per-feed, per-UTC-day counters only. Pure and storage-safe.
// Entry IDs are kept on the device only to count an entry once per kind within a rolling seven-day
// window (`seen[kind][entryId] = last counted UTC day`), and are dropped when they leave it. They are
// never sent: the same entry seen on two devices still counts on each. Titles, URLs and content are
// never accepted.

export const READING_SIGNALS_BASE_PATH = "/api/reading-signals"
const SIGNAL_KINDS = Object.freeze(["impressions", "opens", "read_to_end", "stars"])
export const MAX_SEEN_PER_KIND = 5000
export const SEEN_WINDOW_DAYS = 7 // an entry counts at most once per kind in this many UTC days
export const MAX_BATCH_ROWS = 200 // server limit per POST
const MAX_PENDING_DAYS = 7 // server accepts today − 7 … today + 1
const MAX_COUNT = 100_000
const DAY_MS = 86_400_000
const ENTRY_KEY = /^[1-9]\d{0,15}$/u
const ROW_KEY = /^([1-9]\d{0,15})\|(\d{4}-\d{2}-\d{2})$/u
const DAY = /^\d{4}-\d{2}-\d{2}$/u
const ACCOUNT = /^[a-f0-9]{64}$/u

const READ_TO_END_PROGRESS = 0.85
const MIN_DWELL_MS = 5000
const MAX_DWELL_MS = 120_000
const DWELL_SHARE_OF_READING_TIME = 0.3

const isPositiveId = (value) => Number.isSafeInteger(value) && value > 0
const isCount = (value) => Number.isSafeInteger(value) && value >= 0 && value <= MAX_COUNT
const utcDay = (ms) => new Date(ms).toISOString().slice(0, 10)
const emptySeen = () => Object.fromEntries(SIGNAL_KINDS.map((kind) => [kind, {}]))
// First UTC day (inclusive) on which a counted entry still blocks a new count.
const windowStart = (nowMs) => utcDay(nowMs - (SEEN_WINDOW_DAYS - 1) * DAY_MS)
const emptyCounts = () => Object.fromEntries(SIGNAL_KINDS.map((kind) => [kind, 0]))

export const createSignalStorage = (account) => ({
  version: 1,
  account,
  seen: emptySeen(),
  rows: {},
  pending: null,
})

// Keeps the newest `MAX_SEEN_PER_KIND` pairs; among equal days the later ones in `pairs` win.
const capSeen = (pairs) =>
  pairs.length <= MAX_SEEN_PER_KIND
    ? pairs
    : pairs.toSorted((a, b) => a[1].localeCompare(b[1])).slice(-MAX_SEEN_PER_KIND)

// Reads one kind of stored seen data: the current `{ entryId: day }` map, or the former array of IDs
// counted on the former top-level `day` (each ID is taken as counted on that day).
const sanitizeSeenKind = (stored, legacyDay) => {
  if (Array.isArray(stored)) {
    return legacyDay
      ? capSeen(
          [...new Set(stored.filter((id) => isPositiveId(id)))].map((id) => [
            String(id),
            legacyDay,
          ]),
        )
      : []
  }
  if (!stored || typeof stored !== "object") {
    return []
  }
  return capSeen(
    Object.entries(stored).filter(
      ([id, day]) => ENTRY_KEY.test(id) && isPositiveId(Number(id)) && DAY.test(day ?? ""),
    ),
  )
}

const sanitizeSeen = (value) => {
  const legacyDay = typeof value.day === "string" && DAY.test(value.day) ? value.day : null
  return Object.fromEntries(
    SIGNAL_KINDS.map((kind) => [
      kind,
      Object.fromEntries(sanitizeSeenKind(value.seen?.[kind], legacyDay)),
    ]),
  )
}

const pruneSeen = (seen, nowMs) => {
  const start = windowStart(nowMs)
  return Object.fromEntries(
    SIGNAL_KINDS.map((kind) => [
      kind,
      Object.fromEntries(Object.entries(seen[kind]).filter(([, day]) => day >= start)),
    ]),
  )
}

const BATCH_ID = /^[A-Za-z0-9_-]{8,64}$/u

// The batch already frozen for sending. It is only kept for the account it was recorded under.
const sanitizePending = (value, account) => {
  if (
    !value ||
    typeof value !== "object" ||
    value.account !== account ||
    !BATCH_ID.test(value.batch_id ?? "") ||
    !Array.isArray(value.rows)
  ) {
    return null
  }
  const rows = value.rows
    .filter(
      (row) =>
        row &&
        Number.isSafeInteger(row.feed_id) &&
        row.feed_id > 0 &&
        DAY.test(row.day ?? "") &&
        SIGNAL_KINDS.some((kind) => isCount(row[kind]) && row[kind] > 0),
    )
    .slice(0, MAX_BATCH_ROWS)
    .map((row) => ({
      feed_id: row.feed_id,
      day: row.day,
      ...Object.fromEntries(SIGNAL_KINDS.map((kind) => [kind, isCount(row[kind]) ? row[kind] : 0])),
    }))
  return rows.length > 0 ? { batch_id: value.batch_id, account, rows } : null
}

export const sanitizeSignalStorage = (value, account) => {
  if (
    !ACCOUNT.test(account ?? "") ||
    !value ||
    typeof value !== "object" ||
    value.version !== 1 ||
    value.account !== account
  ) {
    return createSignalStorage(account)
  }
  const seen = sanitizeSeen(value)
  const rows = {}
  for (const [key, counts] of Object.entries(value.rows ?? {})) {
    if (ROW_KEY.test(key) && counts && typeof counts === "object") {
      const clean = emptyCounts()
      for (const kind of SIGNAL_KINDS) {
        clean[kind] = isCount(counts[kind]) ? counts[kind] : 0
      }
      rows[key] = clean
    }
  }
  return { version: 1, account, seen, rows, pending: sanitizePending(value.pending, account) }
}

export const recordSignal = (storage, { account, kind, entryId, feedId, nowMs }) => {
  if (
    !SIGNAL_KINDS.includes(kind) ||
    !isPositiveId(entryId) ||
    !isPositiveId(feedId) ||
    !Number.isFinite(nowMs)
  ) {
    return storage
  }
  const base = storage?.account === account ? storage : createSignalStorage(account)
  const day = utcDay(nowMs)
  const start = windowStart(nowMs)
  const key = String(entryId)
  const lastCounted = base.seen[kind][key]
  if (lastCounted !== undefined && lastCounted >= start) {
    return base // already counted within the window
  }
  const kept = Object.entries(base.seen[kind]).filter(
    ([id, counted]) => counted >= start && id !== key,
  )
  const seenKind = Object.fromEntries(capSeen([...kept, [key, day]]))
  const rowKey = `${feedId}|${day}`
  const counts = { ...(base.rows[rowKey] ?? emptyCounts()) }
  counts[kind] = Math.min(MAX_COUNT, counts[kind] + 1)
  return {
    ...base,
    seen: { ...base.seen, [kind]: seenKind },
    rows: { ...base.rows, [rowKey]: counts },
  }
}

export const buildSignalBatches = (storage, nowMs) => {
  const oldest = utcDay(nowMs - MAX_PENDING_DAYS * DAY_MS)
  const rows = Object.entries(storage?.rows ?? {})
    .map(([key, counts]) => {
      const [, feedId, day] = ROW_KEY.exec(key) ?? []
      return feedId ? { feed_id: Number(feedId), day, ...counts } : null
    })
    .filter((row) => row && row.day >= oldest && SIGNAL_KINDS.some((kind) => row[kind] > 0))
    .toSorted((a, b) => a.day.localeCompare(b.day) || a.feed_id - b.feed_id)
  const batches = []
  for (let index = 0; index < rows.length; index += MAX_BATCH_ROWS) {
    batches.push({ schema: 1, rows: rows.slice(index, index + MAX_BATCH_ROWS) })
  }
  return batches
}

export const removeSentRows = (storage, sentRows) => {
  const rows = { ...storage.rows }
  for (const sent of sentRows) {
    const key = `${sent.feed_id}|${sent.day}`
    if (!rows[key]) {
      continue
    }
    const remaining = emptyCounts()
    for (const kind of SIGNAL_KINDS) {
      remaining[kind] = Math.max(0, rows[key][kind] - sent[kind])
    }
    if (SIGNAL_KINDS.some((kind) => remaining[kind] > 0)) {
      rows[key] = remaining
    } else {
      delete rows[key]
    }
  }
  return { ...storage, rows }
}

export const dropExpiredRows = (storage, nowMs) => {
  const oldest = utcDay(nowMs - MAX_PENDING_DAYS * DAY_MS)
  const rows = Object.fromEntries(
    Object.entries(storage.rows).filter(([key]) => (ROW_KEY.exec(key)?.[2] ?? "") >= oldest),
  )
  return { ...storage, seen: pruneSeen(storage.seen, nowMs), rows }
}

export const getReadToEndDwellMs = (readingTimeMinutes) => {
  const minutes =
    Number.isFinite(readingTimeMinutes) && readingTimeMinutes > 0 ? readingTimeMinutes : 0
  return Math.min(
    MAX_DWELL_MS,
    Math.max(MIN_DWELL_MS, minutes * 60_000 * DWELL_SHARE_OF_READING_TIME),
  )
}

export const isReadToEnd = ({ progress, dwellMs, readingTimeMinutes }) =>
  progress >= READ_TO_END_PROGRESS && dwellMs >= getReadToEndDwellMs(readingTimeMinutes)

const addCounts = (target, base, memory) => {
  const merged = emptyCounts()
  for (const kind of SIGNAL_KINDS) {
    const delta = (memory?.[kind] ?? 0) - (base?.[kind] ?? 0)
    merged[kind] = Math.min(MAX_COUNT, Math.max(0, (target?.[kind] ?? 0) + delta))
  }
  return merged
}

// Cross-tab merge used when the stored buffer changed under this tab: the result is what is on disk
// plus this tab's own changes since it last loaded or wrote it (`base` -> `memory`). Rows another tab
// already sent are therefore never brought back, and increments made in both tabs are summed.
// All three inputs must be sanitized for the same account (a foreign disk value is sanitized to an
// empty buffer before it gets here). The tab that is flushing keeps its own `pending`.
export const mergeSignalStorage = (disk, base, memory, { ownPending = false } = {}) => {
  const rows = { ...disk.rows }
  for (const key of new Set([...Object.keys(base.rows), ...Object.keys(memory.rows)])) {
    const merged = addCounts(rows[key], base.rows[key], memory.rows[key])
    if (SIGNAL_KINDS.some((kind) => merged[kind] > 0)) {
      rows[key] = merged
    } else {
      delete rows[key]
    }
  }
  // Entry IDs are a set, not counters: union them, newest day per ID, and keep the newest on overflow.
  const seen = Object.fromEntries(
    SIGNAL_KINDS.map((kind) => {
      const merged = new Map(Object.entries(disk.seen[kind]))
      for (const [id, day] of Object.entries(memory.seen[kind])) {
        const existing = merged.get(id)
        if (existing === undefined || day >= existing) {
          merged.delete(id)
          merged.set(id, day) // this tab's own entries rank last, so they survive a cap overflow
        }
      }
      return [kind, Object.fromEntries(capSeen([...merged]))]
    }),
  )
  return {
    version: 1,
    account: memory.account,
    seen,
    rows,
    pending: ownPending ? memory.pending : disk.pending,
  }
}

// Rows the service skipped (it answers `rejected` and `rejected_reasons`, counts per reason code, never
// row content). Kept as a small running total so Settings can say so instead of the rows vanishing.
// Reason codes mirror services/reading_signals/payload.py; anything else is folded into "other".
export const REJECTED_REASON_CODES = Object.freeze(["out_of_range", "invalid", "other"])
const REJECTED_REASON_GROUPS = Object.freeze({
  day_out_of_range: "out_of_range",
  invalid_day: "invalid",
  invalid_count: "invalid",
  invalid_feed_id: "invalid",
  invalid_row: "invalid",
})
const MAX_REJECTED_TOTAL = 1_000_000_000
export const EMPTY_REJECTED = Object.freeze({ total: 0, reasons: Object.freeze({}) })

const isRejectedCount = (value) =>
  Number.isSafeInteger(value) && value > 0 && value <= MAX_REJECTED_TOTAL

export const sanitizeRejected = (value) => {
  const reasons = {}
  for (const code of REJECTED_REASON_CODES) {
    if (isRejectedCount(value?.reasons?.[code])) {
      reasons[code] = value.reasons[code]
    }
  }
  const total = Object.values(reasons).reduce((sum, count) => sum + count, 0)
  return total > 0 ? { total, reasons } : EMPTY_REJECTED
}

// Adds what one acknowledged POST rejected. A repeated batch (`duplicate`) was already counted once.
export const addRejected = (current, payload) => {
  if (payload?.duplicate === true || !isRejectedCount(payload?.rejected)) {
    return current
  }
  const reasons = /** @type {Record<string, number>} */ ({ ...sanitizeRejected(current).reasons })
  let explained = 0
  for (const [code, count] of Object.entries(payload.rejected_reasons ?? {})) {
    if (isRejectedCount(count)) {
      const group = REJECTED_REASON_GROUPS[code] ?? "other"
      reasons[group] = (reasons[group] ?? 0) + count
      explained += count
    }
  }
  if (explained < payload.rejected) {
    reasons.other = (reasons.other ?? 0) + payload.rejected - explained // an older service names no reasons
  }
  return sanitizeRejected({
    reasons: Object.fromEntries(
      Object.entries(reasons).map(([code, count]) => [code, Math.min(count, MAX_REJECTED_TOTAL)]),
    ),
  })
}
