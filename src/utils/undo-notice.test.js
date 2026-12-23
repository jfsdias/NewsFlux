import assert from "node:assert/strict"
import test from "node:test"

import { atom } from "nanostores"

const { createUndoNoticeStore, UNDO_NOTICE_FALLBACK_DELAY_MS } = await import(
  new URL("undo-notice.js", import.meta.url)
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
  const calls = { remove: [], success: [] }
  const notify = {
    remove: (id) => calls.remove.push(id),
    success: (config) => calls.success.push(config),
  }
  const store = createUndoNoticeStore({ ...clock, notify, state })
  return { calls, clock, state, store }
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

test("with no slot, the notice moves to the Arco snackbar after 300 ms for the remaining time", () => {
  const { calls, clock, state, store } = createHarness()
  store.show(notice({ id: "n", duration: 8000 }))

  clock.advance(UNDO_NOTICE_FALLBACK_DELAY_MS - 1)
  assert.equal(calls.success.length, 0)
  clock.advance(1)
  assert.equal(calls.success.length, 1)
  const config = calls.success[0]
  assert.equal(config.id, "n")
  assert.equal(config.title, "2 articles marked as read")
  assert.equal(config.duration, 8000 - UNDO_NOTICE_FALLBACK_DELAY_MS)
  assert.equal(config.className, "nf-snackbar")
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
  assert.equal(calls.success.length, 0)
  unregister()
})

test("after the last slot unmounts, the pending notice falls back with the time that remains", () => {
  const { calls, clock, state, store } = createHarness()
  const unregister = store.registerUndoSlot()
  store.show(notice({ id: "n", duration: 8000 }))
  clock.advance(1000)
  assert.equal(calls.success.length, 0)
  unregister()
  clock.advance(UNDO_NOTICE_FALLBACK_DELAY_MS)
  assert.equal(calls.success.length, 1)
  assert.equal(calls.success[0].duration, 8000 - 1000 - UNDO_NOTICE_FALLBACK_DELAY_MS)
  assert.equal(state.get(), null)
})

test("a slot mounting while the fallback shows takes the offer back: nothing shows twice", () => {
  const { calls, clock, state, store } = createHarness()
  store.show(notice({ id: "n" }))
  clock.advance(UNDO_NOTICE_FALLBACK_DELAY_MS)
  assert.equal(calls.success.length, 1)
  assert.equal(state.get(), null)
  const unregister = store.registerUndoSlot()
  assert.deepEqual(calls.remove, ["n"])
  assert.equal(state.get()?.id, "n")
  clock.advance(UNDO_NOTICE_FALLBACK_DELAY_MS)
  assert.equal(calls.success.length, 1)
  unregister()
})

test("the snackbar's Undo button runs onUndo and dismisses the notice", () => {
  const { calls, clock, state, store } = createHarness()
  let undone = 0
  store.show(notice({ id: "n", onUndo: () => (undone += 1) }))
  clock.advance(UNDO_NOTICE_FALLBACK_DELAY_MS)
  const button = calls.success[0].btn
  button.props.onClick()
  assert.equal(undone, 1)
  assert.equal(state.get(), null)
  assert.deepEqual(calls.remove, ["n"])
})

test("an offer made while an article covers the list goes to the snackbar, not to the hidden slot", () => {
  const { calls, clock, state, store } = createHarness()
  store.registerUndoSlot(() => ({ closest: () => ({}) }))
  store.show(notice({ id: "n" }))
  clock.advance(UNDO_NOTICE_FALLBACK_DELAY_MS)
  assert.equal(calls.success.length, 1)
  assert.equal(state.get(), null)
})

test("an offer already in a slot stays there when an article opens over the list", () => {
  const { calls, clock, state, store } = createHarness()
  let covered = false
  store.registerUndoSlot(() => ({ closest: () => (covered ? {} : null) }))
  store.show(notice({ id: "n" }))
  covered = true
  clock.advance(UNDO_NOTICE_FALLBACK_DELAY_MS * 2)
  assert.equal(calls.success.length, 0)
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
  assert.equal(calls.success.length, 0)
  unregisterSecond()
  clock.advance(UNDO_NOTICE_FALLBACK_DELAY_MS)
  assert.equal(calls.success.length, 1)
})
