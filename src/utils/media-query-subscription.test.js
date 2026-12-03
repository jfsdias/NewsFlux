import assert from "node:assert/strict"
import test from "node:test"

// Node tests require an explicit extension.
// eslint-disable-next-line import/extensions
import subscribeMediaQuery from "./media-query-subscription.js"

test("cards share one media listener and release it after the final unsubscribe", () => {
  const previous = globalThis.matchMedia
  let created = 0
  let removed = 0
  let handler
  globalThis.matchMedia = () => {
    created += 1
    return {
      addEventListener: (_type, callback) => {
        handler = callback
      },
      removeEventListener: (_type, callback) => {
        if (handler === callback) {
          removed += 1
        }
      },
    }
  }
  try {
    let notifications = 0
    const first = subscribeMediaQuery("(min-width: 1000px)", () => {
      notifications += 1
    })
    const second = subscribeMediaQuery("(min-width: 1000px)", () => {
      notifications += 1
    })
    assert.equal(created, 1)
    handler()
    assert.equal(notifications, 2)
    first()
    assert.equal(removed, 0)
    second()
    assert.equal(removed, 1)
  } finally {
    globalThis.matchMedia = previous
  }
})

test("100 cards share and release a single legacy listener across remounts", () => {
  const previous = globalThis.matchMedia
  let created = 0
  let removed = 0
  let handler
  globalThis.matchMedia = () => {
    created += 1
    return {
      addListener: (callback) => {
        handler = callback
      },
      removeListener: (callback) => {
        assert.equal(callback, handler)
        removed += 1
      },
    }
  }
  try {
    for (let cycle = 0; cycle < 3; cycle += 1) {
      let notifications = 0
      const disposers = Array.from({ length: 100 }, () =>
        subscribeMediaQuery("(orientation: landscape)", () => {
          notifications += 1
        }),
      )
      assert.equal(created, cycle + 1)
      handler()
      assert.equal(notifications, 100)
      for (const dispose of disposers) {
        dispose()
      }
      assert.equal(removed, cycle + 1)
    }
  } finally {
    globalThis.matchMedia = previous
  }
})
