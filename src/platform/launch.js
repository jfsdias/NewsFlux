/**
 * Where a widget, shortcut, notification, link or share may take the reader
 * (docs/native-bridge.md, "Routes and actions"). Anything else opens Home.
 */
const PLAIN = new Set(["/", "/catch-up", "/starred", "/all", "/sources"])
const ENTRY = /^\/entry\/[1-9]\d{0,15}$/u
const SOURCE = /^\/feed\/[1-9]\d{0,15}(?:\/entry\/[1-9]\d{0,15})?$/u
const MAX_QUERY = 2100
const QUERY_ROUTES = { "/subscribe": "url", "/all": "search" }

export const safeLaunchRoute = (value) => {
  if (typeof value !== "string" || value === "") {
    return ""
  }
  if (PLAIN.has(value) || ENTRY.test(value) || SOURCE.test(value)) {
    return value
  }
  const [path, query, ...rest] = value.split("?")
  const name = QUERY_ROUTES[path]
  if (!name || !query || rest.length > 0 || query.length > MAX_QUERY * 3) {
    return "/"
  }
  const text = new URLSearchParams(query).get(name)?.trim()
  return text && text.length <= MAX_QUERY ? `${path}?${new URLSearchParams({ [name]: text })}` : "/"
}

export const safeLaunchAction = (value) => (["listen", "search"].includes(value) ? value : "")
