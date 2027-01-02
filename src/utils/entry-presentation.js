import { extractHeadingsFromDocument } from "@/utils/dom"
import { keepWholeSentences } from "@/utils/excerpt-lines"
import { parseSrcSetCandidates } from "@/utils/images"
import EMPTY_PICTURE_SRC from "@/utils/responsive-cover-placeholder"

// Keep this allowlist aligned with Miniflux's reader/sanitizer/url.go.
const ALLOWED_URI_SCHEMES = new Set([
  "https",
  "http",
  "apt",
  "bitcoin",
  "callto",
  "dav",
  "davs",
  "ed2k",
  "facetime",
  "feed",
  "ftp",
  "geo",
  "git",
  "gopher",
  "irc",
  "irc6",
  "ircs",
  "itms-apps",
  "itms",
  "magnet",
  "mailto",
  "news",
  "nntp",
  "rtmp",
  "sftp",
  "sip",
  "sips",
  "shortcuts",
  "skype",
  "spotify",
  "ssh",
  "steam",
  "svn",
  "svn+ssh",
  "tel",
  "webcal",
  "xmpp",
  "opener",
  "hack",
])

const BROWSER_URI_SCHEMES = new Set(["http", "https", "ftp"])
const EMBEDDABLE_URI_SCHEMES = new Set(["http", "https"])
const IMAGE_FILE_EXTENSION = /\.(?:avif|gif|jpe?g|png|webp)$/i
const FILE_SIZE_UNITS = ["B", "KiB", "MiB", "GiB", "TiB", "PiB", "EiB"]
const MAX_COVER_CANDIDATES = 12
const MAX_PICTURE_SOURCES = 16
const MAX_PREVIEW_LENGTH = 320
const MIN_ELIGIBLE_PREVIEW_LENGTH = 45
const IDEAL_SUBSTANTIVE_PREVIEW_LENGTH = 80
const MAX_CARD_DECK_BLOCKS = 5
const MAX_CARD_DECK_CANDIDATES = 8
const CARD_DECK_TITLE_STOP_WORDS = new Set([
  "a",
  "as",
  "ao",
  "aos",
  "com",
  "da",
  "das",
  "de",
  "do",
  "dos",
  "e",
  "em",
  "na",
  "nas",
  "no",
  "nos",
  "o",
  "os",
  "ou",
  "para",
  "por",
  "que",
  "the",
  "and",
  "for",
  "from",
  "in",
  "of",
  "on",
  "to",
  "with",
])
const CARD_DECK_TERM_ALIASES = {
  ai: ["artificial", "intelligence", "inteligencia"],
  ia: ["artificial", "intelligence", "inteligencia"],
}
const DEFAULT_SENTENCE_SEGMENTER =
  typeof Intl.Segmenter === "function"
    ? new Intl.Segmenter(undefined, { granularity: "sentence" })
    : null
const sentenceSegmenterCache = new Map()
const getSentenceSegmenter = (locale) => {
  if (!locale || typeof Intl.Segmenter !== "function") {
    return DEFAULT_SENTENCE_SEGMENTER
  }
  if (sentenceSegmenterCache.has(locale)) {
    return sentenceSegmenterCache.get(locale)
  }
  try {
    const segmenter = new Intl.Segmenter(locale, { granularity: "sentence" })
    sentenceSegmenterCache.set(locale, segmenter)
    return segmenter
  } catch {
    return DEFAULT_SENTENCE_SEGMENTER
  }
}
const DECORATIVE_IMAGE_PATTERN =
  /(?:^|[\W_])(?:logo|favicon|avatar|author|profile|social|share|icon|sprite|badge|ad|ads|advert|advertisement|sponsor|tracking|tracker|pixel|beacon|spacer|blank|analytics)(?:$|[\W_])/i
const DECORATIVE_CONTEXT_PATTERN =
  /(?:^|[\W_])(?:logo|favicon|avatar|author|byline|profile|portrait|social|share|comment|related|newsletter|ad|ads|advert|advertisement|sponsor|badge|sprite|track|tracker|analytics)(?:$|[\W_])/i
const PREVIEW_BOILERPLATE_PATTERN =
  /(?:\b(?:\d+\s+)?comments?\b|\b(?:\d+\s+)?comentarios?\b|\bshare (?:this|the) (?:article|story)\b|\bcompartilh(?:ar|e)\b|\bread more\b|\bleia mais\b|\bcontinue reading\b|\bcontinue lendo\b|\bsubscribe (?:to|for) (?:our )?(?:newsletter|updates)\b|\bassine\b|\bnewsletter\b|\bnewsletter signup\b|\b(?:materias|noticias)\s+relacionadas\b|^\s*related (?:stories|articles|posts)\b|\b(?:publicidade|anuncio)\b|^\s*advertisement\s*$|\bphoto\s*(?:credit|:)|\bfoto\s*[:/]|\bimage\s*credit\b|\bcreditos?(?:\s+da\s+imagem)?\s*:|\bimagem\s*:|\bdivulgacao\b|\bgetty images\b|\b(?:all rights reserved|direitos reservados)\b|\bcopyright\b|©)/i
const PREVIEW_CONTEXT_PATTERN =
  /(?:^|[\W_])(?:caption|credit|byline|author|social|shares?|comments?|comment[-_]?count|related|newsletter|subscriptions?|subscribe|ads?|advert|advertisement|sponsor|hidden)(?:$|[\W_])/i
const EXCLUDED_PREVIEW_SELECTOR =
  "script, style, noscript, nav, footer, aside, figcaption, form, button, [hidden], [inert], [aria-hidden='true']"
const SEMANTIC_TEXT_BLOCK_SELECTOR = "article, main, section, div, li, blockquote, p"
const DOCUMENT_BLOCK_SELECTOR =
  "address, article, blockquote, dd, div, dl, dt, fieldset, figcaption, h1, h2, h3, h4, h5, h6, li, main, ol, p, pre, section, table, td, th, tr, ul"
const FALLBACK_MEDIA_TAGS = new Set([
  "img",
  "video",
  "audio",
  "iframe",
  "canvas",
  "svg",
  "picture",
  "source",
])

export const getUriScheme = (url) => {
  const match = /^([a-z][a-z\d+.-]*):/i.exec(url)
  return match?.[1].toLowerCase() ?? ""
}

const getPathname = (url) => {
  try {
    return new URL(url).pathname
  } catch {
    return url.split(/[?#]/, 1)[0]
  }
}

const decodeUrlSegment = (segment) => {
  try {
    return decodeURIComponent(segment)
  } catch {
    return segment
  }
}

const getDisplayName = (url, scheme) => {
  try {
    const parsedUrl = new URL(url)
    if (scheme === "magnet") {
      return parsedUrl.searchParams.get("dn")?.trim() ?? ""
    }

    const pathSegments = parsedUrl.pathname.split("/").filter(Boolean)
    return decodeUrlSegment(pathSegments.at(-1) ?? "").trim()
  } catch {
    return ""
  }
}

const formatFileSize = (size) => {
  const bytes = Number(size)
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return ""
  }

  if (bytes < 1024) {
    return `${Math.floor(bytes)} B`
  }

  const exponent = Math.min(
    Math.floor(Math.log(bytes) / Math.log(1024)),
    FILE_SIZE_UNITS.length - 1,
  )
  const value = bytes / 1024 ** exponent
  return `${value.toFixed(1)} ${FILE_SIZE_UNITS[exponent]}`
}

const getAttachmentKind = (mimeType, url) => {
  const normalizedMimeType = mimeType.toLowerCase()
  if (normalizedMimeType.startsWith("audio/")) {
    return "audio"
  }
  if (normalizedMimeType.startsWith("video/")) {
    return "video"
  }
  if (normalizedMimeType.startsWith("image/") || IMAGE_FILE_EXTENSION.test(getPathname(url))) {
    return "image"
  }
  return "file"
}

export const getAttachmentLinkMode = (scheme) => {
  if (!ALLOWED_URI_SCHEMES.has(scheme)) {
    return "blocked"
  }
  return BROWSER_URI_SCHEMES.has(scheme) ? "browser" : "handler"
}

const normalizeEnclosure = (enclosure) => {
  if (!enclosure || typeof enclosure !== "object") {
    return null
  }

  const url = typeof enclosure.url === "string" ? enclosure.url.trim() : ""
  if (!url) {
    return null
  }

  const mimeType = typeof enclosure.mime_type === "string" ? enclosure.mime_type.trim() : ""
  const scheme = getUriScheme(url)
  const kind = getAttachmentKind(mimeType, url)
  const isEmbeddable = EMBEDDABLE_URI_SCHEMES.has(scheme)

  return {
    ...enclosure,
    url,
    mime_type: mimeType,
    kind,
    scheme,
    linkMode: getAttachmentLinkMode(scheme),
    displayName: getDisplayName(url, scheme),
    formattedSize: formatFileSize(enclosure.size),
    canPlay: isEmbeddable && (kind === "audio" || kind === "video"),
    canPreview: isEmbeddable && kind === "image",
  }
}

const buildAttachmentModel = (enclosures) => {
  const items = enclosures.map((enclosure) => normalizeEnclosure(enclosure)).filter(Boolean)

  let imageIndex = 0
  const indexedItems = items.map((item) => {
    if (!item.canPreview) {
      return item
    }

    const indexedItem = { ...item, imageIndex }
    imageIndex += 1
    return indexedItem
  })

  return {
    items: indexedItems,
    primaryMedia: indexedItems.find((item) => item.canPlay) ?? null,
    images: indexedItems.filter((item) => item.canPreview),
  }
}

const getWeiboFirstImage = (doc) =>
  [...doc.querySelectorAll("img")].find(
    (img) =>
      !img.closest("a") && !(img.hasAttribute("alt") && /\[.+]/.test(img.getAttribute("alt"))),
  ) ?? null

const getPositiveDimension = (element, attribute) => {
  const value = Number.parseFloat(element?.getAttribute(attribute) ?? "")
  return Number.isFinite(value) && value > 0 ? value : null
}

const isSafeImageSource = (value) => {
  const source = typeof value === "string" ? value.trim() : ""
  if (
    !source ||
    /^(?:data|blob|javascript|file|vbscript):/i.test(source) ||
    source.startsWith("#")
  ) {
    return false
  }

  const scheme = getUriScheme(source)
  return !scheme || scheme === "http" || scheme === "https"
}

const parseSrcset = (srcset) => {
  if (typeof srcset !== "string" || !srcset.trim()) {
    return []
  }

  return srcset
    .split(",")
    .map((candidate) => {
      const [source, descriptor = ""] = candidate.trim().split(/\s+/)
      const widthMatch = /^(\d+)w$/.exec(descriptor)
      const densityMatch = /^(\d+(?:\.\d+)?)x$/.exec(descriptor)
      return {
        source,
        resolutionHint: widthMatch ? Number(widthMatch[1]) : null,
        density: densityMatch ? Number(densityMatch[1]) : null,
      }
    })
    .filter(({ source }) => isSafeImageSource(source))
    .toSorted(
      (left, right) =>
        (right.resolutionHint ?? right.density ?? 0) - (left.resolutionHint ?? left.density ?? 0),
    )
}

const getElementTokens = (element) => {
  const tokens = []
  let current = element
  let depth = 0

  while (current && depth < 5) {
    const attributes = [current.id, current.getAttribute("class"), current.getAttribute("role")]
    tokens.push(...attributes.filter(Boolean))
    current = current.parentElement
    depth += 1
  }

  return tokens.join(" ").toLowerCase()
}

const isDecorativeContext = (element) => {
  let current = element
  let depth = 0

  while (current && depth < 5) {
    const tagName = current.tagName.toLowerCase()
    if (["nav", "aside", "footer"].includes(tagName)) {
      return true
    }

    const contextTokens = [current.id, current.getAttribute("class")].filter(Boolean).join(" ")
    if (DECORATIVE_CONTEXT_PATTERN.test(contextTokens)) {
      return true
    }

    current = current.parentElement
    depth += 1
  }

  return false
}

const getImageAspectRatio = (width, height) =>
  width && height && width > 0 && height > 0 ? width / height : null

const scoreImageCandidate = (candidate) => {
  const rejectionReasons = []
  const reasons = []
  const lowerTokens = `${candidate.src} ${candidate.alt} ${candidate.tokens}`.toLowerCase()
  const aspectRatio = getImageAspectRatio(candidate.width, candidate.height)
  const largestKnownDimension = Math.max(candidate.width ?? 0, candidate.height ?? 0)
  const resolutionHint = Math.max(candidate.resolutionHint ?? 0, largestKnownDimension)

  if (!isSafeImageSource(candidate.src)) {
    rejectionReasons.push("unsafe-or-data-uri")
  }
  if (candidate.decorativeContext) {
    rejectionReasons.push("decorative-container")
  }
  if (DECORATIVE_IMAGE_PATTERN.test(lowerTokens)) {
    rejectionReasons.push("decorative-image-token")
  }
  if (
    candidate.width &&
    candidate.height &&
    (largestKnownDimension < 64 || candidate.width * candidate.height < 4096)
  ) {
    rejectionReasons.push("below-minimum-dimensions")
  }
  if (resolutionHint > 0 && resolutionHint < 64) {
    rejectionReasons.push("below-minimum-resolution")
  }

  let score = candidate.kind === "video-poster" ? 36 : 30
  switch (candidate.kind) {
    case "figure-image": {
      score += 14
      reasons.push("figure")

      break
    }
    case "image-enclosure": {
      score += 8
      reasons.push("image-enclosure")

      break
    }
    case "picture-source": {
      score += 4
      reasons.push("picture-source")

      break
    }
    case "video-poster": {
      reasons.push("video-poster")

      break
    }
    default: {
      reasons.push("content-image")
    }
  }

  if (resolutionHint >= 1400) {
    score += 18
    reasons.push("high-resolution")
  } else if (resolutionHint >= 900) {
    score += 14
    reasons.push("good-resolution")
  } else if (resolutionHint >= 500) {
    score += 9
    reasons.push("usable-resolution")
  } else if (resolutionHint >= 240) {
    score += 4
    reasons.push("small-resolution-hint")
  }

  if (aspectRatio !== null) {
    if (aspectRatio >= 1.15 && aspectRatio <= 2.25) {
      score += 10
      reasons.push("editorial-aspect-ratio")
    } else if (aspectRatio >= 0.45 && aspectRatio <= 3.2) {
      score += 3
      reasons.push("usable-aspect-ratio")
    } else {
      score -= 14
      reasons.push("extreme-aspect-ratio-penalty")
    }
  }

  if (candidate.alt && !DECORATIVE_IMAGE_PATTERN.test(candidate.alt)) {
    score += 5
    reasons.push("descriptive-alt")
  }
  if (/(?:hero|feature|editorial|cover|lead|main-image)/i.test(lowerTokens)) {
    score += 8
    reasons.push("editorial-image-hint")
  }
  if (candidate.position !== null && candidate.position < 3) {
    score += 2
    reasons.push("early-content-position")
  }
  if (/(?:^|[\W_])(?:thumb|thumbnail)(?:$|[\W_])/i.test(lowerTokens)) {
    score -= 6
    reasons.push("thumbnail-penalty")
  }
  if (candidate.isFeedPreferred) {
    score += 20
    reasons.push("feed-specific-primary-image")
  }

  if (aspectRatio !== null && (aspectRatio < 0.1 || aspectRatio > 10)) {
    rejectionReasons.push("unusable-aspect-ratio")
  }

  return {
    ...candidate,
    aspectRatio,
    score,
    reason: rejectionReasons.length > 0 ? rejectionReasons.join(",") : reasons.join(","),
    rejectionReasons,
  }
}

const safeSrcset = (value, context) =>
  typeof value === "string"
    ? parseSrcSetCandidates(value)
        .filter(
          ({ source, descriptor }) =>
            isSafeImageSource(source) &&
            (descriptor.type !== "w" || descriptor.value >= 64) &&
            !DECORATIVE_IMAGE_PATTERN.test(
              `${source} ${context.alt} ${context.tokens}`.toLowerCase(),
            ),
        )
        .map(({ source, descriptor }) => `${source} ${descriptor.value}${descriptor.type}`)
        .join(", ")
    : ""

const createImageCandidate = ({
  alt = "",
  decorativeContext = false,
  height = null,
  isFeedPreferred = false,
  kind,
  position = null,
  resolutionHint = null,
  src,
  tokens = "",
  width = null,
}) =>
  scoreImageCandidate({
    alt: alt.trim(),
    decorativeContext,
    height,
    isFeedPreferred,
    kind,
    position,
    resolutionHint,
    src: src.trim(),
    tokens,
    width,
  })

const isEligibleFallback = (src, context) =>
  createImageCandidate({ ...context, src }).rejectionReasons.length === 0

const extractImageCandidates = (doc, attachments, preferredImageSource = "") => {
  const scoredCandidates = []
  const rejectedReasons = {}
  const seenSources = new Map()
  const pictureGroups = new Map()
  let position = 0

  const addCandidate = (candidate) => {
    const scored = createImageCandidate(candidate)
    if (scored.rejectionReasons.length > 0) {
      for (const reason of scored.rejectionReasons) {
        rejectedReasons[reason] = (rejectedReasons[reason] ?? 0) + 1
      }
      return
    }

    const existingIndex = seenSources.get(scored.src)
    if (existingIndex !== undefined) {
      if (scored.score > scoredCandidates[existingIndex].score) {
        scoredCandidates[existingIndex] = scored
      }
      return
    }

    seenSources.set(scored.src, scoredCandidates.length)
    scoredCandidates.push(scored)
  }

  for (const image of doc.querySelectorAll("img")) {
    const figure = image.closest("figure")
    const imageContext = {
      alt: image.getAttribute("alt") ?? "",
      decorativeContext: isDecorativeContext(image),
      height: getPositiveDimension(image, "height"),
      isFeedPreferred: (image.getAttribute("src") ?? "") === preferredImageSource,
      kind: figure ? "figure-image" : "content-image",
      position,
      tokens: getElementTokens(image),
      width: getPositiveDimension(image, "width"),
    }
    const pictureSources = image.closest("picture")?.querySelectorAll("source") ?? []
    const imageSrcset = safeSrcset(image.getAttribute("srcset"), imageContext)
    const hasResponsiveSources = pictureSources.length > 0 || Boolean(imageSrcset)
    if (hasResponsiveSources) {
      pictureGroups.set(position, null)
    }
    const declaredFallback = image.getAttribute("src") ?? ""
    const fallbackSource = isEligibleFallback(declaredFallback, imageContext)
      ? declaredFallback
      : (parseSrcSetCandidates(imageSrcset).find(({ source }) => isEligibleFallback(source))
          ?.source ?? "")
    if (hasResponsiveSources) {
      const sources = [...pictureSources]
        .slice(0, MAX_PICTURE_SOURCES)
        .map((source) => ({
          srcSet: safeSrcset(source.getAttribute("srcset"), {
            ...imageContext,
            tokens: `${imageContext.tokens} ${source.getAttribute("class") ?? ""} ${source.getAttribute("id") ?? ""}`,
          }),
          media: source.getAttribute("media") || undefined,
          type: source.getAttribute("type") || undefined,
          sizes: source.getAttribute("sizes") || undefined,
        }))
        .filter(({ srcSet }) => srcSet)
      if (fallbackSource || sources.length > 0) {
        const emptyFallback = !fallbackSource
        pictureGroups.set(position, {
          sources,
          src: fallbackSource || `${EMPTY_PICTURE_SRC}#picture-${position}`,
          emptyFallback,
          srcSet: imageSrcset || undefined,
          sizes: image.getAttribute("sizes") || undefined,
        })
      }
    }
    const sourceCandidates = [...pictureSources].flatMap((source) =>
      parseSrcset(source.getAttribute("srcset")).map((candidate) => ({
        ...imageContext,
        kind: "picture-source",
        resolutionHint: candidate.resolutionHint,
        src: candidate.source,
        tokens: `${imageContext.tokens} ${source.getAttribute("class") ?? ""} ${source.getAttribute("id") ?? ""}`,
      })),
    )
    const imageCandidates = parseSrcset(image.getAttribute("srcset")).map((candidate) => ({
      ...imageContext,
      resolutionHint: candidate.resolutionHint,
      src: candidate.source,
    }))
    const sourceCandidatesOrdered = [...sourceCandidates, ...imageCandidates].toSorted(
      (left, right) => (right.resolutionHint ?? 0) - (left.resolutionHint ?? 0),
    )

    for (const candidate of sourceCandidatesOrdered) {
      addCandidate(candidate)
    }

    addCandidate({
      ...imageContext,
      resolutionHint: imageContext.width,
      src: image.getAttribute("src") ?? "",
    })
    position += 1
  }

  for (const video of doc.querySelectorAll("video[poster]")) {
    addCandidate({
      decorativeContext: isDecorativeContext(video),
      height: getPositiveDimension(video, "height"),
      kind: "video-poster",
      position,
      resolutionHint: getPositiveDimension(video, "width"),
      src: video.getAttribute("poster") ?? "",
      tokens: getElementTokens(video),
      width: getPositiveDimension(video, "width"),
    })
    position += 1
  }

  for (const enclosure of attachments.images) {
    addCandidate({
      decorativeContext: false,
      height: Number(enclosure.height) || null,
      kind: "image-enclosure",
      position,
      resolutionHint: Number(enclosure.width) || null,
      src: enclosure.url,
      tokens: `${enclosure.mime_type ?? ""} ${enclosure.title ?? ""} ${enclosure.filename ?? ""} ${enclosure.url}`,
      width: Number(enclosure.width) || null,
    })
    position += 1
  }

  const ranked = scoredCandidates.toSorted(
    (left, right) => right.score - left.score || left.position - right.position,
  )
  const candidates = ranked
    .slice(0, MAX_COVER_CANDIDATES)
    .map(({ decorativeContext, position: _position, rejectionReasons, tokens: _tokens, ...item }) =>
      // Keep only presentation metadata on each entry; large source HTML and DOM nodes stay out.
      ({ ...item, rejectionReasons }),
    )

  const seenGroups = new Set()
  const cardCandidates = []
  for (const candidate of ranked) {
    const picture = pictureGroups.get(candidate.position)
    if (pictureGroups.has(candidate.position) && !picture) {
      continue
    }
    if (picture) {
      if (seenGroups.has(candidate.position)) {
        continue
      }
      seenGroups.add(candidate.position)
    }
    const { decorativeContext, position: _position, tokens: _tokens, ...item } = candidate
    cardCandidates.push(picture ? { ...item, src: picture.src, picture } : item)
    if (cardCandidates.length === MAX_COVER_CANDIDATES) {
      break
    }
  }

  return {
    candidates,
    cardCandidates,
    candidateCount: scoredCandidates.length,
    rejectedReasons,
    reason: candidates[0]?.reason ?? "no-eligible-image-candidate",
  }
}

const normalizeText = (text) => text.replaceAll(/[\s\u00A0]+/g, " ").trim()

const normalizeBoilerplateText = (text) =>
  normalizeText(text)
    .normalize("NFD")
    .replaceAll(/\p{Diacritic}/gu, "")
    .toLocaleLowerCase()

const normalizeComparableText = (text) =>
  normalizeText(text)
    .toLocaleLowerCase()
    .replaceAll(/[\p{P}\p{S}]/gu, "")

const hasBoilerplateContext = (element) => {
  let current = element
  let depth = 0

  while (current && depth < 6) {
    const inlineStyle = current.getAttribute("style") ?? ""
    if (
      current.matches(EXCLUDED_PREVIEW_SELECTOR) ||
      current.matches("input[type='hidden']") ||
      /\b(?:display\s*:\s*none|visibility\s*:\s*hidden)\b/i.test(inlineStyle)
    ) {
      return true
    }

    const contextTokens = [current.id, current.getAttribute("class"), current.getAttribute("role")]
      .filter(Boolean)
      .join(" ")
    if (
      DECORATIVE_CONTEXT_PATTERN.test(contextTokens) ||
      PREVIEW_CONTEXT_PATTERN.test(contextTokens)
    ) {
      return true
    }

    current = current.parentElement
    depth += 1
  }

  return false
}

const getParagraphLinkDensity = (paragraph, textLength) => {
  if (textLength === 0) {
    return 1
  }

  const linkedTextLength = [...paragraph.querySelectorAll("a")].reduce(
    (length, link) => length + normalizeText(link.textContent ?? "").length,
    0,
  )
  return Math.min(1, linkedTextLength / textLength)
}

const truncateAtSentenceBoundary = (text, maxLength) => {
  if (text.length <= maxLength) {
    return text
  }

  const sentence = text
    .slice(0, maxLength)
    .match(/^.{0,320}?[.!?](?:\s|$)/u)?.[0]
    ?.trim()
  if (sentence && sentence.length >= Math.min(MIN_ELIGIBLE_PREVIEW_LENGTH, maxLength * 0.55)) {
    return sentence
  }

  const prefix = text.slice(0, maxLength)
  const lastSpace = prefix.lastIndexOf(" ")
  return `${prefix.slice(0, lastSpace > 0 ? lastSpace : maxLength).trimEnd()}…`
}

const getTextCandidateScore = ({ index, linkDensity, text }) => {
  const wordCount = text.split(/\s+/).filter(Boolean).length
  const sentenceCount = (text.match(/[.!?](?:\s|$)/g) ?? []).length
  const reasons = ["substantive-paragraph"]
  let score = 40

  if (text.length >= 180) {
    score += 20
    reasons.push("developed-length")
  } else if (text.length >= 120) {
    score += 14
    reasons.push("useful-length")
  } else if (text.length >= IDEAL_SUBSTANTIVE_PREVIEW_LENGTH) {
    score += 8
    reasons.push("minimum-substantive-length")
  } else {
    score += 4
    reasons.push("short-editorial-lead")
  }

  if (wordCount >= 18) {
    score += 8
    reasons.push("sentence-like-text")
  }
  if (sentenceCount > 0) {
    score += 4
    reasons.push("complete-sentence")
  }
  if (linkDensity <= 0.1) {
    score += 14
    reasons.push("low-link-density")
  } else if (linkDensity <= 0.3) {
    score += 6
    reasons.push("moderate-link-density")
  } else {
    score -= Math.round(linkDensity * 24)
    reasons.push("link-density-penalty")
  }
  if (index < 4) {
    score += 4 - index
    reasons.push("early-article-position")
  }

  return { score, reasons }
}

const getNodeText = (node) => {
  if (!node.querySelector("br")) {
    return normalizeText(node.textContent ?? "")
  }

  let text = ""
  const walk = (current) => {
    for (let child = current.firstChild; child; child = child.nextSibling) {
      if (child.nodeType === Node.TEXT_NODE) {
        text += child.nodeValue ?? ""
      } else if (child.nodeType === Node.ELEMENT_NODE) {
        if (child.tagName.toLowerCase() === "br") {
          text += " "
        } else {
          walk(child)
        }
      }
    }
  }
  walk(node)
  return normalizeText(text)
}

const getOwnBlockTextAndLinkDensity = (block) => {
  let text = ""
  let linkedTextLength = 0

  const walk = (node, linkBuffer) => {
    for (let child = node.firstChild; child; child = child.nextSibling) {
      if (child.nodeType === Node.TEXT_NODE) {
        const value = child.nodeValue ?? ""
        text += value
        if (linkBuffer !== null) {
          linkBuffer.value += value
        }
        continue
      }
      if (child.nodeType !== Node.ELEMENT_NODE) {
        continue
      }
      if (child.matches(SEMANTIC_TEXT_BLOCK_SELECTOR)) {
        continue
      }
      const tagName = child.tagName.toLowerCase()
      if (tagName === "br") {
        text += " "
        continue
      }
      if (tagName === "a" && linkBuffer === null) {
        const nextLinkBuffer = { value: "" }
        walk(child, nextLinkBuffer)
        linkedTextLength += normalizeText(nextLinkBuffer.value).length
        continue
      }
      walk(child, linkBuffer)
    }
  }

  walk(block, null)
  const normalizedText = normalizeText(text)
  const linkDensity =
    normalizedText.length === 0 ? 1 : Math.min(1, linkedTextLength / normalizedText.length)
  return { linkDensity, text: normalizedText }
}

const isSentenceLikeLead = (text) =>
  text.split(/\s+/).filter(Boolean).length >= 6 && /[.!?][”’"')\]]?$/u.test(text)

const isEligiblePreviewText = (text) =>
  text.length >= MIN_ELIGIBLE_PREVIEW_LENGTH &&
  (text.length >= IDEAL_SUBSTANTIVE_PREVIEW_LENGTH || isSentenceLikeLead(text))

const isBoilerplateText = (text) =>
  PREVIEW_BOILERPLATE_PATTERN.test(normalizeBoilerplateText(text)) ||
  /^(?:by|written by|author|por|escrito por)\s+/i.test(text)

/**
 * @param {{ author?: string | null, element?: Object | null, index: number, linkDensity?: number,
 *   linkElement?: Object | null, text: string, title?: string | null }} options
 */
const createPreviewCandidate = ({
  author,
  element,
  index,
  linkDensity: providedLinkDensity,
  linkElement = element,
  text,
  title,
}) => {
  const normalizedText = normalizeText(text)
  const comparableText = normalizeComparableText(normalizedText)
  if (
    !isEligiblePreviewText(normalizedText) ||
    isBoilerplateText(normalizedText) ||
    (title && comparableText === title) ||
    (author && comparableText === author) ||
    (element && hasBoilerplateContext(element))
  ) {
    return null
  }

  const linkDensity =
    typeof providedLinkDensity === "number"
      ? providedLinkDensity
      : linkElement
        ? getParagraphLinkDensity(linkElement, normalizedText.length)
        : 0
  if (linkDensity > 0.55) {
    return null
  }

  const score = getTextCandidateScore({ index, linkDensity, text: normalizedText })
  return { ...score, index, linkDensity, text: normalizedText }
}

const selectBestPreviewCandidate = (candidates) =>
  candidates.toSorted((left, right) => right.score - left.score || left.index - right.index)[0] ??
  null

const splitIntoSentences = (text, locale) => {
  const normalizedText = normalizeText(text)
  if (!normalizedText) {
    return []
  }

  const segmenter = getSentenceSegmenter(locale)
  if (segmenter) {
    return [...segmenter.segment(normalizedText)]
      .map(({ segment }) => normalizeText(segment))
      .filter(Boolean)
  }

  return (normalizedText.match(/[^.!?]+[.!?]+[”’"')\]]*|[^.!?]+$/gu) ?? [])
    .map((sentence) => normalizeText(sentence))
    .filter(Boolean)
}

const isEligibleCardDeckSentence = (sentence) =>
  sentence.split(/\s+/).filter(Boolean).length >= 6 &&
  /[.!?][”’"')\]]?$/u.test(sentence) &&
  !isBoilerplateText(sentence)

const isCardDeckTitleRepeat = (sentence, title) => {
  const comparableSentence = normalizeComparableText(sentence)
  const comparableTitle = normalizeComparableText(title)
  if (!comparableSentence || !comparableTitle) {
    return false
  }
  if (comparableSentence === comparableTitle) {
    return true
  }

  const titleWords = [...new Set(comparableTitle.split(/\s+/).filter((word) => word.length >= 3))]
  const sentenceWords = new Set(comparableSentence.split(/\s+/).filter(Boolean))
  const overlap = titleWords.filter((word) => sentenceWords.has(word)).length

  return (
    titleWords.length > 0 &&
    overlap / titleWords.length >= 0.85 &&
    sentence.length <= title.length * 1.5
  )
}

const normalizeCardDeckTerm = (term) => {
  const normalizedTerm = term
    .normalize("NFD")
    .replaceAll(/\p{Diacritic}/gu, "")
    .toLocaleLowerCase()
  if (normalizedTerm.length < 6) {
    return normalizedTerm
  }

  if (normalizedTerm.endsWith("oes") || normalizedTerm.endsWith("aes")) {
    return `${normalizedTerm.slice(0, -3)}ao`
  }
  if (normalizedTerm.endsWith("ais")) {
    return `${normalizedTerm.slice(0, -3)}al`
  }
  if (normalizedTerm.endsWith("eis")) {
    return `${normalizedTerm.slice(0, -3)}el`
  }
  if (normalizedTerm.endsWith("ois")) {
    return `${normalizedTerm.slice(0, -3)}ol`
  }

  return normalizedTerm.endsWith("s") ? normalizedTerm.slice(0, -1) : normalizedTerm
}

const getCardDeckTerms = (text) => {
  const rawTerms = text.match(/[\p{L}\p{N}]+/gu) ?? []
  const terms = new Set()

  for (const rawTerm of rawTerms) {
    const term = normalizeCardDeckTerm(rawTerm)
    const isAcronym = rawTerm.length <= 3 && rawTerm === rawTerm.toLocaleUpperCase()
    if (CARD_DECK_TITLE_STOP_WORDS.has(term) || (term.length < 3 && !isAcronym)) {
      continue
    }

    terms.add(term)
    for (const alias of CARD_DECK_TERM_ALIASES[term] ?? []) {
      terms.add(alias)
    }
  }

  return terms
}

const areCardDeckTermsRelated = (left, right) => {
  if (left === right) {
    return true
  }

  const shorter = left.length <= right.length ? left : right
  const longer = left.length <= right.length ? right : left
  return shorter.length >= 5 && longer.startsWith(shorter)
}

const scoreCardDeckCandidate = ({ linkDensity, sentence, sentenceIndex, titleTerms, title }) => {
  if (
    !isEligibleCardDeckSentence(sentence) ||
    isCardDeckTitleRepeat(sentence, title) ||
    linkDensity > 0.55
  ) {
    return null
  }

  const sentenceTerms = getCardDeckTerms(sentence)
  const matchedTitleTerms = []
  for (const titleTerm of titleTerms) {
    let hasRelatedSentenceTerm = false
    for (const sentenceTerm of sentenceTerms) {
      if (areCardDeckTermsRelated(titleTerm, sentenceTerm)) {
        hasRelatedSentenceTerm = true
        break
      }
    }

    if (hasRelatedSentenceTerm) {
      matchedTitleTerms.push(titleTerm)
    }
  }
  const relevance = titleTerms.size > 0 ? matchedTitleTerms.length / titleTerms.size : 0
  const words = sentence.split(/\s+/).filter(Boolean)
  const wordCount = words.length
  const properTerms = words
    .slice(1)
    .filter((word) => /^[\p{Lu}][\p{Ll}\p{M}]{2,}$/u.test(word)).length
  const numericTerms = sentence.match(/\d+(?:[.,]\d+)?%?/gu)?.length ?? 0
  const reasons = []
  let score = Math.round(relevance * 60)

  if (matchedTitleTerms.length > 0) {
    reasons.push(`title-term-overlap:${matchedTitleTerms.join(",")}`)
  }

  const positionScore = Math.max(0, 8 - (sentenceIndex - 1) * 2)
  score += positionScore
  reasons.push(`article-position:${sentenceIndex}`)

  score += 8
  reasons.push("complete-sentence")

  const usefulTermScore = Math.min(6, properTerms * 2) + Math.min(4, numericTerms * 2)
  score += usefulTermScore
  if (usefulTermScore > 0) {
    reasons.push("useful-proper-or-numeric-terms")
  }

  if (wordCount >= 10 && wordCount <= 32) {
    score += 6
    reasons.push("concise-editorial-sentence")
  } else if (wordCount < 10) {
    score += 3
    reasons.push("short-complete-sentence")
  } else if (wordCount > 40) {
    score -= 4
    reasons.push("length-soft-penalty")
  }

  if (linkDensity > 0) {
    score -= Math.round(linkDensity * 20)
    reasons.push("link-density-soft-penalty")
  }

  return { linkDensity, reasons, score, sentenceIndex, source: "sentence", text: sentence }
}

const isEligibleCardDeckFallback = (text, title, author) =>
  text.split(/\s+/).filter(Boolean).length >= 6 &&
  /[.!?][”’"')\]]?$/u.test(text) &&
  !isBoilerplateText(text) &&
  !isCardDeckTitleRepeat(text, title) &&
  (!author || normalizeComparableText(text) !== normalizeComparableText(author))

const prepareDocumentFallback = (doc) => {
  const root = doc.body ?? doc.documentElement
  if (!root) {
    return []
  }

  const segments = []
  let text = ""
  let linkedTextLength = 0
  const flush = () => {
    const normalizedText = normalizeText(text)
    if (normalizedText) {
      segments.push({ linkedTextLength, text: normalizedText })
    }
    text = ""
    linkedTextLength = 0
  }

  const walk = (node, insideLink) => {
    for (let child = node.firstChild; child; child = child.nextSibling) {
      if (child.nodeType === Node.TEXT_NODE) {
        const nodeText = child.nodeValue ?? ""
        text += nodeText
        if (insideLink) {
          linkedTextLength += nodeText.length
        }
        continue
      }
      if (child.nodeType !== Node.ELEMENT_NODE) {
        continue
      }
      const tagName = child.tagName.toLowerCase()
      if (FALLBACK_MEDIA_TAGS.has(tagName) || hasBoilerplateContext(child)) {
        continue
      }
      if (tagName === "br") {
        flush()
        continue
      }
      if (child.matches(DOCUMENT_BLOCK_SELECTOR) && (text.trim() || linkedTextLength)) {
        flush()
      }
      walk(child, insideLink || tagName === "a")
    }
  }

  walk(root, false)
  flush()
  return segments
}

const collectParagraphCandidates = (doc, { author, limit = Number.POSITIVE_INFINITY, title }) => {
  const candidates = []
  for (const [index, paragraph] of [...doc.querySelectorAll("p")].entries()) {
    const candidate = createPreviewCandidate({
      author,
      element: paragraph,
      index,
      text: getNodeText(paragraph),
      title,
    })
    if (candidate) {
      candidates.push(candidate)
      if (candidates.length >= limit) {
        break
      }
    }
  }
  return candidates
}

const collectSemanticBlockCandidates = (
  doc,
  { author, limit = Number.POSITIVE_INFINITY, title },
) => {
  const candidates = []
  for (const [index, block] of [
    ...doc.querySelectorAll("article, main, section, div, li, blockquote"),
  ].entries()) {
    const { linkDensity, text } = getOwnBlockTextAndLinkDensity(block)
    const candidate = createPreviewCandidate({
      author,
      element: block,
      index,
      linkDensity,
      text,
      title,
    })
    if (candidate) {
      candidates.push(candidate)
      if (candidates.length >= limit) {
        break
      }
    }
  }
  return candidates
}

const collectFallbackCandidates = (doc, { author, limit = Number.POSITIVE_INFINITY, title }) => {
  const candidates = []
  for (const [index, { linkedTextLength, text }] of prepareDocumentFallback(doc).entries()) {
    const candidate = createPreviewCandidate({
      author,
      index,
      linkDensity: Math.min(1, linkedTextLength / text.length),
      text,
      title,
    })
    if (candidate) {
      candidates.push(candidate)
      if (candidates.length >= limit) {
        break
      }
    }
  }
  return candidates
}

const resolvePreviewCandidates = (doc, entry) => {
  const title = normalizeComparableText(entry.title ?? "")
  const author = normalizeComparableText(entry.author ?? "")
  const paragraphCandidates = collectParagraphCandidates(doc, { author, title })
  if (paragraphCandidates.length > 0) {
    return { candidates: paragraphCandidates, previewSource: "paragraph" }
  }

  const blockCandidates = collectSemanticBlockCandidates(doc, { author, title })
  if (blockCandidates.length > 0) {
    return { candidates: blockCandidates, previewSource: "block" }
  }

  const fallbackCandidates = collectFallbackCandidates(doc, { author, title })
  return { candidates: fallbackCandidates, previewSource: "document-fallback" }
}

const formatSemanticPreview = (selected, previewSource) => {
  if (!selected) {
    return {
      previewConfidence: 0,
      previewReason: "no-substantive-paragraph",
      previewSource: "none",
      previewText: "",
    }
  }

  return {
    previewConfidence: Number(Math.min(0.95, selected.score / 100).toFixed(2)),
    previewLongText: keepWholeSentences(selected.text, MAX_PREVIEW_LENGTH),
    previewParagraphIndex: previewSource === "paragraph" ? selected.index : undefined,
    previewReason: selected.reasons.join("; "),
    previewSource,
    previewText: truncateAtSentenceBoundary(selected.text, MAX_PREVIEW_LENGTH),
  }
}

const collectCardDeckBlocks = (doc, entry) => {
  const title = normalizeComparableText(entry.title ?? "")
  const author = normalizeComparableText(entry.author ?? "")
  const paragraphs = collectParagraphCandidates(doc, {
    author,
    limit: MAX_CARD_DECK_BLOCKS,
    title,
  })
  if (paragraphs.length > 0) {
    return paragraphs
  }

  const semanticBlocks = collectSemanticBlockCandidates(doc, {
    author,
    limit: MAX_CARD_DECK_BLOCKS,
    title,
  })
  if (semanticBlocks.length > 0) {
    return semanticBlocks
  }

  return collectFallbackCandidates(doc, {
    author,
    limit: MAX_CARD_DECK_BLOCKS,
    title,
  })
}

/**
 * @param {Object} doc
 * @param {Object} entry
 * @param {Object} preview
 * @param {{ blocks?: Array<Object>, locale?: string }} [options]
 */
const extractCardDeck = (doc, entry, preview, { blocks: providedBlocks, locale } = {}) => {
  const blocks = providedBlocks ?? collectCardDeckBlocks(doc, entry)
  const title = normalizeText(entry.title ?? "")
  const titleTerms = getCardDeckTerms(title)
  const author = normalizeText(entry.author ?? "")
  const resolvedLocale = locale ?? entry?.locale ?? undefined
  const candidates = []
  let sentenceIndex = 0

  for (const block of blocks) {
    for (const sentence of splitIntoSentences(block.text, resolvedLocale)) {
      sentenceIndex += 1
      const candidate = scoreCardDeckCandidate({
        linkDensity: block.linkDensity ?? 0,
        sentence,
        sentenceIndex,
        titleTerms,
        title,
      })
      if (candidate) {
        candidates.push(candidate)
      }

      if (candidates.length >= MAX_CARD_DECK_CANDIDATES) {
        break
      }
    }

    if (candidates.length >= MAX_CARD_DECK_CANDIDATES) {
      break
    }
  }

  const excerpt = normalizeText(preview.previewText ?? "")
  const cardDeckFallback = isEligibleCardDeckFallback(excerpt, title, author)
    ? {
        linkDensity: 0,
        reasons: ["cleaned-r2-excerpt-fallback"],
        score: null,
        sentenceIndex: null,
        source: "excerpt",
        text: excerpt,
      }
    : null
  const rankedCandidates = candidates
    .toSorted((left, right) => right.score - left.score || left.sentenceIndex - right.sentenceIndex)
    .slice(0, MAX_CARD_DECK_CANDIDATES)
  const bestCandidate = rankedCandidates[0] ?? null

  return {
    cardDeck: bestCandidate?.text ?? "",
    cardDeckCandidates: rankedCandidates,
    cardDeckFallback,
    cardDeckSource: bestCandidate?.source ?? (cardDeckFallback ? "excerpt" : "none"),
    cardDeckSentenceIndex: bestCandidate?.sentenceIndex ?? null,
  }
}

/**
 * @param {Object} entry
 * @param {{ includeHeadings?: boolean, locale?: string }} [options]
 */
const prepareEntry = (entry, { includeHeadings = false, locale } = {}) => {
  const content = typeof entry.content === "string" ? entry.content : ""
  const doc = new DOMParser().parseFromString(content, "text/html")
  const isWeiboFeed =
    entry.feed?.site_url && /https:\/\/weibo\.com\/\d+\//.test(entry.feed.site_url)
  const weiboImage = isWeiboFeed ? getWeiboFirstImage(doc) : null
  const embeddedMedia = doc.querySelector("video, audio, iframe")
  const enclosures = Array.isArray(entry.enclosures) ? entry.enclosures : []
  const attachments = buildAttachmentModel(enclosures)
  const imageSelection = extractImageCandidates(
    doc,
    attachments,
    weiboImage?.getAttribute("src") ?? "",
  )
  const cover = imageSelection.candidates[0] ?? null
  const { candidates: previewCandidates, previewSource } = resolvePreviewCandidates(doc, entry)
  const preview = formatSemanticPreview(
    selectBestPreviewCandidate(previewCandidates),
    previewSource,
  )
  const cardDeck = extractCardDeck(doc, entry, preview, {
    blocks: previewCandidates.slice(0, MAX_CARD_DECK_BLOCKS),
    locale,
  })
  // Headings are only needed in the reader (articleHeadingsState extracts on demand when omitted);
  // skipping eager heading extraction in batch list preparation avoids unnecessary DOM queries.
  const prepared = {
    ...entry,
    content,
    enclosures,
    attachments,
    coverCandidates: imageSelection.candidates,
    coverCardCandidates: imageSelection.cardCandidates,
    coverSource: cover?.src ?? null,
    coverWidth: cover?.width ?? null,
    coverHeight: cover?.height ?? null,
    coverReason: imageSelection.reason,
    coverCandidateCount: imageSelection.candidateCount,
    coverRejectedReasons: imageSelection.rejectedReasons,
    ...preview,
    ...cardDeck,
    isMedia: Boolean(attachments.primaryMedia || embeddedMedia),
  }

  if (includeHeadings) {
    prepared.headings = extractHeadingsFromDocument(doc)
  }

  return prepared
}

export default prepareEntry
