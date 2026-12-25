import { useCallback, useEffect, useRef, useState } from "react"

import { isQuotable } from "@/utils/highlight-text"

// iPhones drop the selection as a finger lands on a button outside it, before its click.
const SELECTION_GONE_MS = 300

/**
 * The part of the story that is selected now. It outlives the selection for a moment, and for as
 * long as a finger is on the buttons that act on it (`hold` and `letGo`).
 *
 * @param {{ entryId: number, getBody: () => Element | null }} params
 */
const useSelectedPassage = ({ entryId, getBody }) => {
  /** @type {import("react").RefObject<Range | null>} */
  const rangeRef = useRef(null)
  const heldRef = useRef(false)
  const timerRef = useRef(/** @type {ReturnType<typeof setTimeout> | undefined} */ (undefined))
  const [isSelected, setIsSelected] = useState(false)

  const clear = useCallback(() => {
    clearTimeout(timerRef.current)
    heldRef.current = false
    rangeRef.current = null
    setIsSelected(false)
  }, [])

  const read = useCallback(() => {
    const selection = document.getSelection()
    const range = selection?.rangeCount ? selection.getRangeAt(0) : null
    const body = getBody()
    clearTimeout(timerRef.current)
    if (
      selection &&
      range &&
      body &&
      !range.collapsed &&
      range.intersectsNode(body) &&
      isQuotable(range.commonAncestorContainer) &&
      selection.toString().trim()
    ) {
      rangeRef.current = range.cloneRange()
      setIsSelected(true)
    } else if (rangeRef.current && !heldRef.current) {
      timerRef.current = setTimeout(clear, SELECTION_GONE_MS)
    }
  }, [clear, getBody])

  useEffect(() => {
    document.addEventListener("selectionchange", read)
    // A passage selected before these buttons were loaded.
    const first = setTimeout(read, 0)
    return () => {
      clearTimeout(first)
      document.removeEventListener("selectionchange", read)
      clear()
    }
  }, [clear, entryId, read])

  const hold = useCallback(() => {
    heldRef.current = true
    clearTimeout(timerRef.current)
  }, [])
  const letGo = useCallback(() => {
    heldRef.current = false
    read()
  }, [read])

  return { clear, hold, isSelected, letGo, rangeRef }
}

export default useSelectedPassage
