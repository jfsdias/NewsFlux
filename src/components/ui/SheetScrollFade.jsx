import { useLayoutEffect, useRef, useState } from "react"

import "./SheetScrollFade.css"

/**
 * A passive visual cue at the end of an existing scrollport.
 * @param {{ scrollerSelector: string }} props
 */
const SheetScrollFade = ({ scrollerSelector }) => {
  const endRef = useRef(/** @type {HTMLSpanElement | null} */ (null))
  const [more, setMore] = useState(false)

  useLayoutEffect(() => {
    const end = endRef.current
    const root = end?.closest(scrollerSelector)
    if (!root || !end || typeof IntersectionObserver !== "function") {
      return
    }
    const observer = new IntersectionObserver(([entry]) => setMore(!entry.isIntersecting), { root })
    observer.observe(end)
    return () => observer.disconnect()
  }, [scrollerSelector])

  return (
    <>
      <span ref={endRef} aria-hidden="true" className="sheet-scroll-end" />
      <span aria-hidden="true" className="sheet-scroll-fade" data-more={more || undefined} />
    </>
  )
}

export default SheetScrollFade
