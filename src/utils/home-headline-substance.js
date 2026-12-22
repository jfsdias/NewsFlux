// Whether a headline names an event, for the Home sections that rank stories (Essentials and
// Highlights). Newsletters, digests and live pages often carry a headline with no event in it
// ("Here's the latest.", "The Morning", "Resumo do dia", "Ao vivo"); ranked as news they push real
// stories out. Conservative on purpose: only headlines with almost no event words are left out, and
// they still appear in Latest. Pure and local. English, Portuguese and Spanish.
/* eslint-disable import/extensions -- Native Node ESM tests import these utilities directly. */
import { headlineSignature } from "./story-headline-match.js"
/* eslint-enable import/extensions */

// Words that name a recurring format rather than an event. With them, a headline needs three event
// words to count as news ("Live updates: Gaza ceasefire talks resume" does, "Live updates: Gaza"
// does not).
const FORMAT_WORDS = new Set(
  (
    "briefing briefings newsletter newsletters digest roundup recap live updates update latest " +
    "morning evening podcast episode resumo boletim vivo resumen boletin directo"
  ).split(" "),
)
// Event words a headline needs: fewer than this is never news on Home's ranked sections, and with
// a format word it needs one more.
const MIN_EVENT_WORDS = 2
const MIN_EVENT_WORDS_WITH_FORMAT = 3

const words = (title) =>
  String(title ?? "")
    .toLocaleLowerCase("en-US")
    .normalize("NFKD")
    .replaceAll(/\p{M}/gu, "")
    .match(/[\p{L}\p{N}]+/gu) ?? []

// Home asks again about the same titles on every composition, refill and load-more, so answers are
// kept for a bounded number of titles.
const CACHE_LIMIT = 5000
const cache = new Map()

const judgeHeadline = (title) => {
  const titleWords = words(title)
  // Nothing to judge (an untitled entry keeps its place, as before).
  if (titleWords.length === 0) {
    return false
  }
  const { tokens, sideWords } = headlineSignature(title)
  const formatWords = new Set(titleWords.filter((word) => FORMAT_WORDS.has(word)))
  let eventWords = 0
  for (const [token, weight] of tokens) {
    // Generic words weigh less than 1 in the signature; format words never count as events. Side
    // words (a year, "best") are no evidence of a shared event, but a headline may be about them.
    if ((weight >= 1 || sideWords.has(token)) && !formatWords.has(token)) {
      eventWords += 1
    }
  }
  return (
    eventWords < MIN_EVENT_WORDS ||
    (formatWords.size > 0 && eventWords < MIN_EVENT_WORDS_WITH_FORMAT)
  )
}

/**
 * True when `title` has too little event content to rank as a story: fewer than two event words
 * (names, numbers and other content words; function words and generic news words such as "latest"
 * or "today" do not count), or fewer than three next to a format word such as "briefing" or "live".
 * A missing or blank title is not judged (false).
 */
// Named like the other Home ranking helpers it is imported next to.
// eslint-disable-next-line import/prefer-default-export
export const isThinHeadline = (title) => {
  const key = typeof title === "string" ? title : ""
  let thin = cache.get(key)
  if (thin === undefined) {
    if (cache.size >= CACHE_LIMIT) {
      cache.clear()
    }
    thin = judgeHeadline(key)
    cache.set(key, thin)
  }
  return thin
}
