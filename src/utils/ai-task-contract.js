// Summary API contract v4: on-tap AI tasks (Essentials briefing and article translation) on the
// existing summary route. Pure and node-testable. The Reader sends closed identifiers only (entry
// IDs, a catalog model, a language, a chunk number); the server reads the article text itself from
// the authorized Miniflux snapshot, so no article text, prompt or URL ever leaves the browser.
import {
  accountFailureCode,
  accountFailureError,
  validateArticleSummaryError,
} from "./article-intelligence-summary.js" // eslint-disable-line import/extensions -- Node ESM tests require the explicit extension.

export const MIN_BRIEFING_ENTRIES = 2
export const MAX_BRIEFING_ENTRIES = 8
export const TRANSLATION_LANGUAGES = ["en", "pt-BR", "es", "fr", "de", "it"]
export const DEFAULT_TRANSLATION_LANGUAGE = "en"

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu
const FINGERPRINT_PATTERN = /^[a-f0-9]{64}$/u
const BLOCK_ID_PATTERN = /^b[1-9][0-9]{0,3}$/u
const BRIEFING_LANGUAGES = new Set(["pt-BR", "original"])
const TASK_STATUSES = new Set(["partial", "insufficient", "unavailable"])
const BLOCK_KINDS = new Set(["heading", "paragraph", "list_item", "quote", "code"])
const PROVENANCE_KEYS = [
  "content_origin",
  "content_fingerprint",
  "provider_id",
  "model_id",
  "effective_model_id",
  "prompt_version",
  "task_version",
  "fallback_used",
]
// A translated chunk is bounded by the model's output limit; keep a generous ceiling.
const MAX_RESPONSE_BYTES = 96 * 1024

const isEntryId = (value) => Number.isSafeInteger(value) && value > 0
const isText = (value, maxLength) =>
  typeof value === "string" && value.trim().length > 0 && value.length <= maxLength
const hasExactKeys = (value, keys) =>
  Boolean(value) &&
  typeof value === "object" &&
  !Array.isArray(value) &&
  Object.keys(value).length === keys.length &&
  keys.every((key) => key in value)

// The model asked, and the one other model that may answer in its place (named with its consent).
const modelFields = ({ modelId, fallbackModelId, consent }) => ({
  model_id: modelId,
  ...(fallbackModelId && {
    fallback_model_id: fallbackModelId,
    fallback_consent: { paid: consent.paid, cross_provider: consent.cross_provider },
  }),
})

export const buildBriefingBody = ({ requestId, routing, entryIds, language }) => ({
  schema_version: "4",
  request_id: requestId,
  task: "briefing",
  ...modelFields(routing),
  entry_ids: entryIds,
  language,
})

export const buildTranslationBody = ({ requestId, routing, targetLanguage, chunkIndex }) => ({
  schema_version: "4",
  request_id: requestId,
  task: "translate",
  ...modelFields(routing),
  target_language: targetLanguage,
  chunk_index: chunkIndex,
})

const validProvenance = (provenance, { modelId, fallbackModelId }) =>
  hasExactKeys(provenance, PROVENANCE_KEYS) &&
  // The backend reads only its own authorized Miniflux snapshot.
  provenance.content_origin === "ORIGINAL_MINIFLUX" &&
  FINGERPRINT_PATTERN.test(provenance.content_fingerprint ?? "") &&
  provenance.model_id === modelId &&
  provenance.task_version === "ai-task-v1" &&
  // Another model answers only where the request named it.
  (provenance.fallback_used === false ||
    (provenance.fallback_used === true && Boolean(fallbackModelId))) &&
  ["provider_id", "effective_model_id", "prompt_version"].every(
    (key) => provenance[key] === null || isText(provenance[key], 128),
  )

const validLimitations = (value) =>
  Array.isArray(value) && value.length <= 8 && value.every((item) => isText(item, 500))

export const validateBriefingResponse = (payload, { requestId, entryIds, routing, language }) => {
  if (
    !hasExactKeys(payload, [
      "schema_version",
      "task",
      "request_id",
      "entry_id",
      "entry_ids",
      "status",
      "language",
      "bullets",
      "limitations",
      "provenance",
    ]) ||
    payload.schema_version !== "4" ||
    payload.task !== "briefing" ||
    !UUID_PATTERN.test(payload.request_id ?? "") ||
    payload.request_id !== requestId ||
    !Array.isArray(payload.entry_ids) ||
    payload.entry_ids.length !== entryIds.length ||
    !payload.entry_ids.every((id, index) => isEntryId(id) && id === entryIds[index]) ||
    payload.entry_id !== entryIds[0] ||
    !TASK_STATUSES.has(payload.status) ||
    !BRIEFING_LANGUAGES.has(payload.language) ||
    payload.language !== language ||
    !Array.isArray(payload.bullets) ||
    payload.bullets.length > 5 ||
    !validLimitations(payload.limitations) ||
    !validProvenance(payload.provenance, routing)
  ) {
    return null
  }
  const allowed = new Set(entryIds)
  const bulletsValid = payload.bullets.every(
    (bullet) =>
      hasExactKeys(bullet, ["text", "entry_ids"]) &&
      isText(bullet.text, 300) &&
      Array.isArray(bullet.entry_ids) &&
      bullet.entry_ids.length > 0 &&
      bullet.entry_ids.length <= 4 &&
      new Set(bullet.entry_ids).size === bullet.entry_ids.length &&
      bullet.entry_ids.every((id) => allowed.has(id)),
  )
  // Generated text only with a generated status, and a generated status never without text.
  if (!bulletsValid || (payload.status === "partial") !== payload.bullets.length > 0) {
    return null
  }
  return payload
}

const validBlock = (block) =>
  hasExactKeys(block, ["id", "kind", "level", "list", "continues", "text"]) &&
  BLOCK_ID_PATTERN.test(block.id ?? "") &&
  BLOCK_KINDS.has(block.kind) &&
  (block.level === null ||
    (block.kind === "heading" &&
      Number.isInteger(block.level) &&
      block.level >= 1 &&
      block.level <= 6)) &&
  (block.list === null ||
    (block.kind === "list_item" && (block.list === "ordered" || block.list === "unordered"))) &&
  typeof block.continues === "boolean" &&
  typeof block.text === "string" &&
  block.text.length > 0 &&
  block.text.length <= 12_000

export const validateTranslationResponse = (
  payload,
  { requestId, entryId, routing, targetLanguage, chunkIndex },
) => {
  if (
    !hasExactKeys(payload, [
      "schema_version",
      "task",
      "request_id",
      "entry_id",
      "status",
      "target_language",
      "chunk_index",
      "chunk_count",
      "blocks",
      "limitations",
      "provenance",
    ]) ||
    payload.schema_version !== "4" ||
    payload.task !== "translate" ||
    !UUID_PATTERN.test(payload.request_id ?? "") ||
    payload.request_id !== requestId ||
    payload.entry_id !== entryId ||
    !TASK_STATUSES.has(payload.status) ||
    payload.target_language !== targetLanguage ||
    payload.chunk_index !== chunkIndex ||
    !Number.isInteger(payload.chunk_count) ||
    payload.chunk_count < 0 ||
    payload.chunk_count > 64 ||
    !Array.isArray(payload.blocks) ||
    payload.blocks.length > 600 ||
    !payload.blocks.every((block) => validBlock(block)) ||
    new Set(payload.blocks.map((block) => block.id)).size !== payload.blocks.length ||
    !validLimitations(payload.limitations) ||
    !validProvenance(payload.provenance, routing)
  ) {
    return null
  }
  const generated = payload.status === "partial"
  if (
    generated !== payload.blocks.length > 0 ||
    (generated && chunkIndex >= payload.chunk_count) ||
    (payload.status === "insufficient" && payload.chunk_count !== 0)
  ) {
    return null
  }
  return payload
}

// Same envelope rules as the summary: a JSON body within a size limit; 422 insufficient and 503
// unavailable carry a task document, every other failure the shared error document.
export const parseTaskResponse = async (response, validate, options) => {
  if (
    !response ||
    !response.headers?.get("content-type")?.toLowerCase().includes("application/json")
  ) {
    return { kind: "invalid" }
  }
  const declaredLength = Number(response.headers.get("content-length"))
  if (Number.isFinite(declaredLength) && declaredLength > MAX_RESPONSE_BYTES) {
    return { kind: "invalid" }
  }
  let payload
  try {
    const text = await response.text()
    if (new TextEncoder().encode(text).byteLength > MAX_RESPONSE_BYTES) {
      return { kind: "invalid" }
    }
    payload = JSON.parse(text)
  } catch {
    return { kind: "invalid" }
  }
  if (
    response.ok ||
    (response.status === 422 && payload?.status === "insufficient") ||
    (response.status === 503 && payload?.status === "unavailable")
  ) {
    const result = validate(payload, options)
    const accountFailure = result && !response.ok && accountFailureCode(response)
    if (accountFailure) {
      return accountFailureError(accountFailure)
    }
    return result ? { kind: "result", result } : { kind: "invalid" }
  }
  const error = validateArticleSummaryError(payload, options)
  return error ? { kind: "error", error } : { kind: "invalid" }
}
