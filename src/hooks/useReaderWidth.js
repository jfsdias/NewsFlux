import { useEffect, useState } from "react"

/**
 * The reader's own width (not the window's: beside the list in split view it is narrower; not the
 * strip the system keeps on the right, which is padding), kept current with a ResizeObserver. 0 until measured or while disabled.
 *
 * @param {import("react").RefObject<HTMLElement>} elementRef
 * @param {{ enabled?: boolean }} [options]
 */
const useReaderWidth = (elementRef, { enabled = true } = {}) => {
  const [width, setWidth] = useState(0)

  useEffect(() => {
    const element = elementRef.current
    if (!enabled || !element || typeof ResizeObserver === "undefined") {
      return
    }
    const update = () => {
      const { paddingLeft, paddingRight } = getComputedStyle(element)
      const padding = Number.parseFloat(paddingLeft) + Number.parseFloat(paddingRight)
      setWidth(Math.round(element.getBoundingClientRect().width - padding))
    }
    update()
    const observer = new ResizeObserver(update)
    observer.observe(element)
    return () => observer.disconnect()
  }, [elementRef, enabled])

  return enabled ? width : 0
}

export default useReaderWidth
