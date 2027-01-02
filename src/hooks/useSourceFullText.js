import { Message } from "@arco-design/web-react"
import { useStore } from "@nanostores/react"
import { useState } from "react"

import { updateFeed } from "@/apis"
import { polyglotState } from "@/hooks/useLanguage"
import { catalogFeedsByIdState, getDataSessionRevision, setFeedsData } from "@/store/dataState"
import { applyFullTextToFeeds } from "@/utils/source-full-text"

// The feed's "always get full text" switch. Only the `crawler` field is sent: Miniflux keeps every
// field that is left out. The catalog follows the server's answer, so Settings shows the same.
const useSourceFullText = (feedId) => {
  const { polyglot } = useStore(polyglotState)
  const feed = useStore(catalogFeedsByIdState).get(String(feedId))
  const [saving, setSaving] = useState(false)

  const setEnabled = async (isFullText) => {
    if (!feed || saving) {
      return false
    }
    const sessionRevision = getDataSessionRevision()
    setSaving(true)
    try {
      await updateFeed(feed.id, { isFullText })
      if (sessionRevision !== getDataSessionRevision()) {
        return false
      }
      setFeedsData((feeds) => applyFullTextToFeeds(feeds, feed.id, isFullText))
      Message.success(
        polyglot.t(isFullText ? "reader_chrome.full_text_on" : "reader_chrome.full_text_off", {
          title: feed.title,
        }),
      )
      return true
    } catch (error) {
      console.error(`Failed to change full text for feed ${feed.id}:`, error)
      if (sessionRevision === getDataSessionRevision()) {
        Message.error(polyglot.t("feed_table.update_feed_error"))
      }
      return false
    } finally {
      setSaving(false)
    }
  }

  return {
    available: feed !== undefined,
    enabled: feed?.crawler === true,
    saving,
    setEnabled,
  }
}

export default useSourceFullText
