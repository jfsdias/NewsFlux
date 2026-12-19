import { atom } from "nanostores"

import {
  bindShortcutResult,
  readShortcutCallback,
  sanitizePending,
  stripShortcutCallback,
} from "@/utils/shortcut-summary"

// The one Shortcut request waiting for its answer: { nonce, entryId, createdAt, returnPath }.
// In localStorage, not sessionStorage: in a Safari tab the x-callback may come back in a new
// tab of the same origin. A new request replaces the old one, so a late answer to the old one is
// refused. Nothing of the article is stored.
const PENDING_KEY = "newsflux.shortcutSummary.pending"
// Accepted answers for this tab: { [entryId]: { summary, truncated, receivedAt } }.
const RESULTS_KEY = "newsflux.shortcutSummary.results"
const MAX_RESULTS = 20

const readJson = (storage, key) => {
  try {
    const raw = storage?.getItem(key)
    return raw ? JSON.parse(raw) : null
  } catch {
    return null
  }
}

const writeJson = (storage, key, value) => {
  try {
    if (value === null) {
      storage?.removeItem(key)
    } else {
      storage?.setItem(key, JSON.stringify(value))
    }
  } catch {
    // Private mode or a full quota: the answer still shows for this page.
  }
}

const sanitizeResults = (value) => {
  const results = {}
  if (!value || typeof value !== "object") {
    return results
  }
  for (const [key, result] of Object.entries(value)) {
    if (
      /^[1-9][0-9]{0,15}$/u.test(key) &&
      typeof result?.summary === "string" &&
      Number.isFinite(result.receivedAt)
    ) {
      results[key] = {
        summary: result.summary,
        truncated: result.truncated === true,
        receivedAt: result.receivedAt,
      }
    }
  }
  return results
}

export const shortcutResultsState = atom(
  sanitizeResults(readJson(globalThis.sessionStorage, RESULTS_KEY)),
)

// When the reader last tapped Summarize to open the Shortcut, in this tab (sessionStorage, so a
// new tab or a later session starts without one): a returned answer opens the summary sheet by
// itself only when it arrived after such a tap.
const TAP_KEY = "newsflux.shortcutSummary.tapAt"

const readTapAt = () => {
  const raw = readJson(globalThis.sessionStorage, TAP_KEY)
  return typeof raw === "number" && Number.isFinite(raw) ? raw : null
}

export const shortcutTapState = atom(readTapAt())

export const markShortcutTapped = (at = Date.now()) => {
  shortcutTapState.set(at)
  writeJson(globalThis.sessionStorage, TAP_KEY, at)
}

// Answers the summary sheet has already opened by itself for: { [entryId]: receivedAt }. Kept in
// sessionStorage next to the results, so a reload does not open the sheet again for the same
// answer: the sheet opens by itself at most once per answer.
const SHOWN_KEY = "newsflux.shortcutSummary.shown"

const sanitizeShown = (value) => {
  const shown = {}
  if (!value || typeof value !== "object") {
    return shown
  }
  for (const [key, at] of Object.entries(value)) {
    if (/^[1-9][0-9]{0,15}$/u.test(key) && Number.isFinite(at)) {
      shown[key] = at
    }
  }
  return shown
}

export const shortcutShownState = atom(
  sanitizeShown(readJson(globalThis.sessionStorage, SHOWN_KEY)),
)

// Consumes the answer for the auto-open: the sheet opened by itself for it once already (this
// survives a reload, unlike a component ref).
export const markShortcutResultShown = (entryId, receivedAt) => {
  const next = { ...shortcutShownState.get(), [entryId]: receivedAt }
  shortcutShownState.set(next)
  writeJson(globalThis.sessionStorage, SHOWN_KEY, next)
}

const getPendingShortcutRequest = () =>
  sanitizePending(readJson(globalThis.localStorage, PENDING_KEY))

export const setPendingShortcutRequest = (pending) =>
  writeJson(globalThis.localStorage, PENDING_KEY, pending)

const storeResult = (entryId, { summary, truncated }) => {
  const next = {
    ...shortcutResultsState.get(),
    [entryId]: { summary, truncated, receivedAt: Date.now() },
  }
  const keys = Object.keys(next).toSorted((a, b) => next[a].receivedAt - next[b].receivedAt)
  for (const key of keys.slice(0, Math.max(0, keys.length - MAX_RESULTS))) {
    delete next[key]
  }
  shortcutResultsState.set(next)
  writeJson(globalThis.sessionStorage, RESULTS_KEY, next)
}

export const clearShortcutResult = (entryId) => {
  const next = { ...shortcutResultsState.get() }
  delete next[entryId]
  shortcutResultsState.set(next)
  writeJson(globalThis.sessionStorage, RESULTS_KEY, next)
}

// Text the reader pasted (or a callback carried) for the article `entryId` (null: the pending
// request's own article). Returns the bindShortcutResult outcome; on success the pending request
// is used up and the summary is stored.
export const acceptShortcutText = (raw, entryId = null) => {
  const outcome = bindShortcutResult({ raw, pending: getPendingShortcutRequest(), entryId })
  if (outcome.ok) {
    setPendingShortcutRequest(null)
    storeResult(outcome.entryId, outcome)
  }
  return outcome
}

// Runs once, before the router reads the address: a Shortcuts x-callback lands here. The
// callback (and the summary it carries) is removed from the address and history at once; an
// accepted answer then opens the article it belongs to. Anything else is ignored.
export const consumeShortcutCallback = (windowObject = globalThis) => {
  const { location } = windowObject
  const callback = readShortcutCallback({ search: location?.search, hash: location?.hash })
  if (!callback) {
    return null
  }
  const pending = getPendingShortcutRequest()
  const outcome =
    callback.kind === "success"
      ? acceptShortcutText(callback.result)
      : { ok: false, reason: callback.kind }
  const target =
    outcome.ok && pending?.returnPath?.startsWith("/") && !pending.returnPath.startsWith("//")
      ? pending.returnPath
      : stripShortcutCallback(location)
  windowObject.history.replaceState(windowObject.history.state, "", target)
  return outcome
}
