// NF-0903c: delivery of buffered reading signals. Pure helpers plus a small engine with injected
// dependencies, so retries, idempotency and account binding are testable without a browser.
//
// A batch is frozen into `storage.pending` ({ batch_id, account, rows }) before it is sent and stays
// there until the server acknowledges it, so a resend after a lost response reuses the same batch_id
// and the server counts it once. Increments recorded meanwhile accumulate in `storage.rows`.

import { buildSignalBatches, removeSentRows } from "./reading-signals.js" // eslint-disable-line import/extensions

export const BATCH_ID_PATTERN = /^[A-Za-z0-9_-]{8,64}$/u
export const FLUSH_TIMEOUT_MS = 10_000
const PERSIST_DELAY_MS = 2000
const BACKOFF_BASE_MS = 5000
const BACKOFF_MAX_MS = 300_000
// Statuses that a resend can never fix: the batch is dropped instead of retried forever.
const PERMANENT_STATUSES = new Set([400, 413])
const DAY_MS = 86_400_000
const MAX_PENDING_DAYS = 7

const hex = (bytes) => [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("")

export const createBatchId = (cryptoApi = globalThis.crypto) => {
  if (typeof cryptoApi?.randomUUID === "function") {
    return cryptoApi.randomUUID()
  }
  const bytes = new Uint8Array(16)
  if (typeof cryptoApi?.getRandomValues === "function") {
    cryptoApi.getRandomValues(bytes)
  } else {
    for (let index = 0; index < bytes.length; index += 1) {
      bytes[index] = Math.floor(Math.random() * 256)
    }
  }
  return hex(bytes)
}

export const isPermanentFailure = (error) => PERMANENT_STATUSES.has(error?.status)

// Delay before the next attempt after `failures` consecutive failures: 5 s, 10 s, 20 s ... capped at
// 5 min, with up to 50% jitter so many clients do not retry in step.
export const getBackoffMs = (failures, random = Math.random) => {
  const exponent = Math.max(0, Math.min(20, failures - 1))
  const ceiling = Math.min(BACKOFF_MAX_MS, BACKOFF_BASE_MS * 2 ** exponent)
  return Math.round(ceiling * (1 - 0.5 * random()))
}

export const prepareBatch = (storage, nowMs, makeId = createBatchId) => {
  const oldest = new Date(nowMs - MAX_PENDING_DAYS * DAY_MS).toISOString().slice(0, 10)
  let current = storage
  if (current.pending && !current.pending.rows.some((row) => row.day >= oldest)) {
    current = { ...current, pending: null } // every row has aged out; nothing worth resending
  }
  if (current.pending) {
    const { batch_id: batchId, rows } = current.pending
    return { storage: current, batch: { schema: 1, batch_id: batchId, rows } }
  }
  const [first] = buildSignalBatches(current, nowMs)
  if (!first) {
    return { storage: current, batch: null }
  }
  const batchId = makeId()
  const frozen = removeSentRows(current, first.rows)
  return {
    storage: {
      ...frozen,
      pending: { batch_id: batchId, account: current.account, rows: first.rows },
    },
    batch: { schema: 1, batch_id: batchId, rows: first.rows },
  }
}

export const acknowledgeBatch = (storage, batchId) =>
  storage.pending?.batch_id === batchId ? { ...storage, pending: null } : storage

// Sends every pending batch of `account`. Returns { failed } where failed means "retry later with backoff".
export const runFlush = async ({ read, write, send, now, isEnabled, makeId }) => {
  for (;;) {
    if (!isEnabled()) {
      return { failed: false }
    }
    const before = read()
    const { storage, batch } = prepareBatch(before, now(), makeId)
    if (storage !== before) {
      write(storage, { immediate: true }) // the frozen batch is on disk before it leaves
    }
    if (!batch) {
      return { failed: false }
    }
    try {
      await send(batch)
    } catch (error) {
      if (!isPermanentFailure(error)) {
        return { failed: true }
      }
    }
    write(acknowledgeBatch(read(), batch.batch_id), { immediate: true })
  }
}

// Coalesces frequent changes into one write; `flush` writes right away (page hide, before a send).
export const createDebouncedWriter = (
  write,
  {
    delayMs = PERSIST_DELAY_MS,
    setTimer = globalThis.setTimeout,
    clearTimer = globalThis.clearTimeout,
  } = {},
) => {
  let timer = /** @type {ReturnType<typeof setTimeout> | null} */ (null)
  const cancel = () => {
    if (timer !== null) {
      clearTimer(timer)
      timer = null
    }
  }
  return {
    schedule: () => {
      if (timer === null) {
        timer = setTimer(() => {
          timer = null
          write()
        }, delayMs)
      }
    },
    flush: () => {
      cancel()
      write()
    },
    cancel,
  }
}
