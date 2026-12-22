import { Button, Dropdown, Menu, Notification, Popconfirm, Popover } from "@arco-design/web-react"
import { IconCheck, IconClockCircle, IconRefresh, IconUndo } from "@arco-design/web-react/icon"
import { useStore } from "@nanostores/react"
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react"
import { useNavigate } from "react-router"

import { markEntriesAsReadInBatches, updateEntriesStatusInBatches } from "@/apis"
import ArticleStatusFilter from "@/components/Article/ArticleStatusFilter"
import AccessibleModal from "@/components/ui/AccessibleModal"
import CustomTooltip from "@/components/ui/CustomTooltip"
import { polyglotState } from "@/hooks/useLanguage"
import useRefreshCounts from "@/hooks/useRefreshCounts"
import useWindowClass from "@/hooks/useWindowClass"
import { haptic } from "@/platform/bridge"
import articleListEmptyState from "@/store/articleListEmptyState"
import articleListLoadPhaseState from "@/store/articleListLoadPhaseState"
import {
  contentState,
  invalidateArticleList,
  setActiveContent,
  setEntries,
  setTotal,
} from "@/store/contentState"
import {
  getDataSessionRevision,
  isEntryScopeFullyVisible,
  visibleCategoriesState,
  visibleFeedsState,
} from "@/store/dataState"
import {
  markAllReadMovedState,
  markAllReadRestoreRequestState,
  setMarkAllReadMoved,
} from "@/store/markAllReadPositionState"
import { settingsState, updateSettings } from "@/store/settingsState"
import {
  AGE_BASED_READ_PRESETS,
  getAgeReadConfirmationBoundaries,
  markAgeBasedUnreadEntriesAsRead,
} from "@/utils/age-based-mark-read"
import { hasArticleListFilters } from "@/utils/article-list-filters"
import createArticleListRequestKey from "@/utils/article-list-request-key"
import { createBulkReadFeedback, getBulkReadScopeLabel } from "@/utils/bulk-read-feedback"
import { get24HoursAgoTimestamp } from "@/utils/date"
import { runEntryMutation } from "@/utils/entry-mutation-state"
import {
  clampFloatingPosition,
  createFloatingPositionBounds,
  hasClearFloatingPosition,
  migrateFloatingPositionPreference,
  readFloatingPositionPreference,
  readVisibleViewport,
  resolveFloatingPosition,
  serializeFloatingPosition,
} from "@/utils/floating-mark-all-position"
import { startLongPress } from "@/utils/long-press"
import {
  getMarkAllReadUndoNotificationId,
  MARK_ALL_READ_UNDO_DURATION_MS,
  markAllReadOperationCoordinator,
  markAllReadUndoActions,
  performCoordinatedMarkAllReadUndo,
  UNDO_BUTTON_CLASS_NAME,
  UNDO_SNACKBAR_CLASS_NAME,
} from "@/utils/mark-all-read-undo"
import reconcileEntriesAfterMarkRead from "@/utils/reconcile-entries-after-mark-read"
import { getNextUnreadSource } from "@/utils/source-navigation"
import "./FooterPanel.css"

const updateEntriesAsRead = (entryIds) => {
  const { activeContent } = contentState.get()
  const { showStatus } = settingsState.get()
  const markedEntryIds = new Set(entryIds)
  if (activeContent && markedEntryIds.has(activeContent.id)) {
    setActiveContent({ ...activeContent, status: "read" })
  }
  setEntries((prev) => reconcileEntriesAfterMarkRead(prev, markedEntryIds, showStatus))
}

const MARK_ALL_READ_POSITION_STORAGE_KEY = "newsflux:ux-reach-01:mark-all-read-position"
// Phones: the pill may slide anywhere along the bottom (either thumb) but rise at most this far
// above its docked place. Higher up it would park over the stories being read, where no scroll
// position could ever uncover the text under it.
const COMPACT_MAX_LIFT_PX = 96
// Room under the last row for the docked pill: 16px gap + 48px pill + 16px gap (ArticleList.css).
const DOCKED_END_SPACE_PX = 80
const END_SPACE_PROPERTY = "--nf-mark-all-end-space"
// The other list controls the moved pill must never cover: the rail beside the list (as one column,
// since its buttons recentre when the pill leaves it), the list header with Search and options, and
// the footer's Mark older, filters and Refresh. The header's controls are also kept one by one
// (readListHeaderControlRects), for the layouts where the header is not a single box.
const LIST_CONTROL_SELECTORS = [
  ".list-control-rail",
  ".search-and-sort-bar",
  ".entry-panel:not(.entry-panel-rail) > :not(.mark-all-read-floating)",
]
// The list header's own controls, whatever the layout draws there: the title picker, the status
// filters (Unread, All, Starred), Search and the options. In the rail layout the header is the top
// of the list's scroll content, not one box, so its controls are found one by one.
const LIST_HEADER_CONTAINER_SELECTORS = [
  ".search-and-sort-bar",
  ".list-header-overlay",
  ".list-title-row",
  ".list-hero",
  ".list-pill-bar",
]
const INTERACTIVE_SELECTORS = [
  "a[href]",
  "button",
  "input:not([type=hidden])",
  "select",
  "textarea",
  "label",
  "summary",
  "[role=button]",
  "[role=link]",
  "[role=tab]",
  "[role=radio]",
  "[role=checkbox]",
  "[role=switch]",
  "[role=combobox]",
  "[role=menuitem]",
  "[tabindex]:not([tabindex='-1'])",
]
const LIST_HEADER_CONTROL_SELECTOR = LIST_HEADER_CONTAINER_SELECTORS.flatMap((container) =>
  INTERACTIVE_SELECTORS.map((control) => `${container} ${control}`),
).join(",")
// How far the element's scroll containers have carried it from the place it has with the list at
// the top, where a reload, a new list or a scroll back up shows it again. A scroller is counted only
// when the element moves with it: a sticky box (the rail layout's filters) stays pinned in its
// scroller, and a fixed one in the window, so getBoundingClientRect already gives where they are.
const readScrollOffset = (element) => {
  let x = 0
  let y = 0
  let pinned = false
  for (let node = element; node?.parentElement; node = node.parentElement) {
    const { position } = globalThis.getComputedStyle(node)
    if (position === "fixed") {
      break
    }
    if (position === "sticky") {
      pinned = true
    }
    const parent = node.parentElement
    if (parent.scrollTop || parent.scrollLeft) {
      if (pinned) {
        // The scroller the sticky box is pinned in; the ones above it still carry it.
        pinned = false
        continue
      }
      x += parent.scrollLeft
      y += parent.scrollTop
    }
  }
  return { x, y }
}
const isRendered = (element) =>
  typeof element.checkVisibility === "function"
    ? element.checkVisibility({ visibilityProperty: true })
    : globalThis.getComputedStyle(element).visibility !== "hidden"
const readListHeaderControlRects = (floatingControl) => {
  const rects = []
  for (const element of globalThis.document.querySelectorAll(LIST_HEADER_CONTROL_SELECTOR)) {
    if (floatingControl?.contains(element) || element.contains(floatingControl)) {
      continue
    }
    const { left, top, right, bottom, width, height } = element.getBoundingClientRect()
    if (width <= 0 || height <= 0 || !isRendered(element)) {
      continue
    }
    // Where the control is now, and, when the list's scrolling has carried it away, where it is
    // again with the list back at the top.
    rects.push({ left, top, right, bottom })
    const offset = readScrollOffset(element)
    if (offset.x !== 0 || offset.y !== 0) {
      rects.push({
        left: left + offset.x,
        top: top + offset.y,
        right: right + offset.x,
        bottom: bottom + offset.y,
      })
    }
  }
  return rects
}
const readListControlRects = (floatingControl) => {
  const rects = readListHeaderControlRects(floatingControl)
  for (const element of globalThis.document.querySelectorAll(LIST_CONTROL_SELECTORS.join(","))) {
    if (floatingControl?.contains(element)) {
      continue
    }
    const { left, top, right, bottom, width, height } = element.getBoundingClientRect()
    if (width <= 0 || height <= 0) {
      continue
    }
    if (element.matches(".list-control-rail")) {
      // The rail's own box is padded around its buttons: keep the column the buttons span, over
      // the rail's whole height, so the gap is measured from the buttons themselves.
      const buttons = [...element.querySelectorAll(".arco-btn")]
        .filter((button) => !floatingControl?.contains(button))
        .map((button) => button.getBoundingClientRect())
        .filter((rect) => rect.width > 0 && rect.height > 0)
      if (buttons.length > 0) {
        rects.push({
          left: Math.min(...buttons.map((rect) => rect.left)),
          top,
          right: Math.max(...buttons.map((rect) => rect.right)),
          bottom,
        })
        continue
      }
    }
    rects.push({ left, top, right, bottom })
  }
  return rects
}
const readPositionPreference = () => {
  try {
    return readFloatingPositionPreference(
      globalThis.localStorage.getItem(MARK_ALL_READ_POSITION_STORAGE_KEY),
    )
  } catch {
    return null
  }
}
const MarkAllReadButton = ({
  compact = false,
  disabled,
  from,
  hidden = false,
  id,
  loading,
  onConfirm,
}) => {
  const { polyglot } = useStore(polyglotState)
  const { skipMarkAllReadConfirmation } = useStore(settingsState, {
    keys: ["skipMarkAllReadConfirmation"],
  })

  const isHidden = hidden || from === "history"
  const markAllReadLabel = polyglot.t("article_list.mark_all_as_read_tooltip")
  const positionHelp = polyglot.t("article_list.mark_all_as_read_position_help")
  const resetPositionLabel = polyglot.t("article_list.mark_all_as_read_reset_position")
  const positionActionsLabel = polyglot.t("article_list.mark_all_as_read_position_actions")
  const moveHint = polyglot.t("article_list.mark_all_as_read_move_hint")
  const isMoved = useStore(markAllReadMovedState)
  const restoreRequest = useStore(markAllReadRestoreRequestState)
  const [confirmVisible, setConfirmVisible] = useState(false)
  const [positionActionsVisible, setPositionActionsVisible] = useState(false)
  const [isFloating, setIsFloating] = useState(false)
  const [position, setPosition] = useState(null)
  const triggerRef = useRef(null)
  const floatingControlRef = useRef(null)
  const restorePositionButtonRef = useRef(null)
  const floatingPositionRef = useRef(null)
  const isFloatingRef = useRef(false)
  const pointerDragRef = useRef(null)
  const longPressRef = useRef(null)
  const positionActionsOpenedAtRef = useRef(0)
  const [isMoving, setIsMoving] = useState(false)
  const suppressNextClickRef = useRef(false)
  const suppressClickTimerRef = useRef(null)
  const getScopedListIdentity = useCallback(
    () =>
      JSON.stringify([
        createArticleListRequestKey({
          content: contentState.get(),
          settings: settingsState.get(),
          info: { from, id },
        }),
        getDataSessionRevision(),
      ]),
    [from, id],
  )
  const scopedListIdentity = getScopedListIdentity()
  const [pendingFocusReturn, setPendingFocusReturn] = useState(null)

  const getFloatingBounds = useCallback(() => {
    const control = floatingControlRef.current
    if (!control) {
      return null
    }

    const actionButton = control.querySelector(".mark-all-read-action")
    if (!actionButton) {
      return null
    }

    const rect = actionButton.getBoundingClientRect()
    const style = globalThis.getComputedStyle(control)
    const readSafeArea = (side) =>
      Number.parseFloat(style.getPropertyValue(`--mark-all-safe-${side}`)) || 0

    const mediumNavigation = globalThis.document.querySelector(".medium-navigation-rail")
    const compactNavigation = globalThis.document.querySelector(".compact-nav-bar")
    const desktopSidebar = globalThis.document.querySelector(".desktop-sidebar-slot .sidebar")
    const mediumNavigationRight = mediumNavigation?.getBoundingClientRect().right ?? 0
    const desktopSidebarRight = desktopSidebar?.getBoundingClientRect().right ?? 0
    const compactNavigationHeight = compactNavigation?.getBoundingClientRect().height ?? 0
    const safeBottom = readSafeArea("bottom")
    // The visible area, not the layout viewport: on iOS the keyboard shrinks only the former, and
    // a pill clamped to innerHeight would rest behind it.
    const viewport = readVisibleViewport()

    return createFloatingPositionBounds({
      viewportWidth: viewport.width,
      viewportHeight: viewport.height,
      viewportTop: viewport.top,
      viewportLeft: viewport.left,
      controlWidth: Math.max(48, rect.width),
      controlHeight: Math.max(48, rect.height),
      safeArea: {
        top: readSafeArea("top"),
        right: readSafeArea("right"),
        bottom: Math.max(safeBottom, compactNavigationHeight),
        left: Math.max(readSafeArea("left"), mediumNavigationRight, desktopSidebarRight),
      },
      ...(compact ? { maxLift: COMPACT_MAX_LIFT_PX } : {}),
      obstacles: readListControlRects(control),
      obstacleGap: globalThis.matchMedia?.("(any-pointer: coarse)").matches ? 8 : 4,
      ...(rect.width > 0 && rect.height > 0
        ? { footprint: { width: rect.width, height: rect.height } }
        : {}),
    })
  }, [compact])

  const applyFloatingPosition = useCallback((nextPosition) => {
    const { current } = floatingPositionRef
    if (
      current === nextPosition ||
      (current && nextPosition && current.x === nextPosition.x && current.y === nextPosition.y)
    ) {
      return
    }
    floatingPositionRef.current = nextPosition
    setPosition(nextPosition)
  }, [])

  const setFloatingMode = useCallback(
    (nextPosition) => {
      isFloatingRef.current = true
      setIsFloating(true)
      applyFloatingPosition(nextPosition)
    },
    [applyFloatingPosition],
  )

  const resetToDocked = useCallback(() => {
    pointerDragRef.current = null
    longPressRef.current?.cancel()
    setIsMoving(false)
    setMarkAllReadMoved(false)
    isFloatingRef.current = false
    setIsFloating(false)
    applyFloatingPosition(null)
    setPositionActionsVisible(false)
    try {
      globalThis.localStorage.removeItem(MARK_ALL_READ_POSITION_STORAGE_KEY)
    } catch {
      // The live layout remains the docked source of truth when storage is unavailable.
    }
    globalThis.requestAnimationFrame(() => triggerRef.current?.focus({ preventScroll: true }))
  }, [applyFloatingPosition])

  const persistFloatingPosition = useCallback(
    (nextPosition) => {
      const bounds = getFloatingBounds()
      if (!bounds) {
        return
      }

      const preference = serializeFloatingPosition(nextPosition, bounds)
      // Show the place that was saved: the list may have scrolled under a held pill, so the
      // controls it keeps clear of are not where they were when it last moved.
      setFloatingMode(resolveFloatingPosition(preference, bounds))
      setMarkAllReadMoved(true)
      try {
        globalThis.localStorage.setItem(
          MARK_ALL_READ_POSITION_STORAGE_KEY,
          JSON.stringify(preference),
        )
      } catch {
        // Local placement is optional; blocked storage must not affect Mark All.
      }
    },
    [getFloatingBounds, setFloatingMode],
  )

  const cancelPointerDrag = useCallback(
    (eventOrPointerId) => {
      const pointerId =
        typeof eventOrPointerId === "number" ? eventOrPointerId : eventOrPointerId.pointerId
      const drag = pointerDragRef.current
      if (!drag || drag.pointerId !== pointerId) {
        return
      }

      pointerDragRef.current = null
      setIsMoving(false)
      if (drag.wasFloating) {
        applyFloatingPosition(drag.origin)
      } else {
        isFloatingRef.current = false
        setIsFloating(false)
        applyFloatingPosition(null)
      }
      suppressNextClickRef.current = true
      if (suppressClickTimerRef.current !== null) {
        globalThis.clearTimeout(suppressClickTimerRef.current)
      }
      suppressClickTimerRef.current = globalThis.setTimeout(() => {
        suppressNextClickRef.current = false
        suppressClickTimerRef.current = null
      }, 500)
    },
    [applyFloatingPosition],
  )

  useEffect(() => {
    if (!isHidden) {
      return
    }
    const activeDrag = pointerDragRef.current
    const frame = globalThis.requestAnimationFrame(() => {
      setPositionActionsVisible(false)
      if (activeDrag) {
        cancelPointerDrag(activeDrag.pointerId)
      }
    })
    return () => globalThis.cancelAnimationFrame(frame)
  }, [cancelPointerDrag, isHidden])

  useLayoutEffect(() => {
    const reconcilePosition = () => {
      const activeDrag = pointerDragRef.current
      if (activeDrag) {
        cancelPointerDrag(activeDrag.pointerId)
      }

      let storedPosition = readPositionPreference()
      setMarkAllReadMoved(Boolean(storedPosition))
      if (!storedPosition) {
        if (isFloatingRef.current) {
          isFloatingRef.current = false
          setIsFloating(false)
          applyFloatingPosition(null)
        }
        return
      }

      const bounds = getFloatingBounds()
      if (!bounds) {
        return
      }

      if (storedPosition.version === 1) {
        // A v1 place was a fraction of the whole window's height: convert it once, against the
        // bounds it is first read with, and keep the v2 value so later resizes never reinterpret it.
        const migrated = migrateFloatingPositionPreference(storedPosition, bounds)
        try {
          globalThis.localStorage.setItem(
            MARK_ALL_READ_POSITION_STORAGE_KEY,
            JSON.stringify(migrated),
          )
        } catch {
          // Unsaved, the v1 value is converted again next time, to the same place.
        }
        storedPosition = migrated
      }

      if (!hasClearFloatingPosition(bounds)) {
        // No room clear of the other controls in this window: rest docked, keep the saved place.
        if (isFloatingRef.current) {
          isFloatingRef.current = false
          setIsFloating(false)
          applyFloatingPosition(null)
        }
        return
      }

      setFloatingMode(resolveFloatingPosition(storedPosition, bounds))
    }

    let resizeFrame = null
    const handleResize = () => {
      reconcilePosition()
      if (resizeFrame !== null) {
        globalThis.cancelAnimationFrame(resizeFrame)
      }
      resizeFrame = globalThis.requestAnimationFrame(() => {
        resizeFrame = null
        reconcilePosition()
      })
    }

    // The panel remounts when the window crosses into or out of the rail layout, after the resize
    // event already fired: reconcile again next frame, once the navigation has its final size.
    handleResize()
    globalThis.addEventListener("resize", handleResize)
    // iOS opens the keyboard by shrinking only the visual viewport; window gets no resize then.
    const { visualViewport } = globalThis
    visualViewport?.addEventListener("resize", handleResize)
    // Scrolling the list moves the controls the pill keeps clear of: the filters pin to the top
    // of the list, then sit lower again with the list back at the top. Keep the saved place
    // against where they are now, once a frame, unless a finger or the mouse is moving the pill.
    let scrollFrame = null
    const handleScroll = () => {
      if (scrollFrame !== null || !isFloatingRef.current) {
        return
      }
      scrollFrame = globalThis.requestAnimationFrame(() => {
        scrollFrame = null
        if (isFloatingRef.current && !pointerDragRef.current) {
          reconcilePosition()
        }
      })
    }
    globalThis.document.addEventListener("scroll", handleScroll, { capture: true, passive: true })
    return () => {
      globalThis.removeEventListener("resize", handleResize)
      visualViewport?.removeEventListener("resize", handleResize)
      globalThis.document.removeEventListener("scroll", handleScroll, { capture: true })
      if (resizeFrame !== null) {
        globalThis.cancelAnimationFrame(resizeFrame)
      }
      if (scrollFrame !== null) {
        globalThis.cancelAnimationFrame(scrollFrame)
      }
      if (suppressClickTimerRef.current !== null) {
        globalThis.clearTimeout(suppressClickTimerRef.current)
      }
    }
  }, [applyFloatingPosition, cancelPointerDrag, getFloatingBounds, setFloatingMode])

  // The list ends with room for the pill wherever it rests (docked or moved), so the last row can
  // always scroll clear of it. ArticleList's end spacer reads this property.
  useLayoutEffect(() => {
    const root = globalThis.document.documentElement
    const actionButton = floatingControlRef.current?.querySelector(".mark-all-read-action")
    if (!compact || isHidden || !actionButton) {
      root.style.removeProperty(END_SPACE_PROPERTY)
      return
    }

    const compactNavigation = globalThis.document.querySelector(".compact-nav-bar")
    // Layout-viewport coordinates on both sides: the list and the fixed pill share that box, even
    // while the keyboard narrows what is visible (the pill's bounds follow the visual viewport).
    const listBottom =
      globalThis.innerHeight - (compactNavigation?.getBoundingClientRect().height ?? 0)
    const space = Math.ceil(listBottom - actionButton.getBoundingClientRect().top + 16)
    root.style.setProperty(END_SPACE_PROPERTY, `${Math.max(DOCKED_END_SPACE_PX, space)}px`)
    return () => root.style.removeProperty(END_SPACE_PROPERTY)
  }, [compact, isFloating, isHidden, position])

  const armClickSuppression = () => {
    suppressNextClickRef.current = true
    if (suppressClickTimerRef.current !== null) {
      globalThis.clearTimeout(suppressClickTimerRef.current)
    }
    suppressClickTimerRef.current = globalThis.setTimeout(() => {
      suppressNextClickRef.current = false
      suppressClickTimerRef.current = null
    }, 500)
  }

  // Press and hold on the control itself enters move mode; the finger then drags it.
  const beginMove = (pointerId, point) => {
    const actionButton = triggerRef.current
    const rect = actionButton?.getBoundingClientRect()
    const origin = isFloatingRef.current
      ? floatingPositionRef.current
      : rect && { x: rect.left, y: rect.top }
    if (!origin) {
      return
    }

    pointerDragRef.current = {
      pointerId,
      origin,
      wasFloating: isFloatingRef.current,
      startX: point.x,
      startY: point.y,
      moved: false,
    }
    // The release that ends the hold must not also activate Mark all.
    armClickSuppression()
    setIsMoving(true)
    haptic("light")
    try {
      actionButton.setPointerCapture(pointerId)
    } catch {
      cancelPointerDrag(pointerId)
    }
  }

  const handleActionPointerDown = (event) => {
    if (disabled || loading || event.button !== 0 || !event.isPrimary) {
      return
    }

    if (suppressClickTimerRef.current !== null) {
      globalThis.clearTimeout(suppressClickTimerRef.current)
      suppressClickTimerRef.current = null
    }
    suppressNextClickRef.current = false
    longPressRef.current?.cancel()
    const { pointerId } = event
    longPressRef.current = startLongPress({
      x: event.clientX,
      y: event.clientY,
      onLongPress: (point) => beginMove(pointerId, point),
    })
  }

  const handleActionPointerMove = (event) => {
    const drag = pointerDragRef.current
    if (!drag) {
      longPressRef.current?.move(event.clientX, event.clientY)
      return
    }
    if (drag.pointerId !== event.pointerId) {
      return
    }

    const deltaX = event.clientX - drag.startX
    const deltaY = event.clientY - drag.startY
    if (!drag.moved && Math.hypot(deltaX, deltaY) < 6) {
      return
    }

    drag.moved = true
    const bounds = getFloatingBounds()
    if (bounds) {
      setFloatingMode(
        clampFloatingPosition({ x: drag.origin.x + deltaX, y: drag.origin.y + deltaY }, bounds),
      )
    }
  }

  const openPositionActions = () => {
    positionActionsOpenedAtRef.current = Date.now()
    setPositionActionsVisible(true)
  }

  // The synthesized mouse events that trail a touch release land just after the popover opens and
  // read as an outside press; they must not close it again.
  const handlePositionActionsVisibleChange = (visible) => {
    if (!visible && Date.now() - positionActionsOpenedAtRef.current < 400) {
      return
    }
    setPositionActionsVisible(visible)
  }

  const finishPointerDrag = (event) => {
    longPressRef.current?.cancel()
    const drag = pointerDragRef.current
    if (!drag || drag.pointerId !== event.pointerId) {
      return
    }

    pointerDragRef.current = null
    setIsMoving(false)
    armClickSuppression()
    if (!drag.moved) {
      // Held without dragging: show how to move it, and Restore position when it was moved.
      openPositionActions()
      return
    }

    persistFloatingPosition(floatingPositionRef.current)
  }

  const handleActionPointerCancel = (event) => {
    longPressRef.current?.cancel()
    cancelPointerDrag(event)
  }

  // Once the hold has fired the finger belongs to the drag, not to scrolling the list.
  useEffect(() => {
    const trigger = triggerRef.current
    if (!trigger) {
      return
    }
    const blockScrollWhileMoving = (event) => {
      if (pointerDragRef.current) {
        event.preventDefault()
      }
    }
    trigger.addEventListener("touchmove", blockScrollWhileMoving, { passive: false })
    return () => trigger.removeEventListener("touchmove", blockScrollWhileMoving)
  }, [])

  const handleActionClick = (event) => {
    // The flag stays set (its timer clears it): Popconfirm's own click handler runs after this one
    // and reads it in handleVisibleChange.
    if (suppressNextClickRef.current && event.detail > 0) {
      event.preventDefault()
      event.stopPropagation()
      return
    }

    if (skipMarkAllReadConfirmation) {
      onConfirm()
    }
  }

  // The list options menu can ask the control to dock itself again.
  const handledRestoreRequestRef = useRef(restoreRequest)
  useEffect(() => {
    if (handledRestoreRequestRef.current === restoreRequest) {
      return
    }
    handledRestoreRequestRef.current = restoreRequest
    resetToDocked()
  }, [resetToDocked, restoreRequest])

  useEffect(() => {
    if (!positionActionsVisible) {
      return
    }

    const frame = globalThis.requestAnimationFrame(() =>
      restorePositionButtonRef.current?.focus({ preventScroll: true }),
    )
    return () => globalThis.cancelAnimationFrame(frame)
  }, [positionActionsVisible])

  const handlePositionActionsKeyDown = (event) => {
    if (event.key !== "Escape") {
      return
    }
    event.preventDefault()
    event.stopPropagation()
    setPositionActionsVisible(false)
    globalThis.requestAnimationFrame(() => triggerRef.current?.focus({ preventScroll: true }))
  }

  const handleActionKeyDown = (event) => {
    if (event.key === "Home") {
      event.preventDefault()
      event.stopPropagation()
      resetToDocked()
      return
    }

    if ((event.key === "F10" && event.shiftKey) || event.key === "ContextMenu") {
      event.preventDefault()
      event.stopPropagation()
      openPositionActions()
      return
    }

    if (!event.shiftKey || !event.key.startsWith("Arrow")) {
      return
    }

    const delta = {
      ArrowDown: { x: 0, y: 16 },
      ArrowLeft: { x: -16, y: 0 },
      ArrowRight: { x: 16, y: 0 },
      ArrowUp: { x: 0, y: -16 },
    }[event.key]
    const bounds = getFloatingBounds()
    const rect = triggerRef.current?.getBoundingClientRect()
    const currentPosition = isFloatingRef.current
      ? floatingPositionRef.current
      : rect && { x: rect.left, y: rect.top }
    if (!delta || !bounds || !currentPosition) {
      return
    }

    event.preventDefault()
    event.stopPropagation()
    const nextPosition = clampFloatingPosition(
      {
        x: currentPosition.x + delta.x,
        y: currentPosition.y + delta.y,
      },
      bounds,
    )
    setFloatingMode(nextPosition)
    persistFloatingPosition(nextPosition)
  }

  const handleVisibleChange = (visible) => {
    // The release of a long press is not a tap on Mark all.
    if (visible && suppressNextClickRef.current) {
      return
    }
    setConfirmVisible(visible)
  }

  const handleConfirm = async () => {
    const confirmedListIdentity = scopedListIdentity
    await onConfirm()
    setPendingFocusReturn(confirmedListIdentity)
  }

  // Wait for Arco to close and the async trigger to become enabled again.
  useEffect(() => {
    if (!pendingFocusReturn || confirmVisible || disabled || loading) {
      return
    }

    const frame = requestAnimationFrame(() => {
      const trigger = triggerRef.current
      if (
        trigger?.isConnected &&
        !trigger.disabled &&
        getScopedListIdentity() === pendingFocusReturn &&
        document.activeElement !== trigger
      ) {
        trigger.focus({ preventScroll: true })
      }
      setPendingFocusReturn(null)
    })

    return () => cancelAnimationFrame(frame)
  }, [
    confirmVisible,
    disabled,
    getScopedListIdentity,
    loading,
    pendingFocusReturn,
    scopedListIdentity,
  ])

  const positionKeyboardShortcuts =
    "Shift+ArrowUp Shift+ArrowDown Shift+ArrowLeft Shift+ArrowRight Shift+F10 ContextMenu Home"
  const button = (
    <CustomTooltip mini content={markAllReadLabel}>
      <span className="footer-button-slot">
        <Button
          ref={triggerRef}
          aria-busy={loading}
          aria-describedby="mark-all-read-position-help"
          aria-expanded={skipMarkAllReadConfirmation ? undefined : confirmVisible}
          aria-keyshortcuts={positionKeyboardShortcuts}
          aria-label={markAllReadLabel}
          className={`mark-all-read-action ${compact ? "mark-all-read-compact-button" : "nf-glass-control"}${isMoving ? " mark-all-read-action--moving" : ""}`}
          disabled={disabled || loading}
          icon={<IconCheck aria-hidden="true" />}
          loading={loading}
          shape="circle"
          onClick={handleActionClick}
          onContextMenu={(event) => event.preventDefault()}
          onKeyDown={handleActionKeyDown}
          onLostPointerCapture={cancelPointerDrag}
          onPointerCancel={handleActionPointerCancel}
          onPointerDown={handleActionPointerDown}
          onPointerMove={handleActionPointerMove}
          onPointerUp={finishPointerDrag}
        />
      </span>
    </CustomTooltip>
  )

  const confirmationWrappedButton = skipMarkAllReadConfirmation ? (
    button
  ) : (
    <Popconfirm
      autoFocus
      focusLock
      cancelText={polyglot.t("search.cancel")}
      className="mark-all-read-popconfirm"
      disabled={disabled || loading}
      okText={polyglot.t("sidebar.context_menu.mark_all_as_read")}
      popupVisible={confirmVisible}
      title={polyglot.t("article_list.mark_all_as_read_confirm")}
      triggerProps={{
        boundaryDistance: { bottom: 8, left: 8, right: 8, top: 8 },
      }}
      onOk={handleConfirm}
      onVisibleChange={handleVisibleChange}
    >
      {button}
    </Popconfirm>
  )

  return (
    <div
      ref={floatingControlRef}
      aria-hidden={isHidden || undefined}
      className={`mark-all-read-floating${isFloating ? " mark-all-read-floating--active" : ""}${compact ? " mark-all-read-floating--compact" : ""}`}
      style={{
        ...(isFloating && position ? { left: `${position.x}px`, top: `${position.y}px` } : {}),
        visibility: isHidden ? "hidden" : undefined,
        pointerEvents: isHidden ? "none" : undefined,
      }}
    >
      <span className="visually-hidden" id="mark-all-read-position-help">
        {positionHelp}
      </span>
      <span className="mark-all-read-floating-trigger">
        {confirmationWrappedButton}
        <Popover
          className="mark-all-read-position-popover"
          getPopupContainer={() => document.body}
          popupVisible={positionActionsVisible && !isHidden}
          position="top"
          trigger={[]}
          triggerProps={{ escToClose: true }}
          content={
            <div
              aria-label={positionActionsLabel}
              className="mark-all-read-position-actions"
              role="group"
              onKeyDownCapture={handlePositionActionsKeyDown}
            >
              <p className="mark-all-read-position-hint">{moveHint}</p>
              {isMoved && (
                <Button
                  ref={restorePositionButtonRef}
                  className="mark-all-read-restore-position"
                  htmlType="button"
                  icon={<IconUndo aria-hidden="true" />}
                  type="text"
                  onClick={resetToDocked}
                >
                  {resetPositionLabel}
                </Button>
              )}
            </div>
          }
          onVisibleChange={handlePositionActionsVisibleChange}
        >
          {/* Anchor only: the popover opens above the control after a long press. */}
          <span aria-hidden="true" className="mark-all-read-popover-anchor" />
        </Popover>
      </span>
    </div>
  )
}

const FooterPanel = ({
  agePresetDays,
  getEntries,
  info,
  refreshArticleList,
  bulkOperationsDisabled = false,
  // Rail windows: Content renders the panel inside the list's control rail, as round buttons.
  rail = false,
  onAgePresetDaysChange: setAgePresetDays,
  onMarkAllReadJumpPendingChange,
}) => {
  const { from: source, id: sourceId } = info
  const { isArticleListReady } = useStore(contentState, { keys: ["isArticleListReady"] })
  const { activeContent } = useStore(contentState, { keys: ["activeContent"] })
  const { isCompact } = useWindowClass()
  const isListEmpty = useStore(articleListEmptyState)?.phase === "empty"
  // Mark all as read acts on a loaded list: not on a failed or still-loading first load.
  const listLoadPhase = useStore(articleListLoadPhaseState)
  const isListLoaded = listLoadPhase === "ready"
  const [markingAllRead, setMarkingAllRead] = useState(false)
  const markingAllReadRef = useRef(false)
  const [markingOlderRead, setMarkingOlderRead] = useState(false)
  const markingOlderReadRef = useRef(false)
  const [ageMenuVisible, setAgeMenuVisible] = useState(false)
  const ageMenuTriggerRef = useRef(null)
  const listScopeRef = useRef({ from: source, id: sourceId })

  useEffect(() => {
    if (!ageMenuVisible) {
      return
    }

    const handleAgeMenuEscape = (event) => {
      if (event.key !== "Escape" || event.defaultPrevented) {
        return
      }

      event.preventDefault()
      setAgeMenuVisible(false)
      requestAnimationFrame(() => ageMenuTriggerRef.current?.focus({ preventScroll: true }))
    }

    document.addEventListener("keydown", handleAgeMenuEscape)
    return () => document.removeEventListener("keydown", handleAgeMenuEscape)
  }, [ageMenuVisible])

  useEffect(() => {
    if (
      listScopeRef.current.from !== source ||
      String(listScopeRef.current.id ?? "") !== String(sourceId ?? "")
    ) {
      onMarkAllReadJumpPendingChange?.(null)
    }
    listScopeRef.current = { from: source, id: sourceId }
  }, [onMarkAllReadJumpPendingChange, source, sourceId])
  const { markAllReadJumpToNext, showStatus } = useStore(settingsState, {
    keys: ["markAllReadJumpToNext", "showStatus"],
  })
  const { polyglot } = useStore(polyglotState)
  const categories = useStore(visibleCategoriesState)
  const feeds = useStore(visibleFeedsState)
  const refreshCounts = useRefreshCounts()
  const navigate = useNavigate()
  const refreshLabel = polyglot.t("article_list.refresh_tooltip")
  const getCurrentListIdentity = () => {
    const { from, id } = listScopeRef.current
    const content = { ...contentState.get(), infoFrom: from, infoId: id }
    return createArticleListRequestKey({
      content,
      settings: settingsState.get(),
      info: { from, id },
      sessionRevision: getDataSessionRevision(),
    })
  }

  const handleUndoMarkAllRead = async (token) => {
    await performCoordinatedMarkAllReadUndo({
      token,
      getCurrentSessionRevision: getDataSessionRevision,
      updateEntriesStatusInBatches,
      refreshCounts,
      invalidateArticleList,
      onConsume: (consumedToken) =>
        Notification.remove(getMarkAllReadUndoNotificationId(consumedToken)),
      onError: () => {
        Notification.error({
          title: polyglot.t("article_list.mark_all_as_read_error"),
        })
      },
    })
  }

  const handleUndoOlderRead = async (token) => {
    await performCoordinatedMarkAllReadUndo({
      token,
      getCurrentSessionRevision: getDataSessionRevision,
      updateEntriesStatusInBatches,
      refreshCounts,
      invalidateArticleList,
      onConsume: (consumedToken) =>
        Notification.remove(getMarkAllReadUndoNotificationId(consumedToken)),
      onError: () => {
        Notification.error({
          title: polyglot.t("article_list.mark_older_as_read_error"),
        })
      },
    })
  }

  const jumpToNext = () => {
    const next = getNextUnreadSource({ type: source, id: sourceId }, categories, feeds)
    if (next) {
      navigate(`/${next.type}/${next.id}`)
      return true
    }
    return false
  }

  const handleMarkAllAsRead = async () => {
    if (
      markingAllReadRef.current ||
      !contentState.get().isArticleListReady ||
      source === "history"
    ) {
      return
    }

    const content = { ...contentState.get(), infoFrom: source, infoId: sourceId }
    const scopeLabel = getBulkReadScopeLabel({
      from: source,
      id: sourceId,
      isFiltered: hasArticleListFilters(content),
      categories,
      feeds,
      polyglot,
    })
    const settings = settingsState.get()
    const sessionRevision = getDataSessionRevision()
    const markedEntryIds = new Set()
    const requestKey = getCurrentListIdentity()
    const filteredUnreadQuery = settings.showStatus === "unread" && hasArticleListFilters(content)
    let jumpedToNext = false
    const isCurrentSession = () => sessionRevision === getDataSessionRevision()
    const isCurrentList = () => isCurrentSession() && requestKey === getCurrentListIdentity()
    const starred = ["feed", "category"].includes(source) && settings.showStatus === "starred"
    const scope = ["feed", "category"].includes(source) ? source : "global"
    const filterParams = {
      filterDate: source === "today" ? null : content.filterDate,
      globally_visible: !isEntryScopeFullyVisible(scope, sourceId),
      order: source === "starred" ? "changed_at" : settings.orderBy,
      direction: settings.orderDirection,
      ...(content.filterString && { search: content.filterString }),
      ...(source === "today" && { published_after: get24HoursAgoTimestamp() }),
    }

    const operationLease = markAllReadOperationCoordinator.acquire(sessionRevision)
    if (operationLease === null) {
      return
    }

    markingAllReadRef.current = true
    setMarkingAllRead(true)
    if (
      markAllReadJumpToNext &&
      ["feed", "category"].includes(source) &&
      settings.showStatus === "unread" &&
      content.entries.length > 0
    ) {
      onMarkAllReadJumpPendingChange?.(getCurrentListIdentity())
    }
    try {
      await runEntryMutation(() => {
        return markEntriesAsReadInBatches(
          (status, options) => getEntries(status, starred, options),
          {
            filterParams,
            onBatchMarkedRead: (entryIds) => {
              const newlyAcknowledgedIds = new Set()
              for (const entryId of entryIds) {
                if (!markedEntryIds.has(entryId)) {
                  newlyAcknowledgedIds.add(entryId)
                }
                markedEntryIds.add(entryId)
              }
              if (isCurrentList()) {
                updateEntriesAsRead(entryIds)
                if (filteredUnreadQuery && newlyAcknowledgedIds.size > 0) {
                  setTotal((total) => Math.max(0, total - newlyAcknowledgedIds.size))
                }
              }
            },
          },
        )
      })

      if (!isCurrentSession()) {
        return
      }
      await refreshCounts({ force: true })
      if (!isCurrentSession()) {
        return
      }

      const previousUndoToken = markAllReadUndoActions.getCurrentToken()
      markAllReadUndoActions.clear()
      if (previousUndoToken !== null) {
        Notification.remove(getMarkAllReadUndoNotificationId(previousUndoToken))
      }
      const undoEntryIds = [...markedEntryIds]
      const feedback = createBulkReadFeedback({
        operation: "markAll",
        status: "success",
        acknowledgedIds: undoEntryIds,
        scope: scopeLabel,
      })
      if (undoEntryIds.length > 0) {
        let token
        token = markAllReadUndoActions.replace(
          { entryIds: undoEntryIds, sessionRevision },
          {
            durationMs: MARK_ALL_READ_UNDO_DURATION_MS,
            onExpire: () => Notification.remove(getMarkAllReadUndoNotificationId(token)),
          },
        )
        Notification.success({
          id: getMarkAllReadUndoNotificationId(token),
          className: UNDO_SNACKBAR_CLASS_NAME,
          title: polyglot.t(feedback.titleKey, feedback.titleParams),
          duration: MARK_ALL_READ_UNDO_DURATION_MS,
          btn: (
            <Button
              className={UNDO_BUTTON_CLASS_NAME}
              onClick={() => void handleUndoMarkAllRead(token)}
            >
              {polyglot.t("actions.undo")}
            </Button>
          ),
          onClose: () => markAllReadUndoActions.clear(token),
        })
      } else {
        Notification.success({
          title: polyglot.t(feedback.titleKey, feedback.titleParams),
        })
      }
      if (markAllReadJumpToNext && isCurrentList()) {
        jumpedToNext = jumpToNext()
      }
    } catch (error) {
      onMarkAllReadJumpPendingChange?.(null)
      if (!isCurrentSession()) {
        return
      }
      console.error("Failed to mark all as read:", error)
      if (isCurrentList()) {
        await refreshArticleList()
      }
      await refreshCounts({ force: true })
      if (isCurrentSession()) {
        const acknowledgedIds = [...markedEntryIds]
        const feedback = createBulkReadFeedback({
          operation: "markAll",
          status: "failure",
          acknowledgedIds,
          scope: scopeLabel,
          operationLabel: polyglot.t("article_list.mark_all_as_read_tooltip"),
        })
        if (feedback.notificationType === "warning") {
          const previousUndoToken = markAllReadUndoActions.getCurrentToken()
          markAllReadUndoActions.clear()
          if (previousUndoToken !== null) {
            Notification.remove(getMarkAllReadUndoNotificationId(previousUndoToken))
          }
          let token
          token = markAllReadUndoActions.replace(
            { entryIds: feedback.undoEntryIds, sessionRevision },
            {
              durationMs: MARK_ALL_READ_UNDO_DURATION_MS,
              onExpire: () => Notification.remove(getMarkAllReadUndoNotificationId(token)),
            },
          )
          Notification.warning({
            id: getMarkAllReadUndoNotificationId(token),
            className: UNDO_SNACKBAR_CLASS_NAME,
            title: polyglot.t(feedback.titleKey, feedback.titleParams),
            duration: MARK_ALL_READ_UNDO_DURATION_MS,
            content: error.message,
            btn: (
              <Button
                className={UNDO_BUTTON_CLASS_NAME}
                onClick={() => void handleUndoMarkAllRead(token)}
              >
                {polyglot.t("actions.undo")}
              </Button>
            ),
            onClose: () => markAllReadUndoActions.clear(token),
          })
        } else {
          Notification.error({
            title: polyglot.t(feedback.titleKey, feedback.titleParams),
            content: error.message,
          })
        }
      }
    } finally {
      if (!jumpedToNext) {
        onMarkAllReadJumpPendingChange?.(null)
      }
      markAllReadOperationCoordinator.release(operationLease)
      markingAllReadRef.current = false
      setMarkingAllRead(false)
    }
  }

  const handleConfirmOlderRead = async () => {
    const ageDays = agePresetDays
    const { from: confirmedSource, id: confirmedSourceId } = listScopeRef.current
    if (
      !ageDays ||
      markingOlderReadRef.current ||
      markingAllReadRef.current ||
      !contentState.get().isArticleListReady ||
      confirmedSource === "history"
    ) {
      setAgePresetDays(null)
      return
    }

    const confirmedAtMs = Date.now()
    const { cutoff, publishedAfter } = getAgeReadConfirmationBoundaries(
      ageDays,
      confirmedSource,
      confirmedAtMs,
    )
    const content = { ...contentState.get(), infoFrom: confirmedSource, infoId: confirmedSourceId }
    const settings = settingsState.get()
    const sessionRevision = getDataSessionRevision()
    const requestKey = getCurrentListIdentity()
    const isCurrentSession = () => sessionRevision === getDataSessionRevision()
    const isCurrentList = () => isCurrentSession() && requestKey === getCurrentListIdentity()
    const starred =
      ["feed", "category"].includes(confirmedSource) && settings.showStatus === "starred"
    const scope = ["feed", "category"].includes(confirmedSource) ? confirmedSource : "global"
    const filterParams = {
      filterDate: confirmedSource === "today" ? null : content.filterDate,
      globally_visible: !isEntryScopeFullyVisible(scope, confirmedSourceId),
      order: confirmedSource === "starred" ? "changed_at" : settings.orderBy,
      direction: settings.orderDirection,
      ...(content.filterString && { search: content.filterString }),
      ...(confirmedSource === "today" && { published_after: publishedAfter }),
    }

    const operationLease = markAllReadOperationCoordinator.acquire(sessionRevision)
    if (operationLease === null) {
      setAgePresetDays(null)
      return
    }

    markingOlderReadRef.current = true
    setMarkingOlderRead(true)
    try {
      // Reuse the confirmation-time boundaries throughout discovery and mutation.
      const result = await runEntryMutation(() =>
        markAgeBasedUnreadEntriesAsRead({
          cutoff,
          fetchEntries: (status, options) => getEntries(status, starred, options),
          filterParams,
          getSessionRevision: getDataSessionRevision,
          isCurrentList,
          sessionRevision,
          updateEntriesStatusInBatches,
          onBatchAcknowledged: (entryIds) => {
            if (isCurrentList()) {
              updateEntriesAsRead(entryIds)
            }
          },
        }),
      )

      if (!isCurrentSession() || result.status === "stale") {
        return
      }
      if (result.status === "empty") {
        return
      }

      await refreshCounts({ force: true })
      if (!isCurrentSession()) {
        return
      }
      if (isCurrentList()) {
        invalidateArticleList()
      }

      if (result.status === "success" || result.status === "partial") {
        const scopeLabel = getBulkReadScopeLabel({
          from: confirmedSource,
          id: confirmedSourceId,
          isFiltered: hasArticleListFilters(content),
          categories,
          feeds,
          polyglot,
        })
        const previousUndoToken = markAllReadUndoActions.getCurrentToken()
        markAllReadUndoActions.clear()
        if (previousUndoToken !== null) {
          Notification.remove(getMarkAllReadUndoNotificationId(previousUndoToken))
        }

        let token
        token = markAllReadUndoActions.replace(
          { entryIds: result.acknowledgedIds, sessionRevision },
          {
            durationMs: MARK_ALL_READ_UNDO_DURATION_MS,
            onExpire: () => Notification.remove(getMarkAllReadUndoNotificationId(token)),
          },
        )
        const notification = {
          id: getMarkAllReadUndoNotificationId(token),
          className: UNDO_SNACKBAR_CLASS_NAME,
          duration: MARK_ALL_READ_UNDO_DURATION_MS,
          btn: (
            <Button
              className={UNDO_BUTTON_CLASS_NAME}
              onClick={() => void handleUndoOlderRead(token)}
            >
              {polyglot.t("actions.undo")}
            </Button>
          ),
          onClose: () => markAllReadUndoActions.clear(token),
        }

        if (result.status === "partial") {
          const feedback = createBulkReadFeedback({
            operation: "older",
            status: result.status,
            acknowledgedIds: result.acknowledgedIds,
            requestedCount: result.requestedCount,
            scope: scopeLabel,
          })
          Notification.warning({
            ...notification,
            title: polyglot.t(feedback.titleKey, feedback.titleParams),
          })
        } else {
          const feedback = createBulkReadFeedback({
            operation: "older",
            status: result.status,
            acknowledgedIds: result.acknowledgedIds,
            requestedCount: result.requestedCount,
            scope: scopeLabel,
          })
          Notification.success({
            ...notification,
            title: polyglot.t(feedback.titleKey, feedback.titleParams),
          })
        }
      } else {
        console.error("Failed to mark older articles as read:", result.error)
        const scopeLabel = getBulkReadScopeLabel({
          from: confirmedSource,
          id: confirmedSourceId,
          isFiltered: hasArticleListFilters(content),
          categories,
          feeds,
          polyglot,
        })
        const feedback = createBulkReadFeedback({
          operation: "older",
          status: "failure",
          acknowledgedIds: result.acknowledgedIds,
          requestedCount: result.requestedCount,
          scope: scopeLabel,
        })
        Notification.error({
          title: polyglot.t(feedback.titleKey, feedback.titleParams),
          content: result.error?.message,
        })
      }
    } finally {
      markAllReadOperationCoordinator.release(operationLease)
      markingOlderReadRef.current = false
      setMarkingOlderRead(false)
      setAgePresetDays(null)
    }
  }

  const getAgePresetLabel = (days) =>
    polyglot.t("article_list.mark_older_as_read_preset", {
      age: polyglot.t("date.days", days),
    })

  const markOlderReadLabel = polyglot.t("article_list.mark_older_as_read_tooltip")
  const agePresetTitle =
    agePresetDays === null ? markOlderReadLabel : getAgePresetLabel(agePresetDays)
  const agePresetMenu = (
    <Menu
      onClickMenuItem={(key) => {
        setAgeMenuVisible(false)
        setAgePresetDays(Number(key))
      }}
    >
      {AGE_BASED_READ_PRESETS.map((days) => (
        <Menu.Item key={days}>{getAgePresetLabel(days)}</Menu.Item>
      ))}
    </Menu>
  )

  useEffect(() => {
    if (showStatus === "starred" && ["all", "today", "starred"].includes(source)) {
      updateSettings({ showStatus: "all" })
    }
  }, [source, showStatus])

  const isRail = rail
  const isOlderReadDisabled =
    !isArticleListReady || markingAllRead || markingOlderRead || bulkOperationsDisabled
  const controls = (
    <>
      {!isCompact && source !== "history" && (
        <Dropdown
          disabled={isOlderReadDisabled}
          droplist={agePresetMenu}
          popupVisible={ageMenuVisible}
          position={isRail ? "left" : "bottom"}
          trigger="click"
          onVisibleChange={setAgeMenuVisible}
        >
          <CustomTooltip mini content={markOlderReadLabel}>
            <span className="footer-button-slot">
              <Button
                ref={ageMenuTriggerRef}
                aria-expanded={ageMenuVisible}
                aria-haspopup="menu"
                aria-label={markOlderReadLabel}
                className="nf-glass-control mark-older-read-trigger list-rail-button"
                disabled={isOlderReadDisabled}
                icon={<IconClockCircle aria-hidden="true" />}
                loading={markingOlderRead}
                shape="circle"
                size="small"
              />
            </span>
          </CustomTooltip>
        </Dropdown>
      )}
      {!isCompact && (
        <CustomTooltip mini content={refreshLabel}>
          <Button
            aria-label={refreshLabel}
            className="nf-glass-control list-rail-button"
            icon={<IconRefresh aria-hidden="true" />}
            loading={!isArticleListReady}
            shape="circle"
            onClick={refreshArticleList}
          />
        </CustomTooltip>
      )}
      <MarkAllReadButton
        compact={false}
        disabled={!isArticleListReady || !isListLoaded || bulkOperationsDisabled}
        from={source}
        hidden={Boolean(activeContent)}
        id={sourceId}
        loading={markingAllRead}
        onConfirm={handleMarkAllAsRead}
      />
    </>
  )

  return (
    <div className={isRail ? "entry-panel entry-panel-rail" : "entry-panel"}>
      {isRail && controls}
      {!isRail && (
        <MarkAllReadButton
          compact={isCompact}
          disabled={!isArticleListReady || !isListLoaded || bulkOperationsDisabled}
          from={source}
          // Compact keeps the button in place while a list loads (disabled) so it does not blink on
          // every navigation; it only goes away for an empty list or a failed load.
          id={sourceId}
          loading={markingAllRead}
          hidden={
            Boolean(activeContent) || (isCompact && (isListEmpty || listLoadPhase === "error"))
          }
          onConfirm={handleMarkAllAsRead}
        />
      )}
      {!isRail && !isCompact && source !== "history" && (
        <Dropdown
          disabled={isOlderReadDisabled}
          droplist={agePresetMenu}
          popupVisible={ageMenuVisible}
          trigger="click"
          onVisibleChange={setAgeMenuVisible}
        >
          <CustomTooltip mini content={markOlderReadLabel}>
            <span className="footer-button-slot">
              <Button
                ref={ageMenuTriggerRef}
                aria-expanded={ageMenuVisible}
                aria-haspopup="menu"
                aria-label={markOlderReadLabel}
                className="nf-glass-control mark-older-read-trigger"
                disabled={isOlderReadDisabled}
                icon={<IconClockCircle aria-hidden="true" />}
                loading={markingOlderRead}
                shape="circle"
                size="small"
              />
            </span>
          </CustomTooltip>
        </Dropdown>
      )}
      {!isRail && !isCompact && <ArticleStatusFilter source={source} />}
      {!isRail && !isCompact && (
        <CustomTooltip mini content={refreshLabel}>
          <Button
            aria-label={refreshLabel}
            className="nf-glass-control"
            icon={<IconRefresh aria-hidden="true" />}
            loading={!isArticleListReady}
            shape="circle"
            onClick={refreshArticleList}
          />
        </CustomTooltip>
      )}
      <AccessibleModal
        className="mark-older-read-modal"
        closeLabel={polyglot.t("actions.close_dialog", { name: agePresetTitle })}
        confirmLoading={markingOlderRead}
        dialogLabel={agePresetTitle}
        fallbackFocusSelector=".mark-older-read-trigger"
        title={agePresetTitle}
        visible={agePresetDays !== null}
        onCancel={() => setAgePresetDays(null)}
        onOk={handleConfirmOlderRead}
      >
        <p>
          {agePresetDays === null
            ? markOlderReadLabel
            : polyglot.t("article_list.mark_older_as_read_confirm", {
                age: polyglot.t("date.days", agePresetDays),
              })}
        </p>
      </AccessibleModal>
    </div>
  )
}

export default FooterPanel
