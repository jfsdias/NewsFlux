import { Parser } from "htmlparser2"

const MAX_SOURCE_HTML_BYTES = 512 * 1024
const MAX_SNAPSHOT_TEXT_BYTES = 128 * 1024
const MAX_PARAGRAPHS = 200
const MAX_PARAGRAPH_CHARS = 12_000

const SKIP_TAGS = new Set([
  "script",
  "style",
  "svg",
  "iframe",
  "nav",
  "header",
  "footer",
  "aside",
  "form",
  "button",
  "select",
  "option",
  "textarea",
  "noscript",
  "canvas",
  "video",
  "audio",
  "dialog",
])

const VOID_TAGS = new Set([
  "area",
  "base",
  "br",
  "col",
  "embed",
  "hr",
  "img",
  "input",
  "link",
  "meta",
  "param",
  "source",
  "track",
  "wbr",
])

const SKIP_CLASS_RE =
  /(?:^|[-_ ])(?:nav|menu|sidebar|toolbar|breadcrumb|cookie|advert|promo|social|related|subscribe|paywall|subscription|modal|dialog|masthead)(?:$|[-_ ])/i

const BLOCK_TAGS = new Set([
  "p",
  "li",
  "blockquote",
  "pre",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "div",
  "section",
])

const WORD_RE = /[\p{L}\p{N}]+(?:['’][\p{L}\p{N}]+)?/gu
const ENCODER = new TextEncoder()

// Elements inside .article-body that hold UI chrome rather than the story's own words.
const NON_PROSE_PARAGRAPH =
  ".littlefoot, .code-block-container, .deferred-code-block, .plyr, .article-enclosures, .article-translation-pending"

/** @typedef {{ id: string, text: string }} StoryParagraph */
/** @typedef {{ paragraphs: StoryParagraph[], contentFingerprint: string }} StorySummarySnapshot */

const foldParagraphWhitespace = (value) =>
  typeof value === "string" ? value.replaceAll(/\s+/gu, " ").trim() : ""

const countWords = (value) => value.match(WORD_RE)?.length ?? 0

const collectJsonLdArticleBodies = (raw) => {
  let value
  try {
    value = JSON.parse(raw)
  } catch {
    return []
  }
  const result = []
  const visit = (node) => {
    if (Array.isArray(node)) {
      for (const child of node) {
        visit(child)
      }
      return
    }
    if (node && typeof node === "object") {
      const body = /** @type {Record<string, unknown>} */ (node).articleBody
      if (typeof body === "string" && body.trim()) {
        result.push(body)
      }
      for (const child of Object.values(node)) {
        if (child && typeof child === "object") {
          visit(child)
        }
      }
    }
  }
  visit(value)
  return result
}

// Mirrors services/content_fallback/content.py::_HTMLTextExtractor and assess_content().
const parseContentBlocks = (contentHtml, { readJsonLd = true } = {}) => {
  const blocks = []
  const articleBodies = []
  let current = []
  let textBuffer = ""
  /** @type {string[]} */
  const skipStack = []
  /** @type {string[] | null} */
  let jsonLdChunks = null

  const flushText = () => {
    if (textBuffer) {
      current.push(textBuffer)
      textBuffer = ""
    }
  }

  const commit = () => {
    flushText()
    const text = foldParagraphWhitespace(current.join(" "))
    current = []
    if (text) {
      blocks.push(text)
    }
  }

  const parser = new Parser({
    onopentag(name, attribs) {
      flushText()
      const tag = name.toLowerCase()
      const typeAttr = (attribs.type ?? "").toLowerCase()
      if (readJsonLd && tag === "script" && typeAttr.includes("ld+json")) {
        jsonLdChunks = []
        skipStack.push(tag)
        return
      }
      if (skipStack.length > 0) {
        if (!VOID_TAGS.has(tag)) {
          skipStack.push(tag)
        }
        return
      }
      const classes = `${attribs.class ?? ""} ${attribs.id ?? ""}`
      const hidden =
        Object.hasOwn(attribs, "hidden") || (attribs["aria-hidden"] ?? "").toLowerCase() === "true"
      if (SKIP_TAGS.has(tag) || hidden || SKIP_CLASS_RE.test(classes)) {
        if (!VOID_TAGS.has(tag)) {
          skipStack.push(tag)
        }
        return
      }
      if (tag === "article" || tag === "main" || BLOCK_TAGS.has(tag)) {
        commit()
      } else if (tag === "br") {
        current.push(" ")
      }
    },
    onclosetag(name) {
      flushText()
      const tag = name.toLowerCase()
      if (skipStack.length > 0) {
        if (VOID_TAGS.has(tag)) {
          return
        }
        const index = skipStack.lastIndexOf(tag)
        if (index === -1) {
          return
        }
        const removed = skipStack.slice(index)
        skipStack.length = index
        if (jsonLdChunks !== null && removed.includes("script")) {
          const chunks = jsonLdChunks
          jsonLdChunks = null
          if (tag === "script") {
            articleBodies.push(...collectJsonLdArticleBodies(chunks.join("").trim()))
          }
        }
        return
      }
      if (tag === "article" || tag === "main" || BLOCK_TAGS.has(tag)) {
        commit()
      }
    },
    oncomment() {
      flushText()
    },
    onprocessinginstruction() {
      flushText()
    },
    ontext(data) {
      if (jsonLdChunks !== null) {
        jsonLdChunks.push(data)
        return
      }
      if (skipStack.length > 0) {
        return
      }
      if (data) {
        textBuffer += data
      }
    },
  })

  parser.write(contentHtml)
  parser.end()
  commit()

  if (!readJsonLd || articleBodies.length === 0) {
    return blocks
  }

  const visibleText = foldParagraphWhitespace(blocks.join(" "))
  let bestJsonLdBlocks = []
  let bestJsonLdWords = 0
  for (const rawBody of articleBodies) {
    const candidateBlocks = parseContentBlocks(rawBody, { readJsonLd: false })
    const candidateWords = countWords(foldParagraphWhitespace(candidateBlocks.join(" ")))
    if (candidateWords > bestJsonLdWords) {
      bestJsonLdWords = candidateWords
      bestJsonLdBlocks = candidateBlocks
    }
  }
  const visibleWords = countWords(visibleText)
  if (bestJsonLdWords >= Math.max(visibleWords + 50, Math.trunc(visibleWords * 1.35))) {
    return bestJsonLdBlocks
  }
  return blocks
}

/**
 * Extract the numbered paragraphs of a story from its raw stored HTML using the same rule as
 * `services/article_intel_summary/content.py`.
 *
 * @param {string} contentHtml
 * @returns {StoryParagraph[]}
 */
export const extractStoryParagraphs = (contentHtml) => {
  if (typeof contentHtml !== "string" || !contentHtml) {
    return []
  }
  if (ENCODER.encode(contentHtml).byteLength > MAX_SOURCE_HTML_BYTES) {
    return []
  }
  const blocks = parseContentBlocks(contentHtml)
  if (blocks.length > MAX_PARAGRAPHS) {
    return []
  }
  let totalBytes = 0
  for (const block of blocks) {
    if (block.length > MAX_PARAGRAPH_CHARS) {
      return []
    }
    totalBytes += ENCODER.encode(block).byteLength
    if (totalBytes > MAX_SNAPSHOT_TEXT_BYTES) {
      return []
    }
  }
  return blocks.map((text, index) => ({ id: `p${index + 1}`, text }))
}

const sha256Hex = async (value) => {
  if (typeof value !== "string" || !globalThis.crypto?.subtle) {
    return null
  }
  const digest = await globalThis.crypto.subtle.digest("SHA-256", ENCODER.encode(value))
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("")
}

/**
 * Compute `provenance.content_fingerprint` matching `ContentSnapshotResolver` on the server.
 *
 * @param {{
 *   entryId: number,
 *   userId: number,
 *   title: string,
 *   contentHtml: string,
 *   paragraphs?: StoryParagraph[],
 * }} input
 * @returns {Promise<string | null>}
 */
export const computeStoryFingerprint = async ({
  entryId,
  userId,
  title,
  contentHtml,
  paragraphs,
}) => {
  if (
    !Number.isSafeInteger(entryId) ||
    entryId <= 0 ||
    !Number.isSafeInteger(userId) ||
    userId <= 0 ||
    typeof title !== "string" ||
    typeof contentHtml !== "string"
  ) {
    return null
  }
  if (ENCODER.encode(contentHtml).byteLength > MAX_SOURCE_HTML_BYTES) {
    return null
  }
  const resolvedParagraphs = paragraphs ?? extractStoryParagraphs(contentHtml)
  if (resolvedParagraphs.length === 0) {
    return null
  }
  const sourceFingerprint = await sha256Hex(contentHtml)
  if (!sourceFingerprint) {
    return null
  }
  // Top-level and paragraph keys are sorted alphabetically and serialized without spaces to match
  // Python's json.dumps(..., ensure_ascii=False, sort_keys=True, separators=(",", ":")).
  const sourceDocument = {
    content_origin: "miniflux",
    entry_id: entryId,
    paragraphs: resolvedParagraphs.map(({ id, text }) => ({ id, text })),
    source_fingerprint: sourceFingerprint,
    title,
    user_id: userId,
  }
  return sha256Hex(JSON.stringify(sourceDocument))
}

/**
 * Build both the numbered paragraphs and content fingerprint for a story.
 *
 * @param {{ entryId: number, userId: number, title: string, contentHtml: string }} input
 * @returns {Promise<StorySummarySnapshot | null>}
 */
export const resolveStorySummarySnapshot = async ({ entryId, userId, title, contentHtml }) => {
  const paragraphs = extractStoryParagraphs(contentHtml)
  if (paragraphs.length === 0) {
    return null
  }
  const contentFingerprint = await computeStoryFingerprint({
    entryId,
    userId,
    title,
    contentHtml,
    paragraphs,
  })
  return contentFingerprint ? { paragraphs, contentFingerprint } : null
}

/**
 * Check whether the summary answer's provenance proves it matches the story currently on screen.
 *
 * @param {Record<string, any> | null | undefined} summary
 * @param {string | null | undefined} screenFingerprint
 * @returns {boolean}
 */
export const doesSummaryMatchStory = (summary, screenFingerprint) => {
  const expected = summary?.provenance?.content_fingerprint
  return Boolean(
    typeof expected === "string" &&
    expected.length === 64 &&
    typeof screenFingerprint === "string" &&
    expected === screenFingerprint,
  )
}

const MAX_CACHE_ENTRIES = 12
/** @type {Map<string, StorySummarySnapshot | null>} */
const snapshotCache = new Map()

const snapshotCacheKey = ({ entryId, userId, title, contentHtml }) =>
  JSON.stringify([entryId, userId, title, contentHtml])

export const peekCachedStorySummarySnapshot = (input) => {
  if (
    !input ||
    !Number.isSafeInteger(input.entryId) ||
    !Number.isSafeInteger(input.userId) ||
    typeof input.title !== "string" ||
    typeof input.contentHtml !== "string"
  ) {
    return
  }
  return snapshotCache.get(snapshotCacheKey(input))
}

export const loadStorySummarySnapshot = async (input) => {
  if (
    !input ||
    !Number.isSafeInteger(input.entryId) ||
    !Number.isSafeInteger(input.userId) ||
    typeof input.title !== "string" ||
    typeof input.contentHtml !== "string"
  ) {
    return null
  }
  const key = snapshotCacheKey(input)
  if (snapshotCache.has(key)) {
    return snapshotCache.get(key) ?? null
  }
  const snapshot = await resolveStorySummarySnapshot(input)
  snapshotCache.delete(key)
  snapshotCache.set(key, snapshot)
  while (snapshotCache.size > MAX_CACHE_ENTRIES) {
    snapshotCache.delete(snapshotCache.keys().next().value)
  }
  return snapshot
}

const readParagraphDomVariants = (paragraph) => {
  const { ownerDocument } = paragraph
  const NodeFilterRef = ownerDocument?.defaultView?.NodeFilter ?? globalThis.NodeFilter
  const NodeRef = ownerDocument?.defaultView?.Node ?? globalThis.Node
  if (!ownerDocument || !NodeFilterRef || !NodeRef) {
    const folded = foldParagraphWhitespace(paragraph.textContent ?? "")
    return { contiguous: folded, inlineSpaced: folded }
  }
  const walker = ownerDocument.createTreeWalker(
    paragraph,
    NodeFilterRef.SHOW_ELEMENT | NodeFilterRef.SHOW_TEXT,
    (node) => {
      if (node.nodeType === NodeRef.TEXT_NODE) {
        return NodeFilterRef.FILTER_ACCEPT
      }
      const element = /** @type {Element} */ (node)
      if (element.matches(NON_PROSE_PARAGRAPH) || element.hasAttribute("hidden")) {
        return NodeFilterRef.FILTER_REJECT
      }
      return element.tagName === "BR" ? NodeFilterRef.FILTER_ACCEPT : NodeFilterRef.FILTER_SKIP
    },
  )
  const contiguousChunks = []
  const spacedChunks = []
  while (walker.nextNode()) {
    const current = walker.currentNode
    if (current.nodeType === NodeRef.TEXT_NODE) {
      const value = current.nodeValue ?? ""
      if (value) {
        contiguousChunks.push(value)
        spacedChunks.push(value)
      }
    } else {
      contiguousChunks.push(" ")
      spacedChunks.push(" ")
    }
  }
  return {
    contiguous: foldParagraphWhitespace(contiguousChunks.join("")),
    inlineSpaced: foldParagraphWhitespace(spacedChunks.join(" ")),
  }
}

/**
 * Find the `<p>` element in `.article-body` corresponding to `paragraphId` (matching folded text
 * and picking the n-th of equal texts). Returns `null` when not found on screen.
 *
 * @param {Element | null | undefined} articleBody
 * @param {StoryParagraph[]} paragraphs
 * @param {string | null | undefined} paragraphId
 * @returns {HTMLParagraphElement | null}
 */
export const findArticleParagraphElement = (articleBody, paragraphs, paragraphId) => {
  if (!articleBody || !Array.isArray(paragraphs) || typeof paragraphId !== "string") {
    return null
  }
  const targetIndex = paragraphs.findIndex((item) => item.id === paragraphId)
  if (targetIndex === -1) {
    return null
  }
  const targetText = paragraphs[targetIndex].text
  if (!targetText) {
    return null
  }
  let occurrence = 0
  for (let index = 0; index < targetIndex; index += 1) {
    if (paragraphs[index].text === targetText) {
      occurrence += 1
    }
  }

  let matched = 0
  for (const element of articleBody.querySelectorAll("p")) {
    if (element.closest("[hidden]") || element.closest(NON_PROSE_PARAGRAPH)) {
      continue
    }
    const { contiguous, inlineSpaced } = readParagraphDomVariants(element)
    if (contiguous === targetText || inlineSpaced === targetText) {
      if (matched === occurrence) {
        return /** @type {HTMLParagraphElement} */ (element)
      }
      matched += 1
    }
  }
  return null
}
