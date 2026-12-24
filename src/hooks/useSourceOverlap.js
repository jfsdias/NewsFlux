import { useStore } from "@nanostores/react"
import { useEffect, useState } from "react"

import resolvePanoramaAccount from "@/store/panoramaAccount"
import { panoramaFeedsByIdState } from "@/store/panoramaFeedsState"
import { settingsState } from "@/store/settingsState"
import { readPanoramaCache } from "@/utils/home-panorama-cache"
import scheduleWhenIdle from "@/utils/idle-callback"
import { countSourceStories, measureSourceOverlap, overlapRows } from "@/utils/source-overlap"

/**
 * NF-0702: feed id -> `{ total, repeated }`, how many of a source's stories of the last day another
 * source also ran, from what Home already keeps on the device. Only while `active`, and only with
 * "Home panorama" and "Group stories" on (without them Home keeps no headlines). No request.
 *
 * Comparing a day of headlines takes a moment on a phone, so it waits until the browser is idle:
 * until then `repeated` is null and the caller keeps the line's place, so nothing moves later. Every
 * press counts again: the headlines may be newer, or too old by now. A number whose total did not
 * change stays on screen meanwhile.
 */
const useSourceOverlap = (active) => {
  const { groupHomeStories, homePanorama } = useStore(settingsState, {
    keys: ["groupHomeStories", "homePanorama"],
  })
  const feedsById = useStore(panoramaFeedsByIdState)
  const wanted = active && groupHomeStories && homePanorama
  const [overlap, setOverlap] = useState(
    /** @type {Map<string, { total: number, repeated: number | null }> | null} */ (null),
  )

  useEffect(() => {
    if (!wanted) {
      return
    }
    let cancelled = false
    let cancelIdle = () => {}
    const load = async () => {
      const account = await resolvePanoramaAccount()
      if (cancelled) {
        return
      }
      const rows = overlapRows(readPanoramaCache(account), { feedsById, now: Date.now() })
      setOverlap((known) => countSourceStories(rows, known))
      cancelIdle = scheduleWhenIdle(() => setOverlap(measureSourceOverlap(rows, { feedsById })))
    }
    void load()
    return () => {
      cancelled = true
      cancelIdle()
    }
  }, [wanted, feedsById])

  return wanted ? overlap : null
}

export default useSourceOverlap
