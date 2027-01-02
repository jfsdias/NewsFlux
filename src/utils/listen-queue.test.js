/* eslint import/extensions: off -- Native Node ESM tests require explicit file extensions. */
import assert from "node:assert/strict"
import test from "node:test"

import {
  createQueueFeed,
  GUESSED_TEASER_WORDS,
  MAX_QUEUE_STORIES,
  selectQueueEntries,
  wordCount,
} from "./listen-queue.js"

const entry = (id) => ({ id, title: `Story ${id}` })

test("selectQueueEntries keeps the order of the list, drops known and repeated stories and caps at 30", () => {
  const entries = Array.from({ length: 35 }, (_, index) => entry(index + 1))
  const chosen = selectQueueEntries(entries, { knownEntryIds: new Set([2, 4]) })
  assert.deepEqual(
    chosen.map(({ id }) => id),
    [1, 3, ...Array.from({ length: 28 }, (_, index) => index + 5)],
  )
  assert.equal(chosen.length, MAX_QUEUE_STORIES)
  assert.equal(MAX_QUEUE_STORIES, 30)
  // The same story twice in one batch is taken once.
  assert.deepEqual(
    selectQueueEntries([entry(1), entry(1), entry(2)]).map(({ id }) => id),
    [1, 2],
  )
  // Null entries drop out; ids that are not safe integers drop out.
  assert.deepEqual(
    selectQueueEntries([null, entry("x"), entry(3)]).map(({ id }) => id),
    [3],
  )
  assert.deepEqual(selectQueueEntries([], {}), [])
})

test("wordCount counts whitespace-separated words of plain text", () => {
  assert.equal(wordCount("  one\t two\nthree "), 3)
  assert.equal(wordCount(""), 0)
  assert.equal(wordCount(null), 0)
  assert.equal(GUESSED_TEASER_WORDS, 120)
})

/** A phone's queue that only counts, with the steps of the feed in order. */
const makeFeed = ({ prepare, ...options } = {}) => {
  const events = []
  const phone = { queue: 0, run: 7 }
  const feed = createQueueFeed({
    run: phone.run,
    prepare: async (current) => {
      events.push(`prepare:${current.id}`)
      await Promise.resolve()
      return prepare ? prepare(current) : { entryId: current.id }
    },
    add: async (item, run) => {
      events.push(`add:${item.entryId}`)
      await Promise.resolve()
      if (run !== phone.run) {
        return { added: 0, queue: phone.queue, run: phone.run }
      }
      phone.queue += 1
      return { added: 1, queue: phone.queue, run: phone.run }
    },
    ...options,
  })
  return { events, feed, phone }
}

test("stories are prepared and added one at a time, in order, also those of two taps", async () => {
  const { events, feed } = makeFeed()
  const first = feed.enqueue([entry(1), entry(2)])
  const second = feed.enqueue([entry(3)])
  // Known at the tap, so that the same story is not taken twice.
  assert.deepEqual([...feed.waiting], [1, 2, 3])
  assert.deepEqual(await second.done, { added: 1, cut: false })
  assert.deepEqual(await first.done, { added: 2, cut: false })
  assert.deepEqual(events, ["prepare:1", "add:1", "prepare:2", "add:2", "prepare:3", "add:3"])
  assert.equal(feed.waiting.size, 0)
  assert.equal(feed.isOver(), false)
})

test("a story that prepares to nothing, or is refused on its own, does not end the others", async () => {
  const { events, feed } = makeFeed({
    prepare: ({ id }) => (id === 2 ? null : { entryId: id }),
  })
  assert.deepEqual(await feed.enqueue([entry(1), entry(2), entry(3)]).done, {
    added: 2,
    cut: false,
  })
  assert.deepEqual(
    events.filter((event) => event.startsWith("add:")),
    ["add:1", "add:3"],
  )
  const full = makeFeed({ add: async (_item, run) => ({ added: 0, queue: 30, run }) })
  assert.deepEqual(await full.feed.enqueue([entry(1), entry(2)]).done, { added: 0, cut: false })
  assert.equal(full.feed.isOver(), false)
})

test("a queue that was stopped or replaced gets one refused story and no more", async () => {
  const { events, feed, phone } = makeFeed()
  const first = feed.enqueue([entry(1), entry(2), entry(3), entry(4)])
  const second = feed.enqueue([entry(5)])
  await first.first
  phone.run += 1
  assert.deepEqual(await first.done, { added: 1, cut: true })
  // Nor the stories of a later tap: they were meant for the same queue.
  assert.deepEqual(await second.done, { added: 0, cut: true })
  assert.deepEqual(events, ["prepare:1", "add:1", "prepare:2", "add:2"])
  assert.equal(feed.isOver(), true)
  assert.equal(feed.waiting.size, 0)
})

test("a phone that does not let the reading start is asked once, and that is not a stop", async () => {
  let asked = 0
  const { feed } = makeFeed({
    add: async (_item, run) => {
      asked += 1
      return { added: 0, queue: 0, run }
    },
  })
  assert.deepEqual(await feed.enqueue([entry(1), entry(2)]).done, { added: 0, cut: false })
  assert.equal(asked, 1)
  assert.equal(feed.isOver(), true)
  // No answer at all is the same.
  const silent = makeFeed({ add: async () => null })
  assert.deepEqual(await silent.feed.enqueue([entry(1), entry(2)]).done, { added: 0, cut: false })
  assert.equal(silent.feed.isOver(), true)
})

test("the end of the session ends the way to the queue before the next add", async () => {
  let ended = false
  const { events, feed } = makeFeed({
    isSessionEnded: () => ended,
    prepare: ({ id }) => {
      ended = id === 2
      return { entryId: id }
    },
  })
  assert.deepEqual(await feed.enqueue([entry(1), entry(2), entry(3)]).done, {
    added: 1,
    cut: true,
  })
  assert.deepEqual(events, ["prepare:1", "add:1", "prepare:2"])
})

test("a preparation that throws leaves out its story only", async () => {
  const { feed } = makeFeed({
    prepare: ({ id }) => {
      if (id === 1) {
        throw new Error("boom")
      }
      return { entryId: id }
    },
  })
  const first = feed.enqueue([entry(1), entry(3)])
  const second = feed.enqueue([entry(2)])
  assert.deepEqual(await first.done, { added: 1, cut: false })
  assert.deepEqual(await second.done, { added: 1, cut: false })
  assert.equal(feed.waiting.size, 0)
})
