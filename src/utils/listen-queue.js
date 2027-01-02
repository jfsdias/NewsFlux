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
 * Hands the queued stories over one at a time: `prepare` may fetch a full text, so it is awaited
 * before the next story is even looked at, and `addItem` is awaited before the next preparation.
 * A run ends when `isEnded(addedSoFar)` says so — the player stopped, the account changed — and
 * the stories still waiting are then neither prepared nor added.
 *
 * @param {{ prepare: (entry: object) => Promise<object | null>, addItem: (item: object) => Promise<unknown> }} handlers
 */
export const createQueueRunner = ({ addItem, prepare }) => {
  let chain = Promise.resolve()
  /**
   * @param {object[]} entries already selected (order and limit applied)
   * @param {(added: number) => boolean} [isEnded]
   * @returns {{ added: number, cancelled: boolean, done: Promise<void> }}
   */
  const enqueue = (entries, isEnded = () => false) => {
    const run = { added: 0, cancelled: false, done: Promise.resolve() }
    const step = async () => {
      for (const entry of entries) {
        if (run.cancelled || isEnded(run.added)) {
          return
        }
        const item = await prepare(entry)
        if (run.cancelled || isEnded(run.added)) {
          return
        }
        if (!item) {
          continue
        }
        // addItem may refuse the story (the queue is full): only a handed-over story counts.
        if ((await addItem(item)) !== false) {
          run.added += 1
        }
      }
    }
    // A throwing run must not poison the chain: done always resolves, so the next run still runs.
    run.done = chain.then(step).catch(() => {})
    chain = run.done
    return run
  }
  return { enqueue }
}

/**
 * When a queue run ends, as a pure rule. It ends when the answer of the last add says the queue
 * is empty (`queue: 0`: the system refused to start the player, or the player stopped), or when
 * the player's state is `idle` after a state other than `idle` was seen since the run began (or
 * the player was not idle when it began), or when the session ended (sign-out, another account).
 * The state alone is not enough: while the phone's service is still starting, `speechState` says
 * `idle` although the queue is filling up.
 *
 * @param {{ wasIdle: boolean, getStatus: () => string, isSessionEnded: () => boolean }} options
 * @returns {(addAnswer: { queue?: number } | null) => boolean} called with the answer of the
 *   last add (null before the first one)
 */
export const createRunEnd = ({ wasIdle, getStatus, isSessionEnded }) => {
  let heard = !wasIdle
  return (addAnswer) => {
    if (addAnswer != null && Number(addAnswer.queue) === 0) {
      return true
    }
    if (isSessionEnded()) {
      return true
    }
    const idle = getStatus() === "idle"
    if (!idle) {
      heard = true
    }
    return idle && heard
  }
}
