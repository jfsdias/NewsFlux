import assert from "node:assert/strict"
import test from "node:test"

import { atom } from "nanostores"

const { createUndoNoticeStore, UNDO_NOTICE_FALLBACK_DELAY_MS } = await import(
  new URL("undo-notice-store.js", import.meta.url)
)

const createFakeClock = () => {
  let currentTime = 1000
  let nextTimerId = 0
  const timers = new Map()

  return {
    advance(milliseconds) {
      currentTime += milliseconds
      for (const [timerId, timer] of timers) {
        if (timer.expiresAt <= currentTime) {
          timers.delete(timerId)
          timer.callback()
        }
      }
    },
    clearTimer(timerId) {
      timers.delete(timerId)
    },
    now: () => currentTime,
    setTimer(callback, milliseconds) {
      const timerId = ++nextTimerId
      timers.set(timerId, { callback, expiresAt: currentTime + milliseconds })
      return timerId
    },
  }
}

const createHarness = () => {
  const clock = createFakeClock()
  const state = atom(null)
  const line = atom(null)
  const calls = { remove: [], show: [] }
  const snackbar = {
    remove: (id) => calls.remove.push(id),
    show: (config) => calls.show.push(config),
  }
  const store = createUndoNoticeStore({ ...clock, line, snackbar, state })
  return { calls, clock, line, state, store }
}

const notice = (overrides = {}) => ({
  id: "notice-1",
  message: "2 articles marked as read",
  duration: 8000,
  undoLabel: "Undo",
  ...overrides,
})

test("show publishes the notice and its own timer expires it", () => {
  const { clock, state, store } = createHarness()
  let closed = 0
  store.registerUndoSlot()
  store.show(notice({ onClose: () => (closed += 1) }))

  assert.equal(state.get().id, "notice-1")
  assert.equal(state.get().message, "2 articles marked as read")
  assert.equal(state.get().reveal, true)
  clock.advance(7999)
  assert.equal(state.get()?.id, "notice-1")
  clock.advance(1)
  assert.equal(state.get(), null)
  assert.equal(closed, 1)
})

test("show replaces the current notice: its onClose runs and it never expires on its own", () => {
  const { calls, clock, state, store } = createHarness()
  let firstClosed = 0
  let secondClosed = 0
  store.registerUndoSlot()
  store.show(notice({ id: "first", onClose: () => (firstClosed += 1) }))
  store.show(notice({ id: "second", onClose: () => (secondClosed += 1) }))

  assert.equal(state.get().id, "second")
  assert.deepEqual(calls.remove, ["first"])
  clock.advance(7999)
  assert.equal(state.get()?.id, "second")
  assert.equal(firstClosed, 1)
  assert.equal(secondClosed, 0)
  clock.advance(1)
  assert.equal(state.get(), null)
  assert.equal(secondClosed, 1)
})

test("dismiss by id removes that notice from the atom and the snackbar, another id is left alone", () => {
  const { calls, state, store } = createHarness()
  store.show(notice({ id: "first" }))
  store.show(notice({ id: "second" }))

  assert.equal(store.dismiss("first"), false)
  assert.deepEqual(calls.remove, ["first", "first"])
  assert.equal(state.get().id, "second")

  assert.equal(store.dismiss("second"), true)
  assert.equal(state.get(), null)
  // Safe when already gone.
  assert.equal(store.dismiss("second"), false)
  assert.equal(store.dismiss("never-shown"), false)
})

test("with no slot, the notice moves to the snackbar after 300 ms for the remaining time", () => {
  const { calls, clock, state, store } = createHarness()
  store.show(notice({ id: "n", duration: 8000 }))

  clock.advance(UNDO_NOTICE_FALLBACK_DELAY_MS - 1)
  assert.equal(calls.show.length, 0)
  clock.advance(1)
  assert.equal(calls.show.length, 1)
  const config = calls.show[0]
  assert.equal(config.id, "n")
  assert.equal(config.message, "2 articles marked as read")
  assert.equal(config.duration, 8000 - UNDO_NOTICE_FALLBACK_DELAY_MS)
  assert.equal(config.undoLabel, "Undo")
  // The offer shows once: no slot gets it while the snackbar has it.
  assert.equal(state.get(), null)
  clock.advance(8000 - UNDO_NOTICE_FALLBACK_DELAY_MS)
  assert.deepEqual(calls.remove, ["n"])
  assert.equal(store.dismiss("n"), false)
})

test("a slot mounted within 300 ms keeps the notice out of the snackbar", () => {
  const { calls, clock, store } = createHarness()
  store.show(notice())
  clock.advance(UNDO_NOTICE_FALLBACK_DELAY_MS - 100)
  const unregister = store.registerUndoSlot()
  clock.advance(200)
  assert.equal(calls.show.length, 0)
  unregister()
})

test("after the last slot unmounts, the pending notice falls back with the time that remains", () => {
  const { calls, clock, state, store } = createHarness()
  const unregister = store.registerUndoSlot()
  store.show(notice({ id: "n", duration: 8000 }))
  clock.advance(1000)
  assert.equal(calls.show.length, 0)
  unregister()
  clock.advance(UNDO_NOTICE_FALLBACK_DELAY_MS)
  assert.equal(calls.show.length, 1)
  assert.equal(calls.show[0].duration, 8000 - 1000 - UNDO_NOTICE_FALLBACK_DELAY_MS)
  assert.equal(state.get(), null)
})

test("a slot mounting while the fallback shows takes the offer back: nothing shows twice", () => {
  const { calls, clock, state, store } = createHarness()
  store.show(notice({ id: "n" }))
  clock.advance(UNDO_NOTICE_FALLBACK_DELAY_MS)
  assert.equal(calls.show.length, 1)
  assert.equal(state.get(), null)
  const unregister = store.registerUndoSlot()
  assert.deepEqual(calls.remove, ["n"])
  assert.equal(state.get()?.id, "n")
  clock.advance(UNDO_NOTICE_FALLBACK_DELAY_MS)
  assert.equal(calls.show.length, 1)
  unregister()
})

test("the snackbar's Undo button runs onUndo and dismisses the notice", () => {
  const { calls, clock, state, store } = createHarness()
  let undone = 0
  store.show(notice({ id: "n", onUndo: () => (undone += 1) }))
  clock.advance(UNDO_NOTICE_FALLBACK_DELAY_MS)
  calls.show[0].onUndo()
  assert.equal(undone, 1)
  assert.equal(state.get(), null)
  assert.deepEqual(calls.remove, ["n"])
})

test("an offer made while an article covers the list goes to the snackbar, not to the hidden slot", () => {
  const { calls, clock, state, store } = createHarness()
  store.registerUndoSlot(() => ({ closest: () => ({}) }))
  store.show(notice({ id: "n" }))
  clock.advance(UNDO_NOTICE_FALLBACK_DELAY_MS)
  assert.equal(calls.show.length, 1)
  assert.equal(state.get(), null)
})

test("an offer already in a slot stays there when an article opens over the list", () => {
  const { calls, clock, state, store } = createHarness()
  let covered = false
  store.registerUndoSlot(() => ({ closest: () => (covered ? {} : null) }))
  store.show(notice({ id: "n" }))
  covered = true
  clock.advance(UNDO_NOTICE_FALLBACK_DELAY_MS * 2)
  assert.equal(calls.show.length, 0)
  assert.equal(state.get()?.id, "n")
})

test("the last of two slots decides: one unmounting leaves the offer in the other", () => {
  const { calls, clock, store } = createHarness()
  const unregisterFirst = store.registerUndoSlot()
  const unregisterSecond = store.registerUndoSlot()
  store.show(notice())
  unregisterFirst()
  unregisterFirst()
  clock.advance(UNDO_NOTICE_FALLBACK_DELAY_MS)
  assert.equal(calls.show.length, 0)
  unregisterSecond()
  clock.advance(UNDO_NOTICE_FALLBACK_DELAY_MS)
  assert.equal(calls.show.length, 1)
})

test("a bulk offer rests after eight seconds and follows the session across slots", () => {
  const { calls, clock, state, store } = createHarness()
  store.show(notice({ lasting: true }))
  clock.advance(300)
  assert.equal(calls.show.length, 1)
  clock.advance(7700)
  assert.equal(state.get()?.atRest, true)
  assert.equal(state.get().reveal, false)
  store.registerUndoSlot()()
  clock.advance(86_400_000)
  assert.equal(calls.show.length, 1)
  assert.equal(state.get().id, "notice-1")
  store.reset()
  assert.equal(state.get(), null)
})

test("passing offers cover a bulk offer until used or expired, and a newer bulk offer replaces it", () => {
  const { clock, state, store } = createHarness()
  store.registerUndoSlot()
  let closed = 0
  store.show(notice({ lasting: true, onClose: () => closed++ }))
  store.show(notice({ id: "swipe" }))
  assert.equal(state.get().id, "swipe")
  state.get().onUndo()
  assert.equal(state.get()?.id, "notice-1")
  assert.equal(state.get().atRest, true)
  store.show(notice({ id: "highlight" }))
  clock.advance(8000)
  assert.equal(state.get()?.id, "notice-1")
  assert.equal(closed, 0)
  store.show(notice({ lasting: true, id: "next" }))
  assert.equal(closed, 1)
  clock.advance(8000)
  assert.equal(state.get()?.id, "next")
  store.dismiss("next")
  assert.equal(state.get(), null)
})

test("busy leaves the offer intact, failed restores at rest and only a late success confirms", async () => {
  const { state, store } = createHarness()
  store.registerUndoSlot()
  const confirmed = []
  let status = "busy"
  store.show(
    notice({
      lasting: true,
      onUndo: async (start) => {
        if (status !== "busy") {
          start()
        }
        return { status }
      },
      onRestored: (message) => confirmed.push(message),
    }),
  )
  await state.get().onUndo()
  assert.equal(state.get()?.atRest, false)
  status = "failed"
  const pending = state.get().onUndo()
  assert.equal(state.get(), null)
  await pending
  assert.equal(state.get()?.atRest, true)
  assert.deepEqual(confirmed, [])
  status = "success"
  await state.get().onUndo()
  assert.equal(state.get(), null)
  assert.deepEqual(confirmed, [notice().message])
})

test("the counter line says a fresh bulk offer, and goes back to the count when it rests", () => {
  const { clock, line, store } = createHarness()
  store.registerUndoSlot()
  store.show(notice({ lasting: true, line: "2 read in Pantry" }))
  assert.deepEqual(line.get(), { text: "2 read in Pantry", isRestored: false })
  // A passing offer covers it, and has no words of its own for the line.
  store.show(notice({ id: "swipe" }))
  assert.equal(line.get(), null)
  store.dismiss("swipe")
  assert.equal(line.get(), null)

  store.show(notice({ lasting: true, id: "next", line: "3 read in Cities" }))
  clock.advance(7999)
  assert.equal(line.get()?.text, "3 read in Cities")
  clock.advance(1)
  assert.equal(line.get(), null)
})

test("the line says nothing while the offer is in the snackbar", () => {
  const { clock, line, store } = createHarness()
  store.show(notice({ lasting: true, line: "2 read in Pantry" }))
  clock.advance(UNDO_NOTICE_FALLBACK_DELAY_MS)
  assert.equal(line.get(), null)
})

test("what an Undo brought back is said on a line that is on the screen, for its time", () => {
  const { clock, line, store } = createHarness()
  let isShown = true
  store.registerUndoSlot()
  assert.equal(store.say("2 unread again", 8000), false)
  const unregister = store.registerListLine(() => isShown)
  assert.equal(store.say("2 unread again", 8000), true)
  assert.deepEqual(line.get(), { text: "2 unread again", isRestored: true })
  clock.advance(7999)
  assert.equal(line.get()?.text, "2 unread again")
  clock.advance(1)
  assert.equal(line.get(), null)

  // Covered, folded or scrolled away: the caller says it another way.
  isShown = false
  assert.equal(store.say("again", 8000), false)
  assert.equal(line.get(), null)
  unregister()
})

test("without a slot to announce it, the line does not take an Undo's words", () => {
  const { line, store } = createHarness()
  store.registerListLine(() => true)
  assert.equal(store.say("2 unread again", 8000), false)
  assert.equal(line.get(), null)
})

test("a newer offer and a new session take the line from an Undo's words", () => {
  const { line, store } = createHarness()
  store.registerUndoSlot()
  store.registerListLine(() => true)
  store.say("2 unread again", 8000)
  store.show(notice({ lasting: true, line: "3 read in Cities" }))
  assert.equal(line.get().text, "3 read in Cities")
  store.say("3 unread again", 8000)
  store.reset()
  assert.equal(line.get(), null)
})

test("a successful Undo is told of while the offer is fresh too", async () => {
  const { state, store } = createHarness()
  store.registerUndoSlot()
  let told = 0
  store.show(
    notice({
      lasting: true,
      onUndo: async (start) => {
        start()
        return { status: "success" }
      },
      onRestored: () => (told += 1),
    }),
  )
  assert.equal(state.get().atRest, false)
  await state.get().onUndo()
  assert.equal(told, 1)
})
