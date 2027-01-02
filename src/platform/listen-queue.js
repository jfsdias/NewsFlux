import { Message } from "@arco-design/web-react"

import { getOriginalContent } from "@/apis"
import { polyglotState } from "@/hooks/useLanguage"
import { callNative, nativeBridge, onNative } from "@/platform/bridge"
import { displayedEntriesState } from "@/store/contentState"
import { catalogFeedsByIdState } from "@/store/dataState"
import { nativeSpeechState } from "@/store/nativeAppState"
import { getEntryMutationSessionRevision } from "@/utils/entry-mutation-state"
import {
  createQueueRunner,
  MIN_FULL_TEXT_WORDS,
  selectQueueEntries,
  wordCount,
} from "@/utils/listen-queue"
import { htmlToText, toSpeechItem } from "@/utils/speech-items"

/**
 * Queuing stories for the phone's player (docs/native-bridge.md). The queue itself lives in the
 * app; here the stories are prepared — the full text fetched when the source always gets it and
 * the story was not fetched yet — and handed over one at a time, so 30 queued stories never cause
 * 30 requests at once. A run ends when the player stops or is closed by the system, or when the
 * session changes (sign-out, another account).
 */

/** The menus that queue stories appear only when the app knows the queue methods. */
export const canListenQueue = () => typeof nativeBridge()?.speechAdd === "function"

/** The unread stories on screen and loaded, in the order of the list. */
export const unreadDisplayedEntries = () =>
  displayedEntriesState.get().filter((entry) => entry?.status === "unread")

/** Takes one story out of the player's queue; the one being read gives way to the next. */
export const removeFromListenQueue = (entryId) => callNative("speechRemove", { entryId })

// The player's state event keeps the bar and the sheet current.
onNative("speechState", (state) => {
  if (state) {
    nativeSpeechState.set(state)
  }
})

/** One story as the player reads it: the stored text, or the fetched full text when it was not fetched yet. */
const prepareEntry = async (entry) => {
  let content = typeof entry.content === "string" ? entry.content : ""
  const feedId = entry.feed?.id ?? entry.feed_id
  const feed =
    feedId === undefined || feedId === null
      ? undefined
      : catalogFeedsByIdState.get().get(String(feedId))
  if (feed?.crawler === true && wordCount(htmlToText(content)) < MIN_FULL_TEXT_WORDS) {
    // "Always get full text" is on for the source and this story was not fetched yet: the full
    // text is fetched first, by the way the reader already has. It fails, the stored text is read.
    try {
      const fetched = await getOriginalContent(entry.id, { save: false })
      if (typeof fetched?.content === "string" && fetched.content.trim() !== "") {
        content = fetched.content
      }
    } catch {
      // The stored text is read.
    }
  }
  const item = toSpeechItem({ ...entry, content })
  return item.chunks.length > 0 ? item : null
}

const addItem = async (item) => {
  const result = await callNative("speechAdd", { items: [item] })
  // The state event may still be on its way: ask once, so a stop right after is seen at once.
  const state = await callNative("speechState")
  if (state) {
    nativeSpeechState.set(state)
  }
  return (result?.added ?? 1) > 0
}

const runner = createQueueRunner({ addItem, prepare: prepareEntry })

/**
 * Queues stories in the order given, at most 30, skipping the ones already in the queue. When the
 * player was idle and reading begins, its bar is the answer and no message is shown; otherwise a
 * passing message says how many were added.
 *
 * @param {Array<{ id?: unknown }>} entries
 * @returns {Promise<{ added: number, started: boolean }>}
 */
export const queueStories = async (entries) => {
  if (!canListenQueue() || !Array.isArray(entries) || entries.length === 0) {
    return { added: 0, started: false }
  }
  const queueAnswer = await callNative("speechQueue")
  const known = new Set((queueAnswer?.queue ?? []).map((row) => Number(row?.entryId)))
  const selected = selectQueueEntries(entries, { knownEntryIds: known })
  if (selected.length === 0) {
    return { added: 0, started: false }
  }
  const wasIdle = nativeSpeechState.get().status === "idle"
  const sessionRevision = getEntryMutationSessionRevision()
  const run = runner.enqueue(selected, (added) => {
    if (getEntryMutationSessionRevision() !== sessionRevision) {
      return true // sign-out or another account: the run ends with the session
    }
    const idle = nativeSpeechState.get().status === "idle"
    return (added > 0 || !wasIdle) && idle // the player stopped or was closed by the system
  })
  await run.done
  const started = wasIdle && run.added > 0 && nativeSpeechState.get().status !== "idle"
  if (run.added > 0 && !started) {
    const { polyglot } = polyglotState.get()
    Message.success(polyglot.t("listen.added", { smart_count: run.added }))
  }
  return { added: run.added, started }
}
