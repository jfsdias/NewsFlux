import { useStore } from "@nanostores/react"
import { useEffect, useMemo } from "react"

import { getFeedIcon } from "@/apis"
import { authState } from "@/store/authState"
import { dataState, getDataSessionRevision } from "@/store/dataState"
import { defaultIcon, feedIconsState } from "@/store/feedIconsState"
import createBatchedWrites from "@/utils/batched-writes"

const pendingIconRequests = new Map()

const isCurrentIconRequest = (id, request) =>
  pendingIconRequests.get(id) === request && request.sessionRevision === getDataSessionRevision()

// Every icon written to the store is a synchronous React render of the marks that show it
// (useSyncExternalStore). Home asks for hundreds of icons at once; written one response at a time,
// those back-to-back synchronous commits tripped React's update-depth guard (#185). Loaded icons
// are written together instead, a few times per second at most.
const ICON_WRITE_WINDOW_MS = 100

const loadedIconWrites = createBatchedWrites((loaded) => {
  for (const [id, { icon, request }] of loaded) {
    if (isCurrentIconRequest(id, request)) {
      feedIconsState.setKey(id, icon)
    }
    if (pendingIconRequests.get(id) === request) {
      pendingIconRequests.delete(id)
    }
  }
}, ICON_WRITE_WINDOW_MS)

const loadFeedIcon = async (id, request) => {
  try {
    const { data: iconData } = await getFeedIcon(id)
    if (isCurrentIconRequest(id, request)) {
      // The request stays pending until the write, so a mark mounted meanwhile does not ask again.
      loadedIconWrites.queue(id, { icon: { ...defaultIcon, url: `data:${iconData}` }, request })
      return
    }
  } catch {
    // FeedIcon falls back to the website icon when the API icon cannot be loaded.
  }
  if (pendingIconRequests.get(id) === request) {
    pendingIconRequests.delete(id)
  }
}

/**
 * @param {number} id
 * @param {{ icon?: { external_icon_id?: string } } | null} [feed]
 */
const useFeedIcons = (id, feed = null) => {
  const { server } = useStore(authState)
  const { sessionRevision } = useStore(dataState, { keys: ["sessionRevision"] })
  // Only this icon's key: every icon that loads would otherwise re-render every source mark on
  // the page, hundreds of synchronous renders on Home (React #185).
  const iconKeys = useMemo(() => [id], [id])
  const feedIcon = useStore(feedIconsState, { keys: iconKeys })[id]
  const externalIconId = feed?.icon?.external_icon_id

  useEffect(() => {
    if (externalIconId) {
      pendingIconRequests.delete(id)

      const iconURL = `${server}/feed-icon/${externalIconId}`
      if (feedIcon?.url !== iconURL) {
        feedIconsState.setKey(id, { ...defaultIcon, url: iconURL })
      }
      return
    }

    if (feedIcon) {
      return
    }

    const pendingRequest = pendingIconRequests.get(id)
    if (pendingRequest?.sessionRevision === sessionRevision && pendingRequest.server === server) {
      return
    }

    const request = { server, sessionRevision }
    pendingIconRequests.set(id, request)
    void loadFeedIcon(id, request)
  }, [externalIconId, feedIcon, id, server, sessionRevision])

  return feedIcon
}

export default useFeedIcons
