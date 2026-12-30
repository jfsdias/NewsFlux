import { useLayoutEffect, useRef } from "react"

const CARD = ".sources-category"
const controlsOf = (card) => [...card.querySelectorAll("a, button")]

// The same control of the same folder where it is drawn now; the folder itself when what it offers
// has changed meanwhile (a source that recovered has no retry button).
const findAgain = (container, control) => {
  const before = control.closest(CARD)
  const heading = before?.getAttribute("aria-labelledby")
  const now = [...container.querySelectorAll(CARD)].find(
    (card) => card.getAttribute("aria-labelledby") === heading,
  )
  if (!heading || !now) {
    return null
  }
  const [then, controls] = [controlsOf(before), controlsOf(now)]
  return then.length === controls.length ? controls[then.indexOf(control)] : controls[0]
}

/**
 * On the open book a folder may go to the other page (the device opened, a card above it went away),
 * where it is drawn anew. The focus that was in it goes along instead of falling to the document.
 * Returns the props of the element that holds the columns; `cut` is what moves folders between them.
 */
const useFocusAcrossColumns = (cut) => {
  const containerRef = useRef(/** @type {HTMLDivElement | null} */ (null))
  const focusedRef = useRef(/** @type {HTMLElement | null} */ (null))

  useLayoutEffect(() => {
    const lost = focusedRef.current
    const container = containerRef.current
    if (container && lost && !lost.isConnected && document.activeElement === document.body) {
      findAgain(container, lost)?.focus({ preventScroll: true })
    }
  }, [cut])

  return {
    ref: containerRef,
    // React says nothing of the focus lost with an element it takes away: only the reader's own
    // leaving forgets the control.
    onBlur: () => {
      focusedRef.current = null
    },
    onFocus: ({ target }) => {
      focusedRef.current = target
    },
  }
}

export default useFocusAcrossColumns
