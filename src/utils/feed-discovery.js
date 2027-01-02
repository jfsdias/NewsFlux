/**
 * A feed the discovery endpoint offered for a source. Callers pass the whole feed object; the
 * prompt reads only its url and, when the publisher gave one, its title.
 *
 * @typedef {{ url: string, title?: string | null }} DiscoveryCandidate
 */

const isWebUrl = (value) => {
  if (typeof value !== "string") {
    return false
  }

  try {
    const url = new URL(value)
    return (url.protocol === "http:" || url.protocol === "https:") && Boolean(url.hostname)
  } catch {
    return false
  }
}

export const normalizeDiscoveredFeeds = (feeds) => {
  if (!Array.isArray(feeds)) {
    return []
  }

  const seenUrls = new Set()
  return feeds.filter((feed) => {
    if (!isWebUrl(feed?.url) || seenUrls.has(feed.url)) {
      return false
    }

    seenUrls.add(feed.url)
    return true
  })
}

// Lowercased, scheme-less and slash-less so "Example.com/feed/" and "https://example.com/feed"
// read as the same text.
const normalizeDiscoveryText = (value) =>
  value
    .replaceAll(/\s+/g, " ")
    .trim()
    .replace(/^https?:\/\//i, "")
    .replace(/\/+$/, "")
    .toLowerCase()

// A candidate's URL is shown exactly once: as the primary line when the title is missing or only
// repeats the URL, and as the secondary line when the title adds information.
export const getDiscoveryCandidateLabels = ({ title, url }) => {
  const label = typeof title === "string" ? title.replaceAll(/\s+/g, " ").trim() : ""
  if (!label || normalizeDiscoveryText(label) === normalizeDiscoveryText(url)) {
    return { primary: url, secondary: null }
  }
  return { primary: label, secondary: url }
}

// One candidate is confirmed (and preselected); several are chosen from, with none preselected.
export const buildDiscoveryPrompt = (candidates) =>
  candidates.length === 1
    ? { mode: "confirm", selectedUrl: candidates[0].url }
    : { mode: "choose", selectedUrl: "" }

export async function discoverAndSubscribeFeed({
  url,
  categoryId,
  isFullText,
  discover,
  resolveCandidate,
  subscribe,
}) {
  const candidates = normalizeDiscoveredFeeds(await discover(url))
  if (candidates.length === 0) {
    return { status: "empty" }
  }

  const resolvedCandidate = await resolveCandidate(candidates)
  const candidate = candidates.find(
    ({ url: candidateUrl }) => candidateUrl === resolvedCandidate?.url,
  )
  if (!candidate) {
    return { status: "cancelled" }
  }

  const response = await subscribe(candidate.url, categoryId, isFullText)
  return response
    ? { status: "subscribed", candidate, response }
    : { status: "subscribe-failed", candidate }
}
