import { Message } from "@arco-design/web-react"

import { getOriginalContent } from "@/apis"
import { polyglotState } from "@/hooks/useLanguage"
import { callNative, nativeBridge } from "@/platform/bridge"
import { displayedEntriesState } from "@/store/contentState"
import { catalogFeedsByIdState } from "@/store/dataState"
import { nativeSpeechState } from "@/store/nativeAppState"
import { getEntryMutationSessionRevision } from "@/utils/entry-mutation-state"
import {
  createQueueFeed,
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
 * 30 requests at once. The phone numbers its queues and refuses a story meant for one that was
 * stopped or replaced; a change of session (sign-out, another account) ends it here too.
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

const addItem = async (item, run) => {
  const answer = await callNative("speechAdd", { items: [item], run })
  // The app's events move the bar too (sync.js); asked here, it follows at once.
  await syncSpeechState()
  return answer
}

/** How long a tap may go without an answer: a full text being fetched can take longer. */
const ANSWER_MS = 1000

/** The phone did not let the reading start, or no story had text. After a stop, nothing is said. */
const sayNothingRead = async (done) => {
  const { added, cut } = await done
  if (added === 0 && !cut) {
    Message.info(polyglotState.get().polyglot.t("listen.nothing_readable"))
  }
}

/** The stories on their way to the phone's present queue; another queue gets another one. */
let feed = /** @type {ReturnType<typeof createQueueFeed> | null} */ (null)

const feedOf = (run) => {
  let present = feed
  if (!present || present.run !== run || present.isOver()) {
    const sessionRevision = getEntryMutationSessionRevision()
    present = createQueueFeed({
      add: addItem,
      isSessionEnded: () => getEntryMutationSessionRevision() !== sessionRevision,
      prepare: prepareEntry,
      run,
    })
    feed = present
  }
  return present
}

/**
 * Queues stories in the order given, at most 30 in all — the limit counts what is in the queue
 * and on its way to it — skipping the ones already there. It answers as soon as the stories are
 * accepted; `done` is for who needs the end. When nothing was being read, the player's bar is the
 * answer, and a passing message comes only if it takes longer; every other tap gets one at once.
 *
 * @param {Array<{ id?: unknown }>} entries
 * @returns {Promise<{ accepted: number, done: Promise<unknown> }>}
 */
export const queueStories = async (entries) => {
  const nothing = { accepted: 0, done: Promise.resolve() }
  if (!canListenQueue() || !Array.isArray(entries) || entries.length === 0) {
    return nothing
  }
  const { polyglot } = polyglotState.get()
  const present = await callNative("speechQueue")
  if (!present) {
    Message.info(polyglot.t("listen.nothing_readable"))
    return nothing
  }
  const way = feedOf(present.run)
  const isQuiet = present.queue.length === 0 && way.waiting.size === 0
  const known = new Set([...present.queue.map((row) => Number(row.entryId)), ...way.waiting])
  const offered = selectQueueEntries(entries, {
    knownEntryIds: known,
    limit: Number.MAX_SAFE_INTEGER,
  })
  const selected = offered.slice(0, Math.max(MAX_QUEUE_STORIES - known.size, 0))
  if (selected.length === 0) {
    // No tap without an answer: everything offered is in the queue already, or it is full.
    Message.info(
      offered.length > 0
        ? polyglot.t("listen.queue_full", { smart_count: MAX_QUEUE_STORIES })
        : polyglot.t("listen.already_queued"),
    )
    return nothing
  }
  const { done, first } = way.enqueue(selected)
  const sayAdded = () =>
    Message.success(
      polyglot.t(selected.length < offered.length ? "listen.added_queue_full" : "listen.added", {
        smart_count: selected.length,
      }),
    )
  if (isQuiet) {
    const timer = setTimeout(sayAdded, ANSWER_MS)
    void first.then(() => clearTimeout(timer))
  } else {
    sayAdded()
  }
  void sayNothingRead(done)
  return { accepted: selected.length, done }
}
