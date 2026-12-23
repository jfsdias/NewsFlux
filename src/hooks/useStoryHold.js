import { useEffect, useRef } from "react"

import { createStoryHold } from "@/utils/story-hold"

/**
 * Hold-to-summarize on a Catch up card: a hold of 500 ms without moving opens the story's
 * summary; the click that ends a hold is swallowed. With
 * `enabled` false (no summary could open, the reader's isReaderHoldEnabled rule), a held finger does
 * nothing at all.
 */
const useStoryHold = (onSummarize, { enabled = true } = {}) => {
  // The controller is created once, in an effect; the latest options are read when an event
  // arrives (the same pattern as useHoldToSummarize).
  const latestRef = useRef({ enabled, onSummarize })
  const holdRef = useRef(null)
  useEffect(() => {
    latestRef.current = { enabled, onSummarize }
  })
  useEffect(() => {
    holdRef.current = createStoryHold({
      isEnabled: () => latestRef.current.enabled,
      onSummarize: () => latestRef.current.onSummarize(),
    })
    return () => holdRef.current?.dispose()
  }, [])

  return {
    onContextMenu: (event) => holdRef.current?.onContextMenu(event),
    onPointerCancel: () => holdRef.current?.onPointerCancel(),
    onPointerDown: (event) => holdRef.current?.onPointerDown(event),
    onPointerMove: (event) => holdRef.current?.onPointerMove(event),
    onPointerUp: () => holdRef.current?.onPointerUp(),
  }
}

export default useStoryHold
