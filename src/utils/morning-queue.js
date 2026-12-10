/**
 * Catch up (formerly Morning Edition) queue: one story at a time, decided in order, with undo and
 * an explicit end.
 * A pure reducer (no Miniflux calls): the view applies each decision to Miniflux with the same
 * mutations the lists use, and reverts them on undo.
 *
 * state = { scopeKey, ids, decisions: [{ id, decision }] }
 */

// One queue is one request: enough for a long gap between visits, bounded for the device.
export const MORNING_QUEUE_LIMIT = 250

export const MORNING_DECISIONS = Object.freeze({
  SKIP: "skip",
  LATER: "later",
  OPEN: "open",
})

const KNOWN_DECISIONS = new Set(Object.values(MORNING_DECISIONS))

export const createQueueState = () => ({ scopeKey: null, ids: [], decisions: [] })

const decidedIds = (state) => new Set(state.decisions.map(({ id }) => id))

/** The story on screen: the first one not decided yet, or null. */
export const selectCurrentId = (state) => {
  const decided = decidedIds(state)
  return state.ids.find((id) => !decided.has(id)) ?? null
}

const load = (state, { scopeKey, ids }) => {
  const uniqueIds = [...new Set(ids)]
  if (scopeKey !== state.scopeKey) {
    return { scopeKey, ids: uniqueIds, decisions: [] }
  }
  // Same scope (a refresh): keep what was decided, add stories that arrived since.
  const known = new Set(state.ids)
  const added = uniqueIds.filter((id) => !known.has(id))
  return added.length === 0 ? state : { ...state, ids: [...state.ids, ...added] }
}

const decide = (state, { id, decision }) => {
  if (!KNOWN_DECISIONS.has(decision) || id === null || id !== selectCurrentId(state)) {
    return state
  }
  return { ...state, decisions: [...state.decisions, { id, decision }] }
}

const undo = (state) =>
  state.decisions.length === 0 ? state : { ...state, decisions: state.decisions.slice(0, -1) }

export const queueReducer = (state, action) => {
  switch (action.type) {
    case "load": {
      return load(state, action)
    }
    case "decide": {
      return decide(state, action)
    }
    case "undo": {
      return undo(state)
    }
    default: {
      return state
    }
  }
}

/** "7 of 42": the story on screen (or the last one once caught up) of the session's stories. */
export const selectProgress = (state) => {
  const total = state.ids.length
  const decided = state.decisions.length
  return { position: Math.min(decided + 1, total), total, decided }
}

/** "loading" before the first load, "empty" with nothing to decide, then "deciding" or "caught-up". */
export const selectQueueStatus = (state) => {
  if (state.scopeKey === null) {
    return "loading"
  }
  if (state.ids.length === 0) {
    return "empty"
  }
  return selectCurrentId(state) === null ? "caught-up" : "deciding"
}

export const selectTally = (state) => {
  const count = (decision) => state.decisions.filter((entry) => entry.decision === decision).length
  return {
    decided: state.decisions.length,
    skipped: count(MORNING_DECISIONS.SKIP),
    later: count(MORNING_DECISIONS.LATER),
    opened: count(MORNING_DECISIONS.OPEN),
  }
}

export const selectLastDecision = (state) => state.decisions.at(-1) ?? null
