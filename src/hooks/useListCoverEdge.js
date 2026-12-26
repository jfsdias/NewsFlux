import { useLayoutEffect } from "react"

import { LIST_HEADER_INSET_PROPERTY } from "@/hooks/useListHeaderInset"

const COVER_WIDTH_PROPERTY = "--list-cover-width"

/**
 * Tells the list column whether its cover is still open under the header (`data-list-cover="over"`,
 * the photo shows through) or its headline has reached it (`"past"`, the header is the usual glass).
 * It measures against the header's open height, which stays the same while the header folds, so
 * folding never flips it back. On wide windows the header scrolls with the list: there it measures
 * against the pinned pills, and publishes the cover's width for the header to stay on it. It is set
 * straight on the element: scrolling never re-renders React.
 *
 * @param {object} params
 * @param {string | null} params.coverKey - The cover's row, or null for a list without one.
 * @param {HTMLElement | null} params.listElement - The element that wraps the virtualizer.
 * @param {import("react").RefObject<HTMLElement>} params.scrollRootRef - The scroll container.
 * @param {number} params.scrollRootRevision - Changes when the scroll container is replaced.
 */
export default function useListCoverEdge({
  coverKey,
  listElement,
  scrollRootRef,
  scrollRootRevision,
}) {
  useLayoutEffect(() => {
    const scroller = scrollRootRef.current
    const column = /** @type {HTMLElement | null} */ (scroller?.closest(".entry-col") ?? null)
    if (!coverKey || !listElement || !scroller || !column) {
      return
    }
    const update = () => {
      // Looked up each time: the virtualizer unmounts the cover once it is far above.
      const copy = /** @type {HTMLElement | null} */ (
        listElement.querySelector(".feedmag-cover .grid-card-copy")
      )
      const inset = Number.parseFloat(column.style.getPropertyValue(LIST_HEADER_INSET_PROPERTY))
      const pills = inset ? null : scroller.querySelector(".list-pill-bar")
      const headerBottom =
        pills?.getBoundingClientRect().bottom ?? scroller.getBoundingClientRect().top + (inset || 0)
      if (copy) {
        column.style.setProperty(COVER_WIDTH_PROPERTY, `${copy.offsetWidth}px`)
      }
      const isOver = copy !== null && copy.getBoundingClientRect().top >= headerBottom
      column.dataset.listCover = isOver ? "over" : "past"
    }
    update()
    scroller.addEventListener("scroll", update, { passive: true })
    // The rows mount, the header grows or the phone turns without a scroll.
    const observer = new ResizeObserver(update)
    observer.observe(scroller)
    observer.observe(listElement)
    // After a jump to the top the cover mounts later than the scroll event.
    const rows = new MutationObserver(update)
    rows.observe(listElement.firstElementChild ?? listElement, { childList: true })
    return () => {
      scroller.removeEventListener("scroll", update)
      observer.disconnect()
      rows.disconnect()
      delete column.dataset.listCover
      column.style.removeProperty(COVER_WIDTH_PROPERTY)
    }
  }, [coverKey, listElement, scrollRootRef, scrollRootRevision])
}
