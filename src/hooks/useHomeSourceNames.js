import { useStore } from "@nanostores/react"

import { catalogFeedsByIdState } from "@/store/dataState"
import { getSourceDisplayName } from "@/utils/source-identity"

const sourceId = (entry) => entry.feed_id ?? entry.feed?.id

// The source of an entry as Home names it: the catalog feed first, then the entry's own feed.
const useHomeSourceNames = () => {
  const catalogFeedsById = useStore(catalogFeedsByIdState)
  return (entry) => {
    const id = sourceId(entry)
    const catalogFeed = catalogFeedsById.get(String(id))
    const entryFeed =
      id != null && entry.feed?.id != null && String(entry.feed.id) === String(id)
        ? entry.feed
        : null
    const feed = catalogFeed ?? entryFeed ?? {}
    const name = getSourceDisplayName(catalogFeed ?? {}) || getSourceDisplayName(entryFeed ?? {})
    return { feed, name: name || String(id ?? "") }
  }
}

export default useHomeSourceNames
