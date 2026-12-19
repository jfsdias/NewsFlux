// Title and text normalization for feed triage (L1). Pure and local: SimHash and every
// title-derived feature are computed here, inside the device; only id/feed_id/published_at/title
// ever go to the ranker sidecar.

// Editorial markers that carry no story identity (accent-stripped forms of AO VIVO, VÍDEO,
// URGENTE, ATUALIZADO, EXCLUSIVO, LIVE, UPDATE, WATCH, BREAKING).
const EDITORIAL_MARKERS = [
  "ao vivo",
  "video",
  "urgente",
  "atualizado",
  "exclusivo",
  "live",
  "update",
  "watch",
  "breaking",
]
// Accent-tolerant classes so raw titles like "VÍDEO:" or "ATUALIZADO" match the stripped markers.
const ACCENT_CLASSES = {
  a: "aàáâãä",
  e: "eèéêë",
  i: "iìíîï",
  o: "oòóôõö",
  u: "uùúûü",
  c: "cç",
  n: "nñ",
  s: "sšś",
  y: "yýÿ",
}
const markerPattern = (marker) =>
  [...marker]
    .map((ch) => {
      const classChars = ACCENT_CLASSES[ch.toLowerCase()] ?? null
      return classChars ? `[${classChars}]` : ch.replaceAll(/[.*+?^${}()|[\]\\]/gu, String.raw`\$&`)
    })
    .join("")
const MARKER_PATTERN = EDITORIAL_MARKERS.map((marker) => markerPattern(marker)).join("|")
const BRACKET_PREFIX_RE = new RegExp(String.raw`^\[(?:${MARKER_PATTERN})\]\s*`, "iu")
const MARKER_SEPARATOR_PREFIX_RE = new RegExp(String.raw`^(?:${MARKER_PATTERN})\s*[|:]\s*`, "iu")
const SITE_SUFFIX_RE = /\s+[|\-–—]\s+(.+)$/u

// Small stop-word set (PT/EN/ES) for token Dice: function words never tell two stories apart.
const STOP_WORDS = new Set(
  (
    "a an and are as at be by for from has have in into is it its of on or that the this to was " +
    "were will with after over its their his her them they than then there these those " +
    "ao aos as com da das de do dos e em na nas no nos o os para pela pelas pelo pelos por que se " +
    "sobre um uma ate al del el en la las lo los un una y con sin"
  ).split(" "),
)

const WORD_RE = /[\p{L}\p{N}]+/gu

export const foldText = (text) =>
  String(text ?? "")
    .normalize("NFKD")
    .replaceAll(/\p{M}/gu, "")
    .toLocaleLowerCase("en-US")
    .replaceAll(/\s+/gu, " ")
    .trim()

/**
 * The raw title with editorial prefixes ([URGENTE], "AO VIVO:", "WATCH |") and site suffixes
 * (" - <feed title or host>", " | <feed title or host>") removed, case preserved. Used for the
 * headline-conflict vetoes, which must see the same text for every republished variant.
 */
export const stripEditorialAffixes = (title, siteNames = []) => {
  let text = String(title ?? "").trim()
  for (let pass = 0; pass < 5; pass += 1) {
    const next = text.replace(BRACKET_PREFIX_RE, "").replace(MARKER_SEPARATOR_PREFIX_RE, "")
    if (next === text) {
      break
    }
    text = next.trim()
  }
  const sites = new Set(siteNames.map((name) => foldText(name)).filter(Boolean))
  for (let pass = 0; pass < 5; pass += 1) {
    const match = text.match(SITE_SUFFIX_RE)
    if (!match || !sites.has(foldText(match[1]))) {
      break
    }
    text = text.slice(0, match.index).trim()
  }
  return text
}

/**
 * The comparable form of a title: casefolded, accent-stripped, whitespace-collapsed, with editorial
 * prefixes and site suffixes removed. `siteNames` holds the feed title and the entry URL's host.
 * Returns "" when nothing is left; callers must treat "" as no key.
 */
export const normalizeTitleKey = (title, siteNames = []) =>
  foldText(stripEditorialAffixes(title, siteNames))

/** Content tokens of a normalized title: words of 2+ chars, stop words removed, as a multiset. */
export const titleTokens = (normalizedKey) => {
  const tokens = []
  for (const word of String(normalizedKey ?? "").match(WORD_RE) ?? []) {
    if (word.length >= 2 && !STOP_WORDS.has(word)) {
      tokens.push(word)
    }
  }
  return tokens
}

/** Dice coefficient of two token multisets in [0, 1]: 2|A∩B| / (|A| + |B|). */
const countsOf = (tokens) => {
  const counts = new Map()
  for (const token of tokens) {
    counts.set(token, (counts.get(token) ?? 0) + 1)
  }
  return counts
}

export const tokenDice = (tokensA, tokensB) => {
  const countsA = countsOf(tokensA)
  const countsB = countsOf(tokensB)
  let shared = 0
  for (const [token, countB] of countsB) {
    shared += Math.min(countB, countsA.get(token) ?? 0)
  }
  const total = tokensA.length + tokensB.length
  return total === 0 ? 0 : (2 * shared) / total
}

const ENTITIES = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
}

/** Plain text of a feed HTML fragment: scripts/styles dropped, tags become spaces, entities decoded. */
export const plainText = (html) =>
  String(html ?? "")
    .replaceAll(/<script[\s\S]*?<\/script>/giu, " ")
    .replaceAll(/<style[\s\S]*?<\/style>/giu, " ")
    .replaceAll(/<[^>]+>/gu, " ")
    .replaceAll(/&(#x?[0-9a-f]+|[a-z]+);/giu, (match, entity) => {
      const key = entity.toLowerCase()
      if (key.startsWith("#x")) {
        const code = Number.parseInt(key.slice(2), 16)
        return Number.isFinite(code) ? String.fromCodePoint(code) : " "
      }
      if (key.startsWith("#")) {
        const code = Number.parseInt(key.slice(1), 10)
        return Number.isFinite(code) ? String.fromCodePoint(code) : " "
      }
      return ENTITIES[key] ?? " "
    })
    .replaceAll(/\s+/gu, " ")
    .trim()

/** Number of words in a plain-text fragment. */
export const wordCount = (text) => (String(text ?? "").match(WORD_RE) ?? []).length

/**
 * The vocabulary size of a text: distinct content tokens (words of 2+ chars, stop words out) of
 * the folded plain text. Boilerplate-heavy content (court bulletins, alerts, one-line summaries)
 * repeats a small vocabulary, so this count is what tells a real article body apart from
 * boilerplate before any content fingerprint is trusted.
 */
export const distinctContentTokens = (text) => {
  const seen = new Set()
  for (const word of foldText(text).match(WORD_RE) ?? []) {
    if (word.length >= 2 && !STOP_WORDS.has(word)) {
      seen.add(word)
    }
  }
  return seen.size
}
