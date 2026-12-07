// State rules shared by the on-tap AI tasks (Essentials briefing, article translation).
// Pure and node-testable.

import { aiResultSource } from "./fetched-content.js" // eslint-disable-line import/extensions -- Node ESM tests require the explicit extension.

// A "loading" task is live only while the request that set it can still finish: its own
// controller is kept in the state and must not have been aborted.
export const isLiveTask = (state) =>
  state?.status === "loading" && Boolean(state.controller) && !state.controller.signal.aborted

const hasLandedChunks = (state) =>
  Array.isArray(state?.progress?.chunks) && state.progress.chunks.some(Boolean)

// A request cancelled midway (another article or Essentials snapshot, a session change, Show
// original) must never leave the task stuck in "loading", which would show a disabled control
// and no way to retry. What already arrived is kept as "partial" (with Try again); otherwise
// the task is back to `idle`. Any other state is returned unchanged.
export const settleTaskState = (state, idle) => {
  if (state?.status !== "loading" || isLiveTask(state)) {
    return state
  }
  return hasLandedChunks(state)
    ? { ...state, status: "partial", errorCode: null, controller: null }
    : idle
}

// A translation run's next state. A run starts only from a tap on Translate, so a state it
// rebuilds under another key (saving fetched content in Miniflux can give the body a new version)
// still shows the translation, never silently the original.
export const advanceTranslationRun = (state, runKey, next, idle) =>
  state.key === runKey
    ? { ...state, ...next }
    : { ...idle, key: runKey, view: "translated", ...next }

// Content shown under a run in flight makes its chunks stale, unless the run reads the feed's
// short version Miniflux still holds (`versions` as in aiResultSource). `runVersion` is null while
// the run itself saves the fetched content on screen, which may change the version but not the
// text.
export const isRunVersionStale = (runVersion, versions) =>
  runVersion !== null && aiResultSource(runVersion, versions) === null
