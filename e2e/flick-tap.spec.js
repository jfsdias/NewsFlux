import { cards } from "./support/app.js"
import { expect, test } from "./support/fixtures.js"

/*
 * FLICK-TAP — the tap right after a flick is a tap.
 *
 * Chromium takes the tap that follows a flick as the one that stops a fling, even where the page
 * handles the drag itself and nothing scrolls: the touch arrives and no click follows. Wherever the
 * app handles a sideways drag (list rows, the reader, Catch up), it cancels the moves of that touch
 * from the first one, which is what keeps the browser from starting the fling; a touch that starts
 * by scrolling is left alone. The photo viewer has the same in READER-PHOTO-7, with a real flick.
 *
 * What is checked here is that cancelling, with the touch's own events: whether the browser then
 * loses the tap depends on the platform (Chrome on Android and Chromium on Linux do, macOS does not).
 */

const PHONE = { width: 420, height: 912 }

// One finger goes down on the element and makes its first move; the answer is whether the app
// cancelled that move. `from` is where the finger starts, as a fraction of the element's box.
const firstMoveCancelled = (locator, { dx, dy, from = { x: 0.5, y: 0.5 } }) =>
  locator.evaluate(
    (node, { dx: moveX, dy: moveY, from: start }) => {
      const { left, top, width, height } = node.getBoundingClientRect()
      const x = left + width * start.x
      const y = top + height * start.y
      const touch = (clientX, clientY) =>
        new Touch({ identifier: 1, target: node, clientX, clientY })
      const send = (type, touches, changed = touches) => {
        const event = new TouchEvent(type, {
          bubbles: true,
          cancelable: true,
          touches,
          targetTouches: touches,
          changedTouches: changed,
        })
        node.dispatchEvent(event)
        return event.defaultPrevented
      }
      send("touchstart", [touch(x, y)])
      const cancelled = send("touchmove", [touch(x + moveX, y + moveY)])
      send("touchend", [], [touch(x + moveX, y + moveY)])
      return cancelled
    },
    { dx, dy, from },
  )

const SIDEWAYS = { dx: -14, dy: 3 }
// The finger goes up, as it does to read on: going down at the top of a list is pull to refresh,
// which cancels its own moves.
const UP = { dx: 3, dy: -14 }

test("FLICK-TAP-1-420: a list row cancels a sideways touch, never a scroll or an edge", async ({
  openApp,
}) => {
  const { page } = await openApp({
    path: "/all",
    ...PHONE,
    touch: true,
    settings: { showStatus: "all" },
  })
  const row = page.locator(".article-entry-card-shell.entry-swipe-enabled").first()
  await expect(row).toBeVisible()
  expect(await firstMoveCancelled(row, SIDEWAYS)).toBe(true)
  expect(await firstMoveCancelled(row, { dx: 14, dy: -3 })).toBe(true)
  // The list scrolls as before.
  expect(await firstMoveCancelled(row, UP)).toBe(false)
  // The screen edges stay with the system's back gesture, as they do for the swipe itself.
  const { x, width } = await row.boundingBox()
  expect(
    await firstMoveCancelled(row, { dx: 14, dy: 3, from: { x: (10 - x) / width, y: 0.5 } }),
  ).toBe(false)
})

test("FLICK-TAP-4-420: a row cancels every move of a real swipe, though it renders at each one", async ({
  openApp,
}) => {
  const { page } = await openApp({
    path: "/all",
    ...PHONE,
    touch: true,
    settings: { showStatus: "all" },
  })
  const row = page.locator(".article-entry-card-shell.entry-swipe-enabled").first()
  await expect(row).toBeVisible()
  await page.evaluate(() => {
    globalThis.nfMoves = []
    globalThis.addEventListener(
      "touchmove",
      (event) => globalThis.nfMoves.push(event.defaultPrevented),
      { passive: true },
    )
  })
  const { x, y, width, height } = await row.boundingBox()
  const client = await page.context().newCDPSession(page)
  const at = (offset) => [{ id: 1, x: x + width - 40 - offset, y: y + height / 2 }]
  await client.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: at(0) })
  for (const offset of [16, 28, 40, 52, 60]) {
    await client.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: at(offset) })
    await page.waitForTimeout(40)
  }
  // The row follows the finger: it did render under it.
  await expect(row).toHaveAttribute("data-swipe-action", /.*/)
  await client.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] })
  const moves = await page.evaluate(() => globalThis.nfMoves)
  expect(moves.length).toBeGreaterThanOrEqual(4)
  expect(moves).not.toContain(false)
})

const WIDE = `<pre>${"a line of invented code that is much wider than a phone ".repeat(6)}</pre>`
const TEXT = "<p>One more line of an invented story, long enough to have to scroll.</p>".repeat(12)

const withBlock = (body) =>
  body.entries
    ? { ...body, entries: body.entries.map((entry) => ({ ...entry, content: TEXT + WIDE })) }
    : { ...body, content: TEXT + WIDE }

test("FLICK-TAP-2-420: the reader cancels a sideways touch, never a scroll or a block that scrolls sideways", async ({
  openApp,
}) => {
  const { context, page } = await openApp({
    path: null,
    ...PHONE,
    touch: true,
    settings: { markReadBy: "manually", showStatus: "all" },
  })
  await context.route(
    ({ pathname }) => /\/v1\/(?:feeds\/\d+\/)?entries(?:\/\d+)?$/.test(pathname),
    async (route) => {
      if (route.request().method() !== "GET") {
        await route.fallback()
        return
      }
      const response = await route.fetch()
      await route.fulfill({ response, json: withBlock(await response.json()) })
    },
  )
  await page.goto("/all")
  await cards(page).first().click()
  await expect(page).toHaveURL(/\/all\/entry\/\d+$/)

  const paragraph = page.locator(".article-body p").first()
  await expect(paragraph).toBeVisible()
  expect(await firstMoveCancelled(paragraph, SIDEWAYS)).toBe(true)
  expect(await firstMoveCancelled(paragraph, UP)).toBe(false)

  // A block wider than the page scrolls sideways by itself: its touches are its own. The reader
  // builds code blocks after the text, so the block takes a moment to get its width.
  const block = page.locator(".article-body pre").first()
  await block.scrollIntoViewIfNeeded()
  await expect.poll(() => block.evaluate((node) => node.scrollWidth > node.clientWidth)).toBe(true)
  expect(await firstMoveCancelled(block, SIDEWAYS)).toBe(false)
})

test("FLICK-TAP-3-420: a Catch up page cancels a sideways touch, never a vertical one", async ({
  openApp,
}) => {
  const { page } = await openApp({
    path: "/catch-up",
    ...PHONE,
    touch: true,
    settings: { markReadBy: "manually" },
  })
  await expect(page.getByTestId("magazine-lead").first()).toBeVisible()
  const stage = page.locator(".mag-stage").first()
  expect(await firstMoveCancelled(stage, SIDEWAYS)).toBe(true)
  expect(await firstMoveCancelled(stage, UP)).toBe(false)
})
