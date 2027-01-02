// Plain-language classification of the provider's feed error text. Miniflux reports the raw Go
// error (for example `Get "https://example.com/rss": dial tcp: lookup example.com: no such host`);
// this maps stable keywords to a small set of keys the UI turns into friendly copy. The raw text
// is never shown as the headline, only as expandable details.

const MAX_DETAILS_LENGTH = 500

// A bare status code counts only when it stands alone: not part of a URL path, host or number.
const code = (digits) => String.raw`(?<![\w/.-])${digits}(?![\w/.-])`

// Order matters: the first match wins, most specific first.
const RULES = /** @type {Array<[string, RegExp]>} */ ([
  ["rate_limited", new RegExp(`${code("429")}|too many requests|rate.?limit`, "i")],
  ["access_denied", new RegExp(`${code("40[13]")}|unauthori[sz]ed|forbidden|access denied`, "i")],
  ["gone", new RegExp(String.raw`${code("4(?:04|10)")}|not found|\bgone\b`, "i")],
  ["tls", /x509|certificate|\btls\b|\bssl\b/i],
  [
    "unreachable",
    /time(?:d)? ?out|deadline exceeded|dial tcp|no such host|connection (?:refused|reset)|network is unreachable|\beof\b/i,
  ],
  [
    "server_error",
    new RegExp(
      `${code(String.raw`5\d\d`)}|bad gateway|service unavailable|gateway time-?out|internal server error`,
      "i",
    ),
  ],
  [
    "invalid_feed",
    /\bxml\b|(?<![\w./-])invalid(?![\w./-])|pars(?:e|ing)|not a valid|unsupported feed|syntax|unexpected/i,
  ],
])

// eslint-disable-next-line no-control-regex -- control characters are stripped from provider text
const CONTROL_CHARACTERS = /[\u0000-\u001F\u007F-\u009F]+/g

/** Provider text made safe to display: no control characters, collapsed spaces, bounded length. */
const sanitizeFeedErrorDetails = (message) => {
  if (typeof message !== "string") {
    return ""
  }
  const text = message.replaceAll(CONTROL_CHARACTERS, " ").replaceAll(/\s+/g, " ").trim()
  return text.length > MAX_DETAILS_LENGTH ? `${text.slice(0, MAX_DETAILS_LENGTH)}…` : text
}

/**
 * @param {unknown} message The feed's `parsing_error_message`.
 * @returns {{ key: string, details: string }} `key` is one of FEED_ERROR_KEYS; `details` the
 *   sanitized raw text ("" when the provider sent none).
 */
const describeFeedError = (message) => {
  const details = sanitizeFeedErrorDetails(message)
  const match = RULES.find(([, pattern]) => pattern.test(details))
  return { key: match ? match[0] : "generic", details }
}

export default describeFeedError
