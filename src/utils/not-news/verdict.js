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
 * (`{ mark, at }`, see ownerMarksState) and always wins. A story only the reader set apart follows
 * what they chose for clickbait and says "Not news" (`byOwner`).
 */
export const notNewsVerdict = (entry, mark = null) => {
  if (mark?.mark === "not-clickbait") {
    return null
  }
  const found = detectOnce(entry)
  if (mark?.mark === "clickbait") {
    return found
      ? { ...found, byOwner: true }
      : { kind: "clickbait", reasons: [{ code: "owner", value: "" }], byOwner: true }
  }
  return found ? { ...found, byOwner: false } : null
}

/**
 * Splits a list by what the reader chose for each kind: `visible` stays, `aside` goes to the row at
 * the end, `hidden` leaves the screen. `isApplied: false` (what the reader saved, read or searched
 * for) moves nothing. A story marked "Not news" after the list loaded keeps its place until the next
 * load, so nothing jumps under the finger; "This is news" brings one back at once.
 */
export const projectNotNews = (entries, { isApplied, loadedAt, marks, modes }) => {
  const aside = []
  const hidden = []
  if (isApplied) {
    for (const entry of entries) {
      const mark = marks[String(entry.id)] ?? null
      const verdict = notNewsVerdict(entry, mark)
      const mode = verdict ? modes[verdict.kind] : "label"
      if (mode === "label" || (verdict.byOwner && mark.at > (loadedAt ?? 0))) {
        continue
      }
      ;(mode === "hide" ? hidden : aside).push({ entry, ...verdict })
    }
  }
  if (aside.length === 0 && hidden.length === 0) {
    return { visible: entries, aside, hidden }
  }
  const moved = new Set([...aside, ...hidden].map(({ entry }) => entry.id))
  return { visible: entries.filter((entry) => !moved.has(entry.id)), aside, hidden }
}
