// What a story is instead of news once the reader's own word is heard, and where a list puts it.

import { detectNotNews } from "./detect.js" // eslint-disable-line import/extensions
import { NOT_NEWS_KINDS } from "./rules.js" // eslint-disable-line import/extensions

/** What a list does with a kind: gather at the end, leave in place with its label, or hide. */
export const NOT_NEWS_MODES = Object.freeze(["aside", "label", "hide"])
export const DEFAULT_NOT_NEWS_MODES = Object.freeze(
  Object.fromEntries(NOT_NEWS_KINDS.map((kind) => [kind, "aside"])),
)

export const sanitizeNotNewsModes = (value, fallback = DEFAULT_NOT_NEWS_MODES) =>
  Object.fromEntries(
    NOT_NEWS_KINDS.map((kind) => [
      kind,
      NOT_NEWS_MODES.includes(value?.[kind]) ? value[kind] : fallback[kind],
    ]),
  )

// A list asks about the same stories every time anything in it changes, and a story read or starred
// is a new object. The answer is kept by story: only a new title, address or first text asks again.
const MAX_KEPT = 3000
const kept = new Map()

export const detectOnce = (entry) => {
  const id = entry?.id
  if (id === undefined || id === null) {
    return detectNotNews(entry)
  }
  const known = kept.get(id)
  if (
    known &&
    known.title === entry.title &&
    known.url === entry.url &&
    (known.hasText || !entry.content)
  ) {
    return known.found
  }
  if (kept.size >= MAX_KEPT) {
    kept.clear()
  }
  const found = detectNotNews(entry)
  kept.set(id, { title: entry.title, url: entry.url, hasText: Boolean(entry.content), found })
  return found
}

/**
 * The answer for one story, or null when it is news. `mark` is the reader's own record on it
 * (`{ mark, kind, at }`, see ownerMarksState) and always wins. `label` is the name to show: the kind,
 * or "owner" ("Not news") for a mark from before the reader could say which kind, on a story the
 * rules take for news; that one follows what they chose for clickbait.
 *
 * @param {{ id?: number, title?: string, url?: string, content?: string }} entry
 * @param {{ mark: string, kind?: string, at?: number } | null} [mark]
 */
export const notNewsVerdict = (entry, mark = null) => {
  if (mark?.mark === "not-clickbait") {
    return null
  }
  const found = detectOnce(entry)
  if (mark?.mark !== "clickbait") {
    return found && { ...found, label: found.kind, byOwner: false }
  }
  const kind = mark.kind ?? found?.kind ?? "clickbait"
  return {
    kind,
    label: mark.kind || found ? kind : "owner",
    reasons: found?.kind === kind ? found.reasons : [{ code: "owner", value: "" }],
    byOwner: true,
  }
}

/**
 * The kind a list places a story by, or null for news. A mark made after the list loaded waits for the
 * next load: until then the story stays where its `from` had put it, so nothing jumps under the finger.
 *
 * @param {{ id?: number, title?: string, url?: string, content?: string }} entry
 * @param {{ mark: string, kind?: string, from?: string, at: number } | null} [mark]
 * @param {{ loadedAt?: number | null }} [options]
 */
export const listedKind = (entry, mark = null, { loadedAt = null } = {}) =>
  mark?.mark === "clickbait" && mark.at > (loadedAt ?? 0)
    ? (mark.from ?? null)
    : (notNewsVerdict(entry, mark)?.kind ?? null)

/**
 * Splits a list by what the reader chose for each kind: `visible` stays, `aside` goes to the row at
 * the end, `hidden` leaves the screen. `isApplied: false` (what the reader saved, read or searched
 * for) moves nothing. A story given a kind after the list loaded stays where it was until the next
 * load (`listedKind`); "This is news" brings one back at once.
 */
export const projectNotNews = (
  entries,
  { isApplied, loadedAt = null, marks = {}, modes = DEFAULT_NOT_NEWS_MODES },
) => {
  const aside = []
  const hidden = []
  if (isApplied) {
    for (const entry of entries) {
      const mark = marks[String(entry.id)] ?? null
      const verdict = notNewsVerdict(entry, mark)
      if (!verdict) {
        continue
      }
      const mode = modes[listedKind(entry, mark, { loadedAt })] ?? "label"
      if (mode !== "label") {
        ;(mode === "hide" ? hidden : aside).push({ entry, ...verdict })
      }
    }
  }
  if (aside.length === 0 && hidden.length === 0) {
    return { visible: entries, aside, hidden }
  }
  const moved = new Set([...aside, ...hidden].map(({ entry }) => entry.id))
  return { visible: entries.filter((entry) => !moved.has(entry.id)), aside, hidden }
}

/** `projectNotNews`, whose answer is the same object until the list or a choice changes. */
export const createProjectOnce = () => {
  let known = { entries: null, options: {}, result: projectNotNews([], { isApplied: false }) }
  return (entries, options) => {
    if (
      entries !== known.entries ||
      Object.entries(options).some(([name, value]) => value !== known.options[name])
    ) {
      known = { entries, options, result: projectNotNews(entries, options) }
    }
    return known.result
  }
}
