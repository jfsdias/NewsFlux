import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"

import { readWindowSegments } from "@/utils/book-fold"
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

const getLayoutMetrics = (layoutElement, layout) => {
  if (!layoutElement) {
    return { columns: 1, fold: null, width: null }
  }

  const { paddingLeft, paddingRight } = globalThis.getComputedStyle(layoutElement)
  const left = Number.parseFloat(paddingLeft) || 0
  const right = Number.parseFloat(paddingRight) || 0
  const box = layoutElement.getBoundingClientRect()
  const availableWidth = Math.max(0, box.width - left - right)
  if (!GRID_LAYOUTS.has(layout)) {
    const columns = Math.floor(
      (availableWidth + EDITORIAL_GAP) / (EDITORIAL_MIN_WIDTH + EDITORIAL_GAP),
    )
    return {
      columns: Math.max(1, Math.min(EDITORIAL_MAX_COLUMNS, columns)),
      fold: null,
      width: box.width,
    }
  }
  // A vertical hinge (two side-by-side segments, real or the synthetic open book): one column per
  // half, the gap over the hinge. Only when the list itself crosses the hinge: a list docked in
  // the left page beside the reader keeps one column.
  const segments = readWindowSegments(globalThis)?.segments
  const [first, second] =
    segments?.length === 2 ? segments.toSorted((one, other) => one.x - other.x) : []
  const contentLeft = box.left + left
  const contentRight = box.right - right
  const firstRight = first ? first.x + first.width : 0
  const spansFold = Boolean(
    first && second && firstRight > contentLeft + 120 && contentRight > second.x + 120,
  )
  const fold = spansFold
    ? {
        left: Math.round(firstRight - contentLeft - FOLD_GUTTER),
        gap: Math.round(second.x - firstRight + FOLD_GUTTER * 2),
      }
    : null

  return {
    columns: getListColumns({ availableWidth, layout, listWidth: box.width, spansFold }),
    fold,
    width: box.width,
  }
}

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
      if (editorialLayout) {
        return editorialLayout.rowIndexByEntryId.get(entries[entryIndex]?.id) ?? entryIndex
      }
      return entryIndex
    },
    [cardColumnCount, editorialLayout, entries, isGrid],
  )
  const [scrollRootRevision, setScrollRootRevision] = useState(0)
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
      if (nextColumnCount !== cardColumnCountRef.current) {
        pendingAnchorRef.current = visibleAnchorRef.current ?? captureVisibleAnchor()
        cardColumnCountRef.current = nextColumnCount
        setCardColumnCount(nextColumnCount)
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
    const currentStructure = { cardColumnCount, editorialWidth, layout, scrollRootRevision }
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

    if (!layoutChanged && !cardColumnCountChanged && !scrollRootChanged) {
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
      scheduleAnchorCapture()
    })
  }, [
    cardColumnCount,
    editorialWidth,
    entries,
    isGrid,
    layout,
    scheduleAnchorCapture,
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
    },
    [],
  )

  const virtualItems = useMemo(() => {
    if (editorialLayout) {
      return editorialLayout.rows
    }
    return isGrid ? groupEntriesIntoRows(entries, cardColumnCount) : entries
  }, [cardColumnCount, editorialLayout, entries, isGrid])
  const scrollRootKey = Math.max(0, scrollRootRevision - 1)
  const layoutKey = isGrid
    ? `${layout}-${cardColumnCount}`
    : isEditorial
      ? `editorial-${editorialWidth}`
      : layout
  const virtualizerKey = `${layoutKey}-root-${scrollRootKey}`

  return {
    cardColumnCount,
    editorialWidth,
    foldGrid,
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
