import assert from "node:assert/strict"
import test from "node:test"

import {
  acknowledgeBatch,
  BATCH_ID_PATTERN,
  createBatchId,
  createDebouncedWriter,
  getBackoffMs,
  isPermanentFailure,
  prepareBatch,
  runFlush,
} from "./reading-signals-flush.js" // eslint-disable-line import/extensions
import {
  buildSignalBatches,
  createSignalStorage,
  recordSignal,
  sanitizeSignalStorage,
} from "./reading-signals.js" // eslint-disable-line import/extensions

const ACCOUNT = "a".repeat(64)
const NOW = Date.parse("2026-11-28T12:00:00Z")

const record = (storage, kind, entryId, feedId, nowMs = NOW) =>
  recordSignal(storage, { account: ACCOUNT, kind, entryId, feedId, nowMs })

const withIds = (...ids) => {
  const queue = [...ids]
  return () => queue.shift()
}

const harness = (initial, send, options = {}) => {
  const state = { storage: initial, writes: [] }
  return {
    state,
    run: () =>
      runFlush({
        read: () => sanitizeSignalStorage(state.storage, ACCOUNT),
        write: (value, meta) => {
          state.storage = value
          state.writes.push(meta)
        },
        send,
        now: () => NOW,
        isEnabled: () => true,
        makeId: options.makeId ?? withIds("batch-id-0001", "batch-id-0002", "batch-id-0003"),
      }),
  }
}

test("createBatchId uses randomUUID, falls back to getRandomValues, then to Math.random", () => {
  assert.equal(
    createBatchId({ randomUUID: () => "11111111-2222-4333-8444-555555555555" }).length,
    36,
  )
  const viaValues = createBatchId({
    getRandomValues: (bytes) => bytes.fill(255),
  })
  assert.equal(viaValues, "ff".repeat(16))
  assert.match(createBatchId(null), BATCH_ID_PATTERN)
  assert.match(createBatchId({}), BATCH_ID_PATTERN)
})

test("a batch is frozen with its account and survives sanitizing until acknowledged", () => {
  let storage = record(createSignalStorage(ACCOUNT), "impressions", 1, 10)
  const prepared = prepareBatch(storage, NOW, withIds("batch-id-0001"))
  assert.deepEqual(prepared.batch.batch_id, "batch-id-0001")
  assert.deepEqual(Object.keys(prepared.storage.rows), [])
  assert.equal(prepared.storage.pending.account, ACCOUNT)
  const reloaded = sanitizeSignalStorage(structuredClone(prepared.storage), ACCOUNT)
  assert.deepEqual(reloaded.pending, prepared.storage.pending)
  // Increments recorded while the batch is in flight go to the next batch.
  storage = record(reloaded, "opens", 2, 10)
  assert.equal(buildSignalBatches(storage, NOW)[0].rows[0].opens, 1)
  // A resend reuses the very same id and rows.
  const again = prepareBatch(storage, NOW, withIds("other-id-9999"))
  assert.equal(again.batch.batch_id, "batch-id-0001")
  assert.deepEqual(again.batch.rows, prepared.batch.rows)
  assert.equal(acknowledgeBatch(storage, "someone-else").pending.batch_id, "batch-id-0001")
  assert.equal(acknowledgeBatch(storage, "batch-id-0001").pending, null)
})

test("a pending batch of another account is discarded, never sent", () => {
  const pending = prepareBatch(
    record(createSignalStorage(ACCOUNT), "impressions", 1, 10),
    NOW,
    withIds("batch-id-0001"),
  ).storage
  const foreign = sanitizeSignalStorage(pending, "b".repeat(64))
  assert.deepEqual(foreign, createSignalStorage("b".repeat(64)))
  const forged = { ...pending, pending: { ...pending.pending, account: "c".repeat(64) } }
  assert.equal(sanitizeSignalStorage(forged, ACCOUNT).pending, null)
})

test("runFlush resends the same batch_id after a lost response, then clears it on success", async () => {
  const sent = []
  let fail = true
  const { state, run } = harness(
    record(createSignalStorage(ACCOUNT), "impressions", 1, 10),
    async (batch) => {
      sent.push(batch.batch_id)
      if (fail) {
        throw new TypeError("network down")
      }
    },
  )
  assert.deepEqual(await run(), { failed: true })
  assert.equal(state.storage.pending.batch_id, "batch-id-0001")
  fail = false
  assert.deepEqual(await run(), { failed: false })
  assert.deepEqual(sent, ["batch-id-0001", "batch-id-0001"])
  assert.equal(state.storage.pending, null)
  assert.deepEqual(state.storage.rows, {})
  assert.equal(
    state.writes.every((meta) => meta.immediate === true),
    true,
  )
})

test("a 400 drops the batch without retry and the next batch still goes out", async () => {
  let storage = createSignalStorage(ACCOUNT)
  for (let feed = 1; feed <= 205; feed += 1) {
    storage = record(storage, "impressions", feed, feed)
  }
  const calls = []
  const { state, run } = harness(storage, async (batch) => {
    calls.push(batch.batch_id)
    if (calls.length === 1) {
      throw Object.assign(new Error("bad"), { status: 400 })
    }
  })
  assert.deepEqual(await run(), { failed: false })
  assert.deepEqual(calls, ["batch-id-0001", "batch-id-0002"])
  assert.equal(state.storage.pending, null)
  assert.deepEqual(state.storage.rows, {})
  assert.equal(isPermanentFailure({ status: 400 }), true)
  assert.equal(isPermanentFailure({ status: 413 }), true)
  assert.equal(isPermanentFailure({ status: 503 }), false)
  assert.equal(isPermanentFailure(new Error("x")), false)
})

test("5xx, 401 and timeouts keep the batch for a retry", async () => {
  for (const error of [
    Object.assign(new Error("x"), { status: 503 }),
    Object.assign(new Error("x"), { status: 401 }),
    Object.assign(new Error("aborted"), { name: "AbortError" }),
  ]) {
    const { state, run } = harness(
      record(createSignalStorage(ACCOUNT), "impressions", 1, 10),
      async () => {
        throw error
      },
    )
    assert.deepEqual(await run(), { failed: true })
    assert.equal(state.storage.pending.batch_id, "batch-id-0001")
  }
})

test("an expired pending batch is dropped instead of resent forever", () => {
  const frozen = prepareBatch(
    record(createSignalStorage(ACCOUNT), "impressions", 1, 10),
    NOW,
    withIds("batch-id-0001"),
  ).storage
  const later = prepareBatch(frozen, NOW + 9 * 86_400_000, withIds("batch-id-0002"))
  assert.equal(later.batch, null)
  assert.equal(later.storage.pending, null)
})

test("backoff grows from about 5 s to a 5 min cap, with jitter", () => {
  assert.equal(
    getBackoffMs(1, () => 0),
    5000,
  )
  assert.equal(
    getBackoffMs(2, () => 0),
    10_000,
  )
  assert.equal(
    getBackoffMs(3, () => 0),
    20_000,
  )
  assert.equal(
    getBackoffMs(1, () => 1),
    2500,
  )
  assert.equal(
    getBackoffMs(50, () => 0),
    300_000,
  )
  for (let failures = 1; failures < 60; failures += 1) {
    const delay = getBackoffMs(failures)
    assert.ok(delay >= 2500 && delay <= 300_000)
  }
})

test("the debounced writer coalesces changes and flushes immediately on demand", () => {
  const timers = []
  let writes = 0
  const writer = createDebouncedWriter(() => (writes += 1), {
    delayMs: 2000,
    setTimer: (fn, ms) => {
      timers.push({ fn, ms })
      return timers.length
    },
    clearTimer: (id) => {
      timers[id - 1].fn = null
    },
  })
  writer.schedule()
  writer.schedule()
  writer.schedule()
  assert.equal(timers.length, 1)
  assert.equal(timers[0].ms, 2000)
  assert.equal(writes, 0)
  timers[0].fn()
  assert.equal(writes, 1)
  writer.schedule()
  writer.flush()
  assert.equal(writes, 2)
  assert.equal(timers[1].fn, null)
  writer.schedule()
  assert.equal(timers.length, 3)
})
