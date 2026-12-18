import { Element, htmlToDOM, Text } from "html-react-parser"

// Allowlist sanitizer for article HTML coming from feeds. It runs on the parsed node tree that
// html-react-parser renders (htmlToDOM -> sanitize -> domToReact), so there is no serialize/re-parse
// step a payload could use to change shape between the check and the render. In the browser
// htmlToDOM parses in an inert <template>; in Node it uses htmlparser2. Both yield domhandler nodes.

// Removed together with everything inside them.
const DROP_WITH_CONTENT = new Set([
  "applet",
  "base",
  "button",
  "canvas",
  "datalist",
  "dialog",
  "embed",
  "frame",
  "frameset",
  "head",
  "iframe", // only reached for embeds that are not allowed; see sanitizeIframe
  "input",
  "link",
  "math", // MathML: KaTeX/MathJax also ship an HTML rendering, which is kept
  "meta",
  "noembed",
  "noframes",
  "noscript",
  "object",
  "optgroup",
  "option",
  "output",
  "param",
  "plaintext",
  "portal",
  "script",
  "select",
  "slot",
  "style",
  "svg",
  "template",
  "textarea",
  "title",
  "xmp",
])

const ALLOWED_TAGS = new Set([
  "a",
  "abbr",
  "address",
  "article",
  "aside",
  "audio",
  "b",
  "bdi",
  "bdo",
  "blockquote",
  "br",
  "caption",
  "cite",
  "code",
  "col",
  "colgroup",
  "data",
  "dd",
  "del",
  "details",
  "dfn",
  "div",
  "dl",
  "dt",
  "em",
  "figcaption",
  "figure",
  "footer",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "header",
  "hgroup",
  "hr",
  "i",
  "iframe",
  "img",
  "ins",
  "kbd",
  "li",
  "main",
  "mark",
  "nav",
  "ol",
  "p",
  "picture",
  "pre",
  "q",
  "rp",
  "rt",
  "ruby",
  "s",
  "samp",
  "section",
  "small",
  "source",
  "span",
  "strong",
  "sub",
  "summary",
  "sup",
  "table",
  "tbody",
  "td",
  "tfoot",
  "th",
  "thead",
  "time",
  "tr",
  "track",
  "u",
  "ul",
  "var",
  "video",
  "wbr",
])
// Any other element (form, font, center, custom elements, html, body, ...) is unwrapped: the element
// goes, its sanitized content stays.

// `hidden` keeps author-hidden content hidden. data-* attributes are dropped: the reader keys its own
// behaviour on some of them, and feed markup must not be able to spoof that.
const GLOBAL_ATTRIBUTES = new Set(["dir", "hidden", "id", "lang", "role", "style", "title"])

// Feeds may not pick arbitrary class names: the reader's stylesheet keys on its own (nf-glass-bar,
// skip-link, article-body, ...). Only the hooks the reader depends on survive: footnote markers and
// code-language markers, the latter only on code/pre.
const FOOTNOTE_CLASSES = new Set([
  "footnote",
  "footnote-backref",
  "footnote-ref",
  "footnotes",
  "reversefootnote",
])
const CODE_TAGS = new Set(["code", "pre"])
const CODE_LANGUAGE_CLASS = /^(?:language|lang)-[\d+#.a-z-]+$/i
const NO_HIGHLIGHT_CLASS = /^no-?highlight$/i

const isAllowedClass = (tagName, name) =>
  FOOTNOTE_CLASSES.has(name) ||
  (CODE_TAGS.has(tagName) && (CODE_LANGUAGE_CLASS.test(name) || NO_HIGHLIGHT_CLASS.test(name)))

const sanitizeClassValue = (tagName, value) => {
  const kept = value.split(/\s+/).filter((name) => name && isAllowedClass(tagName, name))
  return kept.length > 0 ? kept.join(" ") : null
}

// Ids and the names that point at them are prefixed, so feed markup cannot target app elements
// (skip links, portals, aria wiring) by id. Every reference a feed makes to its own ids is rewritten
// with the same prefix, so in-article footnotes and anchors keep resolving.
const FEED_ID_PREFIX = "feed-anchor-"
const ID_REFERENCE_ATTRIBUTES = new Set([
  "aria-activedescendant",
  "aria-controls",
  "aria-describedby",
  "aria-details",
  "aria-errormessage",
  "aria-flowto",
  "aria-labelledby",
  "aria-owns",
  "headers",
])

const prefixFeedId = (value) => {
  const id = value.trim()
  return id ? `${FEED_ID_PREFIX}${id}` : null
}

const prefixFeedIdList = (value) => {
  const ids = value
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((id) => `${FEED_ID_PREFIX}${id}`)
  return ids.length > 0 ? ids.join(" ") : null
}

const prefixFragment = (value) => {
  const fragment = value.slice(1)
  return fragment ? `#${FEED_ID_PREFIX}${fragment}` : "#"
}

const CELL_ATTRIBUTES = ["align", "valign", "width", "height"]
const TAG_ATTRIBUTES = {
  a: ["href", "hreflang", "name", "rel", "type"],
  audio: ["controls", "loop", "muted", "preload", "src"],
  blockquote: ["cite"],
  code: ["data-lang", "data-language"],
  col: ["span", ...CELL_ATTRIBUTES],
  colgroup: ["span", ...CELL_ATTRIBUTES],
  data: ["value"],
  del: ["cite", "datetime"],
  details: ["open"],
  div: ["align"],
  h1: ["align"],
  h2: ["align"],
  h3: ["align"],
  h4: ["align"],
  h5: ["align"],
  h6: ["align"],
  iframe: ["allow", "allowfullscreen", "height", "src", "width"],
  img: ["alt", "decoding", "height", "loading", "sizes", "src", "srcset", "width"],
  ins: ["cite", "datetime"],
  li: ["value"],
  ol: ["reversed", "start", "type"],
  p: ["align"],
  pre: ["data-lang", "data-language"],
  q: ["cite"],
  source: ["media", "sizes", "src", "srcset", "type"],
  table: ["align", "border", "cellpadding", "cellspacing", "summary", "width"],
  tbody: CELL_ATTRIBUTES,
  td: ["abbr", "colspan", "headers", "rowspan", "scope", ...CELL_ATTRIBUTES],
  tfoot: CELL_ATTRIBUTES,
  th: ["abbr", "colspan", "headers", "rowspan", "scope", ...CELL_ATTRIBUTES],
  thead: CELL_ATTRIBUTES,
  time: ["datetime"],
  tr: CELL_ATTRIBUTES,
  track: ["default", "kind", "label", "src", "srclang"],
  ul: ["type"],
  video: [
    "controls",
    "height",
    "loop",
    "muted",
    "playsinline",
    "poster",
    "preload",
    "src",
    "width",
  ],
}
const ALLOWED_TAG_ATTRIBUTES = Object.fromEntries(
  Object.entries(TAG_ATTRIBUTES).map(([tag, attributes]) => [tag, new Set(attributes)]),
)

// URL-bearing attributes and the schemes each accepts. Relative URLs are always accepted.
const LINK_SCHEMES = new Set(["http", "https", "mailto"])
const MEDIA_SCHEMES = new Set(["http", "https"])
const URL_ATTRIBUTES = {
  cite: LINK_SCHEMES,
  href: LINK_SCHEMES,
  poster: MEDIA_SCHEMES,
  src: MEDIA_SCHEMES,
}
const IMAGE_SOURCE_TAGS = new Set(["img", "source"])

// Known video players that may be embedded. Everything else becomes a plain link.
const VIDEO_EMBED_HOSTS = new Set([
  "clips.twitch.tv",
  "embed.ted.com",
  "fast.wistia.com",
  "fast.wistia.net",
  "geo.dailymotion.com",
  "player.bilibili.com",
  "player.twitch.tv",
  "player.vimeo.com",
  "streamable.com",
  "www.dailymotion.com",
  "www.loom.com",
  "www.youtube-nocookie.com",
  "www.youtube.com",
  "youtube.com",
])
export const VIDEO_EMBED_SANDBOX = "allow-scripts allow-same-origin allow-presentation"
const VIDEO_EMBED_REFERRER_POLICY = "strict-origin-when-cross-origin"
const VIDEO_EMBED_PERMISSIONS = new Set(["encrypted-media", "fullscreen", "picture-in-picture"])

// Characters browsers ignore or strip when they resolve a URL ("java\tscript:" is "javascript:").
// eslint-disable-next-line no-control-regex -- Control characters are exactly what must be removed.
const IGNORED_URL_CHARACTERS = /[\u0000- \u007F-\u009F]/g
const URL_SCHEME = /^([a-z][\d+.a-z-]*):/i

const getUrlScheme = (value) => URL_SCHEME.exec(value.replaceAll(IGNORED_URL_CHARACTERS, ""))

const isSafeUrl = (value, schemes, { allowDataImage = false } = {}) => {
  const scheme = getUrlScheme(value)
  if (!scheme) {
    return true // relative, fragment-only or protocol-relative
  }
  const name = scheme[1].toLowerCase()
  if (name === "data") {
    return allowDataImage && /^data:image\//i.test(value.replaceAll(IGNORED_URL_CHARACTERS, ""))
  }
  return schemes.has(name)
}

const isSafeSrcset = (value) =>
  value
    .split(",")
    .map((candidate) => candidate.trim().split(/\s+/, 1)[0] ?? "")
    .every((url) => isSafeUrl(url, MEDIA_SCHEMES, { allowDataImage: true }))

// Inline styles keep presentational intent (alignment, widths, colours) but may not load anything,
// overlay the app (positioning, stacking), hide tricks behind CSS escapes, make content transparent,
// or push it off-screen with large negative offsets. (Transparency is checked separately, in
// isUnsafeOpacity, because "below 0.1" needs a numeric comparison, not a pattern.)
const UNSAFE_STYLE =
  /\/\*|url\s*\(|image-set|image\s*\(|expression|javascript:|@import|behavior|binding|\\|position\s*:\s*(?:fixed|absolute|sticky)|z-index\s*:|(?:^|[\s:(,])-\s*\d{3,}/i

// Any opacity below 0.1 hides the content: plain numbers (0, .001, 0.05) and percentages (5%).
// Every opacity-like value is checked: the opacity property, its SVG variants (fill-, stroke-,
// stop-, flood-opacity) and the opacity() filter function. Only a plain number or percentage at or
// above 0.1, or a CSS-wide keyword, is kept; anything that cannot be resolved statically (calc(),
// var(), sin(), …) is rejected. CSS comments are rejected outright (see UNSAFE_STYLE), so they
// cannot split "opacity" from its value.
const OPACITY_VALUE = /opacity\s*[:(]\s*([^;)]*)/gi
const OPACITY_NUMBER = /^[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?%?$/i
const CSS_WIDE_KEYWORDS = new Set(["inherit", "initial", "unset", "revert", "revert-layer"])

const isUnsafeOpacity = (style) => {
  for (const match of style.matchAll(OPACITY_VALUE)) {
    const raw = match[1].replace(/!\s*important\s*$/i, "").trim()
    if (CSS_WIDE_KEYWORDS.has(raw.toLowerCase())) {
      continue
    }
    if (!OPACITY_NUMBER.test(raw)) {
      return true
    }
    const value = raw.endsWith("%") ? Number(raw.slice(0, -1)) / 100 : Number(raw)
    if (!(value >= 0.1)) {
      return true
    }
  }
  return false
}

const isExternalLink = (href) => {
  const scheme = getUrlScheme(href)
  return Boolean(scheme) || href.trim().startsWith("//")
}

const sanitizeAttributeValue = (tagName, name, value) => {
  if (name === "style") {
    return UNSAFE_STYLE.test(value) || isUnsafeOpacity(value) ? null : value
  }
  if (name === "class") {
    return sanitizeClassValue(tagName, value)
  }
  if (name === "id" || (name === "name" && tagName === "a")) {
    return prefixFeedId(value)
  }
  if (ID_REFERENCE_ATTRIBUTES.has(name)) {
    return prefixFeedIdList(value)
  }
  if (name === "href" && value.trim().startsWith("#")) {
    return prefixFragment(value.trim())
  }
  if (name === "srcset") {
    return isSafeSrcset(value) ? value : null
  }
  const schemes = URL_ATTRIBUTES[name]
  if (schemes) {
    const allowDataImage = name === "src" && IMAGE_SOURCE_TAGS.has(tagName)
    return isSafeUrl(value, schemes, { allowDataImage }) ? value.trim() : null
  }
  return value
}

const isAllowedAttribute = (tagName, name) =>
  name === "class" ||
  GLOBAL_ATTRIBUTES.has(name) ||
  name.startsWith("aria-") ||
  Boolean(ALLOWED_TAG_ATTRIBUTES[tagName]?.has(name))

const sanitizeAttributes = (tagName, attribs = {}) => {
  const sanitized = {}
  for (const [rawName, rawValue] of Object.entries(attribs)) {
    const name = rawName.toLowerCase()
    if (!isAllowedAttribute(tagName, name)) {
      continue
    }
    const value = sanitizeAttributeValue(tagName, name, String(rawValue ?? ""))
    if (value !== null) {
      sanitized[name] = value
    }
  }
  return sanitized
}

const withExternalLinkTarget = (attribs) => {
  if (!attribs.href || !isExternalLink(attribs.href)) {
    return attribs
  }
  const rel = new Set((attribs.rel ?? "").split(/\s+/).filter(Boolean))
  rel.add("noopener")
  rel.add("noreferrer")
  return { ...attribs, rel: [...rel].join(" "), target: "_blank" }
}

export const getAllowedVideoEmbedUrl = (src) => {
  if (typeof src !== "string") {
    return null
  }
  const trimmed = src.trim()
  try {
    const url = new URL(trimmed.startsWith("//") ? `https:${trimmed}` : trimmed)
    if (url.protocol !== "https:" || url.username || url.password) {
      return null
    }
    return VIDEO_EMBED_HOSTS.has(url.hostname.toLowerCase()) ? url.href : null
  } catch {
    return null
  }
}

const createElement = (name, attribs, children) => {
  const element = new Element(name, attribs, children)
  for (const child of children) {
    child.parent = element
  }
  return element
}

// A known video player keeps a locked-down iframe; any other embed becomes a link the reader can
// choose to open, so the content is not silently lost.
const sanitizeIframe = (node) => {
  const attribs = sanitizeAttributes("iframe", node.attribs)
  const embedUrl = getAllowedVideoEmbedUrl(node.attribs?.src)
  if (embedUrl) {
    const allow = (attribs.allow ?? "")
      .split(";")
      .map((permission) => permission.trim())
      .filter((permission) => VIDEO_EMBED_PERMISSIONS.has(permission.split(/\s+/, 1)[0]))
      .join("; ")
    const iframeAttribs = {
      ...attribs,
      loading: "lazy",
      referrerpolicy: VIDEO_EMBED_REFERRER_POLICY,
      sandbox: VIDEO_EMBED_SANDBOX,
      src: embedUrl,
    }
    if (allow) {
      iframeAttribs.allow = allow
    } else {
      delete iframeAttribs.allow
    }
    return [createElement("iframe", iframeAttribs, [])]
  }

  const href = attribs.src
  if (!href || !isExternalLink(href) || !isSafeUrl(href, MEDIA_SCHEMES)) {
    return []
  }
  const link = createElement("a", withExternalLinkTarget({ href }), [new Text(href)])
  return [createElement("p", {}, [link])]
}

const relinkChildren = (parent, children) => {
  for (const [index, child] of children.entries()) {
    child.parent = parent
    child.prev = children[index - 1] ?? null
    child.next = children[index + 1] ?? null
  }
  return children
}

const sanitizeNode = (node) => {
  if (node.type === "text") {
    return [node]
  }
  // Comments, doctype/processing instructions and CDATA carry nothing a reader needs.
  if (!node.name || !["tag", "script", "style"].includes(node.type)) {
    return []
  }

  const tagName = node.name.toLowerCase()
  if (tagName === "iframe") {
    return sanitizeIframe(node)
  }
  if (DROP_WITH_CONTENT.has(tagName)) {
    return []
  }

  const children = sanitizeNodes(node.children ?? [])
  if (!ALLOWED_TAGS.has(tagName)) {
    return children
  }

  let attribs = sanitizeAttributes(tagName, node.attribs)
  if (tagName === "a") {
    attribs = withExternalLinkTarget(attribs)
  }
  node.name = tagName
  node.attribs = attribs
  node.children = relinkChildren(node, children)
  return [node]
}

const sanitizeNodes = (nodes) => nodes.flatMap((node) => sanitizeNode(node))

const sanitizeArticleNodes = (nodes) => relinkChildren(null, sanitizeNodes(nodes ?? []))

// Same parser options html-react-parser uses by default.
export const parseSanitizedArticleHtml = (html) =>
  typeof html === "string" && html
    ? sanitizeArticleNodes(htmlToDOM(html, { lowerCaseAttributeNames: false }))
    : []
