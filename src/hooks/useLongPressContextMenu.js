import { useCallback, useEffect, useRef, useState } from "react"

import useTouchOutsideDismiss from "@/hooks/useTouchOutsideDismiss"

const CONTEXT_MENU_OPEN_EVENT = "reactflux:context-menu-open"
const LONG_PRESS_DELAY_MS = 500
const MOVE_TOLERANCE_PX = 10

/**
 * Arco focuses the menu's story again when an item is picked, and a plain `focus()` scrolls it into
 * view: with the story cut by the top of the list, the list jumped half a screen. The focus stays,
 * the scrolling does not.
 */
const focusWithoutScrolling = (element) => {
  if (!element) {
    return
  }
  element.focus = (options) =>
    HTMLElement.prototype.focus.call(element, { ...options, preventScroll: true })
  // Arco focuses it in this same task, right after `onClickMenuItem`.
  queueMicrotask(() => delete element.focus)
}

const useLongPressContextMenu = ({ disabled = false } = {}) => {
  const activePressRef = useRef(null)
  const contextMenuIdRef = useRef(Symbol("context-menu"))
  const contextMenuTargetRef = useRef(null)
  const longPressTimerRef = useRef(null)
  const restoreFocusTargetRef = useRef(null)
  const suppressNextClickRef = useRef(false)
  const longPressFiredRef = useRef(false)
  const [popupVisible, setPopupVisible] = useState(false)

  const cancelLongPress = useCallback(() => {
    if (longPressTimerRef.current !== null) {
      globalThis.clearTimeout(longPressTimerRef.current)
      longPressTimerRef.current = null
    }
    activePressRef.current = null
  }, [])

  const handlePopupVisibleChange = useCallback(
    (visible) => {
      const nextVisible = visible && !disabled

      if (nextVisible) {
        document.dispatchEvent(
          new CustomEvent(CONTEXT_MENU_OPEN_EVENT, { detail: contextMenuIdRef.current }),
        )
      } else {
        const restoreFocusTarget = restoreFocusTargetRef.current
        restoreFocusTargetRef.current = null
        if (restoreFocusTarget?.isConnected) {
          globalThis.requestAnimationFrame?.(() =>
            restoreFocusTarget.focus({ preventScroll: true }),
          )
        }
      }

      setPopupVisible(nextVisible)
    },
    [disabled],
  )

  const openContextMenu = useCallback(
    (target, restoreFocusTarget = null) => {
      if (disabled || !target) {
        return
      }
      contextMenuTargetRef.current = target
      restoreFocusTargetRef.current = restoreFocusTarget
      const bounds = target.getBoundingClientRect()
      target.dispatchEvent(
        new MouseEvent("contextmenu", {
          bubbles: true,
          button: 2,
          cancelable: true,
          clientX: bounds.left + bounds.width / 2,
          clientY: bounds.top + bounds.height / 2,
          view: globalThis,
        }),
      )
    },
    [disabled],
  )

  const handleMenuItemClick = useCallback(
    () => focusWithoutScrolling(contextMenuTargetRef.current),
    [],
  )

  const dismiss = useCallback(() => handlePopupVisibleChange(false), [handlePopupVisibleChange])
  useTouchOutsideDismiss(popupVisible && !disabled, dismiss)

  useEffect(() => {
    if (!popupVisible || !restoreFocusTargetRef.current) {
      return
    }

    const handleEscape = (event) => {
      if (event.key !== "Escape") {
        return
      }
      event.preventDefault()
      event.stopPropagation()
      handlePopupVisibleChange(false)
    }

    document.addEventListener("keydown", handleEscape, true)
    return () => document.removeEventListener("keydown", handleEscape, true)
  }, [handlePopupVisibleChange, popupVisible])

  useEffect(() => {
    const handleOtherContextMenuOpen = (event) => {
      if (event.detail !== contextMenuIdRef.current) {
        restoreFocusTargetRef.current = null
        setPopupVisible(false)
      }
    }

    document.addEventListener(CONTEXT_MENU_OPEN_EVENT, handleOtherContextMenuOpen)
    return () => {
      cancelLongPress()
      document.removeEventListener(CONTEXT_MENU_OPEN_EVENT, handleOtherContextMenuOpen)
    }
  }, [cancelLongPress])

  useEffect(() => {
    if (!disabled) {
      return
    }

    cancelLongPress()
    restoreFocusTargetRef.current = null
    const timeoutId = globalThis.setTimeout(() => setPopupVisible(false), 0)
    return () => globalThis.clearTimeout(timeoutId)
  }, [cancelLongPress, disabled])

  const handlePointerDown = useCallback(
    (event) => {
      if (disabled || event.pointerType !== "touch" || !event.isPrimary) {
        return
      }

      cancelLongPress()
      suppressNextClickRef.current = false
      longPressFiredRef.current = false

      const { clientX, clientY, currentTarget, pointerId } = event
      activePressRef.current = { clientX, clientY, pointerId, target: currentTarget }
      longPressTimerRef.current = globalThis.setTimeout(() => {
        longPressTimerRef.current = null

        const activePress = activePressRef.current
        if (!activePress?.target.isConnected) {
          return
        }

        suppressNextClickRef.current = true
        longPressFiredRef.current = true
        activePress.target.dispatchEvent(
          new MouseEvent("contextmenu", {
            bubbles: true,
            button: 2,
            cancelable: true,
            clientX: activePress.clientX,
            clientY: activePress.clientY,
            view: globalThis,
          }),
        )
      }, LONG_PRESS_DELAY_MS)
    },
    [cancelLongPress, disabled],
  )

  const handlePointerMove = useCallback(
    (event) => {
      const activePress = activePressRef.current
      if (!activePress || activePress.pointerId !== event.pointerId) {
        return
      }

      const movementDistance = Math.hypot(
        event.clientX - activePress.clientX,
        event.clientY - activePress.clientY,
      )
      if (movementDistance > MOVE_TOLERANCE_PX) {
        cancelLongPress()
      }
    },
    [cancelLongPress],
  )

  const handlePointerEnd = useCallback(
    (event) => {
      if (activePressRef.current?.pointerId === event.pointerId) {
        cancelLongPress()
      }
    },
    [cancelLongPress],
  )

  const handleContextMenu = useCallback(
    (event) => {
      contextMenuTargetRef.current = event.currentTarget
      if (activePressRef.current) {
        suppressNextClickRef.current = true
      }
      cancelLongPress()
    },
    [cancelLongPress],
  )

  // The menu opens under the finger. Lifting that finger must not "tap" whatever now sits there
  // (the row link, or a sheet's backdrop): cancelling the touchend stops the emulated click.
  const handleTouchEnd = useCallback((event) => {
    if (!longPressFiredRef.current) {
      return
    }

    longPressFiredRef.current = false
    if (event.cancelable) {
      event.preventDefault()
    }
  }, [])

  const handleClickCapture = useCallback((event) => {
    if (!suppressNextClickRef.current) {
      return
    }

    suppressNextClickRef.current = false
    event.preventDefault()
    event.stopPropagation()
  }, [])

  return {
    dropdownProps: {
      popupVisible: !disabled && popupVisible,
      onVisibleChange: handlePopupVisibleChange,
      triggerProps: { getTargetDOMNode: () => contextMenuTargetRef.current },
    },
    menuProps: { onClickMenuItem: handleMenuItemClick },
    longPressProps: {
      onClickCapture: handleClickCapture,
      onContextMenu: handleContextMenu,
      onPointerCancel: handlePointerEnd,
      onPointerDown: handlePointerDown,
      onPointerLeave: handlePointerEnd,
      onPointerMove: handlePointerMove,
      onPointerUp: handlePointerEnd,
      onTouchEnd: handleTouchEnd,
    },
    openContextMenu,
  }
}

export default useLongPressContextMenu
