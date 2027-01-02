// Mutes: a keyword/phrase, a source, or a keyword/phrase in one source only, hidden from the app's
// lists and Home for a while. Pure helpers only; the store lives in
// `store/muteState.js`. Entries are hidden in the client and are never marked read or changed on the
// server (Miniflux block rules stay separate).

// A word in one source is a kind of its own, not a word with a source beside it: a version that does
// not know it (an older phone app reading a backup) drops it, instead of muting the word everywhere.
export const MUTE_KINDS = Object.freeze({
  WORD: "word",
  SOURCE: "source",
  SOURCE_WORD: "source-word",
})
export const MUTE_DURATIONS = Object.freeze({ DAY: "day", WEEK: "week", FOREVER: "forever" })
export const DEFAULT_MUTE_DURATION = MUTE_DURATIONS.WEEK

const DURATION_MS = {
  [MUTE_DURATIONS.DAY]: 24 * 60 * 60 * 1000,
  [MUTE_DURATIONS.WEEK]: 7 * 24 * 60 * 60 * 1000,
}
export const MAX_MUTES = 200
const MAX_TERM_LENGTH = 80
const MAX_TITLE_LENGTH = 120
const CONTENT_SNIPPET_LENGTH = 600
const MINUTE_MS = 60 * 1000
const HOUR_MS = 60 * MINUTE_MS

// Lower case, accents removed, so "Café" matches "cafe".
const normalizeMuteText = (value) =>
  String(value ?? "")
    .normalize("NFD")
    .replaceAll(/\p{M}/gu, "")
    .toLowerCase()
    .replaceAll(/\s+/gu, " ")
    .trim()

// A term is the text without surrounding quotes. Single words and quoted or multi-word phrases
// all match as whole words: "ai" does not match "said", "new york" matches "New York".
export const parseMuteTerm = (input) => {
  const unquoted = String(input ?? "")
    .trim()
    .replaceAll(/^["“”]+|["“”]+$/gu, "")
  return normalizeMuteText(unquoted).slice(0, MAX_TERM_LENGTH)
}

const escapeRegExp = (value) => value.replaceAll(/[$()*+.?[\\\]^{|}]/gu, String.raw`\$&`)

const termPatterns = new Map()
const getTermPattern = (term) => {
  let pattern = termPatterns.get(term)
  if (!pattern) {
    const body = escapeRegExp(term).replaceAll(" ", String.raw`\s+`)
    pattern = new RegExp(String.raw`(?<![\p{L}\p{N}])${body}(?![\p{L}\p{N}])`, "u")
    termPatterns.set(term, pattern)
  }
  return pattern
}

// `normalizedText` must already be normalized (as `getEntryText` is): normalizing is the costly part
// and the filter runs for every entry and mute on each list change.
const normalizedTextMatchesTerm = (normalizedText, term) =>
  term !== "" && getTermPattern(term).test(normalizedText)

export const textMatchesMuteTerm = (text, term) =>
  normalizedTextMatchesTerm(normalizeMuteText(text), term)

const stripTags = (html) => html.replaceAll(/<[^>]*>/gu, " ")

const entryTextCache = new WeakMap()
const getEntryText = (entry) => {
  let text = entryTextCache.get(entry)
  if (text === undefined) {
    const content = typeof entry.content === "string" ? entry.content : ""
    text = normalizeMuteText(
      `${entry.title ?? ""} ${stripTags(content.slice(0, CONTENT_SNIPPET_LENGTH * 2)).slice(0, CONTENT_SNIPPET_LENGTH)}`,
    )
    entryTextCache.set(entry, text)
  }
  return text
}

const isMuteActive = (mute, now) => mute.expiresAt === null || mute.expiresAt > now

export const getActiveMutes = (mutes, now) =>
  mutes.every((mute) => isMuteActive(mute, now))
    ? mutes
    : mutes.filter((mute) => isMuteActive(mute, now))

export const getNextMuteExpiry = (mutes, now) => {
  const expiries = mutes.map((mute) => mute.expiresAt).filter((at) => at !== null && at > now)
  return expiries.length > 0 ? Math.min(...expiries) : null
}

const isRecord = (value) => value !== null && typeof value === "object" && !Array.isArray(value)

const sanitizeMute = (value) => {
  if (
    !isRecord(value) ||
    typeof value.id !== "string" ||
    !value.id ||
    !Object.values(MUTE_KINDS).includes(value.kind)
  ) {
    return null
  }
  const expiresAt = value.expiresAt === null ? null : Number(value.expiresAt)
  if (expiresAt !== null && !Number.isFinite(expiresAt)) {
    return null
  }
  const createdAt = Number.isFinite(Number(value.createdAt)) ? Number(value.createdAt) : 0
  const mute = { id: value.id, kind: value.kind }
  if (value.kind !== MUTE_KINDS.SOURCE) {
    mute.term = typeof value.term === "string" ? parseMuteTerm(value.term) : ""
    if (!mute.term) {
      return null
    }
  }
  if (value.kind !== MUTE_KINDS.WORD) {
    mute.feedId = Number(value.feedId)
    mute.scope = value.scope
    mute.title = typeof value.title === "string" ? value.title.slice(0, MAX_TITLE_LENGTH) : ""
    if (
      !Number.isSafeInteger(mute.feedId) ||
      mute.feedId <= 0 ||
      typeof mute.scope !== "string" ||
      !mute.scope
    ) {
      return null
    }
  }
  return { ...mute, createdAt, expiresAt }
}

export const sanitizeMutes = (value) =>
  Array.isArray(value)
    ? value
        .map((mute) => sanitizeMute(mute))
        .filter(Boolean)
        .slice(0, MAX_MUTES)
    : []

const sameTarget = (left, right) =>
  ["kind", "term", "feedId", "scope"].every((field) => left[field] === right[field])

const getExpiry = (duration, now) =>
  duration === MUTE_DURATIONS.FOREVER ? null : now + (DURATION_MS[duration] ?? DURATION_MS.week)

// Adding the same word or source again replaces the previous mute (so it can be extended).
export const addMute = (mutes, input, now) => {
  const mute = sanitizeMute({
    ...input,
    id: `mute-${now}-${mutes.length}-${Math.random().toString(36).slice(2, 8)}`,
    createdAt: now,
    expiresAt: getExpiry(input.duration, now),
  })
  if (!mute) {
    return mutes
  }
  return [...mutes.filter((existing) => !sameTarget(existing, mute)), mute].slice(-MAX_MUTES)
}

export const removeMute = (mutes, id) => mutes.filter((mute) => mute.id !== id)

const muteMatchesEntry = (mute, entry, scope) =>
  (mute.kind === MUTE_KINDS.WORD ||
    (mute.scope === scope && Number(entry.feed?.id ?? entry.feed_id) === mute.feedId)) &&
  (mute.kind === MUTE_KINDS.SOURCE || normalizedTextMatchesTerm(getEntryText(entry), mute.term))

// The entries a word would hide, for the preview shown before it is muted.
export const getEntriesMatchingTerm = (entries, term) =>
  entries.filter((entry) => normalizedTextMatchesTerm(getEntryText(entry), term))

/** @type {readonly import("@/app-types").Entry[]} */
const NO_HIDDEN = Object.freeze([])

// Splits entries into the visible list (order preserved) and the hidden ones with the mutes that
// hid them. Returns the input array itself when nothing is muted, so memoised callers stay stable.
export const partitionMutedEntries = (entries, mutes, { now, scope }) => {
  const active = getActiveMutes(mutes, now)
  if (active.length === 0 || entries.length === 0) {
    return { visible: entries, hidden: NO_HIDDEN }
  }
  const visible = []
  const hidden = []
  for (const entry of entries) {
    const matched = active.filter((mute) => muteMatchesEntry(mute, entry, scope))
    if (matched.length > 0) {
      hidden.push({ entry, muteIds: matched.map((mute) => mute.id) })
    } else {
      visible.push(entry)
    }
  }
  return hidden.length === 0 ? { visible: entries, hidden: NO_HIDDEN } : { visible, hidden }
}

// The dialog's sentence follows the choice: it never says "from this source" for every source.
export const getMuteDescriptionKey = (byWord, everySource) => {
  if (!byWord) {
    return "mutes.source_dialog_description"
  }
  return everySource ? "mutes.word_all_description" : "mutes.word_dialog_description"
}

// "storm", "Alpha Tech" or "storm in Alpha Tech".
export const getMuteName = (mute, polyglot) => {
  if (mute.kind === MUTE_KINDS.WORD) {
    return mute.term
  }
  const source = mute.title || polyglot.t("mutes.source_unknown")
  return mute.kind === MUTE_KINDS.SOURCE
    ? source
    : polyglot.t("mutes.word_in_source", { term: mute.term, source })
}

// { unit: "forever" } | { unit: "minutes" | "hours" | "days", count }
export const getMuteRemaining = (mute, now) => {
  if (mute.expiresAt === null) {
    return { unit: "forever", count: 0 }
  }
  const left = Math.max(0, mute.expiresAt - now)
  if (left < HOUR_MS) {
    return { unit: "minutes", count: Math.max(1, Math.ceil(left / MINUTE_MS)) }
  }
  if (left < DURATION_MS[MUTE_DURATIONS.DAY]) {
    return { unit: "hours", count: Math.ceil(left / HOUR_MS) }
  }
  return { unit: "days", count: Math.ceil(left / DURATION_MS[MUTE_DURATIONS.DAY]) }
}
