import { useLayoutEffect, useRef, useState } from "react"

/**
 * An element for a portal whose buttons stand in the list's rail or, beside a story on an open book,
 * in the bar of the filters. The element itself moves, so what it holds stays mounted: a question on
 * screen, a menu, an Undo. Moving it takes the focus away; the focus goes back to the same button, or
 * to `getFallback()` where the new place does not show it.
 *
 * @param {HTMLElement | null} target Where it stands now; null for nowhere.
 * @param {() => HTMLElement | null | undefined} getFallback
 */
const useListActionHost = (target, getFallback) => {
  const [host] = useState(() => {
    const element = document.createElement("span")
    element.className = "list-action-host"
    return element
  })
  const getFallbackRef = useRef(getFallback)
  useLayoutEffect(() => {
    getFallbackRef.current = getFallback
  })

  useLayoutEffect(() => {
    const focused = host.contains(document.activeElement)
      ? /** @type {HTMLElement} */ (document.activeElement)
      : null
    if (target) {
      target.append(host)
    } else {
      host.remove()
    }
    if (focused) {
      const isShown = focused.isConnected && focused.getClientRects().length > 0
      const next = isShown ? focused : getFallbackRef.current()
      next?.focus({ preventScroll: true })
    }
  }, [host, target])

  return host
}

export default useListActionHost
