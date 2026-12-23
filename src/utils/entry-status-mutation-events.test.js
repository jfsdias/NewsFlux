import assert from "node:assert/strict"
import test from "node:test"

const {
  publishEntryStatusBatchEvent,
  publishEntryStatusMutationEvent,
  subscribeEntryStatusBatchEvents,
  subscribeEntryStatusMutationEvents,
} = await import(new URL("entry-status-mutation-events.js", import.meta.url))

test("publishes intent before optimistic store change", () => {
  let status = "unread"
  const observed = []
  const unsubscribe = subscribeEntryStatusMutationEvents((event) =>
    observed.push([event.outcome, status]),
  )
  publishEntryStatusMutationEvent(
    {
      entryIds: [1],
      previousStatuses: { 1: "unread" },
      targetStatus: "read",
      outcome: "intent",
      sessionRevision: 1,
    },
    1,
  )
  status = "read"
  assert.deepEqual(observed, [["intent", "unread"]])
  unsubscribe()
})

test("publishes confirmed success and rejection with entry ids", () => {
  const observed = []
  const unsubscribe = subscribeEntryStatusMutationEvents((event) => observed.push(event))
  for (const outcome of ["confirmed", "rejected"]) {
    publishEntryStatusMutationEvent(
      {
        entryIds: [1, 2],
        previousStatuses: { 1: "unread", 2: "unread" },
        targetStatus: "read",
        outcome,
        sessionRevision: 1,
      },
      1,
    )
  }
  assert.deepEqual(
    observed.map(({ outcome, entryIds }) => [outcome, entryIds]),
    [
      ["confirmed", [1, 2]],
      ["rejected", [1, 2]],
    ],
  )
  unsubscribe()
})

test("ignores settlement from an obsolete data session", () => {
  let calls = 0
  const unsubscribe = subscribeEntryStatusMutationEvents(() => {
    calls += 1
  })
  publishEntryStatusMutationEvent(
    {
      entryIds: [1],
      previousStatuses: { 1: "unread" },
      targetStatus: "read",
      outcome: "confirmed",
      sessionRevision: 1,
    },
    2,
  )
  assert.equal(calls, 0)
  unsubscribe()
})

test("batches have their own channel, with the same session guard", () => {
  const single = []
  const batches = []
  const unsubscribeSingle = subscribeEntryStatusMutationEvents((event) => single.push(event))
  const unsubscribeBatches = subscribeEntryStatusBatchEvents((event) => batches.push(event))
  const event = { entryIds: [1, 2], targetStatus: "read", sessionRevision: 1 }
  assert.equal(publishEntryStatusBatchEvent(event, 1), true)
  assert.equal(publishEntryStatusBatchEvent(event, 2), false)
  assert.equal(publishEntryStatusBatchEvent({ ...event, entryIds: [] }, 1), false)
  assert.deepEqual(batches, [event])
  assert.deepEqual(single, [])
  unsubscribeSingle()
  unsubscribeBatches()
  publishEntryStatusBatchEvent(event, 1)
  assert.equal(batches.length, 1)
})
