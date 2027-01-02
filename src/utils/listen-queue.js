/**
 * The listening queue of the phone app (docs/native-bridge.md), web side: which stories go in,
 * in which order and how many, and the rule that one story is prepared at a time, so 30 queued
 * stories never cause 30 requests at once. Pure and node-testable.
 */

/** The queue never holds more than this many stories (SpeechQueue.maxItems on the phones). */
export const MAX_QUEUE_STORIES = 30

/**
 * A stored text of fewer than this many words is guessed to be only a teaser: Miniflux fetches
 * the full text on arrival when the source has "Always get full text" on, so "not fetched yet"
 * can only be guessed — a source with it on and a stored text this short.
 */
export const GUESSED_TEASER_WORDS = 120

/** Words of a plain text, whitespace-separated. */
export const wordCount = (text) =>
  String(text ?? "")
    .split(/\s+/u)
    .filter(Boolean).length

/**
 * The stories to queue, in the order of the list: the ones already in the queue are left out and
 * at most `limit` are taken. Null entries drop out.
 *
 * @param {Array<{ id?: unknown }>} entries
 * @param {{ knownEntryIds?: Set<number>, limit?: number }} [options]
 */
export const selectQueueEntries = (
  entries,
  { knownEntryIds = new Set(), limit = MAX_QUEUE_STORIES } = {},
) => {
  const seen = new Set(knownEntryIds)
  const chosen = []
  for (const entry of entries ?? []) {
    if (chosen.length >= limit) {
      break
    }
    if (!entry) {
      continue
    }
    const id = Number(entry.id)
    if (!Number.isSafeInteger(id) || seen.has(id)) {
      continue
    }
    seen.add(id)
    chosen.push(entry)
  }
  return chosen
}

/**
 * The way of stories into one queue of the phone, which `run` names: the phone gives its queue
 * another number when it is replaced or stopped, and refuses a story sent with an old one. So the
 * phone alone says when a queue is over; nothing is guessed from the state of its player.
 *
 * Stories are handed over one at a time, also those of several taps: `prepare` may fetch a full
 * text, so it is awaited before the next story is even looked at, and `add` is awaited before the
 * next preparation.
 *
 * @param {{
 *   run: number,
 *   prepare: (entry: object) => Promise<object | null>,
 *   add: (item: object, run: number) => Promise<{ added: number, queue: number, run: number } | null>,
 *   isSessionEnded?: () => boolean,
 * }} options
 */
export const createQueueFeed = ({ add, isSessionEnded = () => false, prepare, run }) => {
  /** The stories accepted and not handed over yet. */
  const waiting = new Set()
  let over = false
  let chain = /** @type {Promise<unknown>} */ (Promise.resolve())

  const isOver = () => over || isSessionEnded()

  // A story that cannot be prepared is left out; the others go on.
  const readable = async (entry) => {
    try {
      return await prepare(entry)
    } catch {
      return null
    }
  }

  const deliver = async (entries, heard) => {
    let added = 0
    for (const entry of entries) {
      const item = isOver() ? null : await readable(entry)
      if (isOver()) {
        return { added, cut: true }
      }
      if (item) {
        const answer = await add(item, run)
        if (answer && answer.added > 0) {
          added += 1
          heard()
        } else if (!answer || answer.run !== run || answer.queue === 0) {
          // Another queue, or the phone did not let the reading start: nothing more goes in.
          over = true
          return { added, cut: answer ? answer.run !== run : false }
        }
      }
      waiting.delete(Number(entry.id))
    }
    return { added, cut: false }
  }

  /**
   * @param {Array<{ id?: unknown }>} entries already selected (order and limit applied)
   * @returns {{ first: Promise<unknown>, done: Promise<{ added: number, cut: boolean }> }} `first`
   *   settles when the first story is in the queue, or with `done`; `cut` says that the queue
   *   ended before all of them were in, by the reader's own hand or with the session
   */
  const enqueue = (entries) => {
    const ids = entries.map(({ id }) => Number(id))
    for (const id of ids) {
      waiting.add(id)
    }
    /** @type {(value?: unknown) => void} */
    let heard
    const first = new Promise((resolve) => {
      heard = resolve
    })
    const done = chain
      .then(() => deliver(entries, heard))
      .finally(() => {
        for (const id of ids) {
          waiting.delete(id)
        }
        heard()
      })
    chain = done
    return { done, first }
  }

  return { enqueue, isOver, run, waiting }
}
