// Closed, versioned summary options. The browser stores and sends identifiers only;
// the Summary API maps them to fixed server-side instructions.
const SUMMARY_PROFILE_VERSION = "summary-profile-v1"
// Catalog IDs are chosen by the operator policy (dynamic catalog); the Reader only checks their
// shape. Whether a model may be used is decided by the server catalog on every request.
const SUMMARY_MODEL_ID_PATTERN = /^[a-z0-9][a-z0-9._-]{0,63}$/u
export const SUMMARY_MODEL_AUTO = "auto"
// "auto" and "none" are reserved setting values, never catalog IDs.
export const isSummaryModelId = (value) =>
  typeof value === "string" &&
  SUMMARY_MODEL_ID_PATTERN.test(value) &&
  value !== "auto" &&
  value !== "none"
export const SUMMARY_LENGTHS = ["brief", "standard", "detailed"]
export const SUMMARY_FOCUSES = [
  "factual_synthesis",
  "key_points",
  "facts_figures",
  "context_implications",
  "actions_next_steps",
  "limitations_open_questions",
]
export const SUMMARY_SECTIONS = [
  "summary",
  "key_points",
  "facts",
  "implications",
  "actions",
  "limitations",
]
// Languages the Summary API accepts in a profile (server contract, see services/.../profiles.py).
export const SUMMARY_LANGUAGES = ["pt-BR", "original"]
// What Settings offers. The Shortcut engine writes any of these; the server only knows
// SUMMARY_LANGUAGES, so a choice outside them is sent as "original" (see serverSummaryLanguage).
export const SUMMARY_LANGUAGE_OPTIONS = ["pt-BR", "original", "en", "es"]

export const isServerSummaryLanguage = (language) => SUMMARY_LANGUAGES.includes(language)

// The value the Summary API receives for a Settings choice. English and Spanish are not in the
// server contract yet: the server is asked for the article's own language instead.
export const serverSummaryLanguage = (language) =>
  isServerSummaryLanguage(language)
    ? language
    : SUMMARY_LANGUAGE_OPTIONS.includes(language)
      ? "original"
      : "pt-BR"

export const DEFAULT_SUMMARY_FOCUS = [
  "factual_synthesis",
  "key_points",
  "limitations_open_questions",
]
export const DEFAULT_SUMMARY_SECTIONS = ["summary", "key_points", "limitations"]

export const SECTION_RESPONSE_FIELDS = {
  key_points: "key_points",
  facts: "facts",
  implications: "implications",
  actions: "action_points",
  limitations: "open_questions",
}

const canonicalSubset = (value, allowed) => {
  if (!Array.isArray(value)) {
    return null
  }
  const selected = new Set(value.filter((item) => typeof item === "string"))
  return allowed.filter((item) => selected.has(item))
}

export const sanitizeSummaryFocus = (value, fallback) => {
  const subset = canonicalSubset(value, SUMMARY_FOCUSES)
  if (subset && subset.length > 0) {
    return subset
  }
  return canonicalSubset(fallback, SUMMARY_FOCUSES)?.length
    ? canonicalSubset(fallback, SUMMARY_FOCUSES)
    : [...DEFAULT_SUMMARY_FOCUS]
}

export const sanitizeSummarySections = (value, fallback) => {
  const subset = canonicalSubset(value, SUMMARY_SECTIONS)
  if (subset && subset.includes("summary")) {
    return subset
  }
  const fallbackSubset = canonicalSubset(fallback, SUMMARY_SECTIONS)
  return fallbackSubset?.includes("summary") ? fallbackSubset : [...DEFAULT_SUMMARY_SECTIONS]
}

export const buildSummaryProfile = (settings = {}) => ({
  version: SUMMARY_PROFILE_VERSION,
  length: SUMMARY_LENGTHS.includes(settings.aiSummaryLength)
    ? settings.aiSummaryLength
    : "standard",
  focus: sanitizeSummaryFocus(settings.aiSummaryFocus, DEFAULT_SUMMARY_FOCUS),
  sections: sanitizeSummarySections(settings.aiSummarySections, DEFAULT_SUMMARY_SECTIONS),
  language: serverSummaryLanguage(settings.aiSummaryLanguage),
})

// No silent substitution: a stored choice that the catalog does not authorize is an error,
// never a different model. "auto" follows the operator default.
export const resolveSummaryModel = (preference, catalog) => {
  if (!catalog) {
    return { modelId: null, reason: "catalog_unavailable" }
  }
  const modelId = preference === SUMMARY_MODEL_AUTO ? catalog.default_model_id : preference
  if (!isSummaryModelId(modelId)) {
    return { modelId: null, reason: "model_unavailable" }
  }
  const entry = catalog.models.find((model) => model.id === modelId)
  if (!entry?.available) {
    return { modelId: null, reason: "model_unavailable" }
  }
  return { modelId, entry, reason: null }
}

export const SUMMARY_FALLBACK_NONE = "none"

// Primary + optional fallback. The fallback is sent only when explicitly enabled, well-formed
// and different from the primary; consent for paid / cross-provider fallback is explicit and
// off by default. A saved fallback is never swapped for another model on the client: the server
// revalidates it against the current catalog at the moment of the (single) secondary attempt.
export const resolveSummaryRouting = (settings = {}, catalog) => {
  const primary = resolveSummaryModel(settings.aiSummaryModel, catalog)
  const fallback = settings.aiSummaryFallbackModel
  const fallbackModelId =
    primary.modelId &&
    settings.aiSummaryFallbackEnabled === true &&
    isSummaryModelId(fallback) &&
    fallback !== primary.modelId
      ? fallback
      : null
  return {
    ...primary,
    fallbackModelId,
    consent: {
      paid: settings.aiSummaryFallbackAllowPaid === true,
      cross_provider: settings.aiSummaryFallbackAllowCrossProvider === true,
    },
  }
}
