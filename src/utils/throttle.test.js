import assert from "node:assert/strict"
import test from "node:test"

import createThrottle from "./throttle.js" // eslint-disable-line import/extensions -- Node ESM tests require the explicit extension.

const createHarness = (waitMs) => {
  let time = 1000
  let nextId = 1
  const timers = new Map()
  const calls = []
  const throttle = createThrottle(() => calls.push(time), waitMs, {
    now: () => time,
    setTimer: (fn, delay) => {
      const id = nextId++
      timers.set(id, { fn, at: time + delay })
      return id
    },
    clearTimer: (id) => timers.delete(id),
  })
  const advance = (ms) => {
    time += ms
    for (const [id, timer] of timers) {
      if (timer.at <= time) {
        timers.delete(id)
        timer.fn()
      }
    }
  }
  return { advance, calls, throttle, timers }
}

test("THROTTLE_RUNS_FIRST_CALL_IMMEDIATELY_AND_COLLAPSES_A_BURST_INTO_ONE_TRAILING_RUN", () => {
  const { advance, calls, throttle } = createHarness(500)

  throttle.call()
  assert.equal(calls.length, 1)
  advance(100)
  throttle.call()
  advance(100)
  throttle.call()
  assert.equal(calls.length, 1)
  advance(300)
  assert.equal(calls.length, 2)
  advance(1000)
  assert.equal(calls.length, 2)
})

test("THROTTLE_RUNS_AGAIN_AFTER_THE_WINDOW_HAS_PASSED", () => {
  const { advance, calls, throttle } = createHarness(500)

  throttle.call()
  advance(600)
  throttle.call()

  assert.equal(calls.length, 2)
})

test("THROTTLE_FLUSH_RUNS_A_PENDING_CALL_ONCE_AND_CANCEL_DROPS_IT", () => {
  const { advance, calls, throttle, timers } = createHarness(500)

  throttle.call()
  advance(10)
  throttle.call()
  throttle.flush()
  assert.equal(calls.length, 2)
  assert.equal(timers.size, 0)
  throttle.flush()
  assert.equal(calls.length, 2)

  advance(10)
  throttle.call()
  throttle.cancel()
  advance(1000)
  assert.equal(calls.length, 2)
})
