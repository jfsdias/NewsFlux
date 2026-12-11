import { useEffect, useRef } from "react"

import { startLongPress } from "@/utils/long-press"

const HOLD_TO_SUMMARIZE_MS = 500
const HOLD_TOLERANCE_PX = 10

/**
 * Press handling shared by the lead and the secondary stories: a hold of 500 ms without moving
 * opens the summary; the click that ends a hold is swallowed so it does not also open the story.
 * A hold that begins with a text selection under way yields to it.
 */
const useStoryHold = (onSummarize) => {
  const holdRef = useRef(null)
  const firedRef = useRef(false)

  useEffect(
    () => () => {
      holdRef.current?.cancel()
    },
    [],
  )

  const cancel = () => {
    holdRef.current?.cancel()
    holdRef.current = null
  }

  return {
    onClickCapture: (event) => {
      if (firedRef.current) {
        firedRef.current = false
        event.preventDefault()
        event.stopPropagation()
      }
    },
    onContextMenu: (event) => event.preventDefault(),
    onPointerCancel: cancel,
    onPointerDown: (event) => {
      firedRef.current = false
      if (event.button !== 0 || event.target.closest("button")) {
        return
      }
      holdRef.current = startLongPress({
        delayMs: HOLD_TO_SUMMARIZE_MS,
        tolerance: HOLD_TOLERANCE_PX,
        x: event.clientX,
        y: event.clientY,
        onLongPress: () => {
          if (globalThis.getSelection?.()?.toString()) {
            return
          }
          firedRef.current = true
          onSummarize()
        },
      })
    },
    onPointerMove: (event) => holdRef.current?.move(event.clientX, event.clientY),
    onPointerUp: cancel,
  }
}

export default useStoryHold
