import { useStore } from "@nanostores/react"
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"

import useProminence from "./useProminence"

import { getProminenceWindow } from "@/apis/entries"
import { learnedState } from "@/store/notNewsLearningState"
import { ownerMarksState } from "@/store/ownerMarksState"
import { learnFromReadingState } from "@/store/readingSignalsState"
import { openCardIdState } from "@/store/storyCopiesState"
import { resolveAnchorRestoreOffset } from "@/utils/anchor-restore"
import { readWindowSegments } from "@/utils/book-fold"
import { detectVerticalFold } from "@/utils/desk-posture"
import {
  createEditorialLayoutSession,
  getEditorialWidth,
  getRowKey,
} from "@/utils/editorial-layout"
import { createMagazineSession } from "@/utils/feed-magazine"
import layOutPages, { createFoldPagesSession, getFoldPageHeight } from "@/utils/fold-pages"
import { notePlace, putBack } from "@/utils/fold-place"
import { getListColumns } from "@/utils/list-views"
import { announcePageScroll, SCROLL_INPUTS } from "@/utils/page-scroll"
import { getPinnedBarHeight } from "@/utils/pinned-bar"

// Column and Card lay their entries out in rows of one to three cards.
const GRID_LAYOUTS = new Set(["card", "column"])
const FOLD_GUTTER = 10
// The editorial list sizes its modules from this older card count (300px minimum, three at most).
const EDITORIAL_GAP = 12
const EDITORIAL_MIN_WIDTH = 300
const EDITORIAL_MAX_COLUMNS = 3

// The magazine (All, Today, one source or one folder in the editorial layout): two columns from this
// width, and a pair of tiles only where a column holds two readable headlines, whatever the size of
// the text.
const MAGAZINE = "magazine"
const OPENED_GAP = 8
const ONE_BY_ONE = "1|false"
// The box the virtualizer places for one item: a story, a row of them or a magazine page.
const VIRTUAL_ITEM = '[role="list"] > * > *'
const MAGAZINE_ROUTES = new Set(["all", "category", "feed", "today"])
const MAGAZINE_TWO_COLUMNS_MIN_WIDTH = 720
const MAGAZINE_TILES_MIN_REM = 20.5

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

// The story just opened beside the list, which its page took a column from: it stays where it was
// tapped, below the pinned header and high enough to be seen whole. For a copy, the card that lists it.
const getOpenedAnchor = (scrollRoot, offsets) => {
  const entryId = openCardIdState.get()
  const offset = offsets.get(entryId)
  if (offset === undefined) {
    return null
  }
  return { entryId, isOpened: true, offset: Math.min(offset, scrollRoot.clientHeight / 3) }
}

const getHeaderRoom = (scrollRoot) =>
  getPinnedBarHeight(scrollRoot?.closest(".entry-col")?.querySelector(".list-pill-bar")) +
  OPENED_GAP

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

const FOLD_MEASURES = ["gap", "height", "left", "rem", "right"]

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
  const grid = getFoldGrid({
    contentLeft: box.left + left,
    contentRight: box.right - right,
    hinge: detectVerticalFold(readWindowSegments(globalThis)?.segments),
  })
  const rem =
    Number.parseFloat(globalThis.getComputedStyle(document.documentElement).fontSize) || 16
  const fold = grid && {
    ...grid,
    height: layoutElement.clientHeight,
    rem,
    right: availableWidth - grid.left - grid.gap,
  }
  const spansFold = Boolean(fold)
  if (layout === MAGAZINE) {
    const columns = spansFold || availableWidth >= MAGAZINE_TWO_COLUMNS_MIN_WIDTH ? 2 : 1
    const narrowest = fold
      ? Math.min(fold.left, availableWidth - fold.left)
      : availableWidth / columns
    return {
      columns,
      fold,
      tiles: narrowest >= MAGAZINE_TILES_MIN_REM * rem,
      width: box.width,
    }
  }
  if (!GRID_LAYOUTS.has(layout)) {
    // Editorial sizes its modules from the older card count; across a fold each page is a phone
    // page, one module wide (the rows then fill the two pages: see layOutFoldPages).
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

// List across a fold: its entries pair up, one per page, in the two-up fold grid the Card and Column
// layouts use, so nothing sits on the crease. Editorial fills the two pages (layOutFoldPages).
const FOLD_PAIR = 2
// How far a held story may stand from where the new arrangement put it (a font or a photo that came
// late) before the reader is taken to have moved the list.
const HELD_SLACK = 8
// After a fold the new rows and their photos are measured over some frames.
const HOLD_FRAMES = 30
const HOLD_RETRY = 6
// The virtualizer mounts the rows some frames after the stories arrive.
const ROWS_FRAMES = 30

const groupEntriesIntoRows = (entries, columnCount) => {
  const rows = []
  for (let index = 0; index < entries.length; index += columnCount) {
    rows.push(entries.slice(index, index + columnCount))
  }
  return rows
}

// `scopeKey` identifies one list snapshot (source, filters, sort, refresh). Within a scope the
// editorial layout keeps each entry's module; `dateField` is the active sort field; `hiddenIds` are
// the repeated stories the app itself folded into another one.
const useArticleListLayout = ({
  dateField = "published_at",
  entries,
  hiddenIds = null,
  layout: listLayout,
  scopeKey = null,
  routeKind,
  revision,
  scrollRootRef,
}) => {
  const isMagazine = listLayout === "editorial" && MAGAZINE_ROUTES.has(routeKind)
  const layout = isMagazine ? MAGAZINE : listLayout
  const [cardColumnCount, setCardColumnCount] = useState(1)
  const [fitsTiles, setFitsTiles] = useState(true)
  const [foldGrid, setFoldGrid] = useState(null)
  const isGrid = GRID_LAYOUTS.has(layout)
  const isFoldPaired = !isGrid && !isMagazine && Boolean(foldGrid)
  const [assignEditorialLayout] = useState(createEditorialLayoutSession)
  const [layOutMagazine] = useState(createMagazineSession)
  const [layOutFoldPages] = useState(() => createFoldPagesSession(layOutPages))
  const isEditorial = listLayout === "editorial"
  // The magazine makes its own pairs, so a story keeps its size when the phone opens or closes.
  const editorialWidth = getEditorialWidth(isMagazine ? 1 : cardColumnCount)
  const { marks } = useStore(ownerMarksState)
  const learned = useStore(learnedState)
  const layoutScopeKey = `${scopeKey}|${editorialWidth}`
  const prominence = useProminence(entries, {
    enabled: isEditorial,
    scopeKey: layoutScopeKey,
    routeKind,
    revision,
    fetchWindow: getProminenceWindow,
    learning: learnFromReadingState.get(),
    // The affinity store reads consent itself from this same settings store at every send.
    consentStore: learnFromReadingState,
    learned,
    marks,
  })
  // A new mark takes effect in the layout when the next page is sealed.
  const editorialLayout = useMemo(
    () =>
      isEditorial
        ? assignEditorialLayout(entries, {
            dateField,
            prominence,
            scopeKey: layoutScopeKey,
            width: editorialWidth,
          })
        : null,
    [
      assignEditorialLayout,
      dateField,
      editorialWidth,
      entries,
      isEditorial,
      layoutScopeKey,
      prominence,
    ],
  )
  const magazine = useMemo(
    () =>
      isMagazine && editorialLayout
        ? layOutMagazine(editorialLayout.rows, {
            columns: cardColumnCount,
            cover: true,
            scopeKey: layoutScopeKey,
            tiles: fitsTiles,
          })
        : null,
    [cardColumnCount, editorialLayout, fitsTiles, isMagazine, layOutMagazine, layoutScopeKey],
  )
  const folded = useMemo(
    () =>
      isFoldPaired && editorialLayout
        ? layOutFoldPages(editorialLayout.rows, {
            folded: hiddenIds && new Set(Array.from(hiddenIds, getRowKey)),
            pageHeight: getFoldPageHeight(foldGrid),
            rem: foldGrid.rem,
            scopeKey: layoutScopeKey,
            widths: [foldGrid.left, foldGrid.right],
          })
        : null,
    [editorialLayout, foldGrid, hiddenIds, isFoldPaired, layOutFoldPages, layoutScopeKey],
  )
  const toVirtualIndex = useCallback(
    (entryIndex) => {
      if (isGrid) {
        return Math.floor(entryIndex / cardColumnCount)
      }
      if (magazine) {
        return magazine.indexByEntryId.get(entries[entryIndex]?.id) ?? 0
      }
      const rowIndex = editorialLayout
        ? (editorialLayout.rowIndexByEntryId.get(entries[entryIndex]?.id) ?? entryIndex)
        : entryIndex
      if (folded) {
        return folded.indices[rowIndex] ?? rowIndex
      }
      return isFoldPaired ? Math.floor(rowIndex / FOLD_PAIR) : rowIndex
    },
    [cardColumnCount, editorialLayout, entries, folded, isFoldPaired, isGrid, magazine],
  )
  const [scrollRootRevision, setScrollRootRevision] = useState(0)
  const cardColumnCountRef = useRef(1)
  const arrangementRef = useRef(ONE_BY_ONE)
  // Where the list was when a story opened beside it.
  const placeLeftRef = useRef(null)
  // The list width the current rows were laid out for. Between a resize and the ResizeObserver
  // callback that regroups the rows, the old rows are laid out at the new width.
  const layoutWidthRef = useRef(null)
  const scrollRootElementRef = useRef(null)
  const virtualizerRef = useRef(null)
  const visibleAnchorRef = useRef(null)
  // Where every story on screen stood at the last capture, by its id.
  const visibleOffsetsRef = useRef(new Map())
  // The places to restore, the best one first; the first whose story is still in the list is used.
  const pendingAnchorRef = useRef(null)
  // The story a new arrangement was built around, until the reader moves the list: it may stand
  // beside or below another story of its item now, and that one must not take its place.
  const heldAnchorRef = useRef(null)
  const captureFrameRef = useRef(null)
  const restoreFrameRef = useRef(null)
  const holdRef = useRef(null)
  // Scrolls to a story's row as the rows are arranged now.
  const showEntryRef = useRef(null)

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
    const offsets = new Map()
    for (const element of scrollRoot.querySelectorAll("[data-entry-id]")) {
      const elementRect = element.getBoundingClientRect()
      if (elementRect.bottom > rootRect.top && elementRect.top < rootRect.bottom) {
        const entryId = Number(element.dataset.entryId)
        if (!offsets.has(entryId)) {
          offsets.set(entryId, elementRect.top - rootRect.top)
        }
      }
    }
    if (offsets.size > 0) {
      const held = heldAnchorRef.current
      const heldOffset = offsets.get(held?.entryId)
      if (held) {
        held.offset ??= heldOffset
        if (heldOffset === undefined || Math.abs(heldOffset - held.offset) > HELD_SLACK) {
          heldAnchorRef.current = null
        }
      }
      const [entryId, offset] = heldAnchorRef.current
        ? [held.entryId, heldOffset]
        : offsets.entries().next().value
      const item = scrollRoot
        .querySelector(`[data-entry-id="${CSS.escape(entryId)}"]`)
        ?.closest(VIRTUAL_ITEM)
      visibleAnchorRef.current = {
        entryId,
        offset,
        itemOffset: item ? item.getBoundingClientRect().top - rootRect.top : offset,
        // An open story has rules of its own for the place.
        place: openCardIdState.get()
          ? null
          : notePlace(scrollRoot, visibleAnchorRef.current?.place, {
              height: globalThis.innerHeight,
              scopeKey,
              width: globalThis.innerWidth,
            }),
      }
      visibleOffsetsRef.current = offsets
    }

    return visibleAnchorRef.current
  }, [scopeKey, scrollRootRef])

  // Puts the noted headline back at its height in each frame while the new rows are measured.
  const holdPlace = useCallback(
    (place) => {
      holdRef.current?.abort()
      const hold = new AbortController()
      const { signal } = hold
      holdRef.current = hold
      place.isMoving = true
      place.isHeld = true
      // What the reader does next ends it.
      for (const input of SCROLL_INPUTS) {
        globalThis.addEventListener(input, () => hold.abort(), { passive: true, signal })
      }
      let frame = null
      let frames = 0
      signal.addEventListener("abort", () => {
        cancelFrame(frame)
        place.isMoving = false
      })
      const step = () => {
        const scroller = scrollRootElementRef.current ?? scrollRootRef.current
        frames += 1
        if (frames === HOLD_FRAMES) {
          hold.abort()
          return
        }
        // The rows can be laid out again after the jump to the story (a page's height changed).
        if (!putBack(scroller, place) && frames % HOLD_RETRY === 0) {
          announcePageScroll(scroller)
          showEntryRef.current?.(place.entryId)
        }
        frame = requestFrame(step)
      }
      frame = requestFrame(step)
    },
    [scrollRootRef],
  )

  const setScrollRoot = useCallback(
    (element) => {
      setRefValue(scrollRootRef, element)

      if (!element || element === scrollRootElementRef.current) {
        return
      }

      pendingAnchorRef.current = [visibleAnchorRef.current].filter(Boolean)
      scrollRootElementRef.current = element
      setScrollRootRevision((revision) => revision + 1)
    },
    [scrollRootRef],
  )

  const scheduleAnchorCapture = useCallback(() => {
    if (captureFrameRef.current !== null) {
      return
    }

    let framesLeft = ROWS_FRAMES
    const capture = () => {
      captureVisibleAnchor()
      // Until the first rows are there: the next reason to look may be the tap on one of them.
      framesLeft -= 1
      const isEmpty = framesLeft > 0 && !scrollRootRef.current?.querySelector("[data-entry-id]")
      captureFrameRef.current = isEmpty ? requestFrame(capture) : null
    }
    captureFrameRef.current = requestFrame(capture)
  }, [captureVisibleAnchor, scrollRootRef])

  useLayoutEffect(() => {
    const scrollRoot = scrollRootElementRef.current ?? scrollRootRef.current
    const layoutElement = getLayoutElement(scrollRoot)
    if (!layoutElement) {
      return
    }

    const updateColumnCount = () => {
      const {
        columns: nextColumnCount,
        fold,
        tiles = true,
        width,
      } = getLayoutMetrics(layoutElement, layout)
      setFitsTiles(tiles)
      setFoldGrid((current) =>
        FOLD_MEASURES.every((measure) => current?.[measure] === fold?.[measure]) ? current : fold,
      )
      // Rows regroup into other columns, or pair up across the fold and part again.
      const isPaired = Boolean(fold) && !GRID_LAYOUTS.has(layout) && layout !== MAGAZINE
      const arrangement = `${nextColumnCount}|${isPaired}`
      const previous = arrangementRef.current
      arrangementRef.current = arrangement
      // The window has another shape (the phone folded or unfolded): the reader's story stays. A
      // window that only turned keeps its place as the rows arrange it.
      const place = visibleAnchorRef.current?.place
      const { innerHeight, innerWidth } = globalThis
      const isReshaped = Boolean(place) && !openCardIdState.get() && place.width !== innerWidth
      const isFolding = isReshaped && (innerWidth !== place.height || innerHeight !== place.width)
      if (isFolding) {
        Object.assign(place, { height: innerHeight, width: innerWidth })
        holdPlace(place)
      } else if (isReshaped) {
        visibleAnchorRef.current.place = null
      }
      if (previous !== arrangement) {
        const opened = getOpenedAnchor(scrollRoot, visibleOffsetsRef.current)
        const visible = visibleAnchorRef.current ?? captureVisibleAnchor()
        const left = placeLeftRef.current
        if (opened && previous !== ONE_BY_ONE) {
          placeLeftRef.current = {
            arrangement: previous,
            layout,
            openedId: opened.entryId,
            visible,
            widthBeside: width,
          }
        }
        // Closing the story brings the list back exactly where it was, unless the reader left that
        // place: scrolled away from the story beside it, went on to others, or closed it on a
        // window of another shape.
        const isBack =
          !opened &&
          left?.visible &&
          left.arrangement === arrangement &&
          left.layout === layout &&
          left.widthBeside === layoutWidthRef.current &&
          visibleOffsetsRef.current.has(left.openedId)
        pendingAnchorRef.current = [
          // Brings its row on screen, for `holdPlace` to set the headline's height.
          isFolding && { entryId: place.entryId, offset: 0 },
          isBack && { entryId: left.visible.entryId, exact: true, offset: left.visible.itemOffset },
          opened,
          visible,
          // The story it would go by may be gone by now, muted or read: any other on screen does.
          ...[...visibleOffsetsRef.current].map(([entryId, offset]) => ({ entryId, offset })),
        ].filter(Boolean)
        if (!opened) {
          placeLeftRef.current = null
        }
        cardColumnCountRef.current = nextColumnCount
        setCardColumnCount(nextColumnCount)
      }
      layoutWidthRef.current = width
    }

    updateColumnCount()
    scheduleAnchorCapture()
    // The header folds and unfolds after the last scroll event, and a fold's heights are counted from
    // it: they are read again when its transition ends.
    const column = layoutElement.closest(".entry-col")
    column?.addEventListener("transitionend", scheduleAnchorCapture)

    if (typeof globalThis.ResizeObserver === "function") {
      const resizeObserver = new globalThis.ResizeObserver(updateColumnCount)
      resizeObserver.observe(layoutElement)
      return () => {
        resizeObserver.disconnect()
        column?.removeEventListener("transitionend", scheduleAnchorCapture)
      }
    }

    globalThis.addEventListener?.("resize", updateColumnCount)
    return () => {
      globalThis.removeEventListener?.("resize", updateColumnCount)
      column?.removeEventListener("transitionend", scheduleAnchorCapture)
    }
  }, [
    captureVisibleAnchor,
    holdPlace,
    layout,
    scheduleAnchorCapture,
    scrollRootRef,
    scrollRootRevision,
  ])

  const previousStructureRef = useRef(null)

  useLayoutEffect(() => {
    const previousStructure = previousStructureRef.current
    const currentStructure = {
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
        (GRID_LAYOUTS.has(previousStructure.layout) || isGrid || isMagazine)) ||
      (previousStructure.editorialWidth !== editorialWidth && isEditorial)
    const scrollRootChanged = previousStructure.scrollRootRevision !== scrollRootRevision
    const foldPairingChanged = previousStructure.isFoldPaired !== isFoldPaired

    if (!layoutChanged && !cardColumnCountChanged && !scrollRootChanged && !foldPairingChanged) {
      pendingAnchorRef.current = null
      scheduleAnchorCapture()
      return
    }

    const indexById = new Map(entries.map((entry, index) => [Number(entry.id), index]))
    const anchor = [...(pendingAnchorRef.current ?? []), visibleAnchorRef.current].find(
      (candidate) => candidate && indexById.has(candidate.entryId),
    )
    pendingAnchorRef.current = null
    if (!anchor) {
      scheduleAnchorCapture()
      return
    }
    const entryIndex = indexById.get(anchor.entryId)

    const virtualIndex = toVirtualIndex(entryIndex)
    // Never target above the scroller's top: a partially visible anchor is restored to the top,
    // where it stays mounted and on screen at the new width (see anchor-restore.js). Only a list
    // that takes back the very layout it had may start in the middle of an item.
    const offset = anchor.exact
      ? -anchor.offset
      : resolveAnchorRestoreOffset(anchor.itemOffset ?? anchor.offset)
    heldAnchorRef.current = { entryId: anchor.entryId, offset: null }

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
      announcePageScroll(scrollRootElementRef.current)
      if (anchor.isOpened && virtualIndex === 0) {
        // The first story stands under the whole header, or behind it as its cover.
        virtualizerRef.current?.scrollTo(0)
        scheduleAnchorCapture()
        return
      }
      // The bar's height only now: in the narrower list its pills can wrap, and the name take a line
      // of its own.
      const room = anchor.isOpened ? getHeaderRoom(scrollRootElementRef.current) : 0
      virtualizerRef.current?.scrollToIndex(virtualIndex, {
        align: "start",
        offset: room ? Math.min(offset, -room) : offset,
      })
      scheduleAnchorCapture()
    })
  }, [
    cardColumnCount,
    editorialWidth,
    entries,
    isEditorial,
    isFoldPaired,
    isGrid,
    isMagazine,
    layout,
    scheduleAnchorCapture,
    scrollRootRevision,
    toVirtualIndex,
  ])

  useLayoutEffect(() => {
    showEntryRef.current = (entryId) => {
      const index = entries.findIndex((entry) => Number(entry.id) === entryId)
      if (index !== -1) {
        virtualizerRef.current?.scrollToIndex(toVirtualIndex(index), { align: "start" })
      }
    }
  }, [entries, toVirtualIndex])

  useEffect(
    () => () => {
      if (captureFrameRef.current !== null) {
        cancelFrame(captureFrameRef.current)
      }
      if (restoreFrameRef.current !== null) {
        restoreFrameRef.current.cancelled = true
      }
      holdRef.current?.abort()
    },
    [],
  )

  const virtualItems = useMemo(() => {
    if (isGrid) {
      return groupEntriesIntoRows(entries, cardColumnCount)
    }
    if (magazine) {
      return magazine.items
    }
    if (folded) {
      return folded.items
    }
    const rows = editorialLayout ? editorialLayout.rows : entries
    return isFoldPaired ? groupEntriesIntoRows(rows, FOLD_PAIR) : rows
  }, [cardColumnCount, editorialLayout, entries, folded, isFoldPaired, isGrid, magazine])
  const scrollRootKey = Math.max(0, scrollRootRevision - 1)
  const baseLayoutKey =
    isGrid || isMagazine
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
    isMagazine,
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
