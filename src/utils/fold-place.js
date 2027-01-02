// A list keeps the reader's story when the phone folds or unfolds: what is noted before, and how it
// is put back while the new rows are measured. See docs/design/list-views.md.

// eslint-disable-next-line import/extensions -- Native ESM tests need the extension.
import { announcePageScroll } from "./page-scroll.js"

// A place: the story (`entryId`), the height of its headline below the bar as first read (`y`) and as
// last seen (`at`), the scroll position (`top`) and the bar's end (`barEnd`) then, its list and the
// window's size, and whether it is being (`isMoving`) or was (`isHeld`) put back after a fold.

// The headlines by their height below the pinned bar, and how far down from it the reader sees.
const readHeadlines = (scroller) => {
  const root = scroller.getBoundingClientRect()
  const bar = scroller
    .closest(".entry-col")
    ?.querySelector(".list-header-overlay, .list-pill-bar, .home-header")
  const nav = scroller.closest(".app")?.querySelector(".compact-nav-items")?.getBoundingClientRect()
  const barEnd = Math.max(root.top, bar?.getBoundingClientRect().bottom ?? root.top)
  const headlines = Array.from(
    scroller.querySelectorAll("a.article-entry[data-entry-id], [data-tab-anchor]"),
    (story) => {
      const shell = story.closest(".article-entry-card-shell") ?? story
      const title = story.dataset.tabAnchor ? story : shell.querySelector(".article-entry-title")
      const rect = title?.getBoundingClientRect()
      return {
        entryId: story.dataset.tabAnchor ?? Number(story.dataset.entryId),
        y: rect?.top - barEnd,
        height: rect?.height,
      }
    },
  )
  const bottom = Math.min(root.bottom, nav?.height ? nav.top : root.bottom)
  return { headlines, barEnd, room: bottom - barEnd }
}

// A headline that is not where it was last seen was scrolled, and is read again. Once held through a
// fold it also stays while the scroll position does (a photo that came late is no scroll), or while
// it moved by no more than its bar explains.
export const isInPlace = (kept, { y, barEnd, top }) =>
  Math.abs(y - kept.at) < 1 ||
  (Boolean(kept.isHeld) &&
    (Math.abs(top - kept.top) < 1 ||
      Math.abs(y - kept.at) < 1 + 2 * Math.abs(barEnd - kept.barEnd)))

/**
 * The place a fold would keep, read from the list as it is now: `kept` as long as the reader has not
 * moved the list. None at the very top, which the scroll itself keeps.
 */
export const notePlace = (scroller, kept, { height, scopeKey, width }) => {
  const isSameList = kept?.scopeKey === scopeKey
  if (isSameList && kept.isMoving) {
    return kept
  }
  if (scroller.scrollTop < 1) {
    return null
  }
  const { headlines, barEnd, room } = readHeadlines(scroller)
  const top = scroller.scrollTop
  const now = headlines.find(({ entryId }) => entryId === kept?.entryId)
  if (isSameList && isInPlace(kept, { y: now?.y, barEnd, top })) {
    return Object.assign(kept, { at: now?.y ?? kept.at, barEnd, top })
  }
  const first = headlines.find(({ y, height }) => height && y >= -0.5 && y + height <= room)
  if (!first) {
    return null
  }
  const { entryId, y } = first
  return { entryId, y, at: y, top, barEnd, scopeKey, height, width }
}

// Scrolls the noted headline back to its height, or as near as keeps it whole on screen. False when
// its row is not there to be measured.
export const putBack = (scroller, place) => {
  const { headlines, barEnd, room } = readHeadlines(scroller)
  const headline = headlines.find(({ entryId }) => entryId === place.entryId)
  if (!headline) {
    return false
  }
  const target = Math.max(0, Math.min(place.y, room - headline.height))
  const from = scroller.scrollTop
  if (Math.abs(headline.y - target) >= 0.5) {
    announcePageScroll(scroller)
    scroller.scrollTop += headline.y - target
  }
  const top = scroller.scrollTop
  Object.assign(place, { at: headline.y - (top - from), barEnd, top })
  return true
}
