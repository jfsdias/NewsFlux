import { Message } from "@arco-design/web-react"

import createCopiesReader from "./copies-reader"

import { getAllEntryIds, getEntry } from "@/apis"
import { updateEntriesStatusOptimistically } from "@/hooks/useEntryActions"
import { polyglotState } from "@/hooks/useLanguage"
import { contentState } from "@/store/contentState"
import { catalogFeedsByIdState, getDataSessionRevision } from "@/store/dataState"
import { offlineState } from "@/store/offlineState"
import { sameStoryAnswersOf } from "@/store/sameStoryState"
import { settingsState } from "@/store/settingsState"
import { otherSourcesOf, versionsOnScreen } from "@/store/storyCopiesState"
import { ENTRY_UPDATE_BATCH_SIZE } from "@/utils/constants"
import {
  subscribeEntryStatusBatchEvents,
  subscribeEntryStatusMutationEvents,
} from "@/utils/entry-status-mutation-events"
import { isBrowserOffline } from "@/utils/offline-reading"

// Up to here each copy is asked for by itself, which the copy for reading offline can answer too. A whole source marked
// as read brings hundreds: the list of what is unread tells them all at once.
const FEW = 5

const isAway = () => offlineState.get().unreachable || isBrowserOffline()

/** Null once the server says it is gone; nothing when nobody could tell. */
const askFor = async ({ id }) => {
  try {
    return await getEntry(id, { retry: false })
  } catch (error) {
    return error?.status === 404 ? null : undefined
  }
}

/** The copies as entries: from the screen, or as the server has them. `unknown` are those it did not tell about. */
const withStatus = async (copies) => {
  const { activeContent, entries: listed } = contentState.get()
  const loaded = new Map([...listed, activeContent].map((entry) => [entry?.id, entry]))
  const known = copies.map((copy) => loaded.get(copy.id) ?? copy)
  const entries = known.filter(({ status }) => status !== undefined)
  const missing = known.filter(({ status }) => status === undefined)
  if (missing.length <= FEW || isAway()) {
    const found = await Promise.all(missing.map((copy) => askFor(copy)))
    return {
      entries: [...entries, ...found.filter(Boolean)],
      unknown: missing.filter((_, index) => found[index] === undefined).map(({ id }) => id),
    }
  }
  try {
    const [unread, starred] = await Promise.all([
      getAllEntryIds({ status: "unread" }),
      getAllEntryIds({ status: "unread", starred: true }),
    ])
    const [isUnread, isStarred] = [new Set(unread), new Set(starred)]
    const told = missing.map((copy) => ({
      ...copy,
      feed: { id: copy.feed_id },
      starred: isStarred.has(copy.id),
      status: isUnread.has(copy.id) ? "unread" : "read",
    }))
    return { entries: [...entries, ...told], unknown: [] }
  } catch (error) {
    console.error("Failed to look for the unread copies:", error)
    return { entries, unknown: missing.map(({ id }) => id) }
  }
}

// The reader's own change went through: a copy that did not follow is put back by itself and stays as it was. One that
// did not come back is said, since Undo promised it.
const onError = (error, status) => {
  console.error("Failed to change the copies of a story:", error)
  if (status === "unread") {
    Message.error(polyglotState.get().polyglot.t("actions.mark_as_unread_error"))
  }
}

const setStatus = (entries, status) => {
  for (let start = 0; start < entries.length; start += ENTRY_UPDATE_BATCH_SIZE) {
    updateEntriesStatusOptimistically(
      entries.slice(start, start + ENTRY_UPDATE_BATCH_SIZE),
      status,
      (error) => onError(error, status),
    )
  }
}

/** @type {ReturnType<typeof createCopiesReader> | null} */
let current = null

/** For as long as the session lasts. */
export const startReadingCopies = () => {
  const reader = createCopiesReader({
    answersOf: sameStoryAnswersOf,
    copiesIn: (answer) => otherSourcesOf(answer, answer, catalogFeedsByIdState.get()),
    copiesOnScreen: versionsOnScreen,
    getSessionRevision: getDataSessionRevision,
    isOn: () => settingsState.get().readCopiesToo,
    setStatus,
    withStatus,
  })
  current = reader
  const stops = [
    subscribeEntryStatusMutationEvents(reader.onChange),
    subscribeEntryStatusBatchEvents(reader.onBatch),
    offlineState.listen((state, previous) => {
      if (previous?.unreachable && !state.unreachable) {
        reader.onReachable()
      }
    }),
  ]
  return () => {
    for (const stop of stops) {
      stop()
    }
    reader.stop()
    if (current === reader) {
      current = null
    }
  }
}

/** How many copies in other sources were read with these stories. */
export const countCopiesRead = async (ids) => (current ? current.countTaken(ids) : 0)
