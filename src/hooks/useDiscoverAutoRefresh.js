import { useEffect, useRef } from "react"

import { msUntilRefresh } from "@/utils/discover"

/**
 * Calls `reload` once an interval after the headlines last settled, only while the document is
 * visible. A hidden page keeps no timer (an iOS Home Screen web app has no background fetch); when it
 * is shown again after more than one interval it refreshes at once. `settled` is any value that
 * changes each time a load finishes, so every load restarts the interval.
 */
const useDiscoverAutoRefresh = ({ enabled, minutes, reload, settled }) => {
  const lastLoadedAt = useRef(0)

  useEffect(() => {
    lastLoadedAt.current = Date.now()
  }, [settled])

  useEffect(() => {
    if (!enabled) {
      return
    }
    let timer = /** @type {ReturnType<typeof setTimeout> | null} */ (null)
    const stop = () => {
      // clearTimeout(null) is a no-op at runtime; the lib types refuse null, hence the cast.
      clearTimeout(/** @type {ReturnType<typeof setTimeout>} */ (timer))
      timer = null
    }
    const arm = () => {
      stop()
      if (document.visibilityState !== "visible") {
        return
      }
      timer = setTimeout(
        () => {
          timer = null
          if (document.visibilityState === "visible") {
            lastLoadedAt.current = Date.now()
            reload()
          }
        },
        msUntilRefresh({ lastLoadedAt: lastLoadedAt.current, minutes, now: Date.now() }),
      )
    }
    document.addEventListener("visibilitychange", arm)
    arm()
    return () => {
      document.removeEventListener("visibilitychange", arm)
      stop()
    }
  }, [enabled, minutes, reload, settled])
}

export default useDiscoverAutoRefresh
