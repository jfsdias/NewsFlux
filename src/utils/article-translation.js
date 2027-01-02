// On-tap AI translation of the article in the Reader. Pure and node-testable.
// The server translates the authorized Miniflux text chunk by chunk; this file turns translated
// chunks back into readable structure and caches them in memory only (a reload, sign-out or a
// changed article starts empty). Nothing is written to storage.

const MAX_CACHED = 20
const cache = new Map()

// One tap translates at most this many chunks (one budgeted model request each); a longer article
// stops after them with "Continue", so a single tap cannot drain the shared rate and token limits.
export const TRANSLATION_CHUNKS_PER_TAP = 24

export const translationCacheKey = ({
  authSessionKey,
  sessionRevision,
  entryId,
  entryVersion,
  targetLanguage,
  modelPreference,
}) => {
  if (
    !authSessionKey ||
    !Number.isSafeInteger(sessionRevision) ||
    !Number.isSafeInteger(entryId) ||
    entryId <= 0
  ) {
    return null
  }
  return JSON.stringify([
    authSessionKey,
    sessionRevision,
    entryId,
    entryVersion ?? "",
    targetLanguage,
    modelPreference ?? null,
  ])
}

export const peekCachedTranslation = (key) => (key ? (cache.get(key) ?? null) : null)

export const storeCachedTranslation = (key, value) => {
  if (!key || !Array.isArray(value?.chunks) || value.chunks.length === 0) {
    return
  }
  cache.delete(key)
  cache.set(key, value)
  while (cache.size > MAX_CACHED) {
    cache.delete(cache.keys().next().value)
  }
}

// The article changed under a translation (STALE_SNAPSHOT or a new server fingerprint): its cached
// chunks describe another version and must never be reused or merged with new ones. The key uses
// the Miniflux entry hash because the server fingerprint is only known after the first reply.
export const dropCachedTranslation = (key) => {
  if (key) {
    cache.delete(key)
  }
}

export const clearTranslationCache = () => cache.clear()

// The first chunk not translated yet, or null when every chunk is done. Chunk 0 is always first:
// its reply tells how many chunks the article has.
export const nextMissingChunk = (progress) => {
  if (!progress || !Array.isArray(progress.chunks)) {
    return 0
  }
  for (let index = 0; index < progress.chunkCount; index += 1) {
    if (!progress.chunks[index]) {
      return index
    }
  }
  return null
}

// The chunks are only joined while every reply describes the same snapshot of the same article.
export const mergeTranslatedChunk = (progress, result) => {
  const fingerprint = result.provenance.content_fingerprint
  if (
    progress &&
    (progress.chunkCount !== result.chunk_count || progress.fingerprint !== fingerprint)
  ) {
    return null
  }
  const chunks = progress ? [...progress.chunks] : Array.from({ length: result.chunk_count })
  chunks[result.chunk_index] = result.blocks
  return { chunkCount: result.chunk_count, fingerprint, chunks }
}

const joinPieces = (left, right, kind) =>
  kind === "code" ? `${left}\n${right}` : `${left} ${right}`

// Translated blocks as render-ready nodes: pieces of one source block are joined again,
// consecutive list items form one list, and headings stay below the article title (h1).
export const buildTranslationView = (progress) => {
  const nodes = []
  let pending = /** @type {Object | null} */ (null)
  let missing = false
  const push = (block) => {
    if (block.kind === "list_item") {
      const last = nodes.at(-1)
      const ordered = block.list === "ordered"
      if (last?.type === "list" && last.ordered === ordered) {
        last.items.push({ key: block.id, text: block.text })
      } else {
        nodes.push({
          type: "list",
          key: `list-${block.id}`,
          ordered,
          items: [{ key: block.id, text: block.text }],
        })
      }
      return
    }
    nodes.push({
      type: block.kind,
      key: block.id,
      level: block.kind === "heading" ? Math.min(6, Math.max(2, block.level ?? 2)) : null,
      text: block.text,
    })
  }
  for (const chunk of progress?.chunks ?? []) {
    if (!chunk) {
      missing = true
      break
    }
    for (const block of chunk) {
      pending = pending
        ? { ...pending, text: joinPieces(pending.text, block.text, block.kind) }
        : { ...block }
      if (!block.continues) {
        push(pending)
        pending = null
      }
    }
  }
  if (pending) {
    push(pending)
  }
  return { nodes, complete: !missing && nodes.length > 0 }
}
