import { useLayoutEffect, useState } from "react"

/**
 * An element's size, kept in step with resizes and rotations.
 *
 * @returns {[(node: Element | null) => void, { width: number, height: number }]} The ref to give
 *   the element, and its size.
 */
const useMeasuredSize = () => {
  const [node, setNode] = useState(/** @type {Element | null} */ (null))
  const [size, setSize] = useState({ width: 0, height: 0 })
  useLayoutEffect(() => {
    if (!node) {
      return
    }
    const update = () => {
      const { width, height } = node.getBoundingClientRect()
      setSize((current) =>
        Math.abs(current.width - width) < 0.5 && Math.abs(current.height - height) < 0.5
          ? current
          : { width, height },
      )
    }
    update()
    const observer = new ResizeObserver(update)
    observer.observe(node)
    return () => observer.disconnect()
  }, [node])
  return [setNode, size]
}

export default useMeasuredSize
