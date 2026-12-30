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
 * Returns the props of the element that holds the columns.
 */
const useFocusAcrossColumns = () => {
  const containerRef = useRef(/** @type {HTMLDivElement | null} */ (null))
  const focusedRef = useRef(/** @type {HTMLElement | null} */ (null))

  // After every render: which folders are on a page may change while their number does not.
  useLayoutEffect(() => {
    const lost = focusedRef.current
    if (!lost || lost.isConnected) {
      return
    }
    focusedRef.current = null
    if (containerRef.current && document.activeElement === document.body) {
      findAgain(containerRef.current, lost)?.focus({ preventScroll: true })
    }
  })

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
