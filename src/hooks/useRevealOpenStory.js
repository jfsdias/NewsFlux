import { useEffect, useRef } from "react"

import { LIST_HEADER_INSET_PROPERTY } from "@/hooks/useListHeaderInset"
import { announcePageScroll } from "@/utils/page-scroll"

/**
 * @param {HTMLElement | null} scroller
 * @param {number} entryId
 */
const reveal = (scroller, entryId) => {
  const row = [
    .../** @type {NodeListOf<HTMLElement>} */ (scroller?.querySelectorAll("[data-entry-id]") ?? []),
  ].find((element) => Number(element.dataset.entryId) === entryId)
  if (!scroller || !row) {
    return
  }
  const rowBox = row.getBoundingClientRect()
  const scrollerBox = scroller.getBoundingClientRect()
  // The glass list header overlays the top of a touch list; a row must clear it.
  const headerInset =
    Number.parseFloat(getComputedStyle(scroller).getPropertyValue(LIST_HEADER_INSET_PROPERTY)) || 0
  announcePageScroll(scroller)
  if (rowBox.top < scrollerBox.top + headerInset) {
    scroller.scrollTop += rowBox.top - scrollerBox.top - headerInset
  } else if (rowBox.bottom > scrollerBox.bottom) {
    scroller.scrollTop += rowBox.bottom - scrollerBox.bottom
  }
}

/**
 * Moving through articles (j/k, swipes) keeps the open one visible in the list beside the reader.
 *
 * @param {object} params
 * @param {number} [params.entryId] - The open story.
 * @param {() => HTMLElement | null} params.getScroller
 * @param {boolean} params.isReaderDocked
 * @param {boolean} params.keepsOpened - Leaves the story that was opened where it was tapped, for a
 *   page whose place SplitScrollKeeper keeps; only the ones reached from it are brought into view.
 */
const useRevealOpenStory = ({ entryId, getScroller, isReaderDocked, keepsOpened }) => {
  const placedIdRef = useRef(/** @type {number | null | undefined} */ (undefined))

  useEffect(() => {
    if (entryId === undefined) {
      placedIdRef.current = undefined
      return
    }
    if (keepsOpened && placedIdRef.current === undefined) {
      // Opened over the page (the phone upright): there is no place to keep once it turns.
      placedIdRef.current = isReaderDocked ? entryId : null
    }
    if (!isReaderDocked || placedIdRef.current === entryId) {
      return
    }
    if (!keepsOpened) {
      reveal(getScroller(), entryId)
      return
    }
    // When the phone turns, the page takes its new columns in more than one step; the next frame has
    // them all.
    const frame = requestAnimationFrame(() => {
      placedIdRef.current = entryId
      reveal(getScroller(), entryId)
    })
    return () => cancelAnimationFrame(frame)
  }, [entryId, getScroller, isReaderDocked, keepsOpened])
}

export default useRevealOpenStory
