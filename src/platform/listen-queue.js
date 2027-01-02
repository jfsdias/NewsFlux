import { Message } from "@arco-design/web-react"

import { getOriginalContent } from "@/apis"
import { polyglotState } from "@/hooks/useLanguage"
import { callNative, nativeBridge } from "@/platform/bridge"
import { displayedEntriesState } from "@/store/contentState"
import { catalogFeedsByIdState } from "@/store/dataState"
import { nativeSpeechState } from "@/store/nativeAppState"
import { getEntryMutationSessionRevision } from "@/utils/entry-mutation-state"
import {
  createQueueRunner,
  createRunEnd,
  GUESSED_TEASER_WORDS,
  MAX_QUEUE_STORIES,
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

/**
 * What "Listen to this list" queues: the unread stories on screen and loaded, in the order of the
 * list; where none is unread (Saved, History), the stories on screen.
 */
export const listQueueEntries = () => {
  const displayed = displayedEntriesState.get()
  const unread = displayed.filter((entry) => entry?.status === "unread")
  return unread.length > 0 ? unread : displayed
}

/** Whether any story is on screen and loaded, for the item of the list menu. */
export const hasDisplayedEntries = () => displayedEntriesState.get().length > 0

/** Asks the player's state once and keeps the answer; used after an add and after a remove. */
const syncSpeechState = async () => {
  const state = await callNative("speechState")
  if (state) {
    nativeSpeechState.set(state)
  }
}

/** Takes one story out of the player's queue; the one being read gives way to the next. */
export const removeFromListenQueue = async (entryId) => {
  const result = await callNative("speechRemove", { entryId })
  await syncSpeechState()
  return result
}

/** One story as the player reads it: the stored text, or the fetched full text when it was not fetched yet. */
const prepareEntry = async (entry) => {
  let content = typeof entry.content === "string" ? entry.content : ""
  const feedId = entry.feed?.id ?? entry.feed_id
  const feed =
    feedId === undefined || feedId === null
      ? undefined
      : catalogFeedsByIdState.get().get(String(feedId))
  if (feed?.crawler === true && wordCount(htmlToText(content)) < GUESSED_TEASER_WORDS) {
    // "Always get full text" is on for the source and this story was not fetched yet — that is a
    // guess, as Miniflux fetches it on arrival: the full text is fetched first, by the way the
    // reader already has. It fails, the stored text is read.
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

/** The answer of the last speechAdd of the run in progress (runs never overlap: they chain). */
let lastAddAnswer = null

const addItem = async (item) => {
  const result = await callNative("speechAdd", { items: [item] })
  lastAddAnswer = result
  // The state event is followed by sync.js in the app; here it is asked once, so a stop right
  // after the add is seen at once.
  await syncSpeechState()
  return (result?.added ?? 1) > 0
}

const runner = createQueueRunner({ addItem, prepare: prepareEntry })

/**
 * Queues stories in the order given, at most 30 in all — the limit counts what is in the queue
 * already — skipping the ones already in the queue. When the player was idle and reading begins,
 * its bar is the answer and no message is shown; every other tap gets a passing message.
 *
 * @param {Array<{ id?: unknown }>} entries
 * @returns {Promise<{ added: number, started: boolean }>}
 */
export const queueStories = async (entries) => {
  const { polyglot } = polyglotState.get()
  if (!canListenQueue() || !Array.isArray(entries) || entries.length === 0) {
    return { added: 0, started: false }
  }
  const queueAnswer = await callNative("speechQueue")
  const known = new Set((queueAnswer?.queue ?? []).map((row) => Number(row?.entryId)))
  const limit = Math.max(MAX_QUEUE_STORIES - known.size, 0)
  const selected = selectQueueEntries(entries, { knownEntryIds: known, limit })
  if (selected.length === 0) {
    // No tap without an answer: everything offered is in the queue already, or it is full.
    Message.info(
      known.size >= MAX_QUEUE_STORIES
        ? polyglot.t("listen.queue_full", { smart_count: MAX_QUEUE_STORIES })
        : polyglot.t("listen.already_queued"),
    )
    return { added: 0, started: false }
  }
  // Were stories left out because the limit cut the choice?
  const cutByLimit =
    selectQueueEntries(entries, { knownEntryIds: known, limit: Number.MAX_SAFE_INTEGER }).length >
    selected.length
  const wasIdle = nativeSpeechState.get().status === "idle"
  const sessionRevision = getEntryMutationSessionRevision()
  const endRule = createRunEnd({
    wasIdle,
    getStatus: () => nativeSpeechState.get().status,
    isSessionEnded: () => getEntryMutationSessionRevision() !== sessionRevision,
  })
  lastAddAnswer = null
  const run = runner.enqueue(selected, () => endRule(lastAddAnswer))
  await run.done
  // Reading began when the player was idle and at least one story was added; the state is not
  // looked at for it (while the phone's service starts, it still says idle).
  const started = wasIdle && run.added > 0
  if (run.added > 0) {
    if (!started) {
      Message.success(
        polyglot.t(cutByLimit ? "listen.added_queue_full" : "listen.added", {
          smart_count: run.added,
        }),
      )
    }
  } else {
    // Nothing could be read aloud (the system refused to start, or no story had text).
    Message.info(polyglot.t("listen.nothing_readable"))
  }
  return { added: run.added, started }
}
