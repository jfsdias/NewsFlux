import assert from "node:assert/strict"
import test from "node:test"

import {
  clearContinuityAccount,
  forgetReaderPlaces,
  MAX_CONTINUITY_RECORDS,
  sanitizeContinuityStorage,
  upsertContinuity,
} from "./reading-continuity.js" // eslint-disable-line import/extensions

const reader = {
  account: "a".repeat(64),
  kind: "reader",
  scope: "b".repeat(64),
  entryId: 42,
  offset: 120,
}
test("rejects malformed, unknown-version and out-of-range records", () => {
  assert.deepEqual(sanitizeContinuityStorage({ version: 2, records: [reader] }).records, [])
  for (const patch of [
    { offset: -1 },
    { offset: Infinity },
    { entryId: 0 },
    { scope: "" },
    { kind: "other" },
  ]) {
    assert.deepEqual(
      sanitizeContinuityStorage({ version: 1, records: [{ ...reader, ...patch }] }).records,
      [],
    )
  }
})
test("keeps the line being read, and only its two numbers", () => {
  const line = { text: 1200, gap: -8.5 }
  const saved = upsertContinuity(null, { ...reader, line: { ...line, words: "secret" } })
  assert.deepEqual(saved.records, [{ ...reader, line }])
  // A position without a usable line still has its offset.
  for (const bad of [
    null,
    { text: -1, gap: 0 },
    { text: 1.5, gap: 0 },
    { text: 5, gap: Infinity },
    { text: 5, gap: 1_000_000 },
  ]) {
    assert.deepEqual(upsertContinuity(null, { ...reader, line: bad }).records, [reader])
  }
  assert.equal(
    "line" in upsertContinuity(null, { ...reader, kind: "list", line }).records[0],
    false,
  )
})
test("drops unrelated fields and preserves independent account and content scopes", () => {
  let storage = upsertContinuity(null, { ...reader, content: "secret" })
  storage = upsertContinuity(storage, { ...reader, account: "c".repeat(64) })
  storage = upsertContinuity(storage, { ...reader, scope: "d".repeat(64) })
  assert.equal(storage.records.length, 3)
  assert.equal(JSON.stringify(storage).includes("secret"), false)
  assert.deepEqual(
    clearContinuityAccount(storage, "a".repeat(64)).records.map((x) => x.account),
    ["c".repeat(64)],
  )
})
test("caps storage and replaces an existing list anchor for the same scope", () => {
  let storage = null
  for (let id = 1; id <= MAX_CONTINUITY_RECORDS + 10; id++) {
    storage = upsertContinuity(storage, { ...reader, entryId: id })
  }
  assert.equal(storage.records.length, MAX_CONTINUITY_RECORDS)
  storage = upsertContinuity(storage, { ...reader, kind: "list", entryId: 1 })
  storage = upsertContinuity(storage, { ...reader, kind: "list", entryId: 2 })
  assert.equal(storage.records.filter((x) => x.kind === "list").length, 1)
  assert.equal(storage.records[0].entryId, 2)
})

test("a reader position keeps when it was saved, and a dropped shared place takes the older one", () => {
  const record = {
    account: "a".repeat(64),
    scope: "b".repeat(64),
    entryId: 1,
    offset: 5,
    kind: "reader",
  }
  const dated = upsertContinuity({ version: 1, records: [] }, { ...record, at: 70 })
  assert.equal(dated.records[0].at, 70)
  assert.equal("at" in upsertContinuity(dated, { ...record, at: "x" }).records[0], false)
  const gone = { entryId: 1, scope: record.scope, at: 70 }
  assert.deepEqual(forgetReaderPlaces(dated, [gone]).records, [])
  // Read here after that place was shared: the newer one stays.
  assert.deepEqual(forgetReaderPlaces(dated, [{ ...gone, at: 69 }]).records, dated.records)
  assert.deepEqual(forgetReaderPlaces(dated, [{ ...gone, entryId: 2 }]).records, dated.records)
})
