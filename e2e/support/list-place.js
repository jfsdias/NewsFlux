import { expect } from "./fixtures.js"

/* The place of a list, as the reader sees it: the headlines whole below the pinned bar. */

export const SCROLLER =
  ".entry-list.adaptive-scroll-area-native, .entry-list .simplebar-content-wrapper"

// A page that stops drawing takes the whole time limit and leaves nothing to go by, as one did once
// on GitHub after a fold, cause unknown. Past this, the failure says where the page's script stood.
const FROZEN_AFTER_MS = 30_000
const debuggers = new WeakMap()

// Switched on beforehand: a page whose script never ends takes no new debugger.
const debuggerOf = async (page) => {
  if (!debuggers.has(page)) {
    const session = await page.context().newCDPSession(page)
    await session.send("Debugger.enable")
    debuggers.set(page, session)
  }
  return debuggers.get(page)
}

const within = async (ms, promise) => {
  let timer
  const late = new Promise((resolve) => {
    timer = setTimeout(resolve, ms, null)
  })
  try {
    return await Promise.race([promise, late])
  } finally {
    clearTimeout(timer)
  }
}

const describeFreeze = async (cdp) => {
  if (await within(5000, cdp.send("Runtime.evaluate", { expression: "0" }))) {
    return "its script answers: the browser draws no frame"
  }
  const paused = new Promise((resolve) => cdp.once("Debugger.paused", resolve))
  await within(5000, cdp.send("Debugger.pause"))
  const event = await within(5000, paused)
  if (!event) {
    return "neither its script nor the debugger answers"
  }
  // Ends the script, so that the page can be closed.
  await within(5000, cdp.send("Runtime.terminateExecution"))
  await within(5000, cdp.send("Debugger.resume"))
  const stack = event.callFrames
    .slice(0, 12)
    .map(({ functionName, location, url }) => {
      const file = url.split("/").at(-1)
      return `${functionName} ${file}:${location.lineNumber + 1}:${location.columnNumber + 1}`
    })
    .join(" < ")
  return `its script does not end: ${stack}`
}

// The app puts a place back over the frames after a fold.
export const settle = async (page, frames = 36) => {
  const cdp = await debuggerOf(page)
  const drawn = page.evaluate(
    (count) =>
      new Promise((resolve) => {
        const next = (left) => requestAnimationFrame(() => (left > 1 ? next(left - 1) : resolve()))
        next(count)
      }),
    frames,
  )
  const done = drawn.then(() => true)
  if (await within(FROZEN_AFTER_MS, done)) {
    return
  }
  // The page is closed with this promise still open.
  done.catch(() => {})
  throw new Error(`The page stopped drawing; ${await describeFreeze(cdp)}`)
}

/** The headlines on screen with their height below the bar; `anchor` is the one of story `id`. */
export const position = (page, id) =>
  page
    .locator(SCROLLER)
    .first()
    .evaluate((scroller, anchorId) => {
      const root = scroller.getBoundingClientRect()
      const header = scroller
        .closest(".entry-col")
        .querySelector(".list-header-overlay, .list-pill-bar")
      const top = Math.max(root.top, header?.getBoundingClientRect().bottom ?? root.top)
      const nav = document.querySelector(".compact-nav-items")?.getBoundingClientRect()
      const bottom = Math.min(root.bottom, nav?.height ? nav.top : root.bottom)
      const headlines = Array.from(
        scroller.querySelectorAll("a.article-entry[data-entry-id]"),
        (story) => {
          const headline = (story.closest(".article-entry-card-shell") ?? story).querySelector(
            ".article-entry-title",
          )
          const bounds = headline?.getBoundingClientRect()
          return (
            bounds?.height && {
              id: Number(story.dataset.entryId),
              y: bounds.top - top,
              height: bounds.height,
            }
          )
        },
      ).filter(Boolean)
      const visible = headlines.filter(({ y, height }) => y >= -0.5 && y + height <= bottom - top)
      return {
        anchor: headlines.find(({ id }) => id === anchorId) ?? null,
        first: visible[0] ?? null,
        max: scroller.scrollHeight - scroller.clientHeight,
        top: scroller.scrollTop,
        visible,
        room: bottom - top,
      }
    }, id)

// After one fold: still whole below the bar, at its height within 8px where the scroll range and the
// new screen allow it. Back again: where it was, within 2px.
export const expectPlace = async (page, before, isBack, label) => {
  const after = await position(page, before.id)
  const { anchor, max, top, room } = after
  expect(
    after.visible.map(({ id }) => id),
    label,
  ).toContain(before.id)
  const low = anchor.y + top - max
  const high = Math.min(room - anchor.height, anchor.y + top)
  const expected = isBack ? before.y : Math.max(low, Math.min(before.y, high))
  expect(Math.abs(anchor.y - expected), label).toBeLessThanOrEqual(isBack ? 2 : 8)
}
