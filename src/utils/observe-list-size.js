// Dynamic Type changes the page cuts even when the list's own box stays the same.
const observeListSize = (element, update) => {
  const event = "nf-root-font-size-change"
  globalThis.addEventListener?.(event, update)
  const observer =
    typeof globalThis.ResizeObserver === "function" ? new globalThis.ResizeObserver(update) : null
  if (observer) {
    observer.observe(element)
  } else {
    globalThis.addEventListener?.("resize", update)
  }
  return () => {
    globalThis.removeEventListener?.(event, update)
    if (observer) {
      observer.disconnect()
    } else {
      globalThis.removeEventListener?.("resize", update)
    }
  }
}

export default observeListSize
