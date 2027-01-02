/* eslint import/extensions: off -- Native Node ESM tests require explicit file extensions. */
import assert from "node:assert/strict"
import test from "node:test"

import {
  createQueueRunner,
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

test("the runner prepares and adds one story at a time, in order", async () => {
  const events = []
  const runner = createQueueRunner({
    prepare: async (current) => {
      events.push(`prepare:${current.id}`)
      await Promise.resolve()
      return { entryId: current.id }
    },
    addItem: async (item) => {
      events.push(`add:${item.entryId}`)
      await Promise.resolve()
    },
  })
  const run = runner.enqueue([entry(1), entry(2), entry(3)])
  await run.done
  // Preparation of the second story starts only after the first was added: never 30 at once.
  assert.deepEqual(events, ["prepare:1", "add:1", "prepare:2", "add:2", "prepare:3", "add:3"])
  assert.equal(run.added, 3)
})

test("a story that prepares to nothing is not added", async () => {
  const added = []
  const runner = createQueueRunner({
    prepare: async (current) => (current.id === 2 ? null : { entryId: current.id }),
    addItem: async (item) => {
      added.push(item.entryId)
    },
  })
  const run = runner.enqueue([entry(1), entry(2), entry(3)])
  await run.done
  assert.deepEqual(added, [1, 3])
  assert.equal(run.added, 2)
})

test("a run that ended prepares and adds nothing more", async () => {
  const events = []
  let ended = false
  const runner = createQueueRunner({
    prepare: async (current) => {
      events.push(`prepare:${current.id}`)
      await Promise.resolve()
      return { entryId: current.id }
    },
    addItem: async (item) => {
      events.push(`add:${item.entryId}`)
      ended = true // the player stopped while the first story was being handed over
      await Promise.resolve()
    },
  })
  const run = runner.enqueue([entry(1), entry(2), entry(3)], () => ended)
  await run.done
  assert.deepEqual(events, ["prepare:1", "add:1"])
  assert.equal(run.added, 1)
})

test("runs wait for the one before them", async () => {
  const events = []
  const runner = createQueueRunner({
    prepare: async (current) => {
      events.push(`prepare:${current.id}`)
      await new Promise((resolve) => setTimeout(resolve, current.id === 1 ? 10 : 0))
      return { entryId: current.id }
    },
    addItem: async (item) => {
      events.push(`add:${item.entryId}`)
    },
  })
  const first = runner.enqueue([entry(1)])
  const second = runner.enqueue([entry(2)])
  await Promise.all([first.done, second.done])
  assert.deepEqual(events, ["prepare:1", "add:1", "prepare:2", "add:2"])
})

test("a run that throws does not end the next one", async () => {
  const events = []
  const runner = createQueueRunner({
    prepare: async (current) => {
      if (current.id === 1) {
        throw new Error("boom")
      }
      events.push(`prepare:${current.id}`)
      return { entryId: current.id }
    },
    addItem: async (item) => {
      events.push(`add:${item.entryId}`)
    },
  })
  const first = runner.enqueue([entry(1)])
  await first.done // a throwing run resolves, it does not reject the chain for good
  const second = runner.enqueue([entry(2)])
  await second.done
  // The second run still ran, although the first one threw.
  assert.deepEqual(events, ["prepare:2", "add:2"])
  assert.equal(second.added, 1)
})
