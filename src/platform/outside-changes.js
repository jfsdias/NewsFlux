import { publishedSnapshot } from "./home-stories"

import { acceptEntriesStatus } from "@/hooks/useEntryActions"
import {
  contentState,
  invalidateArticleList,
  setActiveContent,
  setEntries,
} from "@/store/contentState"
import { getDataSessionRevision } from "@/store/dataState"
import { publishEntryStatusBatchEvent } from "@/utils/entry-status-mutation-events"
import { patchEntries } from "@/utils/fetched-content"
import { keepOutsideChange } from "@/utils/offline-reading"

// The story as the reader knows it: from the open list, else from what the phone was given.
const knownEntry = (id) => {
  const { activeContent, entries } = contentState.get()
  const entry =
    entries.find((item) => item.id === id) ?? (activeContent?.id === id && activeContent)
  if (entry) {
    return entry
  }
  const { essentials = [], latest = [] } = publishedSnapshot() ?? {}
  const story = [...essentials, ...latest].find((item) => item.id === id)
  return (
    story && {
      id,
      feed: { id: story.feedId },
      published_at: story.publishedAt,
      starred: story.starred,
      status: story.read ? "read" : "unread",
    }
  )
}

/**
 * A widget, notification or voice request changed these stories: the lists and the copy for reading
 * without internet follow. The phone tells the server.
 */
const applyOutsideChanges = ({ ids, read, starred }) => {
  void keepOutsideChange(ids, {
    ...(typeof read === "boolean" && { status: read ? "read" : "unread" }),
    ...(typeof starred === "boolean" && { starred }),
  })
  if (typeof read === "boolean") {
    const targetStatus = read ? "read" : "unread"
    const known = new Map(ids.map((id) => [id, knownEntry(id)]))
    acceptEntriesStatus([...known.values()].filter(Boolean), targetStatus)
    // Stories the app never loaded: their copies in other sources, and Home, follow too.
    const sessionRevision = getDataSessionRevision()
    publishEntryStatusBatchEvent(
      { entryIds: ids.filter((id) => !known.get(id)), targetStatus, sessionRevision },
      sessionRevision,
    )
  }
  if (typeof starred === "boolean") {
    const byId = new Map(ids.map((id) => [id, { starred }]))
    const { activeContent } = contentState.get()
    if (byId.has(activeContent?.id)) {
      setActiveContent({ ...activeContent, starred })
    }
    setEntries((entries) => patchEntries(entries, byId))
  }
  if (!contentState.get().activeContent) {
    invalidateArticleList()
  }
}

export default applyOutsideChanges
