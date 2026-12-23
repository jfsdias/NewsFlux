// Miniflux answers every feed with its sign-in details and with the private addresses of the
// reader's own services. The app never shows them, so the copy on this device leaves them out.
const PRIVATE_FEED_FIELDS = new Set([
  "apprise_service_urls",
  "cookie",
  "ntfy_topic",
  "password",
  "proxy_url",
  "username",
  "webhook_url",
])

const toKeptFeed = (feed) =>
  Object.fromEntries(Object.entries(feed).filter(([field]) => !PRIVATE_FEED_FIELDS.has(field)))

export const toKeptEntry = (entry) =>
  entry.feed ? { ...entry, feed: toKeptFeed(entry.feed) } : entry

export const toKeptSnapshot = (path, value) =>
  path === "/v1/feeds" && Array.isArray(value) ? value.map((feed) => toKeptFeed(feed)) : value
