import { Popover } from "@arco-design/web-react"
import { IconDown } from "@arco-design/web-react/icon"
import { useStore } from "@nanostores/react"
import classNames from "classnames"
import { Suspense, useCallback, useEffect, useId, useRef, useState } from "react"
import { useNavigate } from "react-router"

import HomeSheet from "@/components/Home/HomeSheet"
import { polyglotState } from "@/hooks/useLanguage"
import { hasCoarsePointerState } from "@/hooks/useScreenWidth"
import useWindowClass from "@/hooks/useWindowClass"
import bookFoldState from "@/store/bookFoldState"
import { visibleCategoriesState, visibleFeedsState } from "@/store/dataState"
import { getCrease } from "@/utils/book-fold"
import scheduleWhenIdle from "@/utils/idle-callback"
import createLateComponent from "@/utils/late-component"
import { shouldShowPickerSearch } from "@/utils/pinned-sources"
import { isTouchUi } from "@/utils/window-class"

// Not part of the first screen: loaded when the browser is idle, or at a tap made before that.
const ListTitlePickerContent = createLateComponent(() => import("./ListTitlePickerContent"))

// One width for every query, so the popover does not resize while typing. From the title beside the
// navigation rail it also ends before the crease of a Fold held flat (x = 466 of 933), which the
// browser reports as one surface.
const POPOVER_WIDTH = 360
const POPOVER_MAX_HEIGHT = 460
const WINDOW_MARGIN = 12

/** The popover's size and the edges it keeps from, with the title and the crease where they are. */
const computePopoverLayout = (triggerElement, bookFold) => {
  const { innerHeight, innerWidth } = globalThis
  const rect = triggerElement.getBoundingClientRect()
  const below = innerHeight - rect.bottom - 16
  const maxHeight = Math.max(180, Math.min(POPOVER_MAX_HEIGHT, Math.floor(below)))
  const wholeWindow = {
    boundaryDistance: { bottom: WINDOW_MARGIN, right: WINDOW_MARGIN },
    maxHeight,
    width: Math.min(POPOVER_WIDTH, innerWidth - 2 * WINDOW_MARGIN),
  }
  if (!bookFold) {
    return wholeWindow
  }
  const crease = getCrease(bookFold)
  const fit = (room) => Math.min(POPOVER_WIDTH, Math.max(240, Math.floor(room)))
  return rect.left < crease.start
    ? {
        boundaryDistance: {
          bottom: WINDOW_MARGIN,
          right: Math.ceil(innerWidth - crease.start) + 8,
        },
        maxHeight,
        width: fit(crease.start - rect.left - 8),
      }
    : {
        boundaryDistance: { bottom: WINDOW_MARGIN, left: Math.ceil(crease.end) + 8 },
        maxHeight,
        width: fit(innerWidth - Math.max(rect.left, crease.end) - 2 * WINDOW_MARGIN),
      }
}

/**
 * The list title (an h1): the view's name with a chevron. It opens the picker of pinned sources and
 * folders with their sources (ListTitlePickerContent), with a search over folders and sources when there are more than
 * 12: a bottom sheet titled "Go to" on compact widths, a popover anchored to the title on wider
 * windows, on its own side of an open Duo's or Fold's crease. A phone turned or a Fold opened puts
 * another header in place of this one (SearchAndSortBar), and the picker closes with it.
 */
const ListTitlePicker = ({ className = "list-title", current, title }) => {
  const { polyglot } = useStore(polyglotState)
  const categories = useStore(visibleCategoriesState)
  const visibleFeeds = useStore(visibleFeedsState)
  const { isCompact, windowClass } = useWindowClass()
  const hasCoarsePointer = useStore(hasCoarsePointerState)
  const bookFold = useStore(bookFoldState)
  const navigate = useNavigate()

  const [visible, setVisible] = useState(false)
  // A new content each time the picker opens.
  const [openings, setOpenings] = useState(0)
  const [popoverLayout, setPopoverLayout] = useState({
    boundaryDistance: {},
    maxHeight: POPOVER_MAX_HEIGHT,
    width: POPOVER_WIDTH,
  })

  const titleButtonRef = useRef(/** @type {HTMLButtonElement | null} */ (null))
  const dialogRef = useRef(/** @type {HTMLDivElement | null} */ (null))
  const searchInputRef = useRef(/** @type {HTMLInputElement | null} */ (null))
  const pickerId = `list-title-picker-${useId()}`
  const touchUi = isTouchUi({ hasCoarsePointer, windowClass })
  const showSearch = shouldShowPickerSearch(categories, visibleFeeds)
  const pickerTitle = polyglot.t("article_list.view_picker_title")
  const popoverVisible = visible && !isCompact

  const layOutPopover = useCallback(() => {
    if (titleButtonRef.current) {
      setPopoverLayout(computePopoverLayout(titleButtonRef.current, bookFold))
    }
  }, [bookFold])

  useEffect(
    () => scheduleWhenIdle(() => void ListTitlePickerContent.preload().catch(() => null)),
    [],
  )

  const open = () => {
    setOpenings((count) => count + 1)
    layOutPopover()
    setVisible(true)
  }

  // The focus goes back to the title (the sheet does it by itself), unless the tap that closed the
  // popover gave it to another control.
  const close = () => {
    setVisible(false)
    if (isCompact) {
      return
    }
    globalThis.requestAnimationFrame(() => {
      const { activeElement, body } = document
      if (activeElement === body || dialogRef.current?.contains(activeElement)) {
        titleButtonRef.current?.focus({ preventScroll: true })
      }
    })
  }

  const closeOnEscape = (event) => {
    if (event.key === "Escape" && popoverVisible) {
      event.preventDefault()
      event.stopPropagation()
      close()
    }
  }

  const handleSelect = ({ path, selected }) => {
    close()
    if (!selected) {
      navigate(path)
    }
  }

  useEffect(() => {
    if (!popoverVisible) {
      return
    }
    const frame = globalThis.requestAnimationFrame(() => {
      if (!dialogRef.current?.contains(document.activeElement)) {
        dialogRef.current?.focus({ preventScroll: true })
      }
    })
    return () => globalThis.cancelAnimationFrame(frame)
  }, [popoverVisible])

  // The window or its fold changed while the popover is open.
  useEffect(() => {
    if (!popoverVisible) {
      return
    }
    const frame = globalThis.requestAnimationFrame(layOutPopover)
    globalThis.addEventListener("resize", layOutPopover)
    return () => {
      globalThis.cancelAnimationFrame(frame)
      globalThis.removeEventListener("resize", layOutPopover)
    }
  }, [layOutPopover, popoverVisible])

  // Kept while the picker closes, so that it does not leave empty.
  const content = openings > 0 && (
    <Suspense fallback={<span role="status">{polyglot.t("home_page.loading")}</span>}>
      <ListTitlePickerContent
        key={openings}
        current={current}
        id={pickerId}
        isCompact={isCompact}
        searchInputRef={searchInputRef}
        showSearch={showSearch}
        touchUi={touchUi}
        onSelect={handleSelect}
      />
    </Suspense>
  )

  return (
    <h1 className={className}>
      <Popover
        unmountOnExit
        className="list-title-picker-popup"
        escToClose={false}
        getPopupContainer={() => document.body}
        popupVisible={popoverVisible}
        position="bl"
        style={{ maxWidth: "none", width: popoverLayout.width }}
        trigger="click"
        content={
          <div
            ref={dialogRef}
            aria-label={pickerTitle}
            className="list-title-picker-panel"
            role="dialog"
            style={{ "--picker-max-height": `${popoverLayout.maxHeight}px` }}
            tabIndex={-1}
            onKeyDownCapture={closeOnEscape}
          >
            {content}
          </div>
        }
        triggerProps={{
          boundaryDistance: popoverLayout.boundaryDistance,
          showArrow: false,
        }}
        onVisibleChange={(nextVisible) => (nextVisible ? open() : close())}
      >
        <button
          ref={titleButtonRef}
          aria-controls={visible ? pickerId : undefined}
          aria-expanded={visible}
          aria-haspopup="dialog"
          className="list-title-button"
          type="button"
          onKeyDown={closeOnEscape}
        >
          <span className="list-title-text">{title || "\u00A0"}</span>
          {title && <IconDown aria-hidden="true" className="list-title-chevron" />}
        </button>
      </Popover>
      <HomeSheet
        returnFocusRef={titleButtonRef}
        title={pickerTitle}
        visible={visible && isCompact}
        className={classNames("list-title-picker-sheet", {
          "list-title-picker-sheet--tall": showSearch || visibleFeeds.length > 0,
        })}
        onClose={close}
      >
        {isCompact && content}
      </HomeSheet>
    </h1>
  )
}

export default ListTitlePicker
