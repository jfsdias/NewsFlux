/* eslint-disable import/extensions, import/no-relative-parent-imports -- Direct Node ESM tests require relative paths with extensions. */
import { canonicalUrl } from "../feed-triage/canonical-url.js"
import { normalizeTitleKey, titleTokens as tokenize } from "../feed-triage/normalize.js"
export const titleTokens = (title) => [...new Set(tokenize(normalizeTitleKey(title)))]
const duration = 72 * 3_600_000
const describe = (e) => ({
  feed: e.feed_id ?? e.feed?.id,
  time: Date.parse(e.published_at),
  url: canonicalUrl(e.url),
  tokens: new Set(titleTokens(e.title)),
  read: e.status === "read",
})
export const buildCrossFeedIndex = (entries, now = Date.now()) =>
  entries
    .map((entry) => describe(entry))
    .filter((e) => e.time >= now - duration && e.time <= now)
    .toSorted((a, b) => b.time - a.time)
    .slice(0, 200)
function similar(a, b) {
  if (a.size < 4 || b.size < 4) {
    return false
  }
  let n = 0
  for (const token of a) {
    if (b.has(token)) {
      n++
    }
  }
  return n / (a.size + b.size - n) >= 0.6
}
// The phase-1 matches of one entry against the window: different feed, within 72 h, same
// canonical URL or title-token Jaccard >= 0.6. `crossFeedFacts` and the phase-2a union merge both
// read this list, so the two can never diverge.
export const matchedCrossFeedEntries = (entry, index) => {
  const a = describe(entry)
  const matches = []
  for (const b of index) {
    if (
      a.feed == null ||
      b.feed == null ||
      a.feed === b.feed ||
      !(Math.abs(a.time - b.time) <= duration)
    ) {
      continue
    }
    if ((a.url && a.url === b.url) || similar(a.tokens, b.tokens)) {
      matches.push(b)
    }
  }
  return matches
}
export function crossFeedFacts(entry, index) {
  const feeds = new Set()
  let readElsewhere = false
  for (const b of matchedCrossFeedEntries(entry, index)) {
    feeds.add(b.feed)
    readElsewhere ||= b.read
  }
  return { otherSources: feeds.size, readElsewhere }
}
