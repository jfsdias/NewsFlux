import { useStore } from "@nanostores/react"
import { useEffect } from "react"

import { visibleEntriesState } from "@/store/feedTriageState"
import { requestSameStory } from "@/store/sameStoryState"
import scheduleWhenIdle from "@/utils/idle-callback"

/**
 * Asks the index about the stories on screen: when they change, once the list has painted, and when the app comes
 * back to the foreground. There is no timer.
 *
 * @param {boolean} enabled
 */
const useSameStory = (enabled) => {
  const shown = useStore(visibleEntriesState)
  const ids = enabled ? shown.map(({ id }) => id).join(",") : ""

  useEffect(() => {
    if (!ids) {
      return
    }
    let frame = 0
    let cancelIdle = () => {}
    const cancel = () => {
      cancelAnimationFrame(frame)
      cancelIdle()
    }
    const ask = () => {
      cancel()
      if (document.visibilityState === "visible") {
        frame = requestAnimationFrame(() => {
          cancelIdle = scheduleWhenIdle(() => void requestSameStory(ids.split(",").map(Number)))
        })
      }
    }
    ask()
    document.addEventListener("visibilitychange", ask)
    return () => {
      cancel()
      document.removeEventListener("visibilitychange", ask)
    }
  }, [ids])
}

export default useSameStory
