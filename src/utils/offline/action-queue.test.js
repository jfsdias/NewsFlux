import assert from "node:assert/strict"
import { test } from "node:test"

import {
  getPendingCounterDeltas,
  getPendingValues,
  markSent,
  mergeEntryChange,
  planReplay,
  resolveRecordField,
} from "./action-queue.js" // eslint-disable-line import/extensions

const entry = { id: 7, feed_id: 3, status: "unread", starred: false }

const change = (record, updates, now = 1) =>
  mergeEntryChange(record, { entryId: 7, updates, entry, now })

test("a change records the value asked for and the value the server had", () => {
  const record = change(undefined, { status: "read" })

  assert.deepEqual(record.changes, {
    status: { value: "read", base: "unread", inCopy: "unread" },
  })
  assert.equal(record.feedId, 3)
  assert.deepEqual(getPendingValues(record), { status: "read" })
})

test("changing a field back to the server value leaves nothing to send", () => {
  const read = change(undefined, { status: "read" })
  assert.equal(change(read, { status: "unread" }, 2), null)
})

test("once a change may have reached the server, going back is sent too", () => {
  const waiting = change(undefined, { status: "read" })
  const sentOnReplay = markSent([waiting, undefined]).get(7)
  const sentAtOnce = mergeEntryChange(undefined, {
    entryId: 7,
    updates: { status: "read" },
    entry,
    mayBeTaken: true,
    now: 1,
  })
  for (const sent of [sentOnReplay, sentAtOnce]) {
    const back = change(sent, { status: "unread" }, 2)
    assert.deepEqual(getPendingValues(back), { status: "unread" })
    // The unread count is again what it was.
    assert.deepEqual(getPendingCounterDeltas([sent]), { 3: -1 })
    assert.deepEqual(getPendingCounterDeltas([back]), {})
  }
})

test("later changes keep the first base and coalesce per field", () => {
  const read = change(undefined, { status: "read" })
  const starred = change(read, { starred: true }, 2)
  const unstarredAgain = change(starred, { starred: false }, 3)

  assert.deepEqual(starred.changes, {
    status: { value: "read", base: "unread", inCopy: "unread" },
    starred: { value: true, base: false, inCopy: false },
  })
  assert.deepEqual(unstarredAgain.changes, {
    status: { value: "read", base: "unread", inCopy: "unread" },
  })
  assert.equal(unstarredAgain.revision, 3)
})

test("invalid values are ignored", () => {
  assert.equal(change(undefined, { status: "archived", starred: "yes" }), null)
})

const T0 = "2026-01-01T12:00:00Z"
const LATER = "2026-01-01T12:05:00Z"
const changeAt = (entryId, updates) =>
  mergeEntryChange(undefined, { entryId, updates, entry: { changed_at: T0 }, now: 1 })

test("a change remembers when the server last changed the entry it started from", () => {
  assert.equal(changeAt(1, { status: "read" }).baseChangedAt, T0)
  assert.equal(change(undefined, { status: "read" }).baseChangedAt, null)
  const again = mergeEntryChange(changeAt(1, { status: "read" }), {
    entryId: 1,
    updates: { starred: true },
    entry: { changed_at: LATER },
    now: 2,
  })
  assert.equal(again.baseChangedAt, T0)
})

test("replay settles changes the server already has and groups the rest by value", () => {
  const records = [
    changeAt(1, { status: "read" }),
    changeAt(2, { status: "read" }),
    changeAt(3, { status: "read" }),
    changeAt(4, { starred: true }),
  ]
  const server = {
    // Already read on the server: nothing to send.
    2: { status: "read", starred: false, changedAt: LATER },
    // Unchanged since the change was made here.
    3: { status: "unread", starred: false, changedAt: T0 },
  }

  // Entries 1 and 4 are unknown (the server did not report them as changed): send.
  const plan = planReplay(records, (entryId) => server[entryId])

  assert.deepEqual(plan.sends, [
    {
      field: "status",
      value: "read",
      entries: [
        { entryId: 1, revision: 1 },
        { entryId: 3, revision: 1 },
      ],
    },
    { field: "starred", value: true, entries: [{ entryId: 4, revision: 1 }] },
  ])
  assert.deepEqual(plan.settled, [{ entryId: 2, field: "status", value: "read", revision: 1 }])
  assert.deepEqual(plan.conflicts, [])
})

test("an entry changed on the server after the change was made here keeps the server value", () => {
  const record = changeAt(5, { status: "read", starred: true })
  const plan = planReplay([record], () => ({ status: "unread", starred: true, changedAt: LATER }))

  assert.deepEqual(plan.sends, [])
  assert.deepEqual(plan.settled, [{ entryId: 5, field: "starred", value: true, revision: 1 }])
  assert.deepEqual(plan.conflicts, [{ entryId: 5, field: "status", value: "unread", revision: 1 }])
})

test("without a known starting point the change is sent", () => {
  const record = change(undefined, { status: "read" })
  const plan = planReplay([record], () => ({ status: "unread", starred: false, changedAt: LATER }))

  assert.equal(plan.sends.length, 1)
  assert.deepEqual(plan.conflicts, [])
})

test("resolving a field keeps a record that changed again meanwhile", () => {
  const first = change(undefined, { status: "read" })
  const second = change(first, { starred: true }, 2)

  assert.equal(resolveRecordField(second, "status", first.revision), second)
  assert.deepEqual(resolveRecordField(second, "status", second.revision).changes, {
    starred: { value: true, base: false, inCopy: false },
  })
  assert.equal(resolveRecordField(first, "status", first.revision), null)
})

test("pending status changes adjust unread counters per feed", () => {
  const records = [
    mergeEntryChange(undefined, {
      entryId: 1,
      updates: { status: "read" },
      entry: { feed_id: 3 },
      now: 1,
    }),
    mergeEntryChange(undefined, {
      entryId: 2,
      updates: { status: "read" },
      entry: { feed_id: 3 },
      now: 1,
    }),
    mergeEntryChange(undefined, {
      entryId: 3,
      updates: { status: "unread" },
      entry: { feed_id: 4 },
      now: 1,
    }),
    mergeEntryChange(undefined, {
      entryId: 4,
      updates: { starred: true },
      entry: { feed_id: 4 },
      now: 1,
    }),
  ]

  assert.deepEqual(getPendingCounterDeltas(records), { 3: -2, 4: 1 })
})

test("a copy older than what the reader saw is counted by what it has, and nothing is dropped", () => {
  // Unread again on another device since the copy was made; the reader saw that, and reads it.
  const copied = { feed_id: 3, status: "read" }
  const record = mergeEntryChange(undefined, {
    entryId: 7,
    updates: { status: "read" },
    entry: copied,
    now: 1,
  })
  assert.deepEqual(getPendingValues(record), { status: "read" })
  assert.deepEqual(getPendingCounterDeltas([record]), {})
  const back = change(record, { status: "unread" }, 2)
  assert.deepEqual(getPendingCounterDeltas([back]), { 3: 1 })
  assert.deepEqual(getPendingValues(change(back, { status: "read" }, 3)), { status: "read" })

  // Saved by a version that did not note it.
  const earlier = { ...record, changes: { status: { value: "read", base: "unread" } } }
  assert.deepEqual(getPendingCounterDeltas([earlier]), { 3: -1 })
  assert.equal(change(earlier, { status: "unread" }, 2), null)
})
