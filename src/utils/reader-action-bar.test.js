import assert from "node:assert/strict"
import test from "node:test"

const barModule = await import(new URL("reader-action-bar.js", import.meta.url))
const {
  copyTextToClipboard,
  resolveReaderBarOrder,
  resolveReaderNavigationItems,
  shouldShowReaderActionBar,
  shouldShowTopNavigation,
} = barModule

test("the bottom bar is shown on the compact window class only", () => {
  assert.equal(shouldShowReaderActionBar("COMPACT"), true)
  assert.equal(shouldShowReaderActionBar("MEDIUM"), false)
  assert.equal(shouldShowReaderActionBar("DESKTOP"), false)
})

test("top arrows stay on wide layouts and move to the bottom bar on compact", () => {
  const base = { enableSwipeGesture: true, isBelowMedium: false }
  assert.equal(shouldShowTopNavigation({ ...base, windowClass: "DESKTOP" }), true)
  assert.equal(shouldShowTopNavigation({ ...base, windowClass: "MEDIUM" }), true)
  assert.equal(
    shouldShowTopNavigation({
      enableSwipeGesture: false,
      isBelowMedium: true,
      windowClass: "COMPACT",
    }),
    false,
  )
  // Short phone-width windows (MEDIUM class) keep the swipe-replaces-arrows rule.
  assert.equal(
    shouldShowTopNavigation({
      enableSwipeGesture: true,
      isBelowMedium: true,
      windowClass: "MEDIUM",
    }),
    false,
  )
  assert.equal(
    shouldShowTopNavigation({
      enableSwipeGesture: false,
      isBelowMedium: true,
      windowClass: "MEDIUM",
    }),
    true,
  )
})

test("navigation items follow availability and browsing direction", () => {
  const params = { canNavigateNext: true, canNavigatePrevious: false, isResolving: false }
  assert.deepEqual(resolveReaderNavigationItems({ ...params, isRightToLeft: false }), [
    { key: "previous", disabled: true },
    { key: "next", disabled: false },
  ])
  assert.deepEqual(resolveReaderNavigationItems({ ...params, isRightToLeft: true }), [
    { key: "next", disabled: false },
    { key: "previous", disabled: true },
  ])
  assert.deepEqual(
    resolveReaderNavigationItems({
      ...params,
      canNavigatePrevious: true,
      isResolving: true,
      isRightToLeft: false,
    }),
    [
      { key: "previous", disabled: true },
      { key: "next", disabled: true },
    ],
  )
})

test("copy uses the async clipboard when available", async () => {
  const written = []
  const ok = await copyTextToClipboard("https://example.com/a", {
    navigator: { clipboard: { writeText: async (value) => written.push(value) } },
  })
  assert.equal(ok, true)
  assert.deepEqual(written, ["https://example.com/a"])
})

const createFakeDocument = (execResult) => {
  const calls = { removed: 0, selected: 0 }
  return {
    calls,
    body: { append: () => {} },
    createElement: () => ({
      setAttribute: () => {},
      style: {},
      select: () => {
        calls.selected += 1
      },
      remove: () => {
        calls.removed += 1
      },
    }),
    execCommand: (command) => command === "copy" && execResult,
  }
}

test("copy falls back to a selection copy when the clipboard API is missing or rejects", async () => {
  const missing = createFakeDocument(true)
  assert.equal(await copyTextToClipboard("x", { document: missing, navigator: {} }), true)
  assert.equal(missing.calls.selected, 1)
  assert.equal(missing.calls.removed, 1)

  const rejecting = createFakeDocument(true)
  const navigator = {
    clipboard: {
      writeText: async () => {
        throw new Error("denied")
      },
    },
  }
  assert.equal(await copyTextToClipboard("x", { document: rejecting, navigator }), true)
})

test("copy reports failure for empty text or when every strategy fails", async () => {
  assert.equal(
    await copyTextToClipboard("", { document: createFakeDocument(true), navigator: {} }),
    false,
  )
  assert.equal(
    await copyTextToClipboard("x", { document: createFakeDocument(false), navigator: {} }),
    false,
  )
  assert.equal(await copyTextToClipboard("x", { document: undefined, navigator: {} }), false)
})

test("the thumb bar reads Back, Previous, Next, Star, More", () => {
  assert.deepEqual(resolveReaderBarOrder({ isRightToLeft: false }), [
    "back",
    "previous",
    "next",
    "star",
    "text",
    "more",
  ])
})

test("right-to-left browsing swaps Previous and Next but keeps Back first and More last", () => {
  const order = resolveReaderBarOrder({ isRightToLeft: true })
  assert.deepEqual(order, ["back", "next", "previous", "star", "text", "more"])
  assert.equal(order.indexOf("text"), order.length - 2)
})

test("Summarize takes the slot before More only when the article can be summarized", () => {
  assert.deepEqual(resolveReaderBarOrder({ canSummarize: true, isRightToLeft: false }), [
    "back",
    "previous",
    "next",
    "star",
    "summarize",
    "text",
    "more",
  ])
  assert.deepEqual(resolveReaderBarOrder({ canSummarize: true, isRightToLeft: true }), [
    "back",
    "next",
    "previous",
    "star",
    "summarize",
    "text",
    "more",
  ])
  assert.equal(
    resolveReaderBarOrder({ canSummarize: false, isRightToLeft: false }).includes("summarize"),
    false,
  )
})
