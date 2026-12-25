import { useCallback, useState } from "react"

// The width of an element as laid out, 0 without one. It follows fonts and text size.
const useElementWidth = () => {
  const [width, setWidth] = useState(0)

  const ref = useCallback((element) => {
    if (!element) {
      return
    }
    // Up to the next pixel: a fraction of one too few would push a button out of the bar.
    const measure = () => setWidth(Math.ceil(element.getBoundingClientRect().width))
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => {
      observer.disconnect()
      setWidth(0)
    }
  }, [])

  return [ref, width]
}

export default useElementWidth
