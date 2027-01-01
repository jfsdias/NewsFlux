import { expect } from "./fixtures.js"

/* The place of a list, as the reader sees it: the headlines whole below the pinned bar. */

export const SCROLLER =
  ".entry-list.adaptive-scroll-area-native, .entry-list .simplebar-content-wrapper"

// The app puts a place back over the frames after a fold.
export const settle = (page, frames = 36) =>
  page.evaluate(
    (count) =>
      new Promise((resolve) => {
        const next = (left) => requestAnimationFrame(() => (left > 1 ? next(left - 1) : resolve()))
        next(count)
      }),
    frames,
  )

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
