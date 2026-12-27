// A long source marked as read without a connection fits; past that, the oldest stories without an answer are let go.
const MAX_WAITING = 2000
const RETRY_MS = 60_000

const sourceOf = (copy) => copy.feed_id ?? copy.feed?.id

/**
 * Reading a story once reads it in every source: whatever marks it as read (a tap, a swipe, a selection, a whole
 * source), its unread copies follow, and what brings it back, Undo included, brings back the copies it took.
 *
 * It listens to what the server has taken, so no place that marks stories needs to know about copies. It only ever
 * changes `status`, one step deep: the copies of a copy are not looked for.
 *
 * @param {{
 *   answersOf: (ids: number[]) => Promise<{ answers: Map<number, any>, unasked: number[] }>,
 *   copiesIn: (answer: any) => any[],
 *   copiesOnScreen: (id: number) => { copies: any[], source?: number },
 *   getSessionRevision: () => unknown,
 *   isOn: () => boolean,
 *   later?: (job: () => void, ms: number) => () => void,
 *   setStatus: (entries: any[], status: "read" | "unread") => void,
 *   withStatus: (copies: any[]) => Promise<{ entries: any[], unknown: number[] }>,
 * }} deps `copiesOnScreen` also says the story's own source. `unasked` and `unknown` are the stories, and the copies,
 * nobody could tell about now: they are asked for again. `withStatus` leaves out the copies that are gone. `later`
 * returns what calls it off.
 */
const createCopiesReader = ({
  answersOf,
  copiesIn,
  copiesOnScreen,
  getSessionRevision,
  isOn,
  later = (job, ms) => {
    const timer = setTimeout(job, ms)
    return () => clearTimeout(timer)
  },
  setStatus,
  withStatus,
}) => {
  // By story read and not followed yet, when, and the copies on its card: the list may have changed when the server
  // answers.
  const seen = new Map()
  // By story, the copies that were unread until it was read, with the story's own source.
  const taken = new Map()
  // By copy, the status asked for here and not settled yet: its events are not the reader's.
  const asked = new Map()
  // Read stories whose copies are not all known yet, for want of a connection or of an answer.
  const waiting = new Set()
  let cancelRetry = /** @type {(() => void) | null} */ (null)
  // The status each story was last given in this session, which the server or an old card may not tell yet, and when the
  // reader gave it: a copy they changed after its story was read is theirs.
  const changed = new Map()
  let clock = 0
  let isChanging = false
  let working = Promise.resolve()
  let onSettled = []

  const enqueue = (job) => {
    const revision = getSessionRevision()
    const isCurrent = () => revision === getSessionRevision()
    working = working
      .then(() => (isCurrent() ? job(isCurrent) : null))
      .catch((error) => console.error("Failed to follow a story's copies:", error))
      .then(retryLater)
  }

  const retryLater = () => {
    if (waiting.size > 0 && !cancelRetry) {
      cancelRetry = later(() => {
        cancelRetry = null
        settle([...waiting], "read")
      }, RETRY_MS)
    }
  }

  const change = (entries, status) => {
    if (entries.length > 0) {
      for (const { id } of entries) {
        asked.set(id, status)
        changed.set(id, { at: 0, status })
        // Its own reading, if there was one, is over.
        seen.delete(id)
        waiting.delete(id)
      }
      isChanging = true
      try {
        setStatus(entries, status)
      } finally {
        isChanging = false
      }
    }
  }

  const isRead = (id) => changed.get(id)?.status === "read"
  const isBack = (id) => changed.get(id)?.status === "unread"
  const isTheirs = (id, at) => changed.get(id)?.at > at
  const forget = (ids, status) => {
    for (const id of ids) {
      if (changed.get(id)?.status === status) {
        changed.delete(id)
      }
    }
  }

  // The copies of its card that are known by now have followed, or were read.
  const waitFor = (id, unknown) => {
    const { copies, ...reading } = seen.get(id)
    seen.set(id, { ...reading, copies: copies.filter((copy) => unknown.has(copy.id)) })
    waiting.add(id)
    if (waiting.size > MAX_WAITING) {
      const [oldest] = waiting
      waiting.delete(oldest)
      seen.delete(oldest)
    }
  }

  const follow = (ids) => async (isCurrent) => {
    const stories = new Map()
    for (const id of ids) {
      if (seen.has(id) && !isBack(id)) {
        stories.set(id, seen.get(id))
      }
    }
    // Not the ones brought back since, nor read again: that reading follows by itself.
    const current = () => [...stories].filter(([id, reading]) => seen.get(id) === reading)
    if (stories.size === 0) {
      return
    }
    const { answers, unasked } = await answersOf([...stories.keys()])
    if (!isCurrent()) {
      return
    }
    const storyOf = new Map()
    const copies = []
    for (const [id, { at, copies: onCard, source: ownSource }] of current()) {
      const answer = answers.get(id)
      const source = ownSource ?? answer?.feed_id
      for (const copy of [...onCard, ...(answer ? copiesIn(answer) : [])]) {
        const isDone = stories.has(copy.id) || storyOf.has(copy.id) || isRead(copy.id)
        if (!isDone && !isTheirs(copy.id, at)) {
          storyOf.set(copy.id, { at, id, source })
          copies.push(copy)
        }
      }
    }
    const { entries, unknown } =
      copies.length > 0 ? await withStatus(copies) : { entries: [], unknown: [] }
    if (!isCurrent()) {
      return
    }
    const untold = new Set(unknown)
    const left = new Set([...unasked, ...unknown.map((id) => storyOf.get(id).id)])
    const followed = new Set(current().map(([id]) => id))
    for (const id of followed) {
      if (left.has(id)) {
        waitFor(id, untold)
      } else {
        waiting.delete(id)
        seen.delete(id)
      }
    }
    const unread = entries
      .map((entry) => ({ ...entry, status: changed.get(entry.id)?.status ?? entry.status }))
      .filter(({ id, status }) => {
        const story = storyOf.get(id)
        return status === "unread" && followed.has(story.id) && !isTheirs(id, story.at)
      })
    for (const entry of unread) {
      const { id, source } = storyOf.get(entry.id)
      // Brought back a moment ago and read again here: what it had taken itself goes with it.
      const itsOwn = (taken.get(entry.id) ?? []).map((copy) => ({ ...copy, source }))
      taken.delete(entry.id)
      taken.set(id, [...(taken.get(id) ?? []), { entry, source }, ...itsOwn])
    }
    change(unread, "read")
  }

  // A copy they change is theirs from then on, whatever the server answers: no other story brings it back.
  const letGo = (ids) => {
    const gone = new Set(ids)
    for (const [id, copies] of taken) {
      const left = copies.filter(({ entry }) => !gone.has(entry.id))
      if (left.length === 0) {
        taken.delete(id)
      } else if (left.length < copies.length) {
        taken.set(id, left)
      }
    }
  }

  const giveBack = (ids) => async () => {
    const copies = ids.flatMap((id) => taken.get(id) ?? [])
    for (const id of ids) {
      taken.delete(id)
    }
    change(
      copies.map(({ entry }) => ({ ...entry, status: "read" })),
      "unread",
    )
  }

  const noteChange = (ids, status) => {
    clock += 1
    letGo(ids)
    for (const id of ids) {
      changed.set(id, { at: clock, status })
      asked.delete(id)
      if (status === "read" && isOn()) {
        seen.set(id, { at: clock, ...copiesOnScreen(id) })
      }
    }
  }

  const settle = (ids, status) => {
    if (ids.length === 0) {
      return
    }
    if (status === "unread") {
      for (const id of ids) {
        seen.delete(id)
        waiting.delete(id)
      }
      enqueue(giveBack(ids))
    } else if (isOn()) {
      enqueue(follow(ids))
    }
  }

  const tellSettled = () => {
    const listeners = onSettled
    onSettled = []
    for (const listener of listeners) {
      listener()
    }
  }

  return {
    /** One story, or some, changed at once on the screen: "intent", then "confirmed" or "rejected". */
    onChange({ entryIds, outcome, pendingEntryIds = [], targetStatus }) {
      if (outcome === "intent") {
        if (!isChanging) {
          noteChange(entryIds, targetStatus)
        }
      } else {
        // A story with another change on its way, or refused and sent again, is told about by a later event. For the
        // others only how they ended matters: refused, they are as they were.
        const pending = new Set(pendingEntryIds)
        const done = entryIds.filter((id) => !pending.has(id))
        const own = done.filter((id) => asked.has(id))
        const theirs = done.filter((id) => !asked.has(id))
        if (outcome === "rejected") {
          forget(done, targetStatus)
          letGo(own.filter((id) => asked.get(id) === targetStatus))
        }
        for (const id of own) {
          asked.delete(id)
        }
        settle(theirs, (targetStatus === "read") === (outcome === "confirmed") ? "read" : "unread")
      }
      tellSettled()
    },

    /** Many stories the server has just taken: mark all, above, below, a selection, or their Undo. */
    onBatch({ entryIds, targetStatus }) {
      noteChange(entryIds, targetStatus)
      settle(entryIds, targetStatus)
      tellSettled()
    },

    /** The server is there again. */
    onReachable() {
      settle([...waiting], "read")
    },

    /** The session is over, or its screens are gone: nothing is asked for again. */
    stop() {
      cancelRetry?.()
      cancelRetry = null
      seen.clear()
      waiting.clear()
      asked.clear()
      tellSettled()
    },

    /**
     * How many copies in other sources these stories took with them, once the server has them all. A story marked by the
     * reader too, in another part of the same mark, is not one of them, nor one they changed since.
     */
    async countTaken(ids) {
      const marked = new Set(ids)
      await working
      const copies = () => ids.flatMap((id) => taken.get(id) ?? [])
      while (copies().some(({ entry }) => asked.has(entry.id))) {
        await new Promise((resolve) => {
          onSettled.push(resolve)
        })
      }
      return copies().filter(
        ({ entry, source }) => sourceOf(entry) !== source && !marked.has(entry.id),
      ).length
    },
  }
}

export default createCopiesReader
