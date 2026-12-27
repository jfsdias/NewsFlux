/* eslint-disable import/extensions -- Direct Node ESM tests require relative paths with extensions. */
import assert from "node:assert/strict"
import test from "node:test"

import createCopiesReader from "./copies-reader.js"

const settled = () => new Promise((resolve) => setTimeout(resolve, 5))

/**
 * Sources 1, 2 and 3. Statuses live on a pretend server; whatever the reader or the tested code changes is
 * announced as the app does it: "intent" at once, then "confirmed".
 */
const start = ({ answers = {}, screen = {}, read = [], ...overrides } = {}) => {
  const status = new Map()
  const known = (id) => status.get(id) ?? (read.includes(id) ? "read" : "unread")
  const changes = []
  const asked = []
  const world = { hold: null, isAway: false, isOn: true, refuse: false, retries: [], revision: 1 }
  const change = (entryIds, targetStatus) => {
    const previousStatuses = Object.fromEntries(entryIds.map((id) => [id, known(id)]))
    reader.onChange({ entryIds, outcome: "intent", previousStatuses, targetStatus })
    if (world.hold) {
      world.hold.push(() => settle(entryIds, previousStatuses, targetStatus))
    } else {
      settle(entryIds, previousStatuses, targetStatus)
    }
  }
  const settle = (entryIds, previousStatuses, targetStatus) => {
    const outcome = world.refuse ? "rejected" : "confirmed"
    if (!world.refuse) {
      for (const id of entryIds) {
        status.set(id, targetStatus)
      }
    }
    reader.onChange({ entryIds, outcome, pendingEntryIds: [], previousStatuses, targetStatus })
  }
  const reader = createCopiesReader({
    answersOf: async (ids) => {
      asked.push(ids)
      return world.isAway
        ? { answers: new Map(), unasked: ids }
        : {
            answers: new Map(
              ids
                .filter((id) => answers[id])
                .map((id) => [id, { id, feed_id: 1, others: answers[id] }]),
            ),
            unasked: [],
          }
    },
    copiesIn: ({ others }) => others.map((id) => ({ id, feed_id: 2 })),
    copiesOnScreen: (id) => screen[id] ?? { copies: [] },
    getSessionRevision: () => world.revision,
    isOn: () => world.isOn,
    later: (job, ms) => {
      const retry = { job, ms }
      world.retries.push(retry)
      return () => {
        world.retries = world.retries.filter((other) => other !== retry)
      }
    },
    // As the app does, what already has that status is left out.
    setStatus: (entries, target) => {
      const ids = entries.filter((entry) => entry.status !== target).map(({ id }) => id)
      if (ids.length > 0) {
        changes.push([target, ids])
        change(ids, target)
      }
    },
    withStatus: async (copies) => ({
      entries: copies
        .filter(({ id }) => !world.untold?.includes(id))
        .map((copy) => ({ ...copy, status: known(copy.id) })),
      unknown: copies.map(({ id }) => id).filter((id) => world.untold?.includes(id)),
    }),
    ...overrides,
  })
  // What is due a minute later.
  const retry = async () => {
    for (const { job } of world.retries.splice(0)) {
      job()
    }
    await settled()
  }
  return { asked, change, changes, known, reader, retry, status, world }
}

test("the unread copies of a read story follow it, and come back with it", async () => {
  const { change, changes, known, reader } = start({ answers: { 10: [20, 21, 22] }, read: [21] })
  change([10], "read")
  await settled()
  assert.deepEqual(changes, [["read", [20, 22]]])
  assert.equal(await reader.countTaken([10]), 2)

  change([10], "unread")
  await settled()
  assert.deepEqual(changes.slice(1), [["unread", [20, 22]]])
  assert.equal(known(21), "read") // it was read before: not this reading's to give back
  assert.equal(await reader.countTaken([10]), 0)
})

test("one step deep: what followed takes nothing with it", async () => {
  const { asked, change, changes } = start({ answers: { 10: [20], 20: [30] } })
  change([10], "read")
  await settled()
  assert.deepEqual(changes, [["read", [20]]])
  assert.deepEqual(asked, [[10]])
})

test("a whole source: copies among the stories themselves are theirs, one Undo returns every copy", async () => {
  const { change, changes, reader, status } = start({ answers: { 10: [11, 20], 11: [10, 20, 21] } })
  for (const id of [10, 11]) {
    status.set(id, "read")
  }
  reader.onBatch({ entryIds: [10, 11], targetStatus: "read" })
  assert.equal(await reader.countTaken([10, 11]), 2)
  assert.deepEqual(changes, [["read", [20, 21]]])

  for (const id of [10, 11]) {
    status.set(id, "unread")
  }
  reader.onBatch({ entryIds: [10, 11], targetStatus: "unread" })
  await settled()
  assert.deepEqual(changes.slice(1), [["unread", [20, 21]]])
  change([10], "unread")
  await settled()
  assert.equal(changes.length, 2)
})

test("the card's copies are the ones it had when the story was read; the same source does not count as another", async () => {
  const screen = {
    10: {
      copies: [
        { id: 12, feed_id: 1, status: "unread" },
        { id: 20, feed_id: 2 },
      ],
      source: 1,
    },
  }
  const { change, changes, reader } = start({ screen })
  change([10], "read")
  screen[10] = { copies: [] }
  await settled()
  assert.deepEqual(changes, [["read", [12, 20]]])
  assert.equal(await reader.countTaken([10]), 1)
})

/** A reader whose index answers, about story 10 and its copies 20 and 21, when told to. */
const startSlow = () => {
  let answer
  const gate = new Promise((resolve) => {
    answer = resolve
  })
  const answersOf = async () => {
    await gate
    return { answers: new Map([[10, { id: 10, feed_id: 1, others: [20, 21] }]]), unasked: [] }
  }
  return { answer, ...start({ answersOf }) }
}

test("Undo while the copies are still being looked for never touches them", async () => {
  const { answer, change, changes, reader } = startSlow()
  change([10], "read")
  await settled()
  change([10], "unread")
  answer()
  await settled()
  assert.deepEqual(changes, [])
  assert.equal(await reader.countTaken([10]), 0)

  change([10], "read")
  await settled()
  assert.deepEqual(changes, [["read", [20, 21]]])
})

test("a copy the reader read, or kept unread, during the search is not this reading's", async () => {
  const { answer, change, changes, known } = startSlow()
  change([10], "read")
  await settled()
  change([20], "read")
  answer()
  await settled()
  assert.deepEqual(changes, [["read", [21]]])
  change([10], "unread")
  await settled()
  assert.equal(known(20), "read")
  assert.equal(known(21), "unread")

  const other = startSlow()
  other.change([10, 20], "read")
  await settled()
  other.change([20], "unread")
  other.answer()
  await settled()
  assert.equal(other.known(20), "unread")
})

test("the count waits until the server has the copies, and leaves out the ones it refused", async () => {
  const { change, reader, world } = start({ answers: { 10: [20, 21], 11: [22] } })
  for (const [id, refuse, expected] of [
    [10, false, 2],
    [11, true, 0],
  ]) {
    change([id], "read")
    world.hold = []
    let count = null
    const counted = (async () => {
      count = await reader.countTaken([id])
    })()
    await settled()
    assert.equal(count, null)
    world.refuse = refuse
    world.hold.pop()()
    await counted
    assert.equal(count, expected)
    world.hold = null
    world.refuse = false
  }
})

test("a copy brought back before the server had it read is a story like any other", async () => {
  const { change, changes, world } = start({ answers: { 10: [20], 20: [30] } })
  change([10], "read")
  world.hold = []
  await settled()
  assert.deepEqual(changes, [["read", [20]]])
  world.hold = null // its answer never came: the reader's own change took its place
  change([20], "unread")
  await settled()
  change([20], "read")
  await settled()
  assert.deepEqual(changes.slice(1), [["read", [30]]])
})

test("a copy the reader brings back alone, or that the server refused, is let go", async () => {
  const { change, changes, known, reader, world } = start({ answers: { 10: [20, 21], 11: [22] } })
  change([10], "read")
  await settled()
  change([20], "unread")
  await settled()
  assert.equal(await reader.countTaken([10]), 1)
  change([20], "read")
  change([10], "unread")
  await settled()
  assert.deepEqual(changes.at(-1), ["unread", [21]])
  assert.equal(known(20), "read")

  change([11], "read")
  world.refuse = true
  await settled()
  assert.equal(await reader.countTaken([11]), 0)
})

test("a refused read and the setting turned off take nothing", async () => {
  const { asked, change, changes, reader, world } = start()
  world.refuse = true
  change([11], "read")
  await settled()
  world.refuse = false
  world.isOn = false
  change([12], "read")
  reader.onBatch({ entryIds: [13], targetStatus: "read" })
  await settled()
  assert.deepEqual(asked, [])
  assert.deepEqual(changes, [])
})

test("turned off after a read, its Undo still returns the copies", async () => {
  const { change, changes, world } = start({ answers: { 10: [20] } })
  change([10], "read")
  await settled()
  world.isOn = false
  change([10], "unread")
  await settled()
  assert.deepEqual(changes.at(-1), ["unread", [20]])
})

test("without a connection the index is asked later, except for a story brought back meanwhile", async () => {
  const { asked, change, changes, reader, world } = start({ answers: { 10: [20], 11: [21] } })
  world.isAway = true
  change([10], "read")
  change([11], "read")
  await settled()
  change([11], "unread")
  await settled()
  assert.deepEqual(changes, [])
  asked.length = 0
  world.isAway = false
  reader.onReachable()
  await settled()
  assert.deepEqual(asked, [[10]])
  assert.deepEqual(changes, [["read", [20]]])
  reader.onReachable()
  await settled()
  assert.equal(asked.length, 1)
})

test("what nobody could tell is asked again a minute later, by itself", async () => {
  const { asked, change, changes, reader, retry, world } = start({
    answers: { 10: [20, 21], 11: [22] },
  })
  world.untold = [21]
  change([10], "read")
  change([11], "read")
  await settled()
  assert.deepEqual(changes, [
    ["read", [20]],
    ["read", [22]],
  ])
  assert.equal(await reader.countTaken([10]), 1)
  assert.deepEqual(
    world.retries.map(({ ms }) => ms),
    [60_000],
  )

  await retry()
  assert.deepEqual(asked.at(-1), [10])
  assert.equal(changes.length, 2)
  assert.equal(world.retries.length, 1)
  delete world.untold
  await retry()
  assert.deepEqual(changes.at(-1), ["read", [21]])
  assert.equal(world.retries.length, 0)
  change([10], "unread")
  await settled()
  assert.deepEqual(changes.at(-1), ["unread", [20, 21]])
})

test("back too soon after a failure, the index is asked once its pause is over; stopped, it is not", async () => {
  const { asked, change, changes, reader, retry, world } = start({ answers: { 10: [20] } })
  world.isAway = true
  change([10], "read")
  await settled()
  reader.onReachable() // the pause after a failed lookup still holds
  await settled()
  assert.equal(world.retries.length, 1)
  world.isAway = false
  await retry()
  assert.deepEqual(changes, [["read", [20]]])

  world.isAway = true
  change([11], "read")
  await settled()
  const before = asked.length
  reader.stop()
  assert.equal(world.retries.length, 0)
  reader.onReachable()
  await settled()
  assert.equal(asked.length, before)
})

test("a mark in parts does not count its own stories as copies", async () => {
  const { changes, reader, status } = start({ answers: { 10: [20, 21] } })
  status.set(10, "read")
  reader.onBatch({ entryIds: [10], targetStatus: "read" })
  await settled()
  assert.deepEqual(changes, [["read", [20, 21]]])
  reader.onBatch({ entryIds: [20], targetStatus: "read" })
  assert.equal(await reader.countTaken([10, 20]), 1)
})

test("a copy read in this session stays read after an Undo, whatever its server or its card still say", async () => {
  const screen = { 10: { copies: [{ id: 21, feed_id: 2, status: "unread" }], source: 1 } }
  const { change, changes, known, reader, status } = start({ answers: { 10: [20, 22] }, screen })
  change([20, 21], "read")
  await settled()
  status.set(20, "unread") // not told to the server yet
  change([10], "read")
  await settled()
  assert.deepEqual(changes, [["read", [22]]])
  change([10], "unread")
  await settled()
  assert.deepEqual(changes.slice(1), [["unread", [22]]])

  status.set(22, "read") // read again before the server had it unread
  change([10], "read")
  await settled()
  assert.deepEqual(changes.slice(2), [["read", [22]]])
  assert.equal(await reader.countTaken([10]), 1)
  assert.equal(known(22), "read")
})

test("a read the server refused does not hold a copy back", async () => {
  const { change, changes, world } = start({ answers: { 10: [20], 11: [21], 12: [21] } })
  world.refuse = true
  change([20], "read")
  await settled()
  world.refuse = false
  change([10], "read")
  await settled()
  assert.deepEqual(changes, [["read", [20]]])

  world.hold = []
  change([11], "read")
  world.hold.pop()()
  await settled()
  world.refuse = true
  world.hold.pop()()
  world.refuse = false
  world.hold = null
  change([12], "read")
  await settled()
  assert.deepEqual(changes.slice(1), [
    ["read", [21]],
    ["read", [21]],
  ])
})

test("a story the server refused to bring back is still read, and its copies follow", async () => {
  const { asked, change, changes, reader, retry, world } = start({
    answers: { 10: [20], 11: [21] },
  })
  world.isAway = true
  change([10], "read")
  await settled()
  world.refuse = true
  change([10], "unread")
  await settled()
  world.refuse = false
  world.isAway = false
  await retry()
  assert.deepEqual(changes, [["read", [20]]])
  assert.equal(world.retries.length, 0)

  // Refused before the reading had been followed.
  const event = { entryIds: [11], previousStatuses: { 11: "unread" }, targetStatus: "read" }
  const back = { ...event, previousStatuses: { 11: "read" }, targetStatus: "unread" }
  reader.onChange({ ...event, outcome: "intent" })
  reader.onChange({ ...back, outcome: "intent" })
  reader.onChange({ ...event, outcome: "confirmed", pendingEntryIds: [11] })
  await settled()
  assert.equal(changes.length, 1)
  reader.onChange({ ...back, outcome: "rejected" })
  await settled()
  assert.deepEqual(changes.slice(1), [["read", [21]]])

  // Followed already: nothing more to ask.
  const before = asked.length
  world.refuse = true
  change([11], "unread")
  await settled()
  assert.equal(asked.length, before)
})

test("a long source marked without a connection waits whole", async () => {
  const { changes, reader, retry, world } = start({ answers: { 10: [5000] } })
  world.isAway = true
  reader.onBatch({ entryIds: Array.from({ length: 1500 }, (_, i) => 10 + i), targetStatus: "read" })
  await settled()
  world.isAway = false
  await retry()
  assert.deepEqual(changes, [["read", [5000]]])
})

test("a copy whose opposite change was still on its way is counted, whether the server takes that change or not", async () => {
  for (const isRefused of [true, false]) {
    const { change, changes, reader, world } = start({ answers: { 10: [20] }, read: [20] })
    world.hold = []
    change([20], "unread")
    change([10], "read")
    world.hold.pop()()
    await settled()
    assert.deepEqual(changes, [["read", [20]]])
    const counting = reader.countTaken([10])
    // The app sends one change of a story at a time: the reader's waits, and is not needed when the first is refused.
    const theirs = { entryIds: [20], previousStatuses: { 20: "read" }, targetStatus: "unread" }
    if (isRefused) {
      reader.onChange({ ...theirs, outcome: "rejected", pendingEntryIds: [] })
    } else {
      reader.onChange({ ...theirs, outcome: "confirmed", pendingEntryIds: [20] })
      assert.equal(await Promise.race([counting, settled()]), undefined)
      const ours = { entryIds: [20], previousStatuses: { 20: "unread" }, targetStatus: "read" }
      reader.onChange({ ...ours, outcome: "confirmed", pendingEntryIds: [] })
    }
    assert.equal(await counting, 1)

    world.hold = null
    change([10], "unread")
    await settled()
    assert.deepEqual(changes.slice(1), [["unread", [20]]])
  }
})

/** A "read" the server refused and the app sent again: later changes had asked for the same. */
const refused = (id) => ({
  entryIds: [id],
  outcome: "rejected",
  pendingEntryIds: [id],
  previousStatuses: { [id]: "unread" },
  targetStatus: "read",
})

test("read, brought back and read again before the server refuses the first change: the one sent again counts", async () => {
  const { change, changes, reader, status, world } = start({ answers: { 10: [20], 20: [30] } })
  // The reader's own story: what is sent again is the last "read".
  world.hold = []
  change([10], "read")
  change([10], "unread")
  change([10], "read")
  reader.onChange(refused(10))
  await settled()
  assert.deepEqual(changes, [])
  status.set(10, "read")
  reader.onChange({ ...refused(10), outcome: "confirmed", pendingEntryIds: [] })
  await settled()
  assert.deepEqual(changes, [["read", [20]]])

  // Its copy: still to be counted, and still the story's to bring back.
  const counting = reader.countTaken([10])
  reader.onChange(refused(20))
  assert.equal(await Promise.race([counting, settled()]), undefined)
  status.set(20, "read")
  reader.onChange({ ...refused(20), outcome: "confirmed", pendingEntryIds: [] })
  assert.equal(await counting, 1)
  world.hold = null
  change([10], "unread")
  await settled()
  assert.deepEqual(changes.slice(1), [["unread", [20]]])
})

test("a copy they change is theirs: neither counted nor changed again with the story", async () => {
  const { change, changes, reader, world } = start({ answers: { 10: [20, 21, 22] } })
  change([10], "read")
  await settled()
  assert.equal(await reader.countTaken([10]), 3)
  world.hold = []
  change([20], "unread")
  change([21], "unread")
  change([21], "read")
  assert.equal(await reader.countTaken([10]), 1)
  // The story comes back while their changes are still on their way.
  change([10], "unread")
  world.hold.pop()()
  await settled()
  assert.deepEqual(changes.slice(1), [["unread", [22]]])
})

test("a story whose last reading is refused gives back what an earlier one took", async () => {
  const { change, changes, reader, world } = start({ answers: { 10: [20] } })
  change([10], "read")
  await settled()
  const event = { entryIds: [10], previousStatuses: { 10: "read" }, targetStatus: "unread" }
  world.hold = []
  change([10], "unread")
  change([10], "read")
  reader.onChange({ ...event, outcome: "confirmed", pendingEntryIds: [10] })
  change([10], "unread")
  reader.onChange({ ...refused(10), pendingEntryIds: [] })
  await settled()
  assert.deepEqual(changes.slice(1), [["unread", [20]]])
})

test("a reading that waited for an answer and was brought back never comes again", async () => {
  const { change, known, reader, retry, world } = start({
    answers: { 20: [21, 30], 21: [20, 30] },
  })
  world.isAway = true
  change([21], "read")
  await settled()
  world.isAway = false
  // Brought back; before the server says so, another source's copy is read, which reads this one again, and brought back.
  world.hold = []
  change([21], "unread")
  world.hold = null
  change([20], "read")
  await settled()
  change([20], "unread")
  await settled()
  await retry()
  reader.onReachable()
  await settled()
  assert.deepEqual(
    [20, 21, 30].map((id) => known(id)),
    ["unread", "unread", "unread"],
  )
})

/** 10 and 11 are of source 1; the others, of source 2. */
const feedOf = (id) => (id < 20 ? 1 : 2)

test("what a copy had taken goes on to the story that reads it again, and counts by that story's source", async () => {
  const { change, known, reader, world } = start({
    answers: { 10: [11], 21: [10] },
    copiesIn: ({ others }) => others.map((id) => ({ id, feed_id: feedOf(id) })),
    copiesOnScreen: (id) => ({ copies: [], source: feedOf(id) }),
  })
  change([10], "read")
  await settled()
  assert.equal(await reader.countTaken([10]), 0)
  world.hold = []
  change([10], "unread")
  world.hold = null
  change([21], "read")
  await settled()
  assert.equal(await reader.countTaken([21]), 2)
  change([21], "unread")
  await settled()
  assert.deepEqual(
    [10, 11, 21].map((id) => known(id)),
    ["unread", "unread", "unread"],
  )
})

test("a count that waits when the session ends is told", async () => {
  const { change, reader, world } = start({ answers: { 10: [20] } })
  change([10], "read")
  world.hold = []
  await settled()
  const counting = reader.countTaken([10])
  assert.equal(await Promise.race([counting, settled()]), undefined)
  reader.stop()
  assert.equal(typeof (await counting), "number")
})

test("another account's session gets nothing of this one, and a failure stops nothing", async (t) => {
  t.mock.method(console, "error", () => {})
  let fail = true
  const { change, changes, world } = start({
    answersOf: async () => {
      if (fail) {
        throw new Error("boom")
      }
      return { answers: new Map([[10, { id: 10, feed_id: 1, others: [20] }]]), unasked: [] }
    },
  })
  change([9], "read")
  await settled()
  fail = false
  change([10], "read")
  world.revision = 2
  await settled()
  assert.deepEqual(changes, [])
  change([10], "unread")
  change([10], "read")
  await settled()
  assert.deepEqual(changes, [["read", [20]]])
})
