import { atom, computed } from "nanostores"

import { dataState } from "@/store/dataState"
import {
  getHighlightAccount,
  getHighlightsOfEntry,
  MAX_HIGHLIGHTS,
  MAX_HIGHLIGHTS_SIZE,
  mergeHighlights,
  sanitizeHighlights,
} from "@/utils/highlights"

// The reader's highlights and notes, kept on this device (docs/HIGHLIGHTS_STORAGE.md) and shared only
// when the reader turns that on (docs/CHOICES_SYNC.md). They are the one thing here that cannot be
// fetched again, so nothing is shown as saved before the browser took it, a full list refuses instead
// of dropping the oldest, and signing out leaves them in place.
const HIGHLIGHTS_KEY = "highlights-v1"
const HIGHLIGHTS_VERSION = 1

/**
 * What became of a change.
 * @typedef {"saved" | "full" | "failed"} HighlightStatus
 */

/** `null` when a newer version of the app wrote it: then it is left alone. */
const readStored = () => {
  const raw = globalThis.localStorage.getItem(HIGHLIGHTS_KEY)
  /** @type {{ version?: number, highlights?: unknown } | null} */
  let record = null
  try {
    record = raw ? JSON.parse(raw) : null
  } catch {
    // Nobody can read it. It is set aside before the next change writes over it; with no room
    // for the copy it is left alone, and a change is refused instead of written over it.
    try {
      globalThis.localStorage.setItem(`${HIGHLIGHTS_KEY}-unreadable`, raw ?? "")
    } catch {
      return null
    }
  }
  return record && record.version !== HIGHLIGHTS_VERSION
    ? null
    : { highlights: sanitizeHighlights(record?.highlights), size: raw?.length ?? 0 }
}

const load = () => {
  try {
    return readStored()?.highlights ?? []
  } catch {
    return []
  }
}

/** @typedef {import("@/utils/highlights").Highlight} Highlight */

/** Every account's highlights on this device. */
export const highlightsState = atom(load())
export const reloadHighlights = () => highlightsState.set(load())
globalThis.addEventListener?.("storage", (event) => {
  if (event.key === HIGHLIGHTS_KEY || event.key === null) {
    reloadHighlights()
  }
})

const accountState = computed(dataState, ({ currentUser }) => getHighlightAccount(currentUser))
export const accountHighlightsState = computed(
  [highlightsState, accountState],
  (highlights, account) => highlights.filter((highlight) => highlight.account === account),
)

// The story whose list of highlights is open, asked for by the reader's More menus.
export const highlightsListState = atom(null)
export const openHighlightsList = (entryId) => highlightsListState.set(entryId)
export const closeHighlightsList = () => highlightsListState.set(null)

/**
 * Changes what is stored, not what this tab remembers: another tab may have written since.
 *
 * @param {(highlights: Highlight[]) => Highlight[]} change
 * @returns {HighlightStatus}
 */
const commit = (change) => {
  try {
    const stored = readStored()
    if (!stored) {
      return "failed"
    }
    const highlights = change(stored.highlights)
    const record = JSON.stringify({ version: HIGHLIGHTS_VERSION, highlights })
    const isLonger = highlights.length > stored.highlights.length
    if (
      (isLonger && highlights.length > MAX_HIGHLIGHTS) ||
      (record.length > stored.size && record.length > MAX_HIGHLIGHTS_SIZE)
    ) {
      return "full"
    }
    globalThis.localStorage.setItem(HIGHLIGHTS_KEY, record)
    highlightsState.set(highlights)
    return "saved"
  } catch {
    return "failed"
  }
}

const isMine = (id) => (highlight) =>
  highlight.id === id && highlight.account === accountState.get()

/**
 * @param {{ id: number, url?: string, title?: string, published_at?: string, feed?: { title?: string } }} entry
 * @param {{ quote: string, prefix: string, suffix: string, position: number }} passage
 * @returns {{ status: HighlightStatus, highlight?: Highlight }}
 */
export const addHighlight = (entry, passage) => {
  const known = getHighlightsOfEntry(accountHighlightsState.get(), entry).find(
    ({ position, quote }) => position === passage.position && quote === passage.quote,
  )
  if (known) {
    return { highlight: known, status: "saved" }
  }
  const [highlight] = sanitizeHighlights([
    {
      ...passage,
      id: globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`,
      account: accountState.get(),
      entryId: entry.id,
      url: entry.url,
      title: entry.title,
      source: entry.feed?.title,
      publishedAt: entry.published_at,
      createdAt: Date.now(),
    },
  ])
  if (!highlight) {
    return { status: "failed" }
  }
  const status = commit((highlights) => [...highlights, highlight])
  return status === "saved" ? { highlight, status } : { status }
}

/**
 * Writes the note of a highlight that was opened. The highlight is the one that was opened, with its
 * account: the session may have ended while the note was typed. A highlight that is no longer
 * stored (deleted in another tab) is a failure, so the text is not reported as kept.
 *
 * @param {Pick<Highlight, "id" | "account">} opened
 * @param {string} note
 * @returns {HighlightStatus}
 */
export const saveHighlightNote = ({ account, id }, note) => {
  let found = false
  const status = commit((highlights) =>
    sanitizeHighlights(
      highlights.map((highlight) => {
        if (highlight.id !== id || highlight.account !== account) {
          return highlight
        }
        found = true
        return { ...highlight, note, updatedAt: Date.now() }
      }),
    ),
  )
  return status === "saved" && !found ? "failed" : status
}

/** The highlight that was deleted, for Undo; null when the browser refused. */
export const removeHighlight = (id) => {
  const removed = highlightsState.get().find(isMine(id))
  const status = commit((highlights) => highlights.filter((item) => !isMine(id)(item)))
  return status === "saved" ? (removed ?? null) : null
}

/** @returns {HighlightStatus} */
export const restoreHighlight = (highlight) =>
  commit((highlights) => mergeHighlights(highlights, [highlight]))

/** What is stored now, to put back if an import that added to it fails further on. */
export const keepHighlights = () => {
  const raw = globalThis.localStorage.getItem(HIGHLIGHTS_KEY)
  return () => {
    if (raw === null) {
      globalThis.localStorage.removeItem(HIGHLIGHTS_KEY)
    } else {
      globalThis.localStorage.setItem(HIGHLIGHTS_KEY, raw)
    }
    reloadHighlights()
  }
}

/** Every account's, as stored now; null when a later version of the app wrote them. */
export const readStoredHighlights = () => {
  try {
    return readStored()?.highlights ?? null
  } catch {
    return null
  }
}

/** The list as another device left it. @returns {HighlightStatus} */
export const replaceStoredHighlights = (highlights) => commit(() => sanitizeHighlights(highlights))

/** For the settings backup, which belongs to no account. */
export const exportHighlights = () =>
  accountHighlightsState.get().map(({ account: _account, ...highlight }) => highlight)

/** @returns {HighlightStatus} */
export const importHighlights = (value) => {
  const account = accountState.get()
  if (!Array.isArray(value) || value.length === 0) {
    return "saved"
  }
  if (!account) {
    return "failed"
  }
  const incoming = sanitizeHighlights(value.map((highlight) => ({ ...highlight, account })))
  return commit((highlights) => mergeHighlights(highlights, incoming))
}
