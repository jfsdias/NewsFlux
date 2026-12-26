import { useStore } from "@nanostores/react"
import { useEffect, useState } from "react"

import { getFeedIcon } from "@/apis"
import useFeedIcons from "@/hooks/useFeedIcons"
import { dataState } from "@/store/dataState"
import { sourceTintsState } from "@/store/settingsState"
import sampleImageColor from "@/utils/sample-image-color"
import {
  getSourceTintChoice,
  pickIconColor,
  resolveSourceTint,
  SOURCE_TINT_AUTO,
} from "@/utils/source-tint"

// Per icon: its colour (or null) is worked out once per session.
const iconColors = new Map()

// The server's icon address does not allow its pixels to be read, so the colour comes from the
// icon as data: the one already in the store, or the API's.
const readIconColor = async (iconId, iconUrl) => {
  if (iconUrl.startsWith("data:")) {
    return await sampleImageColor(iconUrl, pickIconColor)
  }
  const { data } = await getFeedIcon(iconId)
  return await sampleImageColor(`data:${data}`, pickIconColor)
}

/**
 * The colour of a source (DESIGN.md §2.3): the reader's choice, else its icon's. Null while the
 * icon is being read, for an icon without colour, and when the reader turned it off.
 */
const useSourceTint = (feed) => {
  const { sessionRevision } = useStore(dataState, { keys: ["sessionRevision"] })
  const choice = getSourceTintChoice(useStore(sourceTintsState), feed?.id)
  const iconId = feed?.icon?.icon_id ?? 0
  const iconUrl = useFeedIcons(iconId, feed)?.url ?? null
  const key = `${sessionRevision}:${iconId}`
  const [, setReadKey] = useState("")
  const wanted = choice === SOURCE_TINT_AUTO && iconId !== 0 && Boolean(iconUrl)

  useEffect(() => {
    if (!wanted || iconColors.has(key)) {
      return
    }
    let cancelled = false
    const read = async () => {
      try {
        iconColors.set(key, await readIconColor(iconId, iconUrl))
      } catch {
        // Offline, or the server did not answer: asked again the next time the source opens.
        return
      }
      if (!cancelled) {
        setReadKey(key)
      }
    }
    void read()
    return () => {
      cancelled = true
    }
  }, [iconId, iconUrl, key, wanted])

  return feed ? resolveSourceTint(choice, iconColors.get(key) ?? null) : null
}

export default useSourceTint
