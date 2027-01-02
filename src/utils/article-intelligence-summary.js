const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu
const PARAGRAPH_ID_PATTERN = /^p[1-9][0-9]{0,2}$/u
const FINGERPRINT_PATTERN = /^[a-f0-9]{64}$/u
const SUMMARY_ERROR_CODES = new Set([
  "UNAUTHENTICATED",
  "NOT_AUTHORIZED",
  "ENTRY_NOT_ACCESSIBLE",
  "STALE_SNAPSHOT",
  "INVALID_REQUEST",
  "INVALID_JSON",
  "HTTPS_REQUIRED",
  "HOST_NOT_AUTHORIZED",
  "REQUEST_TOO_LARGE",
  "SUMMARY_BUSY",
  "MINIFLUX_UNAVAILABLE",
  "MODEL_OUTPUT_INVALID",
  "MODEL_NOT_AVAILABLE",
  "MODEL_NOT_AUTHORIZED",
])
const SUMMARY_STATUSES = new Set(["complete", "partial", "insufficient", "unavailable"])
const CONTENT_SCOPES = new Set(["full", "partial", "unknown"])
const MAX_RESPONSE_BYTES = 32 * 1024

// Why the selected model could not answer when its provider's account is the reason. The server says
// it in a header, beside the closed documents; an unknown or missing value changes nothing.
const ACCOUNT_FAILURE_HEADER = "X-NewsFlux-Account-Failure"
const ACCOUNT_FAILURE_CODES = {
  NO_CREDIT: "MODEL_NO_CREDIT",
  KEY_REFUSED: "MODEL_KEY_REFUSED",
}

export const accountFailureCode = (response) => {
  const reason = response.headers.get(ACCOUNT_FAILURE_HEADER)
  return reason && Object.hasOwn(ACCOUNT_FAILURE_CODES, reason)
    ? ACCOUNT_FAILURE_CODES[reason]
    : null
}

// No model answered and the account is why: an error with its own name. Asking again cannot help.
export const accountFailureError = (code) => ({ kind: "error", error: { code, retryable: false } })

export const buildArticleSummaryPath = (entryId) => {
  const numericId = Number(entryId)
  if (!Number.isSafeInteger(numericId) || numericId <= 0) {
    return null
  }
  return `/api/ai/v1/entries/${numericId}/summary`
}

const isShortText = (value, maxLength, allowEmpty = false) =>
  typeof value === "string" && (allowEmpty || value.trim().length > 0) && value.length <= maxLength

const isStringArray = (value, { maxItems, maxLength, allowEmptyItems = false }) =>
  Array.isArray(value) &&
  value.length <= maxItems &&
  value.every((item) => isShortText(item, maxLength, allowEmptyItems))

const isUniqueParagraphIdArray = (value, maxItems) =>
  Array.isArray(value) &&
  value.length <= maxItems &&
  value.every((item) => typeof item === "string" && PARAGRAPH_ID_PATTERN.test(item)) &&
  new Set(value).size === value.length

const isGroundedPointArray = (value, maxItems = 3) =>
  Array.isArray(value) &&
  value.length <= maxItems &&
  value.every(
    (point) =>
      point &&
      typeof point === "object" &&
      !Array.isArray(point) &&
      Object.keys(point).length === 2 &&
      isShortText(point.text, 1000) &&
      isUniqueParagraphIdArray(point.paragraph_ids, 8) &&
      point.paragraph_ids.length > 0,
  )

const V2_POINT_FIELDS = ["key_points", "facts", "implications", "action_points", "open_questions"]
const V2_PROVENANCE_KEYS = [
  "content_origin",
  "content_fingerprint",
  "provider_id",
  "model_id",
  "effective_model_id",
  "prompt_version",
  "profile_version",
  "fallback_used",
]

const validateArticleSummaryResponseV2 = (payload, { entryId, requestId, modelId }) => {
  const numericEntryId = Number(entryId)
  if (
    Object.keys(payload).length !== 15 ||
    !UUID_PATTERN.test(payload.request_id ?? "") ||
    payload.request_id !== requestId ||
    !Number.isSafeInteger(numericEntryId) ||
    payload.entry_id !== numericEntryId ||
    !SUMMARY_STATUSES.has(payload.status) ||
    !CONTENT_SCOPES.has(payload.content_scope) ||
    !isShortText(payload.summary, 3000, true) ||
    !isUniqueParagraphIdArray(payload.summary_paragraph_ids, 32) ||
    !V2_POINT_FIELDS.every((field) => isGroundedPointArray(payload[field], 6)) ||
    !isStringArray(payload.limitations, { maxItems: 8, maxLength: 500 }) ||
    !payload.profile ||
    typeof payload.profile !== "object" ||
    !Array.isArray(payload.profile.sections)
  ) {
    return null
  }
  const { provenance } = payload
  if (
    !provenance ||
    typeof provenance !== "object" ||
    Array.isArray(provenance) ||
    Object.keys(provenance).length !== V2_PROVENANCE_KEYS.length ||
    !V2_PROVENANCE_KEYS.every((key) => key in provenance) ||
    // The backend summarizes only its own Miniflux snapshot; any other origin is rejected.
    provenance.content_origin !== "ORIGINAL_MINIFLUX" ||
    provenance.fallback_used !== false ||
    provenance.model_id !== modelId ||
    !FINGERPRINT_PATTERN.test(provenance.content_fingerprint ?? "") ||
    !["provider_id", "effective_model_id", "prompt_version"].every(
      (key) => provenance[key] === null || isShortText(provenance[key], 128),
    )
  ) {
    return null
  }
  if (payload.status === "complete" && payload.content_scope !== "full") {
    return null
  }
  const generated = payload.status === "complete" || payload.status === "partial"
  if (generated && (!payload.summary.trim() || payload.summary_paragraph_ids.length === 0)) {
    return null
  }
  if (
    !generated &&
    (payload.summary ||
      payload.summary_paragraph_ids.length > 0 ||
      V2_POINT_FIELDS.some((field) => payload[field].length > 0))
  ) {
    return null
  }
  return payload
}

const V3_PROVENANCE_KEYS = [
  "content_origin",
  "content_fingerprint",
  "provider_id",
  "requested_model_id",
  "primary_model_id",
  "fallback_model_id",
  "effective_model_id",
  "effective_model_alias",
  "fallback_used",
  "fallback_reason",
  "fallback_outcome",
  "attempts",
  "pricing_class",
  "prompt_version",
  "profile_version",
]
const V3_FALLBACK_REASONS = new Set([
  null,
  "PRIMARY_TIMEOUT",
  "PRIMARY_RATE_LIMITED",
  "PRIMARY_UPSTREAM_UNAVAILABLE",
])
const V3_FALLBACK_OUTCOMES = new Set([
  "NOT_NEEDED",
  "NOT_CONFIGURED",
  "NOT_ELIGIBLE",
  "NOT_AVAILABLE",
  "PAID_NOT_CONSENTED",
  "CROSS_PROVIDER_NOT_CONSENTED",
  "PROVIDER_UNVERIFIED",
  "DEADLINE",
  "USED",
  "FAILED",
])

// v3 = v2 content rules + verifiable primary/fallback provenance. The response must describe
// exactly the request: same primary and fallback, effective model one of the two, and a
// fallback result only after exactly two attempts with a transient primary failure.
const validateArticleSummaryResponseV3 = (
  payload,
  { entryId, requestId, modelId, fallbackModelId },
) => {
  const provenance = payload?.provenance
  if (
    !provenance ||
    typeof provenance !== "object" ||
    Array.isArray(provenance) ||
    Object.keys(provenance).length !== V3_PROVENANCE_KEYS.length ||
    !V3_PROVENANCE_KEYS.every((key) => key in provenance) ||
    provenance.content_origin !== "ORIGINAL_MINIFLUX" ||
    !FINGERPRINT_PATTERN.test(provenance.content_fingerprint ?? "") ||
    provenance.requested_model_id !== modelId ||
    provenance.primary_model_id !== modelId ||
    provenance.fallback_model_id !== (fallbackModelId ?? null) ||
    ![null, modelId, fallbackModelId].includes(provenance.effective_model_id) ||
    typeof provenance.fallback_used !== "boolean" ||
    provenance.fallback_used !== (provenance.effective_model_id === fallbackModelId) ||
    !V3_FALLBACK_REASONS.has(provenance.fallback_reason) ||
    !V3_FALLBACK_OUTCOMES.has(provenance.fallback_outcome) ||
    ![0, 1, 2].includes(provenance.attempts) ||
    (provenance.fallback_used &&
      (provenance.attempts !== 2 ||
        provenance.fallback_outcome !== "USED" ||
        provenance.fallback_reason === null)) ||
    ![null, "free", "paid"].includes(provenance.pricing_class) ||
    !["provider_id", "effective_model_alias", "prompt_version"].every(
      (key) => provenance[key] === null || isShortText(provenance[key], 128),
    )
  ) {
    return null
  }
  // Reuse the v2 content rules on the same document with v2 provenance shape.
  const asV2 = {
    ...payload,
    schema_version: "2",
    provenance: {
      content_origin: provenance.content_origin,
      content_fingerprint: provenance.content_fingerprint,
      provider_id: provenance.provider_id,
      model_id: modelId,
      effective_model_id: provenance.effective_model_alias,
      prompt_version: provenance.prompt_version,
      profile_version: provenance.profile_version,
      fallback_used: false,
    },
  }
  return validateArticleSummaryResponseV2(asV2, { entryId, requestId, modelId }) ? payload : null
}

/**
 * @param {Object} payload
 * @param {{ entryId?: string | number, requestId?: string | null, modelId?: string | null,
 *   fallbackModelId?: string | null }} [options]
 */
export const validateArticleSummaryResponse = (
  payload,
  { entryId, requestId, modelId, fallbackModelId } = {},
) => {
  if (payload && typeof payload === "object" && payload.schema_version === "3") {
    return modelId && fallbackModelId
      ? validateArticleSummaryResponseV3(payload, { entryId, requestId, modelId, fallbackModelId })
      : null
  }
  if (payload && typeof payload === "object" && payload.schema_version === "2") {
    return modelId && !fallbackModelId
      ? validateArticleSummaryResponseV2(payload, { entryId, requestId, modelId })
      : null
  }
  const numericEntryId = Number(entryId)
  if (
    !payload ||
    typeof payload !== "object" ||
    Array.isArray(payload) ||
    Object.keys(payload).length !== 11 ||
    payload.schema_version !== "1" ||
    !UUID_PATTERN.test(payload.request_id ?? "") ||
    payload.request_id !== requestId ||
    !Number.isSafeInteger(numericEntryId) ||
    payload.entry_id !== numericEntryId ||
    !SUMMARY_STATUSES.has(payload.status) ||
    !CONTENT_SCOPES.has(payload.content_scope) ||
    !isShortText(payload.summary, 3000, true) ||
    !isUniqueParagraphIdArray(payload.summary_paragraph_ids, 32) ||
    !isGroundedPointArray(payload.key_points) ||
    !isGroundedPointArray(payload.action_points) ||
    !isStringArray(payload.limitations, { maxItems: 8, maxLength: 500 })
  ) {
    return null
  }

  const { provenance } = payload
  if (
    !provenance ||
    typeof provenance !== "object" ||
    Array.isArray(provenance) ||
    Object.keys(provenance).length !== 6 ||
    provenance.content_origin !== "miniflux" ||
    !FINGERPRINT_PATTERN.test(provenance.content_fingerprint ?? "") ||
    !["provider_id", "deployment_id", "effective_model_id", "prompt_version"].every(
      (key) => provenance[key] === null || isShortText(provenance[key], 128),
    )
  ) {
    return null
  }

  if (payload.status === "complete" && payload.content_scope !== "full") {
    return null
  }
  if (payload.status === "complete" || payload.status === "partial") {
    if (
      !payload.summary.trim() ||
      payload.summary_paragraph_ids.length === 0 ||
      payload.key_points.length === 0
    ) {
      return null
    }
  } else if (
    payload.summary ||
    payload.summary_paragraph_ids.length > 0 ||
    payload.key_points.length > 0 ||
    payload.action_points.length > 0
  ) {
    return null
  }

  const referencedParagraphs = [
    ...payload.summary_paragraph_ids,
    ...payload.key_points.flatMap((point) => point.paragraph_ids),
    ...payload.action_points.flatMap((point) => point.paragraph_ids),
  ]
  if (!referencedParagraphs.every((id) => PARAGRAPH_ID_PATTERN.test(id))) {
    return null
  }

  return payload
}

/**
 * @param {Object} payload
 * @param {{ requestId?: string | null }} [options]
 */
export const validateArticleSummaryError = (payload, { requestId } = {}) => {
  if (
    !payload ||
    typeof payload !== "object" ||
    Array.isArray(payload) ||
    Object.keys(payload).length !== 3 ||
    payload.schema_version !== "1" ||
    (payload.request_id !== null &&
      (!UUID_PATTERN.test(payload.request_id ?? "") || payload.request_id !== requestId)) ||
    !payload.error ||
    typeof payload.error !== "object" ||
    Array.isArray(payload.error) ||
    Object.keys(payload.error).length !== 2 ||
    !SUMMARY_ERROR_CODES.has(payload.error.code) ||
    typeof payload.error.retryable !== "boolean"
  ) {
    return null
  }
  return { code: payload.error.code, retryable: payload.error.retryable }
}

export const parseArticleSummaryResponse = async (response, options) => {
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
  let text
  try {
    text = await response.text()
  } catch {
    return { kind: "invalid" }
  }
  if (new TextEncoder().encode(text).byteLength > MAX_RESPONSE_BYTES) {
    return { kind: "invalid" }
  }
  let payload
  try {
    payload = JSON.parse(text)
  } catch {
    return { kind: "invalid" }
  }
  const accountFailure = accountFailureCode(response)
  if (response.ok) {
    const summary = validateArticleSummaryResponse(payload, options)
    if (!summary) {
      return { kind: "invalid" }
    }
    return accountFailure
      ? { kind: "summary", summary, accountFailure }
      : { kind: "summary", summary }
  }
  if (
    (response.status === 422 && payload?.status === "insufficient") ||
    (response.status === 503 && payload?.status === "unavailable")
  ) {
    const summary = validateArticleSummaryResponse(payload, options)
    if (summary && accountFailure) {
      return accountFailureError(accountFailure)
    }
    return summary ? { kind: "summary", summary } : { kind: "invalid" }
  }
  const error = validateArticleSummaryError(payload, options)
  return error ? { kind: "error", error } : { kind: "invalid" }
}

export const isCurrentArticleSummaryRequest = (
  request,
  { requestId, entryId, activeEntryId, routeEntryId, sessionRevision, authSessionKey },
) =>
  Boolean(
    request &&
    request.requestId === requestId &&
    request.entryId === entryId &&
    request.entryId === activeEntryId &&
    Number(routeEntryId) === request.entryId &&
    request.sessionRevision === sessionRevision &&
    request.authSessionKey === authSessionKey,
  )

const CATALOG_REASONS = new Set([
  null,
  "INFERENCE_DISABLED",
  "EXTERNAL_TRANSFER_NOT_AUTHORIZED",
  "NOT_CONFIGURED",
  "PAID_NOT_AUTHORIZED",
  "PRICE_NOT_VERIFIED",
  "RUNTIME_UNAVAILABLE",
])
const CATALOG_PRICING = new Set([
  "operator_declared_zero",
  "operator_declared_paid",
  "not_verified",
])
const CATALOG_NOTICES = new Set([
  "ARTICLE_SENT_TO_MODEL_PROVIDER",
  "PRICE_DECLARED_BY_OPERATOR",
  "PAID_INFERENCE",
])
const CATALOG_MODEL_IDS = new Set(["s5-free", "mistral-small"])
const isNullableNumber = (value) =>
  value === null || (typeof value === "number" && Number.isFinite(value))
const isNullablePrice = (value) =>
  value === null || (typeof value === "string" && /^[0-9]{1,12}(\.[0-9]{1,12})?$/u.test(value))

const validateModelCatalogV1 = (payload) => {
  if (
    !(payload.default_model_id === null || CATALOG_MODEL_IDS.has(payload.default_model_id)) ||
    !Array.isArray(payload.models) ||
    payload.models.length > 8
  ) {
    return null
  }
  const models = []
  const seen = new Set()
  for (const model of payload.models) {
    if (
      !model ||
      typeof model !== "object" ||
      !CATALOG_MODEL_IDS.has(model.id) ||
      seen.has(model.id) ||
      !isShortText(model.label, 64) ||
      !isShortText(model.provider, 64) ||
      typeof model.available !== "boolean" ||
      !CATALOG_REASONS.has(model.unavailable_reason) ||
      model.available !== (model.unavailable_reason === null) ||
      typeof model.requires_paid_authorization !== "boolean" ||
      !model.pricing ||
      !CATALOG_PRICING.has(model.pricing.status) ||
      !isNullablePrice(model.pricing.input_usd_per_million) ||
      !isNullablePrice(model.pricing.output_usd_per_million) ||
      !model.limits ||
      !["max_input_tokens", "max_output_tokens", "requests_per_minute", "timeout_seconds"].every(
        (key) => isNullableNumber(model.limits[key]),
      ) ||
      !Array.isArray(model.notices) ||
      !model.notices.every((notice) => CATALOG_NOTICES.has(notice))
    ) {
      return null
    }
    seen.add(model.id)
    models.push({
      id: model.id,
      label: model.label,
      provider: model.provider,
      status: model.available ? "AVAILABLE" : "DISABLED",
      available: model.available,
      unavailableReason: model.unavailable_reason,
      requiresPaidAuthorization: model.requires_paid_authorization,
      checks: null,
      pricing: { ...model.pricing },
      limits: { ...model.limits },
      notices: [...model.notices],
    })
  }
  return { default_model_id: payload.default_model_id, discoveryStatus: null, models }
}

// Schema v2: operator policy + read-only gateway discovery. IDs are dynamic but strictly shaped;
// every other field is a closed vocabulary.
const CATALOG_V2_ID_PATTERN = /^[a-z0-9][a-z0-9._-]{0,63}$/u
const CATALOG_V2_STATUSES = new Set([
  "AVAILABLE",
  "DISABLED",
  "UNVERIFIED",
  "NOT_DISCOVERED",
  "OPERATOR_APPROVAL_REQUIRED",
  "PAID_AUTHORIZATION_REQUIRED",
  "UNSUPPORTED",
])
const CATALOG_V2_REASONS = new Set([
  null,
  "POLICY_INVALID",
  "INFERENCE_DISABLED",
  "EXTERNAL_TRANSFER_NOT_AUTHORIZED",
  "TRANSFER_NOT_AUTHORIZED",
  "NOT_CONFIGURED",
  "DISCOVERY_DISABLED",
  "GATEWAY_UNAVAILABLE",
  "NOT_DISCOVERED",
  "OPERATOR_APPROVAL_REQUIRED",
  "NOT_COMPATIBLE",
  "COMPATIBILITY_UNVERIFIED",
  "PRICE_MISMATCH",
  "PRICE_NOT_VERIFIED",
  "PAID_NOT_AUTHORIZED",
  "RUNTIME_UNAVAILABLE",
  "COST_AUTHORITY_UNPROVEN",
])
const CATALOG_V2_PRICING = new Set([
  "verified_zero",
  "verified_paid",
  "operator_declared_zero",
  "operator_declared_paid",
  "gateway_published_only",
  "mismatch",
  "not_verified",
  // D1 successor: LiteLLM governs cost; NewsFlux shows no amount.
  "gateway_governed",
])
const CATALOG_V2_NOTICES = new Set([...CATALOG_NOTICES, "PRICE_VERIFIED_BY_GATEWAY"])
const CATALOG_V2_CHECKS = [
  "discovered",
  "compatible",
  "operator_approved",
  "pricing_verified",
  "paid_authorized",
  "transfer_authorized",
]
const NULLABLE_CHECKS = new Set(["discovered", "compatible"])
const isV2Id = (value) =>
  typeof value === "string" &&
  CATALOG_V2_ID_PATTERN.test(value) &&
  value !== "auto" &&
  value !== "none"

const validateCatalogChecks = (checks) =>
  Boolean(checks) &&
  typeof checks === "object" &&
  !Array.isArray(checks) &&
  Object.keys(checks).length === CATALOG_V2_CHECKS.length &&
  CATALOG_V2_CHECKS.every(
    (key) => typeof checks[key] === "boolean" || (NULLABLE_CHECKS.has(key) && checks[key] === null),
  )

const validateModelCatalogV2 = (payload) => {
  if (
    !(payload.default_model_id === null || isV2Id(payload.default_model_id)) ||
    !["DISABLED", "OK", "UNAVAILABLE"].includes(payload.discovery?.status) ||
    !["LEGACY", "CONFIGURED", "INVALID", "KEY_AUTHORITY"].includes(payload.policy?.status) ||
    !Array.isArray(payload.models) ||
    payload.models.length > 32
  ) {
    return null
  }
  const models = []
  const seen = new Set()
  for (const model of payload.models) {
    if (
      !model ||
      typeof model !== "object" ||
      !isV2Id(model.id) ||
      seen.has(model.id) ||
      !isShortText(model.label, 64) ||
      !isShortText(model.provider, 64) ||
      !CATALOG_V2_STATUSES.has(model.status) ||
      typeof model.available !== "boolean" ||
      model.available !== (model.status === "AVAILABLE") ||
      !CATALOG_V2_REASONS.has(model.unavailable_reason) ||
      model.available !== (model.unavailable_reason === null) ||
      typeof model.requires_paid_authorization !== "boolean" ||
      !validateCatalogChecks(model.checks) ||
      !model.pricing ||
      !CATALOG_V2_PRICING.has(model.pricing.status) ||
      !isNullablePrice(model.pricing.input_usd_per_million) ||
      !isNullablePrice(model.pricing.output_usd_per_million) ||
      !model.limits ||
      !["max_input_tokens", "max_output_tokens", "requests_per_minute", "timeout_seconds"].every(
        (key) => isNullableNumber(model.limits[key]),
      ) ||
      !Array.isArray(model.notices) ||
      model.notices.length > 4 ||
      !model.notices.every((notice) => CATALOG_V2_NOTICES.has(notice))
    ) {
      return null
    }
    seen.add(model.id)
    models.push({
      id: model.id,
      label: model.label,
      provider: model.provider,
      status: model.status,
      available: model.available,
      unavailableReason: model.unavailable_reason,
      requiresPaidAuthorization: model.requires_paid_authorization,
      checks: { ...model.checks },
      pricing: { ...model.pricing },
      limits: { ...model.limits },
      notices: [...model.notices],
    })
  }
  if (
    payload.default_model_id !== null &&
    !models.some((m) => m.id === payload.default_model_id && m.available)
  ) {
    return null
  }
  // The operator's backup for "Automatic". Absent on an older server; one that cannot run is no backup.
  const fallback = models.find((model) => model.id === payload.default_fallback_model_id)
  return {
    default_model_id: payload.default_model_id,
    default_fallback_model_id:
      payload.default_model_id !== null &&
      fallback?.available &&
      fallback.id !== payload.default_model_id
        ? fallback.id
        : null,
    // Tasks (briefing, translation) take a backup too. Absent on an older server, which refuses one.
    taskFallback: payload.task_fallback === true,
    discoveryStatus: payload.discovery.status,
    // Absent on a server from before "en" and "es": see serverSummaryLanguages.
    summaryLanguages: Array.isArray(payload.summary_languages)
      ? payload.summary_languages.filter((language) => typeof language === "string")
      : null,
    models,
  }
}

export const validateModelCatalog = (payload) => {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return null
  }
  if (payload.schema_version === "2") {
    return validateModelCatalogV2(payload)
  }
  if (payload.schema_version === "1") {
    return validateModelCatalogV1(payload)
  }
  return null
}
