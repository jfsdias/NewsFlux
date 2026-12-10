import { useEffect, useRef, useState } from "react"

import { createHoldController } from "@/utils/hold-to-summarize"

// Presses that start on these belong to them (links, controls, images and their lightbox, media,
// code and tables that scroll sideways), so they never become a hold.
export const HOLD_EXCLUDED_SELECTOR = [
  "a[href]",
  "button",
  "input",
  "select",
  "textarea",
  "label",
  "summary",
  "[contenteditable]",
  "[role='button']",
  "[role='link']",
  "img",
  "picture",
  "figure",
  "video",
  "audio",
  "iframe",
  ".plyr",
  "pre",
  "table",
  ".action-buttons",
].join(",")

const hasSelection = () => {
  const selection = globalThis.getSelection?.()
  return Boolean(selection && !selection.isCollapsed && selection.toString())
}

const IDLE = { phase: "idle" }
// How long after a fired hold's release its tap is swallowed.
const CLICK_AFTER_HOLD_MS = 400

/**
 * Press-and-hold to summarize on `element` (the reader's scroll area). Touch and pen only; the
 * hold rules live in utils/hold-to-summarize. Listeners are passive and nothing calls
 * preventDefault, so text selection, link taps, scrolling and the reader's swipes are untouched:
 * the hold steps aside as soon as any of them starts.
 *
 * @param {{ getElement: () => HTMLElement | null | undefined, enabled?: boolean, onHold: () => void }} params
 *   `getElement` is read after mount (and when `enabled` turns on); keep it stable.
 * @returns {{ phase: string, x?: number, y?: number }} the press, for the ripple
 */
const useHoldToSummarize = ({ enabled = true, getElement, onHold }) => {
  const [hold, setHold] = useState(IDLE)
  const onHoldRef = useRef(onHold)
  useEffect(() => {
    onHoldRef.current = onHold
  }, [onHold])

  useEffect(() => {
    const element = enabled ? getElement() : null
    if (!element) {
      return
    }
    let suppressClickUntil = 0
    const controller = createHoldController({
      onChange: (state) => setHold(state),
      onFire: () => {
        // The finger is still down; its release must not also tap what is under it.
        suppressClickUntil = performance.now() + 60_000
        onHoldRef.current?.()
      },
    })

    const handlePointerDown = (event) => {
      if (event.pointerType === "mouse" || !event.isPrimary) {
        // A second finger still calls off a hold in progress.
        if (!event.isPrimary) {
          controller.cancel("multi-touch")
        }
        return
      }
      if (hasSelection() || event.target.closest?.(HOLD_EXCLUDED_SELECTOR)) {
        return
      }
      controller.down(event)
    }
    const handlePointerMove = (event) => controller.move(event)
    const release = (event) => {
      if (
        controller.getState().phase === "fired" &&
        event.pointerId === controller.getState().pointerId
      ) {
        suppressClickUntil = performance.now() + CLICK_AFTER_HOLD_MS
      }
      controller.up(event)
    }
    const handlePointerUp = release
    // The browser took the touch over (a scroll or a native gesture).
    const handlePointerCancel = (event) => {
      controller.cancel("pointercancel")
      release(event)
    }
    const handleScroll = () => controller.cancel("scroll")
    const handleSelectionChange = () => {
      if (hasSelection()) {
        controller.cancel("selection")
      }
    }
    const handleClick = (event) => {
      if (performance.now() < suppressClickUntil) {
        suppressClickUntil = 0
        event.preventDefault()
        event.stopPropagation()
      }
    }
    const handleHidden = () => controller.cancel("hidden")

    const passive = { passive: true }
    element.addEventListener("pointerdown", handlePointerDown, passive)
    element.addEventListener("pointermove", handlePointerMove, passive)
    element.addEventListener("pointerup", handlePointerUp, passive)
    element.addEventListener("pointercancel", handlePointerCancel, passive)
    element.addEventListener("scroll", handleScroll, passive)
    // The release of a fired hold may land on the sheet's backdrop, so swallow it everywhere.
    globalThis.addEventListener("click", handleClick, true)
    document.addEventListener("selectionchange", handleSelectionChange)
    document.addEventListener("visibilitychange", handleHidden)
    globalThis.addEventListener("blur", handleHidden)

    return () => {
      element.removeEventListener("pointerdown", handlePointerDown, passive)
      element.removeEventListener("pointermove", handlePointerMove, passive)
      element.removeEventListener("pointerup", handlePointerUp, passive)
      element.removeEventListener("pointercancel", handlePointerCancel, passive)
      element.removeEventListener("scroll", handleScroll, passive)
      globalThis.removeEventListener("click", handleClick, true)
      document.removeEventListener("selectionchange", handleSelectionChange)
      document.removeEventListener("visibilitychange", handleHidden)
      globalThis.removeEventListener("blur", handleHidden)
      controller.dispose()
      setHold(IDLE)
    }
  }, [enabled, getElement])

  return hold
}

export default useHoldToSummarize
