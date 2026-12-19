import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"

import { readWindowSegments } from "@/utils/book-fold"
import { detectVerticalFold } from "@/utils/desk-posture"
import { createEditorialLayoutSession, getEditorialWidth } from "@/utils/editorial-layout"
import { getListColumns } from "@/utils/list-views"

// Column and Card lay their entries out in rows of one to three cards.
const GRID_LAYOUTS = new Set(["card", "column"])
const FOLD_GUTTER = 8
// The editorial list sizes its modules from this older card count (300px minimum, three at most).
const EDITORIAL_GAP = 12
const EDITORIAL_MIN_WIDTH = 300
const EDITORIAL_MAX_COLUMNS = 3

const requestFrame = (callback) =>
  typeof globalThis.requestAnimationFrame === "function"
    ? globalThis.requestAnimationFrame(callback)
    : globalThis.setTimeout(callback, 0)

const cancelFrame = (frameId) => {
  if (typeof globalThis.cancelAnimationFrame === "function") {
    globalThis.cancelAnimationFrame(frameId)
  } else {
    globalThis.clearTimeout(frameId)
  }
}

const setRefValue = (ref, value) => {
  if (typeof ref === "function") {
    ref(value)
  } else if (ref) {
    ref.current = value
  }
}

const getLayoutElement = (scrollRoot) => scrollRoot?.closest?.(".entry-list") ?? scrollRoot

// Direct scroll correction on the scroll root (the react-compiler rule lets module scope do it).
const nudgeScrollTop = (scrollRoot, delta) => {
  scrollRoot.scrollTop += delta
}

// A vertical hinge (two side-by-side segments, real or the synthetic open book) the list's content
// crosses: { left, gap } puts a two-up grid's gap over it, or null. Only when the list itself crosses
// the hinge: a list docked in the left page beside the reader is clear of it. Stacked segments
// (laptop posture) are not one.
const getFoldGrid = ({ contentLeft, contentRight, hinge }) => {
  const spansFold = Boolean(
    hinge && hinge.hingeLeft > contentLeft + 120 && contentRight > hinge.rightLeft + 120,
  )
  return spansFold
    ? {
        left: Math.round(hinge.hingeLeft - contentLeft - FOLD_GUTTER),
        gap: Math.round(hinge.hingeWidth + FOLD_GUTTER * 2),
      }
    : null
}

const getLayoutMetrics = (layoutElement, layout) => {
  if (!layoutElement) {
    return { columns: 1, fold: null, width: null }
  }

  const { paddingLeft, paddingRight } = globalThis.getComputedStyle(layoutElement)
  const left = Number.parseFloat(paddingLeft) || 0
  const right = Number.parseFloat(paddingRight) || 0
  const box = layoutElement.getBoundingClientRect()
  const availableWidth = Math.max(0, box.width - left - right)
  // Every layout reads the fold: no row, line of text or touch target may sit on the crease.
  const fold = getFoldGrid({
    contentLeft: box.left + left,
    contentRight: box.right - right,
    hinge: detectVerticalFold(readWindowSegments(globalThis)?.segments),
  })
  const spansFold = Boolean(fold)
  if (!GRID_LAYOUTS.has(layout)) {
    // Editorial sizes its modules from the older card count; across a fold each page is a phone
    // page, one module wide (the rows then pair up, one per page: see FOLD_PAIR below).
    const columns = Math.floor(
      (availableWidth + EDITORIAL_GAP) / (EDITORIAL_MIN_WIDTH + EDITORIAL_GAP),
    )
    return {
      columns: spansFold ? 1 : Math.max(1, Math.min(EDITORIAL_MAX_COLUMNS, columns)),
      fold,
      width: box.width,
    }
  }

  return {
    columns: getListColumns({ availableWidth, layout, listWidth: box.width, spansFold }),
    fold,
    width: box.width,
  }
}

// List and Editorial across a fold: their rows (entries, or editorial rows) pair up, one per page,
// in the two-up fold grid the Card and Column layouts use, so nothing sits on the crease.
const FOLD_PAIR = 2

const groupEntriesIntoRows = (entries, columnCount) => {
  const rows = []
  for (let index = 0; index < entries.length; index += columnCount) {
    rows.push(entries.slice(index, index + columnCount))
  }
  return rows
}

// `scopeKey` identifies one list snapshot (source, filters, sort, refresh). Within a scope the
// editorial layout keeps each entry's module; `dateField` is the active sort field.
const useArticleListLayout = ({
  dateField = "published_at",
  entries,
  layout,
  scopeKey = null,
  scrollRootRef,
}) => {
  const [cardColumnCount, setCardColumnCount] = useState(1)
  const [foldGrid, setFoldGrid] = useState(null)
  const isGrid = GRID_LAYOUTS.has(layout)
  const isFoldPaired = !isGrid && Boolean(foldGrid)
  const [assignEditorialLayout] = useState(createEditorialLayoutSession)
  const isEditorial = layout === "editorial"
  const editorialWidth = getEditorialWidth(cardColumnCount)
  const editorialLayout = useMemo(
    () =>
      isEditorial
        ? assignEditorialLayout(entries, {
            dateField,
            scopeKey: `${scopeKey}|${editorialWidth}`,
            width: editorialWidth,
          })
        : null,
    [assignEditorialLayout, dateField, editorialWidth, entries, isEditorial, scopeKey],
  )
  const toVirtualIndex = useCallback(
    (entryIndex) => {
      if (isGrid) {
        return Math.floor(entryIndex / cardColumnCount)
      }
      const rowIndex = editorialLayout
        ? (editorialLayout.rowIndexByEntryId.get(entries[entryIndex]?.id) ?? entryIndex)
        : entryIndex
      return isFoldPaired ? Math.floor(rowIndex / FOLD_PAIR) : rowIndex
    },
    [cardColumnCount, editorialLayout, entries, isFoldPaired, isGrid],
  )
  const [scrollRootRevision, setScrollRootRevision] = useState(0)
  // Bumped whenever the list's own width changes, so the anchor restore runs even when the column
  // count happens to stay the same (the rows re-wrap and change height all the same).
  const [anchorRevision, setAnchorRevision] = useState(0)
  const cardColumnCountRef = useRef(1)
  // The list width the current rows were laid out for. Between a resize and the ResizeObserver
  // callback that regroups the rows, the old rows are laid out at the new width.
  const layoutWidthRef = useRef(null)
  const scrollRootElementRef = useRef(null)
  const virtualizerRef = useRef(null)
  const visibleAnchorRef = useRef(null)
  const pendingAnchorRef = useRef(null)
  const captureFrameRef = useRef(null)
  const restoreFrameRef = useRef(null)
  const settleFrameRef = useRef(null)

  const captureVisibleAnchor = useCallback(() => {
    const scrollRoot = scrollRootElementRef.current ?? scrollRootRef.current
    if (!scrollRoot) {
      return null
    }

    // A capture from the old rows at the new width would replace the anchor the regrouping must
    // restore with an entry from that passing layout (a scroll event from the resize schedules one).
    const layoutWidth = layoutWidthRef.current
    if (
      layoutWidth !== null &&
      getLayoutElement(scrollRoot)?.getBoundingClientRect().width !== layoutWidth
    ) {
      return visibleAnchorRef.current
    }

    const rootRect = scrollRoot.getBoundingClientRect()
    const entryElements = scrollRoot.querySelectorAll("[data-entry-id]")

    for (const element of entryElements) {
      const elementRect = element.getBoundingClientRect()
      const isVisible = elementRect.bottom > rootRect.top && elementRect.top < rootRect.bottom
      if (isVisible) {
        const anchor = {
          entryId: Number(element.dataset.entryId),
          offset: elementRect.top - rootRect.top,
        }
        visibleAnchorRef.current = anchor
        return anchor
      }
    }

    return visibleAnchorRef.current
  }, [scrollRootRef])

  const setScrollRoot = useCallback(
    (element) => {
      setRefValue(scrollRootRef, element)

      if (!element || element === scrollRootElementRef.current) {
        return
      }

      pendingAnchorRef.current = visibleAnchorRef.current
      scrollRootElementRef.current = element
      setScrollRootRevision((revision) => revision + 1)
    },
    [scrollRootRef],
  )

  const scheduleAnchorCapture = useCallback(() => {
    if (captureFrameRef.current !== null) {
      return
    }

    captureFrameRef.current = requestFrame(() => {
      captureFrameRef.current = null
      captureVisibleAnchor()
    })
  }, [captureVisibleAnchor])

  // scrollToIndex positions the anchor row from estimated row sizes; once the rows are really
  // laid out at the new width that estimate is off by however much the real heights differ, and
  // the anchor can end up just off screen. So after the estimated jump, measure the anchor
  // element itself and scroll the exact remaining distance, frame by frame until it settles.
  const scheduleAnchorSettle = useCallback(
    (anchor) => {
      if (settleFrameRef.current) {
        settleFrameRef.current.cancelled = true
      }
      const settle = { cancelled: false }
      settleFrameRef.current = settle
      const step = (frames) => {
        if (settle.cancelled) {
          return
        }
        const scrollRoot = scrollRootElementRef.current ?? scrollRootRef.current
        const element = scrollRoot?.querySelector(
          `[data-entry-id="${CSS.escape(String(anchor.entryId))}"]`,
        )
        if (scrollRoot && element) {
          const rootRect = scrollRoot.getBoundingClientRect()
          const elementRect = element.getBoundingClientRect()
          const delta = elementRect.top - (rootRect.top + anchor.offset)
          if (Math.abs(delta) > 0.5) {
            nudgeScrollTop(scrollRoot, delta)
          } else {
            settleFrameRef.current = null
            return
          }
        }
        // The row may not be mounted yet (the virtualizer renders it after the jump); retry.
        if (frames < 30) {
          requestFrame(() => step(frames + 1))
        } else {
          settleFrameRef.current = null
        }
      }
      step(0)
    },
    [scrollRootRef],
  )

  useLayoutEffect(() => {
    const scrollRoot = scrollRootElementRef.current ?? scrollRootRef.current
    const layoutElement = getLayoutElement(scrollRoot)
    if (!layoutElement) {
      return
    }

    const updateColumnCount = () => {
      const { columns: nextColumnCount, fold, width } = getLayoutMetrics(layoutElement, layout)
      setFoldGrid((current) =>
        current?.left === fold?.left && current?.gap === fold?.gap ? current : fold,
      )
      const widthChanged = layoutWidthRef.current !== null && width !== layoutWidthRef.current
      if (nextColumnCount !== cardColumnCountRef.current || widthChanged) {
        pendingAnchorRef.current = visibleAnchorRef.current ?? captureVisibleAnchor()
      }
      if (nextColumnCount !== cardColumnCountRef.current) {
        cardColumnCountRef.current = nextColumnCount
        setCardColumnCount(nextColumnCount)
      }
      if (widthChanged) {
        setAnchorRevision((revision) => revision + 1)
      }
      layoutWidthRef.current = width
    }

    updateColumnCount()
    scheduleAnchorCapture()

    if (typeof globalThis.ResizeObserver === "function") {
      const resizeObserver = new globalThis.ResizeObserver(updateColumnCount)
      resizeObserver.observe(layoutElement)
      return () => {
        resizeObserver.disconnect()
      }
    }

    globalThis.addEventListener?.("resize", updateColumnCount)
    return () => {
      globalThis.removeEventListener?.("resize", updateColumnCount)
    }
  }, [captureVisibleAnchor, layout, scheduleAnchorCapture, scrollRootRef, scrollRootRevision])

  const previousStructureRef = useRef(null)

  useLayoutEffect(() => {
    const previousStructure = previousStructureRef.current
    const currentStructure = {
      anchorRevision,
      cardColumnCount,
      editorialWidth,
      isFoldPaired,
      layout,
      scrollRootRevision,
    }
    previousStructureRef.current = currentStructure

    if (!previousStructure) {
      scheduleAnchorCapture()
      return
    }

    const layoutChanged = previousStructure.layout !== layout
    const cardColumnCountChanged =
      (previousStructure.cardColumnCount !== cardColumnCount &&
        (GRID_LAYOUTS.has(previousStructure.layout) || isGrid)) ||
      (previousStructure.editorialWidth !== editorialWidth && layout === "editorial")
    const scrollRootChanged = previousStructure.scrollRootRevision !== scrollRootRevision
    const foldPairingChanged = previousStructure.isFoldPaired !== isFoldPaired
    const anchorRevisionChanged = previousStructure.anchorRevision !== anchorRevision

    if (
      !layoutChanged &&
      !cardColumnCountChanged &&
      !scrollRootChanged &&
      !foldPairingChanged &&
      !anchorRevisionChanged
    ) {
      pendingAnchorRef.current = null
      scheduleAnchorCapture()
      return
    }

    const anchor = pendingAnchorRef.current ?? visibleAnchorRef.current
    pendingAnchorRef.current = null
    if (!anchor || !Number.isFinite(anchor.entryId)) {
      scheduleAnchorCapture()
      return
    }

    const entryIndex = entries.findIndex((entry) => Number(entry.id) === anchor.entryId)
    if (entryIndex === -1) {
      scheduleAnchorCapture()
      return
    }

    const virtualIndex = toVirtualIndex(entryIndex)
    const offset = Math.max(0, -anchor.offset)

    if (restoreFrameRef.current !== null) {
      restoreFrameRef.current.cancelled = true
    }
    // Restore before the browser paints. A remounted virtualizer attaches its scroll element in a
    // microtask queued by its own layout effect (which ran before this one), so a microtask queued
    // here runs after it. A requestAnimationFrame would paint one frame of the new virtualizer at
    // the old scroll offset: rows from elsewhere in the list.
    const restore = { cancelled: false }
    restoreFrameRef.current = restore
    queueMicrotask(() => {
      if (restore.cancelled) {
        return
      }
      restoreFrameRef.current = null
      virtualizerRef.current?.scrollToIndex(virtualIndex, { align: "start", offset })
      // The estimated jump only lands in the anchor's neighbourhood; the settle pass then puts
      // the anchor element back at its captured offset from the scroller's top, measured for real.
      scheduleAnchorSettle(anchor)
      scheduleAnchorCapture()
    })
  }, [
    anchorRevision,
    cardColumnCount,
    editorialWidth,
    entries,
    isFoldPaired,
    isGrid,
    layout,
    scheduleAnchorCapture,
    scheduleAnchorSettle,
    scrollRootRevision,
    toVirtualIndex,
  ])

  useEffect(
    () => () => {
      if (captureFrameRef.current !== null) {
        cancelFrame(captureFrameRef.current)
      }
      if (restoreFrameRef.current !== null) {
        restoreFrameRef.current.cancelled = true
      }
      if (settleFrameRef.current !== null) {
        settleFrameRef.current.cancelled = true
      }
    },
    [],
  )

  const virtualItems = useMemo(() => {
    if (isGrid) {
      return groupEntriesIntoRows(entries, cardColumnCount)
    }
    const rows = editorialLayout ? editorialLayout.rows : entries
    return isFoldPaired ? groupEntriesIntoRows(rows, FOLD_PAIR) : rows
  }, [cardColumnCount, editorialLayout, entries, isFoldPaired, isGrid])
  const scrollRootKey = Math.max(0, scrollRootRevision - 1)
  const baseLayoutKey = isGrid
    ? `${layout}-${cardColumnCount}`
    : isEditorial
      ? `editorial-${editorialWidth}`
      : layout
  const layoutKey = isFoldPaired ? `${baseLayoutKey}-fold` : baseLayoutKey
  const virtualizerKey = `${layoutKey}-root-${scrollRootKey}`

  return {
    cardColumnCount,
    editorialWidth,
    foldGrid,
    isFoldPaired,
    scrollRootRevision,
    handleVirtualizerScroll: scheduleAnchorCapture,
    setScrollRoot,
    toVirtualIndex,
    virtualItems,
    virtualizerKey,
    virtualizerRef,
  }
}

export default useArticleListLayout
