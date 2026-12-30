import { IconFolder } from "@arco-design/web-react/icon"
import { useStore } from "@nanostores/react"
import { useLayoutEffect, useRef } from "react"

import FeedSourceMark from "@/components/ui/FeedSourceMark"
import { polyglotState } from "@/hooks/useLanguage"
import bookFoldState from "@/store/bookFoldState"
import { getCrease } from "@/utils/book-fold"
import { setPinnedBarMeasure } from "@/utils/pinned-bar"

import "./PinnedListName.css"

const CREASE_MARGIN = 8
// Between the parts of the bar (ListChrome.css).
const DOCK_GAP = 8

/**
 * The name of the list, in the pinned pills' bar, for as long as its header is scrolled away
 * (`data-pinned` on the bar). It is never cut: a long name takes the lines it needs, and the bar
 * grows over the stories without moving them. On an open book with the list on both pages it heads the
 * right one, clear of the crease; beside a story it shares the bar with the rail's tools
 * (`data-dock-tools`), or has the line under them (`data-dock-name-line`). The state is set straight
 * on the elements: scrolling never re-renders React. A tap goes back to the top.
 */
const PinnedListName = ({ feed, isFolder, title, onBackToTop }) => {
  const { polyglot } = useStore(polyglotState)
  const bookFold = useStore(bookFoldState)
  const nameRef = useRef(/** @type {HTMLButtonElement | null} */ (null))

  useLayoutEffect(() => {
    const name = nameRef.current
    const bar = /** @type {HTMLElement | null} */ (name?.closest(".list-pill-bar") ?? null)
    const column = bar?.closest(".entry-col")
    if (!name || !bar || !column) {
      return
    }

    const placeName = () => {
      name.style.removeProperty("margin-inline-start")
      name.style.removeProperty("min-width")
      delete bar.dataset.dockNameLine
      if (bar.dataset.dockTools !== undefined) {
        // Beside the pills only in one line, with the rail's tools after it.
        name.style.whiteSpace = "nowrap"
        const { width } = name.getBoundingClientRect()
        name.style.removeProperty("white-space")
        const filters = bar.querySelector(".list-pill-filters")?.getBoundingClientRect()
        const tools = bar.querySelector(".list-dock-tools")?.getBoundingClientRect()
        if (filters && tools && filters.right + width + 2 * DOCK_GAP > tools.left) {
          bar.dataset.dockNameLine = ""
        }
        return
      }
      if (!bookFold) {
        return
      }
      const crease = getCrease(bookFold)
      const { left, right } = bar.getBoundingClientRect()
      if (left >= crease.start || right <= crease.end) {
        return
      }
      // Beside the pills whatever its words: the whole right page is there for it.
      name.style.minWidth = "0"
      const shift = crease.end + CREASE_MARGIN - name.getBoundingClientRect().left
      if (shift > 0) {
        name.style.marginInlineStart = `${Math.ceil(shift)}px`
      }
    }

    const unpin = () => {
      delete bar.dataset.pinned
      delete bar.dataset.dockNameLine
      bar.style.removeProperty("--pinned-name-growth")
    }

    // What the bar grows by comes off the space under it: the stories stay where they are.
    const fit = () => {
      unpin()
      const restHeight = bar.offsetHeight
      bar.dataset.pinned = ""
      const { paddingInlineEnd, paddingInlineStart } = getComputedStyle(bar)
      const room =
        bar.clientWidth -
        Number.parseFloat(paddingInlineStart) -
        Number.parseFloat(paddingInlineEnd)
      bar.style.setProperty("--pinned-name-room", `${Math.floor(room)}px`)
      placeName()
      bar.style.setProperty("--pinned-name-growth", `${bar.offsetHeight - restHeight}px`)
    }

    const forgetMeasure = setPinnedBarMeasure(bar, () => {
      const isPinned = bar.dataset.pinned !== undefined
      fit()
      const height = bar.offsetHeight
      if (!isPinned) {
        unpin()
      }
      return height
    })

    const update = () => {
      // The bar follows its header in the flow; a gap between them is the scroll past the header.
      const header = bar.previousElementSibling
      const isPinned =
        header !== null &&
        bar.getBoundingClientRect().top - header.getBoundingClientRect().bottom > 1
      if (isPinned === (bar.dataset.pinned !== undefined)) {
        return
      }
      if (isPinned) {
        // Only now: a later fit hides and shows the name again, which would replay its entrance.
        name.dataset.entering = ""
        fit()
        return
      }
      if (document.activeElement === name) {
        const listTitle = /** @type {HTMLElement | null} */ (
          header?.querySelector(".list-title-button") ?? null
        )
        listTitle?.focus({ preventScroll: true })
      }
      unpin()
    }

    update()
    // The scroller changes with the layout and the platform: its column hears it in the capture.
    column.addEventListener("scroll", update, { capture: true, passive: true })
    // The header, the pills, the text size or the cover's edge can change without a scroll.
    const sizes = new ResizeObserver(() => {
      update()
      if (bar.dataset.pinned !== undefined) {
        fit()
      }
    })
    const observeSizes = () => {
      for (const element of [bar, bar.previousElementSibling, ...bar.children]) {
        if (element && element !== name) {
          sizes.observe(element)
        }
      }
    }
    observeSizes()
    // The date chip comes and goes: a new element, observed, reports its first size.
    const chips = new MutationObserver(() => {
      observeSizes()
      if (bar.dataset.pinned !== undefined) {
        fit()
      }
    })
    chips.observe(bar, { childList: true })
    return () => {
      column.removeEventListener("scroll", update, { capture: true })
      sizes.disconnect()
      chips.disconnect()
      forgetMeasure()
      unpin()
    }
  }, [bookFold, feed?.id, isFolder, title])

  return (
    <button
      ref={nameRef}
      aria-label={polyglot.t("article_list.back_to_top", { title })}
      className="list-pinned-name"
      type="button"
      onAnimationEnd={(event) => delete event.currentTarget.dataset.entering}
      onClick={onBackToTop}
    >
      {feed && <FeedSourceMark feed={feed} size={20} />}
      {isFolder && <IconFolder aria-hidden="true" />}
      <span className="list-pinned-name-text">{title}</span>
    </button>
  )
}

export default PinnedListName
