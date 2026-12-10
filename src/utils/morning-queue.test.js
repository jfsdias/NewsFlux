import assert from "node:assert/strict"
import test from "node:test"

const {
  createQueueState,
  queueReducer,
  selectCurrentId,
  selectLastDecision,
  selectProgress,
  selectQueueStatus,
  selectTally,
} = await import(new URL("morning-queue.js", import.meta.url))

const load = (state, ids, scopeKey = "all") => queueReducer(state, { type: "load", scopeKey, ids })
const decide = (state, id, decision) => queueReducer(state, { type: "decide", id, decision })
const undo = (state) => queueReducer(state, { type: "undo" })

test("QUEUE-1: a loaded queue starts on its first story, 1 of n", () => {
  const state = load(createQueueState(), [11, 12, 13])
  assert.equal(selectCurrentId(state), 11)
  assert.deepEqual(selectProgress(state), { position: 1, total: 3, decided: 0 })
  assert.equal(selectQueueStatus(state), "deciding")
})

test("QUEUE-2: decide advances one story; skip, later and open are all decisions", () => {
  let state = load(createQueueState(), [11, 12, 13, 14])
  state = decide(state, 11, "skip")
  assert.equal(selectCurrentId(state), 12)
  state = decide(state, 12, "later")
  state = decide(state, 13, "open")
  assert.equal(selectCurrentId(state), 14)
  assert.deepEqual(selectProgress(state), { position: 4, total: 4, decided: 3 })
  assert.deepEqual(selectTally(state), { decided: 3, skipped: 1, later: 1, opened: 1 })
  assert.deepEqual(selectLastDecision(state), { id: 13, decision: "open" })
})

test("QUEUE-3: only the story on screen can be decided, and only with a known decision", () => {
  const state = load(createQueueState(), [11, 12])
  assert.equal(decide(state, 12, "skip"), state)
  assert.equal(decide(state, 11, "delete"), state)
  assert.equal(decide(state, 99, "skip"), state)
})

test("QUEUE-4: undo restores the last decided story to the screen, in order", () => {
  let state = load(createQueueState(), [11, 12, 13])
  state = decide(state, 11, "skip")
  state = decide(state, 12, "later")
  state = undo(state)
  assert.equal(selectCurrentId(state), 12)
  assert.deepEqual(selectLastDecision(state), { id: 11, decision: "skip" })
  assert.deepEqual(selectTally(state), { decided: 1, skipped: 1, later: 0, opened: 0 })
  state = undo(state)
  assert.equal(selectCurrentId(state), 11)
  assert.equal(selectLastDecision(state), null)
  // Nothing left to undo: the same state comes back.
  assert.equal(undo(state), state)
})

test("QUEUE-5: deciding the last story is caught up; an empty queue is empty", () => {
  let state = load(createQueueState(), [21])
  state = decide(state, 21, "later")
  assert.equal(selectCurrentId(state), null)
  assert.equal(selectQueueStatus(state), "caught-up")
  assert.deepEqual(selectProgress(state), { position: 1, total: 1, decided: 1 })
  assert.equal(selectQueueStatus(load(createQueueState(), [])), "empty")
  assert.equal(selectQueueStatus(createQueueState()), "loading")
  // Undo from caught up brings the last card back.
  assert.equal(selectCurrentId(undo(state)), 21)
})

test("QUEUE-6: reloading the same scope keeps decisions and appends only new stories", () => {
  let state = load(createQueueState(), [11, 12, 13])
  state = decide(state, 11, "skip")
  // A refresh: 11 is read now (gone from the unread set), 14 arrived.
  state = load(state, [12, 13, 14])
  assert.deepEqual(state.ids, [11, 12, 13, 14])
  assert.equal(selectCurrentId(state), 12)
  assert.deepEqual(selectProgress(state), { position: 2, total: 4, decided: 1 })
})

test("QUEUE-7: a new folder scope starts a fresh queue; duplicate ids collapse", () => {
  let state = load(createQueueState(), [11, 12, 13])
  state = decide(state, 11, "skip")
  state = load(state, [31, 31, 32], "category:4")
  assert.equal(state.scopeKey, "category:4")
  assert.deepEqual(state.ids, [31, 32])
  assert.deepEqual(selectProgress(state), { position: 1, total: 2, decided: 0 })
  assert.equal(selectLastDecision(state), null)
})
