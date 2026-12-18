import assert from "node:assert/strict"
import test from "node:test"

const {
  HOLD_FIRE_MS,
  HOLD_MOVE_TOLERANCE_PX,
  HOLD_REVEAL_MS,
  createHoldController,
  holdProgress,
  isReaderHoldEnabled,
} = await import(new URL("hold-to-summarize.js", import.meta.url))

// A fake clock and timer queue: `advance(ms)` moves time forward and runs every timer that falls due.
const createClock = () => {
  let time = 1000
  let nextId = 1
  const timers = new Map()
  const clock = {
    now: () => time,
    setTimer: (callback, delay) => {
      const id = nextId
      nextId += 1
      timers.set(id, { at: time + Math.max(0, delay), callback })
      return id
    },
    clearTimer: (id) => timers.delete(id),
    pending: () => timers.size,
    advance: (ms) => {
      const end = time + ms
      for (;;) {
        const due = [...timers.entries()]
          .filter(([, timer]) => timer.at <= end)
          .toSorted(([, a], [, b]) => a.at - b.at)[0]
        if (!due) {
          break
        }
        const [id, timer] = due
        timers.delete(id)
        time = timer.at
        timer.callback()
      }
      time = end
    },
  }
  return clock
}

const setup = () => {
  const clock = createClock()
  const fired = []
  const phases = []
  const controller = createHoldController({
    now: clock.now,
    setTimer: clock.setTimer,
    clearTimer: clock.clearTimer,
    onChange: (state) => phases.push(state.phase),
    onFire: (state) => fired.push({ x: state.x, y: state.y }),
  })
  const touch = (x = 100, y = 200, pointerId = 1) =>
    controller.down({ pointerId, pointerType: "touch", x, y })
  return { clock, controller, fired, phases, touch }
}

test("the thresholds match the spec: reveal at 550 ms, fire at 1.2 s, 10 px of slack", () => {
  assert.equal(HOLD_REVEAL_MS, 550)
  assert.equal(HOLD_FIRE_MS, 1200)
  assert.equal(HOLD_MOVE_TOLERANCE_PX, 10)
})

test("a still touch stays hidden until 550 ms, shows the ripple, then fires at 1.2 s", () => {
  const { clock, controller, fired, touch } = setup()
  touch(120, 240)
  assert.equal(controller.getState().phase, "pending")

  clock.advance(HOLD_REVEAL_MS - 1)
  assert.equal(controller.getState().phase, "pending")
  clock.advance(1)
  assert.equal(controller.getState().phase, "revealed")
  assert.deepEqual([controller.getState().x, controller.getState().y], [120, 240])
  assert.deepEqual(fired, [])

  clock.advance(HOLD_FIRE_MS - HOLD_REVEAL_MS - 1)
  assert.deepEqual(fired, [])
  clock.advance(1)
  assert.equal(controller.getState().phase, "fired")
  assert.deepEqual(fired, [{ x: 120, y: 240 }])
})

test("it fires once per press, however long the finger stays down", () => {
  const { clock, controller, fired, touch } = setup()
  touch()
  clock.advance(5000)
  controller.move({ pointerId: 1, x: 101, y: 200 })
  clock.advance(5000)
  assert.equal(fired.length, 1)
  assert.equal(clock.pending(), 0)

  controller.up({ pointerId: 1 })
  assert.equal(controller.getState().phase, "idle")
  // A new press can fire again.
  touch()
  clock.advance(HOLD_FIRE_MS)
  assert.equal(fired.length, 2)
})

test("releasing before 1.2 s cancels silently (before or after the ripple shows)", () => {
  for (const heldFor of [100, HOLD_REVEAL_MS + 100]) {
    const { clock, controller, fired, touch } = setup()
    touch()
    clock.advance(heldFor)
    controller.up({ pointerId: 1 })
    assert.equal(controller.getState().phase, "idle")
    clock.advance(5000)
    assert.deepEqual(fired, [], `released after ${heldFor} ms`)
    assert.equal(clock.pending(), 0)
  }
})

test("moving within 10 px keeps the hold; beyond 10 px cancels it for the rest of the press", () => {
  const { clock, controller, fired, touch } = setup()
  touch(100, 200)
  controller.move({ pointerId: 1, x: 106, y: 208 }) // exactly 10 px away
  clock.advance(HOLD_REVEAL_MS)
  assert.equal(controller.getState().phase, "revealed")

  controller.move({ pointerId: 1, x: 100, y: 211 }) // 11 px from the start
  assert.equal(controller.getState().phase, "cancelled")
  controller.move({ pointerId: 1, x: 100, y: 200 }) // coming back does not resume it
  clock.advance(5000)
  assert.deepEqual(fired, [])
  assert.equal(controller.getState().phase, "cancelled")
  controller.up({ pointerId: 1 })
  assert.equal(controller.getState().phase, "idle")
})

test("a text selection starting calls the hold off at once", () => {
  const { clock, controller, fired, touch } = setup()
  touch()
  clock.advance(HOLD_REVEAL_MS - 50)
  controller.cancel("selection")
  assert.equal(controller.getState().phase, "cancelled")
  assert.equal(controller.getState().reason, "selection")
  clock.advance(5000)
  assert.deepEqual(fired, [])
})

test("scrolling (or the browser taking the touch) cancels the hold", () => {
  const { clock, controller, fired, touch } = setup()
  touch()
  clock.advance(HOLD_REVEAL_MS + 10)
  controller.cancel("scroll")
  clock.advance(5000)
  assert.deepEqual(fired, [])

  touch()
  controller.up({ pointerId: 1, cancelled: true })
  clock.advance(5000)
  assert.deepEqual(fired, [])
})

test("a second finger cancels the hold (pinch, two-finger scroll)", () => {
  const { clock, controller, fired, touch } = setup()
  touch(100, 200, 1)
  clock.advance(200)
  touch(300, 200, 2)
  assert.equal(controller.getState().phase, "cancelled")
  assert.equal(controller.getState().reason, "multi-touch")
  clock.advance(5000)
  assert.deepEqual(fired, [])
  // Lifting the second finger does not end the press; lifting the first one does.
  controller.up({ pointerId: 2 })
  assert.equal(controller.getState().phase, "cancelled")
  controller.up({ pointerId: 1 })
  assert.equal(controller.getState().phase, "idle")
})

test("mouse presses are ignored (desktop has the Summarize command); pen counts", () => {
  const { clock, controller, fired } = setup()
  controller.down({ pointerId: 1, pointerType: "mouse", x: 10, y: 10 })
  assert.equal(controller.getState().phase, "idle")
  clock.advance(5000)
  assert.deepEqual(fired, [])

  controller.down({ pointerId: 2, pointerType: "pen", x: 10, y: 10 })
  clock.advance(HOLD_FIRE_MS)
  assert.equal(fired.length, 1)
})

test("moves and releases of other pointers are ignored", () => {
  const { clock, controller, fired, touch } = setup()
  touch(100, 200, 1)
  controller.move({ pointerId: 7, x: 500, y: 500 })
  controller.up({ pointerId: 7 })
  clock.advance(HOLD_FIRE_MS)
  assert.equal(fired.length, 1)
})

test("a late timer still fires; a timer that runs early waits for the rest", () => {
  const clock = createClock()
  const fired = []
  // The first timer runs 100 ms early: the hold must not fire (or show) before its time.
  let calls = 0
  const early = (callback, delay) => {
    calls += 1
    return clock.setTimer(callback, calls === 1 ? delay - 100 : delay)
  }
  const controller = createHoldController({
    now: clock.now,
    setTimer: early,
    clearTimer: clock.clearTimer,
    onFire: () => fired.push(clock.now()),
  })
  const start = clock.now()
  controller.down({ pointerId: 1, pointerType: "touch", x: 0, y: 0 })
  clock.advance(HOLD_REVEAL_MS - 1)
  assert.equal(controller.getState().phase, "pending")
  clock.advance(HOLD_FIRE_MS + 500)
  assert.equal(fired.length, 1)
  assert.ok(fired[0] - start >= HOLD_FIRE_MS, `fired after ${fired[0] - start} ms`)
})

test("onChange reports each phase once; dispose clears the timers", () => {
  const { clock, controller, phases, touch } = setup()
  touch()
  clock.advance(HOLD_FIRE_MS)
  controller.up({ pointerId: 1 })
  assert.deepEqual(phases, ["pending", "revealed", "fired", "idle"])

  touch()
  controller.dispose()
  assert.equal(clock.pending(), 0)
  assert.equal(controller.getState().phase, "idle")
})

test("holdProgress runs 0 → 1 across the whole hold and clamps", () => {
  assert.equal(holdProgress(0), 0)
  assert.equal(holdProgress(HOLD_FIRE_MS / 2), 0.5)
  assert.equal(holdProgress(HOLD_FIRE_MS), 1)
  assert.equal(holdProgress(HOLD_FIRE_MS * 3), 1)
  assert.equal(holdProgress(-5), 0)
})

// Regression (audit: the hold opened a "Summaries aren't set up" dialog with AI off): the reader
// listens for a hold only while the article can be summarized.
test("the reader's hold is off whenever the article cannot be summarized", () => {
  assert.equal(isReaderHoldEnabled({ canSummarize: false }), false)
  assert.equal(isReaderHoldEnabled({ canSummarize: undefined }), false)
  assert.equal(
    isReaderHoldEnabled({ canSummarize: false, bodyPending: false, photoSliderVisible: false }),
    false,
  )
  // Even with AI on: not while the body is still pending, nor while the lightbox has the touches.
  assert.equal(isReaderHoldEnabled({ canSummarize: true, bodyPending: true }), false)
  assert.equal(isReaderHoldEnabled({ canSummarize: true, photoSliderVisible: true }), false)
  assert.equal(
    isReaderHoldEnabled({ canSummarize: true, bodyPending: false, photoSliderVisible: false }),
    true,
  )
})
