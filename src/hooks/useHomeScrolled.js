import { useEffect, useState } from "react"

/**
 * Whether Home's scroll area has left the top, so the header above it can show a separator only
 * while content scrolls under it. Listens on the Home root in the capture phase (scroll does not
 * bubble), so it keeps working when the scroll area swaps its scrollable node, and reads the
 * position at most once per frame.
 *
 * @param {import("react").RefObject<HTMLElement>} rootRef - The Home root element.
 * @param {import("react").RefObject<HTMLElement>} scrollNodeRef - Home's scrollable node.
 * @returns {boolean}
 */
const useHomeScrolled = (rootRef, scrollNodeRef) => {
  const [scrolled, setScrolled] = useState(false)

  useEffect(() => {
    const root = rootRef.current
    if (!root) {
      return
    }
    let frame = /** @type {number | null} */ (null)
    const update = () => {
      frame = null
      setScrolled((scrollNodeRef.current?.scrollTop ?? 0) > 0)
    }
    const handleScroll = (event) => {
      if (event.target === scrollNodeRef.current && frame === null) {
        frame = globalThis.requestAnimationFrame(update)
      }
    }
    update()
    root.addEventListener("scroll", handleScroll, { capture: true, passive: true })
    return () => {
      root.removeEventListener("scroll", handleScroll, { capture: true })
      if (frame !== null) {
        globalThis.cancelAnimationFrame(frame)
      }
    }
  }, [rootRef, scrollNodeRef])

  return scrolled
}

export default useHomeScrolled
