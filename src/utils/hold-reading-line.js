import { getReadingLineScrollTop } from "@/utils/text-position"

export const READER_INTERACTIONS = [
  "wheel",
  "touchstart",
  "touchmove",
  "pointerdown",
  "pointermove",
  "keydown",
]
const PASSIVE_CAPTURE = { capture: true, passive: true }

export const isReaderInteraction = (event) =>
  event.isTrusted && (event.type !== "pointermove" || event.buttons > 0)

/**
 * Scroll `scroller` so `target` sits `gap` pixels below the scroller's top edge.
 *
 * @param {HTMLElement} scroller
 * @param {Element | Range} target
 * @param {{ gap?: number, reducedMotion?: boolean }} [options]
 */
export const scrollReaderToTarget = (scroller, target, { gap = 0, reducedMotion = false } = {}) => {
  if (!scroller || !target) {
    return
  }
  const distance = target.getBoundingClientRect().top - scroller.getBoundingClientRect().top
  scroller.scrollTo({
    top: Math.max(0, scroller.scrollTop + distance - gap),
    behavior: reducedMotion ? "auto" : "smooth",
  })
}

/**
 * Minimum distance from the top of `scroller` that clears any visible reader top bar or edge band.
 *
 * @param {Element | null | undefined} articleElement
 * @param {HTMLElement | null | undefined} scroller
 * @returns {number}
 */
export const getReaderBarClearance = (articleElement, scroller) => {
  if (!articleElement || !scroller) {
    return 0
  }
  const topBar = articleElement.querySelector(".action-buttons.nf-glass-bar")
  if (topBar instanceof HTMLElement && topBar.offsetHeight > 0) {
    return topBar.offsetHeight + 12
  }
  const scrollerTop = scroller.getBoundingClientRect().top
  const topEdge = articleElement.querySelector('.reader-edge--top[data-over="true"]')
  if (topEdge) {
    return Math.max(0, topEdge.getBoundingClientRect().bottom - scrollerTop) + 12
  }
  return 0
}

/**
 * Brings a line of the article to its distance from the top edge and keeps it there while the
 * article above it grows (photos take no room until they load), until the reader touches anything.
 *
 * @param {HTMLElement} scroller
 * @param {Element | null} body
 * @param {{text: number, gap: number}} line
 * @returns {(() => void) | null} Stops keeping it; null when the article has no such line.
 */
const holdReadingLine = (scroller, body, line) => {
  const place = () => {
    const top = getReadingLineScrollTop(scroller, body, line)
    if (top === null) {
      return false
    }
    scroller.scrollTop = top
    return true
  }
  if (!body || !place()) {
    return null
  }
  const observer = typeof ResizeObserver === "function" ? new ResizeObserver(place) : null
  const release = () => {
    observer?.disconnect()
    for (const event of READER_INTERACTIONS) {
      globalThis.removeEventListener(event, handleInteraction, PASSIVE_CAPTURE)
    }
  }
  const handleInteraction = (event) => {
    if (isReaderInteraction(event)) {
      release()
    }
  }
  observer?.observe(body)
  for (const event of READER_INTERACTIONS) {
    globalThis.addEventListener(event, handleInteraction, PASSIVE_CAPTURE)
  }
  return release
}

export default holdReadingLine
