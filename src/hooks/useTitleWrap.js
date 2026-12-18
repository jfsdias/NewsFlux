import { useLayoutEffect, useState } from "react"

/**
 * Whether a list title must leave its one full-size line, measured instead of guessed from its
 * length: "MUNDO MÉDICO" is 12 characters yet does not fit beside the search and options buttons
 * of a 320px phone, while a longer name in narrow letters may. The title is put in its one-line
 * state (without `wrapClass`), measured, and its class restored in the same frame, before paint,
 * so nothing flickers. It is measured again when its box changes size and once the web fonts load.
 */
const useTitleWrap = (containerRef, { enabled = true, title, wrapClass }) => {
  const [wraps, setWraps] = useState(false)

  useLayoutEffect(() => {
    const container = containerRef.current
    if (!enabled || !container) {
      setWraps(false)
      return
    }

    let active = true
    const measure = () => {
      const heading = container.querySelector(".list-title")
      const text = container.querySelector(".list-title-text")
      if (!active || !heading || !text) {
        return
      }

      const hadWrapClass = heading.classList.contains(wrapClass)
      heading.classList.remove(wrapClass)
      const overflows = text.scrollWidth - text.clientWidth > 1
      if (hadWrapClass) {
        heading.classList.add(wrapClass)
      }
      setWraps(overflows)
    }

    measure()
    // The container fills the row whatever the title's class, so observing it cannot loop.
    const observer =
      typeof globalThis.ResizeObserver === "function"
        ? new globalThis.ResizeObserver(measure)
        : null
    observer?.observe(container)
    globalThis.document?.fonts?.ready?.then(measure).catch(() => {})

    return () => {
      active = false
      observer?.disconnect()
    }
  }, [containerRef, enabled, title, wrapClass])

  return wraps
}

export default useTitleWrap
