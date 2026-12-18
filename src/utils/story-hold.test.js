/* eslint import/extensions: off -- Native Node ESM tests require explicit file extensions. */
import assert from "node:assert/strict"
import { existsSync } from "node:fs"
import { registerHooks } from "node:module"
import path from "node:path"
import test from "node:test"
import { fileURLToPath, pathToFileURL } from "node:url"

const sourceRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")

// Same resolver as auth-apikey.test.js: "@/" maps to src/, and the validator subpath needs its
// extension under plain Node ESM (src/utils/auth.js imports "validator/lib/isURL").
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "validator/lib/isURL") {
      return nextResolve("validator/lib/isURL.js", context)
    }
    if (specifier.startsWith("@/")) {
      const target = path.resolve(sourceRoot, specifier.slice(2))
      if (!path.extname(target) && existsSync(`${target}.js`)) {
        return nextResolve(pathToFileURL(`${target}.js`).href, context)
      }
      return nextResolve(pathToFileURL(target).href, context)
    }
    return nextResolve(specifier, context)
  },
})

const { canSummarizeStories, createStoryHold, isStoryHoldEnabled } = await import(
  new URL("story-hold.js", import.meta.url)
)

const withAiBuildEnv = (value, fn) => {
  const original = globalThis.process?.env?.VITE_ARTICLE_INTELLIGENCE_ENABLED
  if (value === undefined) {
    delete globalThis.process.env.VITE_ARTICLE_INTELLIGENCE_ENABLED
  } else {
    globalThis.process.env.VITE_ARTICLE_INTELLIGENCE_ENABLED = value
  }
  try {
    return fn()
  } finally {
    if (original === undefined) {
      delete globalThis.process.env.VITE_ARTICLE_INTELLIGENCE_ENABLED
    } else {
      globalThis.process.env.VITE_ARTICLE_INTELLIGENCE_ENABLED = original
    }
  }
}

// A startLongPress stand-in that records the press and lets the test fire it by hand.
const fakeLongPress = () => {
  const presses = []
  const start = (params) => {
    const press = { params, cancelled: false }
    presses.push(press)
    return {
      cancel: () => {
        press.cancelled = true
      },
      move: () => {},
    }
  }
  start.presses = presses
  start.fire = (index = 0) => {
    presses[index].params.onLongPress({ x: presses[index].params.x, y: presses[index].params.y })
  }
  return start
}

const pointerDown = (overrides = {}) => ({
  button: 0,
  clientX: 100,
  clientY: 200,
  target: { closest: () => null },
  preventDefault: () => {},
  stopPropagation: () => {},
  ...overrides,
})

test("a Catch up card's hold exists only while its story can be summarized", () => {
  // The same rule as the reader's hold (isReaderHoldEnabled): AI on in the build and a
  // provisioned API key.
  assert.equal(isStoryHoldEnabled({ canSummarize: true }), true)
  assert.equal(isStoryHoldEnabled({ canSummarize: false }), false)
  assert.equal(isStoryHoldEnabled({}), false)
  // canSummarizeStories: the build flag and the session's API key decide.
  withAiBuildEnv("1", () => {
    assert.equal(canSummarizeStories({ token: "t", apiKeyId: 9 }), true)
    assert.equal(canSummarizeStories({ token: "t", apiKeyId: null }), false)
    assert.equal(canSummarizeStories({ token: "", apiKeyId: 9 }), false)
    assert.equal(canSummarizeStories({}), false)
  })
  withAiBuildEnv(undefined, () => {
    assert.equal(canSummarizeStories({ token: "t", apiKeyId: 9 }), false)
  })
})

test("without AI a held finger on a card does nothing: no press is even started", () => {
  const start = fakeLongPress()
  let summarized = 0
  const hold = createStoryHold({
    isEnabled: () =>
      withAiBuildEnv(undefined, () =>
        isStoryHoldEnabled({ canSummarize: canSummarizeStories({ token: "t", apiKeyId: 9 }) }),
      ),
    onSummarize: () => {
      summarized += 1
    },
    startLongPressImpl: start,
  })
  hold.onPointerDown(pointerDown())
  assert.equal(start.presses.length, 0)
  hold.onPointerMove({ clientX: 130, clientY: 200 })
  hold.onPointerUp({})
  assert.equal(summarized, 0)
})

test("with AI the hold starts on pointer down, fires once, and the click that ends it is swallowed", () => {
  const start = fakeLongPress()
  const summaries = []
  const hold = createStoryHold({
    isEnabled: () => true,
    onSummarize: () => summaries.push("summarize"),
    startLongPressImpl: start,
  })
  hold.onPointerDown(pointerDown())
  assert.equal(start.presses.length, 1)
  assert.equal(start.presses[0].params.delayMs, 500)
  assert.equal(start.presses[0].params.tolerance, 10)
  assert.equal(start.presses[0].params.x, 100)
  assert.equal(start.presses[0].params.y, 200)

  start.fire(0)
  assert.deepEqual(summaries, ["summarize"])

  // The click that ends a fired hold is swallowed so it does not also open the story; a later,
  // ordinary click goes through.
  let calls = []
  const click = {
    preventDefault: () => calls.push("prevent"),
    stopPropagation: () => calls.push("stop"),
  }
  hold.onClickCapture(click)
  assert.deepEqual(calls, ["prevent", "stop"])
  calls = []
  hold.onClickCapture(click)
  assert.deepEqual(calls, [])

  // Releasing the pointer cancels the pending press; a second hold starts a new one.
  hold.onPointerUp({})
  hold.onPointerDown(pointerDown({ clientX: 300, clientY: 400 }))
  assert.equal(start.presses.length, 2)
})

test("a hold that begins with a text selection under way yields to it", () => {
  const start = fakeLongPress()
  const summaries = []
  const hold = createStoryHold({
    isEnabled: () => true,
    onSummarize: () => summaries.push("summarize"),
    startLongPressImpl: start,
  })
  hold.onPointerDown(pointerDown())
  const original = globalThis.getSelection
  globalThis.getSelection = () => ({ toString: () => "morning" })
  try {
    start.fire(0)
  } finally {
    if (original === undefined) {
      delete globalThis.getSelection
    } else {
      globalThis.getSelection = original
    }
  }
  assert.deepEqual(summaries, [])
})

test("presses on buttons never start a hold", () => {
  const start = fakeLongPress()
  const hold = createStoryHold({
    isEnabled: () => true,
    onSummarize: () => {},
    startLongPressImpl: start,
  })
  hold.onPointerDown(pointerDown({ target: { closest: () => ({ tagName: "BUTTON" }) } }))
  hold.onPointerDown(pointerDown({ button: 2 }))
  assert.equal(start.presses.length, 0)
})
