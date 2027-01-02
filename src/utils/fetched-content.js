// Fetched full content in the Reader. Pure and node-testable.
// When a feed only carries a teaser, the Reader can ask Miniflux to fetch the full article. The
// open article (`contentState.activeContent`) then holds that fetched body, and every tool reads
// it from there. The list keeps what Miniflux stores, so it never carries an unsaved fetched
// body. The AI tools read the article on the server, from Miniflux, so fetched content that
// Miniflux has not saved must be saved there first, or the AI reads the feed's short version
// Miniflux holds (the full text stays on screen and the result says what it was made from).

// FNV-1a over the code points at each UTF-16 index: a cheap body identity, not a security digest.
const bodyDigest = (text) => {
  let hash = 0x81_1c_9d_c5
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.codePointAt(index)
    hash = Math.imul(hash, 0x01_00_01_93)
  }
  return (hash >>> 0).toString(16).padStart(8, "0")
}

/**
 * Identity of the body on screen, for in-memory AI caches. Miniflux keeps an entry's hash when
 * its content is fetched, so the hash alone would reuse a result made from the teaser.
 */
export const displayedContentVersion = (entry) => {
  if (!entry) {
    return ""
  }
  const content = typeof entry.content === "string" ? entry.content : ""
  return `${entry.hash ?? ""}:${content.length}:${bodyDigest(content)}`
}

/**
 * True when the open article shows fetched content that Miniflux does not hold: the server-side
 * AI would read the teaser, so the fetched content must be saved in Miniflux first.
 */
export const mustSaveBeforeAi = (state, entryId) =>
  state?.activeContent?.id === entryId &&
  state.isOriginalContentFetched === true &&
  state.isFetchedContentSaved !== true

/**
 * Version of the feed's short version Miniflux holds while the open article shows fetched content
 * it does not: what the AI reads when the reader keeps the short version, so results are cached
 * under the text that was actually read. Null when the AI would read the body on screen.
 */
export const storedContentVersion = (state, entryId) => {
  if (!mustSaveBeforeAi(state, entryId) || typeof state.storedContent?.content !== "string") {
    return null
  }
  return displayedContentVersion({
    hash: state.activeContent.hash,
    content: state.storedContent.content,
  })
}

/**
 * Which text an AI result was made from: "displayed" (the body on screen), "short" (the feed's
 * short version, while unsaved fetched content is on screen) or null when it no longer matches
 * either and must not be shown.
 */
export const aiResultSource = (resultVersion, { displayedVersion, shortVersion }) => {
  if (resultVersion === displayedVersion) {
    return "displayed"
  }
  return shortVersion && resultVersion === shortVersion ? "short" : null
}

/**
 * What an AI tap does with the open article: "direct" when Miniflux holds the body on screen;
 * "save" when it does not and the reader saves fetched content automatically; otherwise "ask",
 * because saving replaces the feed's text in every app that reads this Miniflux account.
 */
/**
 * @param {Object} state
 * @param {string | number} entryId
 * @param {{ autoSave?: boolean }} [options]
 */
export const fetchedContentAiPlan = (state, entryId, { autoSave } = {}) => {
  if (!mustSaveBeforeAi(state, entryId)) {
    return "direct"
  }
  return autoSave === true ? "save" : "ask"
}

/**
 * The list with only the given fields of each listed entry changed, e.g. its status or star.
 * Callers often hold the open article, whose body may be fetched content Miniflux does not store;
 * copying the whole entry would put that body in the list as if Miniflux held it.
 */
export const patchEntries = (entries, fieldsById) => {
  let changed = false
  const next = entries.map((entry) => {
    const fields = fieldsById.get(entry.id)
    if (!fields) {
      return entry
    }
    changed = true
    return { ...entry, ...fields }
  })
  return changed ? next : entries
}

// The list copy of an entry whose fetched content Miniflux saved, so reopening it shows that body
// with its own headings (the list keeps them precomputed).
export const withFetchedContent = (
  entries,
  entryId,
  { content, headings, reading_time: readingTime },
) => {
  const index = entries.findIndex((entry) => entry.id === entryId)
  if (index === -1) {
    return entries
  }
  const next = [...entries]
  next[index] = {
    ...entries[index],
    content,
    headings,
    reading_time: readingTime ?? entries[index].reading_time,
  }
  return next
}
