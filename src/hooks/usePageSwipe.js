import { useRef } from "react"

import { resolveSwipeTurnAction } from "@/utils/magazine-keys"

const SWIPE_TURN_PX = 64
// A button is pressed, and a story of the row at the end is swiped by itself.
const KEEPS_ITS_DRAG = "button, .aside-stories"

/**
 * Swipe the page like the arrow pointing the same way: right to left turns forward in LTR browsing,
 * left to right in RTL browsing (the app's swipes swap the same way). Returns the stage's handlers.
 *
 * @param {{ contentBrowsingDirection: string, next: () => void, previous: () => void }} params
 */
const usePageSwipe = ({ contentBrowsingDirection, next, previous }) => {
  const swipeRef = useRef(/** @type {{ x: number, y: number } | null} */ (null))
  const swallowClickRef = useRef(false)

  return {
    onClickCapture: (event) => {
      if (swallowClickRef.current) {
        swallowClickRef.current = false
        event.preventDefault()
        event.stopPropagation()
      }
    },
    onPointerCancel: () => {
      swipeRef.current = null
    },
    onPointerDown: (event) => {
      swallowClickRef.current = false
      swipeRef.current =
        event.button === 0 && !event.target.closest(KEEPS_ITS_DRAG)
          ? { x: event.clientX, y: event.clientY }
          : null
    },
    onPointerUp: (event) => {
      const start = swipeRef.current
      swipeRef.current = null
      if (!start) {
        return
      }
      const dx = event.clientX - start.x
      const dy = event.clientY - start.y
      if (Math.abs(dx) < SWIPE_TURN_PX || Math.abs(dx) < Math.abs(dy) * 1.2) {
        return
      }
      swallowClickRef.current = true
      const action = resolveSwipeTurnAction(dx, contentBrowsingDirection)
      if (action === "next") {
        next()
      } else if (action === "previous") {
        previous()
      }
    },
  }
}

export default usePageSwipe
