import { useEffect } from "react"

import { publishHomeStories } from "@/platform/home-stories"

const PUBLISH_DELAY_MS = 1000

/** The phone app's widgets, notifications and "Listen" show the stories Home shows. */
const useHomeStoriesPublisher = ({ entries, essentialItems, isReady, standsOut, unread }) => {
  useEffect(() => {
    if (!isReady) {
      return
    }
    const timer = setTimeout(
      () =>
        publishHomeStories({
          essentials: essentialItems.map(({ entry }) => entry),
          entries: entries.filter((entry) => standsOut(entry)),
          unread,
        }),
      PUBLISH_DELAY_MS,
    )
    return () => clearTimeout(timer)
  }, [isReady, essentialItems, entries, standsOut, unread])
}

export default useHomeStoriesPublisher
