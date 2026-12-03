const subscriptions = new Map()

const subscribeMediaQuery = (media, notify) => {
  if (typeof globalThis.matchMedia !== "function") {
    return null
  }
  let entry = subscriptions.get(media)
  if (!entry) {
    try {
      const query = globalThis.matchMedia(media)
      const listeners = new Set()
      const handler = () => {
        for (const listener of listeners) {
          listener()
        }
      }
      let cleanup
      if (
        typeof query.addEventListener === "function" &&
        typeof query.removeEventListener === "function"
      ) {
        query.addEventListener("change", handler)
        cleanup = () => query.removeEventListener("change", handler)
      } else if (
        typeof query.addListener === "function" &&
        typeof query.removeListener === "function"
      ) {
        query.addListener(handler)
        cleanup = () => query.removeListener(handler)
      } else {
        return null
      }
      entry = { listeners, cleanup }
      subscriptions.set(media, entry)
    } catch {
      return null
    }
  }
  entry.listeners.add(notify)
  return () => {
    entry.listeners.delete(notify)
    if (entry.listeners.size === 0) {
      entry.cleanup()
      subscriptions.delete(media)
    }
  }
}

export default subscribeMediaQuery
