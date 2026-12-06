import assert from "node:assert/strict"
import test from "node:test"

import {
  addRejected,
  buildSignalBatches,
  createSignalStorage,
  dropExpiredRows,
  EMPTY_REJECTED,
  getReadToEndDwellMs,
  isReadToEnd,
  MAX_BATCH_ROWS,
  MAX_SEEN_PER_KIND,
  mergeSignalStorage,
  recordSignal,
  removeSentRows,
  sanitizeRejected,
  sanitizeSignalStorage,
  SEEN_WINDOW_DAYS,
} from "./reading-signals.js" // eslint-disable-line import/extensions

const ACCOUNT = "a".repeat(64)
const NOW = Date.parse("2026-11-28T12:00:00Z")
const DAY = 86_400_000

const record = (storage, kind, entryId, feedId, nowMs = NOW) =>
  recordSignal(storage, { account: ACCOUNT, kind, entryId, feedId, nowMs })

test("counts each kind once per entry per seven-day window and keeps only per-feed daily counters", () => {
  let storage = createSignalStorage(ACCOUNT)
  storage = record(storage, "impressions", 1, 10)
  storage = record(storage, "impressions", 1, 10)
  storage = record(storage, "impressions", 2, 10)
  storage = record(storage, "opens", 1, 10)
  storage = record(storage, "impressions", 1, 10, NOW + DAY) // same entry, next day: not counted again
  storage = record(storage, "impressions", 3, 10, NOW + DAY)
  const [batch] = buildSignalBatches(storage, NOW + DAY)
  assert.deepEqual(batch, {
    schema: 1,
    rows: [
      { feed_id: 10, day: "2026-11-28", impressions: 2, opens: 1, read_to_end: 0, stars: 0 },
      { feed_id: 10, day: "2026-11-29", impressions: 1, opens: 0, read_to_end: 0, stars: 0 },
    ],
  })
})

test("an entry counts again only after the seven-day window has passed", () => {
  assert.equal(SEEN_WINDOW_DAYS, 7)
  let storage = record(createSignalStorage(ACCOUNT), "impressions", 1, 10)
  for (let offset = 1; offset <= 6; offset += 1) {
    const next = record(storage, "impressions", 1, 10, NOW + offset * DAY)
    assert.equal(next, storage, `day +${offset} must not count again`)
  }
  storage = record(storage, "impressions", 1, 10, NOW + 7 * DAY)
  const rows = buildSignalBatches(storage, NOW + 7 * DAY).flatMap((batch) => batch.rows)
  assert.deepEqual(
    rows.map((row) => [row.day, row.impressions]),
    [
      ["2026-11-28", 1],
      ["2026-12-05", 1],
    ],
  )
  assert.deepEqual(storage.seen.impressions, { 1: "2026-12-05" }) // last counted day replaces the old one
})

test("each kind and each entry has its own window", () => {
  let storage = record(createSignalStorage(ACCOUNT), "impressions", 1, 10)
  storage = record(storage, "opens", 1, 10, NOW + DAY)
  storage = record(storage, "read_to_end", 1, 10, NOW + 2 * DAY)
  storage = record(storage, "impressions", 2, 10, NOW + 2 * DAY)
  assert.deepEqual(storage.seen.impressions, { 1: "2026-11-28", 2: "2026-11-30" })
  assert.deepEqual(storage.seen.opens, { 1: "2026-11-29" })
  assert.deepEqual(storage.seen.read_to_end, { 1: "2026-11-30" })
})

test("rejects invalid kinds, ids and foreign accounts without changing state", () => {
  const storage = createSignalStorage(ACCOUNT)
  for (const input of [
    { kind: "clicks", entryId: 1, feedId: 1 },
    { kind: "opens", entryId: 0, feedId: 1 },
    { kind: "opens", entryId: 1, feedId: -2 },
    { kind: "opens", entryId: "1", feedId: 1 },
    { kind: "opens", entryId: 1.5, feedId: 1 },
  ]) {
    assert.equal(recordSignal(storage, { account: ACCOUNT, nowMs: NOW, ...input }), storage)
  }
  const other = recordSignal(storage, {
    account: "b".repeat(64),
    kind: "opens",
    entryId: 1,
    feedId: 1,
    nowMs: NOW,
  })
  assert.equal(other.account, "b".repeat(64))
  assert.deepEqual(buildSignalBatches(other, NOW)[0].rows.length, 1)
})

test("the seen map is bounded: the newest entries are kept and counting continues", () => {
  let storage = createSignalStorage(ACCOUNT)
  for (let id = 1; id <= MAX_SEEN_PER_KIND; id += 1) {
    storage = record(storage, "impressions", id, 1)
  }
  assert.equal(Object.keys(storage.seen.impressions).length, MAX_SEEN_PER_KIND)
  storage = record(storage, "impressions", MAX_SEEN_PER_KIND + 1, 1, NOW + DAY)
  assert.equal(Object.keys(storage.seen.impressions).length, MAX_SEEN_PER_KIND)
  assert.equal(storage.seen.impressions[MAX_SEEN_PER_KIND + 1], "2026-11-29")
  assert.equal(buildSignalBatches(storage, NOW + DAY)[0].rows.at(-1).impressions, 1)
})

test("entries leave the seen map once they are outside the window", () => {
  let storage = record(createSignalStorage(ACCOUNT), "impressions", 1, 1)
  storage = record(storage, "impressions", 2, 1, NOW + 3 * DAY)
  storage = record(storage, "impressions", 3, 1, NOW + 7 * DAY) // entry 1 (day 0) is now 7 days old
  assert.deepEqual(Object.keys(storage.seen.impressions), ["2", "3"])
  const expired = dropExpiredRows(storage, NOW + 10 * DAY) // entry 2 is 7 days old, entry 3 is 3
  assert.deepEqual(expired.seen.impressions, { 3: "2026-12-05" })
  assert.deepEqual(expired.seen.opens, {})
})

test("rows older than seven days are dropped and batches respect the server row limit", () => {
  let storage = createSignalStorage(ACCOUNT)
  storage = record(storage, "opens", 1, 1, NOW - 9 * DAY)
  for (let feed = 1; feed <= MAX_BATCH_ROWS + 5; feed += 1) {
    storage = record(storage, "impressions", feed, feed)
  }
  const batches = buildSignalBatches(storage, NOW)
  assert.equal(batches.length, 2)
  assert.equal(batches[0].rows.length, MAX_BATCH_ROWS)
  assert.equal(
    batches.flatMap((batch) => batch.rows).some((row) => row.day < "2026-11-21"),
    false,
  )
})

test("removing sent rows keeps increments recorded during the flush", () => {
  let storage = record(createSignalStorage(ACCOUNT), "impressions", 1, 1)
  const [batch] = buildSignalBatches(storage, NOW)
  storage = record(storage, "impressions", 2, 1)
  storage = removeSentRows(storage, batch.rows)
  assert.deepEqual(buildSignalBatches(storage, NOW)[0].rows, [
    { feed_id: 1, day: "2026-11-28", impressions: 1, opens: 0, read_to_end: 0, stars: 0 },
  ])
  const [rest] = buildSignalBatches(storage, NOW)
  assert.deepEqual(buildSignalBatches(removeSentRows(storage, rest.rows), NOW), [])
})

test("sanitizes stored state and never keeps titles, URLs or unknown fields", () => {
  const stored = {
    version: 1,
    account: ACCOUNT,
    day: "2026-11-28",
    seen: { impressions: [1, "x", -1, 1], opens: [], read_to_end: [], stars: [], titles: ["t"] },
    rows: {
      "1|2026-11-28": { impressions: 2, opens: 0, read_to_end: 0, stars: 0, url: "https://x" },
      "bad|key": { impressions: 1, opens: 0, read_to_end: 0, stars: 0 },
    },
    title: "secret",
  }
  const clean = sanitizeSignalStorage(stored, ACCOUNT)
  assert.deepEqual(clean.seen.impressions, { 1: "2026-11-28" }) // the former shape is migrated
  assert.equal("day" in clean, false)
  assert.deepEqual(Object.keys(clean.rows), ["1|2026-11-28"])
  assert.equal(JSON.stringify(clean).includes("secret"), false)
  assert.equal(JSON.stringify(clean).includes("https"), false)
  assert.deepEqual(
    sanitizeSignalStorage(stored, "c".repeat(64)),
    createSignalStorage("c".repeat(64)),
  )
  assert.deepEqual(sanitizeSignalStorage("garbage", ACCOUNT), createSignalStorage(ACCOUNT))
})

test("read to end needs most of the body and a dwell scaled to reading time", () => {
  assert.equal(getReadToEndDwellMs(0), 5000)
  assert.equal(getReadToEndDwellMs(4), 72_000)
  assert.equal(getReadToEndDwellMs(60), 120_000)
  assert.equal(isReadToEnd({ progress: 0.9, dwellMs: 80_000, readingTimeMinutes: 4 }), true)
  assert.equal(isReadToEnd({ progress: 0.8, dwellMs: 80_000, readingTimeMinutes: 4 }), false)
  assert.equal(isReadToEnd({ progress: 1, dwellMs: 10_000, readingTimeMinutes: 4 }), false)
})

const B_ACCOUNT = "b".repeat(64)
const rowsOf = (storage) => buildSignalBatches(storage, NOW).flatMap((batch) => batch.rows)

test("merge: rows another tab already sent are not resurrected, local increments are kept", () => {
  const base = record(record(createSignalStorage(ACCOUNT), "impressions", 1, 10), "opens", 2, 10)
  const memory = record(base, "impressions", 3, 11) // tab B, unsaved
  // Tab A froze and sent feed 10, then recorded nothing else: rows empty, pending cleared.
  const disk = { ...createSignalStorage(ACCOUNT), day: base.day, seen: base.seen }
  const merged = mergeSignalStorage(disk, base, memory)
  assert.deepEqual(
    rowsOf(merged).map((row) => [row.feed_id, row.impressions, row.opens]),
    [[11, 1, 0]],
  )
  assert.equal(merged.pending, null)
})

test("merge: increments made in both tabs are summed", () => {
  const base = record(createSignalStorage(ACCOUNT), "impressions", 1, 10)
  const disk = record(record(base, "impressions", 2, 10), "impressions", 3, 12) // tab A
  const memory = record(base, "impressions", 4, 10) // tab B
  const merged = mergeSignalStorage(disk, base, memory)
  assert.deepEqual(
    rowsOf(merged).map((row) => [row.feed_id, row.impressions]),
    [
      [10, 3],
      [12, 1],
    ],
  )
})

test("merge: a disk value of another account is ignored", () => {
  const base = record(createSignalStorage(ACCOUNT), "impressions", 1, 10)
  const memory = record(base, "impressions", 2, 10)
  const foreign = sanitizeSignalStorage(
    recordSignal(createSignalStorage(B_ACCOUNT), {
      account: B_ACCOUNT,
      kind: "impressions",
      entryId: 9,
      feedId: 99,
      nowMs: NOW,
    }),
    ACCOUNT,
  )
  const merged = mergeSignalStorage(foreign, base, memory)
  assert.equal(merged.account, ACCOUNT)
  assert.deepEqual(
    rowsOf(merged).map((row) => [row.feed_id, row.impressions]),
    [[10, 1]],
  )
})

test("merge: seen ids are unioned with the newest day per id and bounded", () => {
  const base = createSignalStorage(ACCOUNT)
  const withIds = (ids, day = "2026-11-28") => ({
    ...base,
    seen: { ...base.seen, impressions: Object.fromEntries(ids.map((id) => [id, day])) },
  })
  const disk = withIds(Array.from({ length: MAX_SEEN_PER_KIND - 1 }, (_, index) => index + 1))
  const memory = withIds([1, 2, MAX_SEEN_PER_KIND + 1, MAX_SEEN_PER_KIND + 2])
  const merged = mergeSignalStorage(disk, base, memory)
  assert.equal(Object.keys(merged.seen.impressions).length, MAX_SEEN_PER_KIND)
  assert.ok(MAX_SEEN_PER_KIND + 1 in merged.seen.impressions) // this tab's ids survive the cap
  assert.ok(MAX_SEEN_PER_KIND + 2 in merged.seen.impressions)
  assert.ok(!(3 in merged.seen.impressions)) // a disk-only id of the same day made room
  // The newest day wins per id, whichever tab holds it; other kinds merge independently.
  const older = {
    ...withIds([7], "2026-11-27"),
    seen: { ...base.seen, impressions: { 7: "2026-11-27" }, opens: { 5: "2026-11-28" } },
  }
  const newer = {
    ...withIds([7, 8], "2026-11-29"),
    seen: { ...base.seen, impressions: { 7: "2026-11-29", 8: "2026-11-28" } },
  }
  assert.deepEqual(mergeSignalStorage(older, base, newer).seen, {
    ...base.seen,
    impressions: { 7: "2026-11-29", 8: "2026-11-28" },
    opens: { 5: "2026-11-28" },
  })
  assert.deepEqual(mergeSignalStorage(newer, base, older).seen.impressions, {
    7: "2026-11-29",
    8: "2026-11-28",
  })
})

test("merge: an entry counted in another tab is not counted again by this tab's next record", () => {
  const base = createSignalStorage(ACCOUNT)
  const disk = record(base, "impressions", 1, 10) // tab A counted entry 1
  const memory = record(base, "impressions", 2, 10) // tab B counted entry 2
  const merged = mergeSignalStorage(disk, base, memory)
  assert.deepEqual(merged.seen.impressions, { 1: "2026-11-28", 2: "2026-11-28" })
  assert.equal(record(merged, "impressions", 1, 10, NOW + DAY), merged)
  assert.equal(rowsOf(merged)[0].impressions, 2)
})

test("migration: the former seen shape is read without throwing and never counts more than before", () => {
  const former = {
    version: 1,
    account: ACCOUNT,
    day: "2026-11-28",
    seen: { impressions: [5, 6], opens: [5], read_to_end: [], stars: [] },
    rows: { "10|2026-11-28": { impressions: 2, opens: 1, read_to_end: 0, stars: 0 } },
    pending: null,
  }
  const migrated = sanitizeSignalStorage(former, ACCOUNT)
  assert.deepEqual(migrated.seen.impressions, { 5: "2026-11-28", 6: "2026-11-28" })
  assert.deepEqual(migrated.seen.opens, { 5: "2026-11-28" })
  assert.equal(rowsOf(migrated)[0].impressions, 2)
  // Old behaviour counted entry 5 again on the next day; now it does not, until the window passes.
  assert.equal(record(migrated, "impressions", 5, 10, NOW + DAY), migrated)
  assert.notEqual(record(migrated, "impressions", 5, 10, NOW + 7 * DAY), migrated)
  // Unreadable or partial old data degrades to an empty seen set instead of throwing.
  for (const broken of [
    { ...former, day: null },
    { ...former, day: "yesterday" },
    { ...former, seen: null },
    { ...former, seen: { impressions: "5", opens: 7, read_to_end: { a: 1 } } },
    {
      ...former,
      seen: { impressions: { __proto__: "2026-11-28", "1e3": "2026-11-28", 9: "bad" } },
    },
  ]) {
    const clean = sanitizeSignalStorage(broken, ACCOUNT)
    assert.deepEqual(Object.keys(clean.seen), ["impressions", "opens", "read_to_end", "stars"])
    assert.deepEqual(clean.seen.impressions, {})
  }
  // The stored form is JSON text, so the round trip must go through it.
  // eslint-disable-next-line unicorn/prefer-structured-clone
  const roundTrip = sanitizeSignalStorage(JSON.parse(JSON.stringify(migrated)), ACCOUNT)
  assert.deepEqual(roundTrip, migrated)
})

test("migration: a stored seen map larger than the cap is trimmed to the newest entries", () => {
  const huge = Object.fromEntries(
    Array.from({ length: MAX_SEEN_PER_KIND + 50 }, (_, index) => [
      index + 1,
      index < 50 ? "2026-11-22" : "2026-11-28",
    ]),
  )
  const clean = sanitizeSignalStorage(
    { version: 1, account: ACCOUNT, seen: { impressions: huge }, rows: {}, pending: null },
    ACCOUNT,
  )
  assert.equal(Object.keys(clean.seen.impressions).length, MAX_SEEN_PER_KIND)
  assert.ok(!("1" in clean.seen.impressions)) // the oldest day went first
})

test("merge: the flushing tab keeps its own pending, others take the disk one", () => {
  const base = record(createSignalStorage(ACCOUNT), "impressions", 1, 10)
  const pending = (id) => ({ batch_id: id, account: ACCOUNT, rows: rowsOf(base) })
  const memory = { ...base, rows: {}, pending: pending("batch-own-0001") }
  const disk = { ...base, pending: pending("batch-disk-0001") }
  const own = mergeSignalStorage(disk, base, memory, { ownPending: true })
  assert.equal(own.pending.batch_id, "batch-own-0001")
  assert.deepEqual(own.rows, {}) // the frozen rows leave rows, even though disk still has them
  assert.equal(mergeSignalStorage(disk, base, memory).pending.batch_id, "batch-disk-0001")
})

test("rejected rows are summed per reason group across acknowledged batches", () => {
  let current = EMPTY_REJECTED
  current = addRejected(current, {
    accepted: 1,
    rejected: 3,
    rejected_reasons: { day_out_of_range: 2, invalid_row: 1 },
  })
  current = addRejected(current, {
    accepted: 0,
    rejected: 2,
    rejected_reasons: { invalid_count: 1, invalid_day: 1 },
  })
  assert.deepEqual(current, { total: 5, reasons: { out_of_range: 2, invalid: 3 } })
})

test("an older service that names no reasons still has its rejected rows counted", () => {
  assert.deepEqual(addRejected(EMPTY_REJECTED, { accepted: 1, rejected: 2 }), {
    total: 2,
    reasons: { other: 2 },
  })
  assert.deepEqual(
    addRejected(EMPTY_REJECTED, {
      accepted: 1,
      rejected: 3,
      rejected_reasons: { surprise: 1, day_out_of_range: 1 },
    }),
    { total: 3, reasons: { out_of_range: 1, other: 2 } },
  )
})

test("nothing rejected, a repeated batch or a malformed answer changes nothing", () => {
  const current = { total: 1, reasons: { invalid: 1 } }
  for (const payload of [
    { accepted: 3, rejected: 0 },
    { accepted: 3, rejected: 2, duplicate: true, rejected_reasons: { invalid_row: 2 } },
    { accepted: 3, rejected: -1 },
    { accepted: 3, rejected: 1.5 },
    { accepted: 3 },
    null,
    undefined,
  ]) {
    assert.equal(addRejected(current, payload), current)
  }
})

test("stored rejected totals are sanitized and bounded", () => {
  assert.deepEqual(sanitizeRejected(null), EMPTY_REJECTED)
  assert.deepEqual(sanitizeRejected({ total: 99, reasons: { invalid: 2, bogus: 5, other: -1 } }), {
    total: 2,
    reasons: { invalid: 2 },
  })
  assert.deepEqual(sanitizeRejected({ reasons: { invalid: 2 ** 60 } }), EMPTY_REJECTED)
})
