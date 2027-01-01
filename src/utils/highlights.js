// Highlights and notes (NF-0805): passages of a story marked by the reader, each with an optional
// note. Pure helpers only; the store lives in `store/highlightsState.js` and the passage is found in
// the page by `utils/highlight-text.js`. Everything stays on the device unless the reader shares
// their choices (docs/HIGHLIGHTS_STORAGE.md, docs/CHOICES_SYNC.md).
import { getSafeExternalUrl } from "./url.js" // eslint-disable-line import/extensions

export const MAX_HIGHLIGHTS = 1000
export const MAX_QUOTE_LENGTH = 4000
export const MAX_NOTE_LENGTH = 4000
// Characters of the whole record. The browser gives an address some 5 MB for everything the app
// keeps there; highlights may not take the room of the settings.
export const MAX_HIGHLIGHTS_SIZE = 1_500_000

/**
 * @typedef {{
 *   id: string, account: string, entryId: number | null, url: string, title: string,
 *   source: string, publishedAt: string, quote: string, prefix: string, suffix: string,
 *   position: number, note: string, createdAt: number, updatedAt: number,
 * }} Highlight
 */

const MAX_CONTEXT_LENGTH = 64
const MAX_ID_LENGTH = 64
const MAX_LABEL_LENGTH = 500
const MAX_URL_LENGTH = 2048

const readText = (value, limit) => (typeof value === "string" ? value.slice(0, limit) : "")
const readNumber = (value) => (Number.isFinite(value) && value > 0 ? value : 0)

/** @returns {Highlight | null} */
const sanitizeHighlight = (value) => {
  const id = readText(value?.id, MAX_ID_LENGTH)
  const account = readText(value?.account, MAX_LABEL_LENGTH)
  const quote = readText(value?.quote, MAX_QUOTE_LENGTH).trim()
  if (!id || !account || !quote) {
    return null
  }
  const url = readText(value.url, MAX_URL_LENGTH)
  const createdAt = readNumber(value.createdAt)
  return {
    id,
    account,
    // A copy of what the list and the export need: the server deletes old stories.
    entryId: Number.isSafeInteger(value.entryId) && value.entryId > 0 ? value.entryId : null,
    url: getSafeExternalUrl(url) ? url : "",
    title: readText(value.title, MAX_LABEL_LENGTH),
    source: readText(value.source, MAX_LABEL_LENGTH),
    publishedAt: readText(value.publishedAt, MAX_ID_LENGTH),
    quote,
    prefix: readText(value.prefix, MAX_CONTEXT_LENGTH),
    suffix: readText(value.suffix, MAX_CONTEXT_LENGTH),
    position: readNumber(value.position),
    note: readText(value.note, MAX_NOTE_LENGTH).trim(),
    createdAt,
    updatedAt: Math.max(createdAt, readNumber(value.updatedAt)),
  }
}

const keyOf = ({ account, id }) => `${account} ${id}`

/** @returns {Highlight[]} */
export const sanitizeHighlights = (value) => {
  const byKey = new Map()
  for (const candidate of Array.isArray(value) ? value : []) {
    const highlight = sanitizeHighlight(candidate)
    if (highlight && !byKey.has(keyOf(highlight))) {
      byKey.set(keyOf(highlight), highlight)
    }
  }
  return [...byKey.values()]
}

/**
 * Whose highlights they are. The address of the server is left out on purpose: the same person
 * signs in again when the server moves, and their notes must still be there.
 */
export const getHighlightAccount = (user) =>
  user?.id && user.username ? `${user.id}:${user.username}` : null

const byPlace = (a, b) => a.position - b.position || a.createdAt - b.createdAt

/** The highlights of a story: with its id, or with its address when another feed brought it. */
export const getHighlightsOfEntry = (highlights, entry) =>
  entry
    ? highlights
        .filter(({ entryId, url }) => entryId === entry.id || (url !== "" && url === entry.url))
        .toSorted(byPlace)
    : []

/** One group per story, the one marked last first; inside, in reading order. */
export const groupHighlightsByStory = (highlights) => {
  const groups = new Map()
  for (const highlight of highlights) {
    const key = highlight.url || `entry-${highlight.entryId}`
    const group = groups.get(key)
    if (group) {
      group.push(highlight)
    } else {
      groups.set(key, [highlight])
    }
  }
  return [...groups]
    .map(([key, marks]) => {
      const [story] = marks.toSorted((a, b) => b.createdAt - a.createdAt)
      return { key, story, highlights: marks.toSorted(byPlace) }
    })
    .toSorted((a, b) => b.story.createdAt - a.story.createdAt)
}

const fold = (value) =>
  value.normalize("NFD").replaceAll(/\p{M}/gu, "").toLowerCase().replaceAll(/\s+/gu, " ")

export const filterHighlights = (highlights, query) => {
  const words = fold(query).trim()
  return words === ""
    ? highlights
    : highlights.filter(({ note, quote, source, title }) =>
        [quote, note, title, source].some((text) => fold(text).includes(words)),
      )
}

/** Adds the incoming highlights; of two with the same id the one changed last stays. */
export const mergeHighlights = (current, incoming) => {
  const byKey = new Map(current.map((highlight) => [keyOf(highlight), highlight]))
  for (const highlight of incoming) {
    const known = byKey.get(keyOf(highlight))
    if (!known || highlight.updatedAt > known.updatedAt) {
      byKey.set(keyOf(highlight), highlight)
    }
  }
  return [...byKey.values()]
}

/** What Copy and Share send. The note is the reader's own and is left out. */
export const formatHighlightShare = ({ quote, title, url }) =>
  [`“${quote}”`, [title, url].filter(Boolean).join("\n")].filter(Boolean).join("\n\n")

const escapeLinkText = (value) => value.replaceAll(/[[\\\]]/gu, String.raw`\$&`)

export const formatHighlightsAsMarkdown = (groups, { heading, untitled }) => {
  const blocks = [`# ${heading}`]
  for (const { highlights, story } of groups) {
    const title = story.title || untitled
    blocks.push(story.url ? `## [${escapeLinkText(title)}](${story.url})` : `## ${title}`)
    const origin = [story.source, story.publishedAt.slice(0, 10)].filter(Boolean).join(" · ")
    if (origin) {
      blocks.push(origin)
    }
    for (const { note, quote } of highlights) {
      blocks.push(quote.replaceAll(/^/gmu, "> "))
      if (note) {
        blocks.push(note)
      }
    }
  }
  return `${blocks.join("\n\n")}\n`
}
