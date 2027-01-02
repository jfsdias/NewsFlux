// Node's direct contract tests require explicit sibling extensions.
import { normalizeHeadlinesResponse } from "./discover.js" // eslint-disable-line import/extensions

// The headlines endpoint when this build enables Discover, else null. On only when the build sets
// VITE_DISCOVER to exactly "1". The Reader-only release reads this helper's minified shape back from
// the served bundle (bundle_flags in ops/deploy/release-governance/ai-functional-release.sh): keep
// the literal endpoint as the first default, the flag as the second, and the ternary.
export const discoverHeadlinesEndpoint = (
  endpoint = "/api/discover/v1/headlines",
  configured = import.meta.env?.VITE_DISCOVER,
) => (configured === "1" ? endpoint : null)

export const isDiscoverBuildEnabled = () => discoverHeadlinesEndpoint() !== null

class DiscoverUnavailableError extends Error {
  /**
   * @param {string} reason
   * @param {number | null} [status]
   */
  constructor(reason, status = null) {
    super(`Discover headlines are unavailable (${reason})`)
    this.reason = reason
    this.status = status
  }
}

// The sidecar authenticates the caller's Miniflux API key, like the story ranker. Headlines are a
// GET without a body; the Origin check accepts same-origin requests without an Origin header.
const authHeaders = (auth) => {
  if (!auth?.token || !auth?.server) {
    throw new DiscoverUnavailableError("api_key_required")
  }
  return { "X-Miniflux-API-Key": auth.token, "X-NewsFlux-Miniflux-Server": auth.server }
}

export const buildHeadlinesQuery = ({ region, topic, editions = [] }) => {
  const query = new URLSearchParams({ region, topic })
  if (region === "WORLD" && editions.length > 0) {
    query.set("editions", editions.join(","))
  }
  return query.toString()
}

/**
 * @param {Object} query
 * @param {{ auth?: Object, endpoint?: string | null, fetchImpl?: Function,
 *   signal?: AbortSignal }} [options]
 */
export const getDiscoverHeadlines = async (
  { region, topic, editions },
  { auth, endpoint = discoverHeadlinesEndpoint(), fetchImpl = globalThis.fetch, signal } = {},
) => {
  if (!endpoint) {
    throw new DiscoverUnavailableError("disabled")
  }
  const headers = authHeaders(auth)
  const response = await fetchImpl(
    `${endpoint}?${buildHeadlinesQuery({ region, topic, editions })}`,
    {
      method: "GET",
      mode: "same-origin",
      credentials: "omit",
      cache: "no-store",
      redirect: "error",
      referrerPolicy: "strict-origin",
      headers,
      signal,
    },
  )
  if (!response?.ok) {
    throw new DiscoverUnavailableError("http", response?.status ?? null)
  }
  if (!response.headers?.get("content-type")?.toLowerCase().includes("application/json")) {
    // A missing route falls through to the app shell (HTML): the sidecar is not deployed.
    throw new DiscoverUnavailableError("not_json", response.status)
  }
  return normalizeHeadlinesResponse(await response.json())
}
