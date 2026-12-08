import assert from "node:assert/strict"
import test from "node:test"

const { LONG_PRESS_DELAY_MS, LONG_PRESS_MOVE_TOLERANCE_PX, startLongPress } = await import(
  new URL("long-press.js", import.meta.url)
)

const createFakeTimers = () => {
  const timers = new Map()
  let nextId = 1
  return {
    clearTimer: (id) => timers.delete(id),
    fire: () => {
      for (const [id, callback] of timers) {
        timers.delete(id)
        callback()
      }
    },
    pending: () => timers.size,
    setTimer: (callback) => {
      const id = nextId
      nextId += 1
      timers.set(id, callback)
      return id
    },
  }
}

test("a press held in place fires once with the latest point", () => {
  const timers = createFakeTimers()
  const fired = []
  const press = startLongPress({
    ...timers,
    onLongPress: (point) => fired.push(point),
    x: 10,
    y: 20,
  })
  assert.equal(press.isPending(), true)
  press.move(12, 23)
  timers.fire()
  assert.deepEqual(fired, [{ x: 12, y: 23 }])
  assert.equal(press.hasFired(), true)
  assert.equal(press.isPending(), false)
})

test("moving past the tolerance cancels the press so scrolling can take over", () => {
  const timers = createFakeTimers()
  const fired = []
  const press = startLongPress({ ...timers, onLongPress: () => fired.push(true), x: 0, y: 0 })
  press.move(0, LONG_PRESS_MOVE_TOLERANCE_PX + 1)
  assert.equal(press.isPending(), false)
  assert.equal(timers.pending(), 0)
  timers.fire()
  assert.deepEqual(fired, [])
  assert.equal(press.hasFired(), false)
})

test("a small wobble inside the tolerance keeps the press alive", () => {
  const timers = createFakeTimers()
  const press = startLongPress({ ...timers, onLongPress: () => {}, x: 0, y: 0 })
  press.move(LONG_PRESS_MOVE_TOLERANCE_PX, 0)
  assert.equal(press.isPending(), true)
})

test("cancel stops a pending press and the default delay is 450 ms", () => {
  const timers = createFakeTimers()
  const press = startLongPress({ ...timers, onLongPress: () => {}, x: 0, y: 0 })
  press.cancel()
  assert.equal(timers.pending(), 0)
  assert.equal(LONG_PRESS_DELAY_MS, 450)
})
