/**
 * Where a widget, shortcut, notification, link or share may take the reader
 * (docs/native-bridge.md, "Routes and actions"). Anything else opens Home.
 */
const PLAIN = new Set(["/", "/catch-up", "/starred", "/all", "/sources"])
const ENTRY = /^\/entry\/[1-9]\d{0,15}$/u
const SOURCE = /^\/feed\/[1-9]\d{0,15}(?:\/entry\/[1-9]\d{0,15})?$/u
const MAX_QUERY = 2100
// The query parameters each query route may carry, in the order the reader rebuilds them.
const QUERY_ROUTES = { "/subscribe": ["url", "title"], "/all": ["search"] }
// An address, and a shared title of 300 characters of up to 12 once encoded.
const MAX_ENCODED_QUERY = MAX_QUERY * 3 + 300 * 12

export const safeLaunchRoute = (value) => {
  if (typeof value !== "string" || value === "") {
    return ""
  }
  if (PLAIN.has(value) || ENTRY.test(value) || SOURCE.test(value)) {
    return value
  }
  const [path, query, ...rest] = value.split("?")
  const names = QUERY_ROUTES[path]
  if (!names || !query || rest.length > 0 || query.length > MAX_ENCODED_QUERY) {
    return "/"
  }
  const params = new URLSearchParams(query)
  const kept = {}
  for (const name of names) {
    const text = params.get(name)?.trim()
    if (text && text.length <= MAX_QUERY) {
      kept[name] = text
    }
  }
  // A /subscribe without an address, or with nothing left, opens Home.
  if (path === "/subscribe" && !kept.url) {
    return "/"
  }
  return Object.keys(kept).length > 0 ? `${path}?${new URLSearchParams(kept)}` : "/"
}

export const safeLaunchAction = (value) => (["listen", "search"].includes(value) ? value : "")
