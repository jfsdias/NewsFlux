// The outlet a feed belongs to: the hostname of its site URL, without a leading "www.", whatever
// the scheme or port. A feed without a usable site URL is its own outlet ("feed:<feedId>"), so two
// feeds of one site count as one outlet and a siteless feed never merges with another. Shared by the
// Home panorama band (src/utils/home-panorama.js) and the calibration review
// (scripts/story-calibration-review.js), so both judge what the band shows. Pure, no I/O.

/**
 * The outlet of one feed: the hostname of `siteUrl` without a leading "www." (any scheme or
 * port), or `feed:<feedId>` when `siteUrl` is missing or not a URL with a host.
 *
 * @param {{ siteUrl?: string, feedId?: string | number }} [feed]
 */
export const outletOf = ({ siteUrl, feedId } = {}) => {
  if (typeof siteUrl === "string" && siteUrl.trim()) {
    try {
      const { hostname } = new URL(siteUrl)
      if (hostname) {
        return hostname.replace(/^www\./iu, "")
      }
    } catch {
      // Not a URL: the feed is its own outlet.
    }
  }
  return `feed:${feedId}`
}

/** How many distinct outlets `members` (each `{ siteUrl, feedId }`) come from. */
export const countOutlets = (members) =>
  new Set((Array.isArray(members) ? members : []).map((member) => outletOf(member))).size
