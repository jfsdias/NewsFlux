import assert from "node:assert/strict"
import test from "node:test"

import createBatchedWrites from "./batched-writes.js" // eslint-disable-line import/extensions -- Node ESM tests require the explicit extension.

const createHarness = (waitMs) => {
  const timers = []
  const writes = []
  const batched = createBatchedWrites((batch) => writes.push([...batch]), waitMs, {
    setTimer: (fn, delay) => timers.push({ fn, delay }),
  })
  const fire = () => {
    for (const { fn } of timers.splice(0)) {
      fn()
    }
  }
  return { batched, fire, timers, writes }
}

test("a burst of writes is handed over once, with one timer", () => {
  const { batched, fire, timers, writes } = createHarness(50)
  for (let id = 1; id <= 200; id++) {
    batched.queue(id, `icon-${id}`)
  }
  assert.equal(timers.length, 1)
  assert.equal(timers[0].delay, 50)
  assert.deepEqual(writes, [])

  fire()
  assert.equal(writes.length, 1)
  assert.equal(writes[0].length, 200)
  assert.deepEqual(writes[0][0], [1, "icon-1"])
})

test("the latest value per key wins and a later burst gets its own window", () => {
  const { batched, fire, timers, writes } = createHarness(50)
  batched.queue(7, "old")
  batched.queue(7, "new")
  fire()
  assert.deepEqual(writes, [[[7, "new"]]])

  batched.queue(8, "next")
  assert.equal(timers.length, 1)
  fire()
  assert.deepEqual(writes, [[[7, "new"]], [[8, "next"]]])
})
