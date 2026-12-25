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
// Languages the current Summary API contract can accept in a profile (services/.../profiles.py).
export const SUMMARY_LANGUAGES = ["pt-BR", "original", "en", "es"]
// What every server accepted before "en" and "es" joined the contract. A server that does not list
// its languages in the model catalog (`summary_languages`) is an older one: only these are safe.
export const BASELINE_SUMMARY_LANGUAGES = ["pt-BR", "original"]
// What Settings offers. The Shortcut engine writes any of these.
export const SUMMARY_LANGUAGE_OPTIONS = ["pt-BR", "original", "en", "es"]

// The languages a server says it accepts, read from its model catalog; an older server's catalog has
// no list, so it gets the baseline. Never more than this Reader knows.
export const serverSummaryLanguages = (catalog) => {
  const listed = catalog?.summaryLanguages
  return Array.isArray(listed)
    ? SUMMARY_LANGUAGES.filter((language) => listed.includes(language))
    : [...BASELINE_SUMMARY_LANGUAGES]
}

// Languages a server refused at runtime in this tab (a catalog that promised more than the server
// accepted, for example after a rollback). In memory only: a reload asks the catalog again.
const refusedLanguages = new Set()
export const markSummaryLanguageRefused = (language) => {
  refusedLanguages.add(language)
}
export const resetRefusedSummaryLanguages = () => refusedLanguages.clear()

// Whether the server can write a summary in `language`: the Settings hint and the request mapping
// both ask this, so what Settings promises is what is sent.
export const serverSupportsSummaryLanguage = (catalog, language) =>
  serverSummaryLanguages(catalog).includes(language) && !refusedLanguages.has(language)

// The value the Summary API receives for a Settings choice. A language the server does not accept
// is asked for as the article's own ("original"), never as another language and never as an error.
// Without `supported` (no catalog) only the baseline is assumed.
export const serverSummaryLanguage = (language, supported = BASELINE_SUMMARY_LANGUAGES) =>
  supported.includes(language) && !refusedLanguages.has(language)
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

// `catalog` is the server's model catalog: it says which summary languages the server accepts.
export const buildSummaryProfile = (settings = {}, catalog = null) => ({
  version: SUMMARY_PROFILE_VERSION,
  length: SUMMARY_LENGTHS.includes(settings.aiSummaryLength)
    ? settings.aiSummaryLength
    : "standard",
  focus: sanitizeSummaryFocus(settings.aiSummaryFocus, DEFAULT_SUMMARY_FOCUS),
  sections: sanitizeSummarySections(settings.aiSummarySections, DEFAULT_SUMMARY_SECTIONS),
  language: serverSummaryLanguage(settings.aiSummaryLanguage, serverSummaryLanguages(catalog)),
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

// The settings that decide which models may answer: part of the key of every kept AI result.
export const MODEL_SETTING_KEYS = [
  "aiSummaryModel",
  "aiSummaryFallbackEnabled",
  "aiSummaryFallbackModel",
  "aiSummaryFallbackAllowPaid",
  "aiSummaryFallbackAllowCrossProvider",
]

// "Automatic" is the operator's pair: the default model and, when the server has one, its backup.
// The reader's own fallback setting, once on, replaces the backup ("No fallback" included).
export const operatorFallbackModelId = (settings = {}, catalog) =>
  settings.aiSummaryModel === SUMMARY_MODEL_AUTO && settings.aiSummaryFallbackEnabled !== true
    ? (catalog?.default_fallback_model_id ?? null)
    : null

// Primary + optional fallback. The reader's own fallback is sent only when explicitly enabled,
// well-formed and different from the primary; consent for paid / cross-provider fallback is explicit
// and off by default. A saved fallback is never swapped for another model on the client: the server
// revalidates it against the current catalog at the moment of the (single) secondary attempt.
export const resolveSummaryRouting = (settings = {}, catalog) => {
  const primary = resolveSummaryModel(settings.aiSummaryModel, catalog)
  const operatorFallback = operatorFallbackModelId(settings, catalog)
  if (primary.modelId && operatorFallback) {
    // Following the operator's choice includes the provider it names (Settings says which one),
    // never a paid one the reader did not allow.
    return {
      ...primary,
      fallbackModelId: operatorFallback,
      consent: { paid: settings.aiSummaryFallbackAllowPaid === true, cross_provider: true },
    }
  }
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

// An on-tap task (briefing, translation) has the same main model and backup as a summary. A server
// from before tasks took a backup refuses the request that names one, so there it is left out.
export const resolveTaskRouting = (settings, catalog) => {
  const routing = resolveSummaryRouting(settings, catalog)
  return catalog?.taskFallback === true ? routing : { ...routing, fallbackModelId: null }
}

// The name of the model that wrote this answer, main or backup.
export const answeringModelLabel = (routing, result, catalog) => {
  if (!result.provenance.fallback_used) {
    return routing.entry.label
  }
  const id = routing.fallbackModelId
  return catalog.models.find((model) => model.id === id)?.label ?? id
}

// The next part of a long task goes first to the model that just answered, so a main model that is
// down is not waited for at every part. The server sizes the parts for both, in either order.
// The two were just used together, and the main model is the reader's own choice: both may answer.
// A paid backup stays the backup: it is asked again only after the main model failed again.
export const routingAfterAnswer = (routing, result, catalog) => {
  if (!result.provenance.fallback_used) {
    return routing
  }
  const modelId = routing.fallbackModelId
  const entry = catalog.models.find((model) => model.id === modelId)
  if (!entry || entry.requiresPaidAuthorization) {
    return routing
  }
  return {
    ...routing,
    modelId,
    entry,
    fallbackModelId: routing.modelId,
    consent: { paid: true, cross_provider: true },
  }
}
