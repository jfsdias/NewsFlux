export const STORY_CANDIDATE_ENTRY_LIMIT = 200
export const STORY_CANDIDATE_K = 250
export const STORY_EMBEDDING_DIGEST =
  "ac6da0dfba84a81fdbfbaf330198c33cd77c4cdfc53e8bc50eb581914a15621d"
export const STORY_RERANKER_REVISION = "e61197ed45024b0ed8a2d74b80b4d909f1255473"
// The R3C baseline's embedding size. A LiteLLM-served embedding has no digest the sidecar can check,
// so it is accepted only with this dimension (services/story_ranker/adapters.py LiteLLMEmbedder).
const STORY_EMBEDDING_DIMENSION = 1024

const FORBIDDEN_IDENTITY_FIELDS = new Set([
  "cluster_id",
  "decision",
  "is_same_story",
  "label",
  "merge",
  "same_story",
  "sameStory",
  "story_id",
])

const normalizePositiveInteger = (value) => {
  const numeric = Number(value)
  return Number.isSafeInteger(numeric) && numeric > 0 ? numeric : null
}

const normalizeEntry = (entry) => {
  const id = normalizePositiveInteger(entry?.id)
  const feedId = normalizePositiveInteger(entry?.feed?.id)
  const title = typeof entry?.title === "string" ? entry.title.trim() : ""
  const publishedAt = typeof entry?.published_at === "string" ? entry.published_at : ""
  const publishedAtMs = Date.parse(publishedAt)

  if (id === null || feedId === null || !title || !Number.isFinite(publishedAtMs)) {
    return null
  }

  return {
    id,
    feed_id: feedId,
    published_at: publishedAt,
    title,
    publishedAtMs,
  }
}

const stableRequestHash = (entries) => {
  const input = JSON.stringify(entries)
  let hash = 0xcb_f2_9c_e4_84_22_23_25n
  for (const character of input) {
    hash ^= BigInt(character.codePointAt(0) ?? 0)
    hash = BigInt.asUintN(64, hash * 0x00_00_01_00_00_00_01_b3n)
  }
  return hash.toString(16).padStart(16, "0")
}

// The newest `limit` titled entries (at most STORY_CANDIDATE_ENTRY_LIMIT), oldest-id tie break.
// `profile` is the similarity profile id chosen in Settings (null = the server default); it is part
// of the request key, so switching profiles invalidates the local candidate cache and re-ranks.
/**
 * @param {Array<Object>} entries
 * @param {number} [limit]
 * @param {string | null} [profile]
 */
export const createStoryCandidateRequest = (
  entries,
  limit = STORY_CANDIDATE_ENTRY_LIMIT,
  profile = null,
) => {
  const entriesById = new Map()
  for (const entry of entries ?? []) {
    const normalized = normalizeEntry(entry)
    if (normalized !== null) {
      entriesById.set(normalized.id, normalized)
    }
  }

  const normalizedEntries = [...entriesById.values()]
    .toSorted((left, right) => right.publishedAtMs - left.publishedAtMs || left.id - right.id)
    .slice(0, Math.min(limit, STORY_CANDIDATE_ENTRY_LIMIT))
    .map(({ id, feed_id, published_at, title }) => ({
      id,
      feed_id,
      published_at,
      title,
    }))

  const profileKey = typeof profile === "string" && profile ? profile : "default"
  return Object.freeze({
    entries: Object.freeze(normalizedEntries.map((entry) => Object.freeze(entry))),
    requestKey: `story-candidates:${profileKey}:${stableRequestHash(normalizedEntries)}`,
  })
}

const assertNoIdentityDecisionFields = (candidate) => {
  for (const key of Object.keys(candidate ?? {})) {
    if (FORBIDDEN_IDENTITY_FIELDS.has(key)) {
      throw new TypeError(`Story candidate response contains identity decision field: ${key}`)
    }
  }
}

const normalizeCandidate = (candidate) => {
  assertNoIdentityDecisionFields(candidate)

  const entryAId = normalizePositiveInteger(candidate?.entry_a_id)
  const entryBId = normalizePositiveInteger(candidate?.entry_b_id)
  const rank = normalizePositiveInteger(candidate?.rank)
  const qwenScore = Number(candidate?.qwen_score)
  const rerankerScore = Number(candidate?.reranker_score)

  if (
    entryAId === null ||
    entryBId === null ||
    entryAId === entryBId ||
    rank === null ||
    !Number.isFinite(qwenScore) ||
    !Number.isFinite(rerankerScore)
  ) {
    throw new TypeError("Invalid story candidate ranking response")
  }

  return Object.freeze({ entryAId, entryBId, rank, qwenScore, rerankerScore })
}

// "ollama" with the frozen digest, or "litellm" (a gateway alias, no digest) with the baseline
// dimension; anything else is not the validated model.
// Local Qwen reranker: the frozen revision. A chat model behind LiteLLM: its alias, no revision; its
// scores are logit(p same event), on the same scale as the Qwen logits.
const ALIAS_RE = /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,127}$/
const rerankerBackendOf = (model) => {
  const backend = model?.reranker_backend ?? "qwen"
  if (backend === "qwen" && model?.reranker_revision === STORY_RERANKER_REVISION) {
    return backend
  }
  if (
    backend === "litellm" &&
    model?.reranker_revision == null &&
    typeof model?.reranker === "string" &&
    ALIAS_RE.test(model.reranker)
  ) {
    return backend
  }
  return null
}

const embeddingBackendOf = (model) => {
  const backend = model?.embedding_backend ?? "ollama"
  if (backend === "ollama" && model?.embedding_digest === STORY_EMBEDDING_DIGEST) {
    return backend
  }
  if (
    backend === "litellm" &&
    model?.embedding_digest == null &&
    Number(model?.embedding_dimension) === STORY_EMBEDDING_DIMENSION
  ) {
    return backend
  }
  return null
}

// The thresholds the server used (profile-specific). An older sidecar does not send them: null, and
// the Reader falls back to its own calibrated constants (ranker-score-provider.js).
const normalizeThresholds = (raw) => {
  if (raw == null) {
    return null
  }
  const minScore = Number(raw.min_score)
  const maxRank = Number(raw.max_rank)
  const minLocalSimilarity = Number(raw.min_local_similarity)
  const nearDupMinCosine = Number(raw.near_dup_min_cosine)
  if (
    ![minScore, maxRank, minLocalSimilarity, nearDupMinCosine].every((value) =>
      Number.isFinite(value),
    ) ||
    minScore <= 0 ||
    maxRank < 1 ||
    minLocalSimilarity < 0 ||
    minLocalSimilarity > 1 ||
    nearDupMinCosine < 0 ||
    nearDupMinCosine > 1
  ) {
    return null
  }
  return Object.freeze({ minScore, maxRank, minLocalSimilarity, nearDupMinCosine })
}

// The profile list of GET /v1/profiles: only what the server declares, no model internals.
const normalizePrecision = (value) => {
  if (value == null) {
    return null
  }
  const numeric = Number(value)
  return Number.isFinite(numeric) && numeric >= 0 && numeric <= 1 ? numeric : null
}

// The reason codes the server may send for an unavailable profile; each maps to a localized string in
// en-US.json (similarity_profile.reasons.*). Any other code — and any free-text `reason` the server might
// add — is never shown: the UI renders only locale strings, so raw server text cannot reach it.
const KNOWN_REASON_CODES = new Set([
  "OLLAMA_UNREACHABLE",
  "LITELLM_NOT_CONFIGURED",
  "LITELLM_KEY_MISSING",
  "GATEWAY_UNREACHABLE",
  "GATEWAY_KEY_REJECTED",
  "LOCAL_RERANKER_MISSING",
  "INFERENCE_FAILED",
])

// Whether a reason code has a localized string in en-US.json; anything else falls back to the generic seal.
export const isKnownProfileReasonCode = (code) => KNOWN_REASON_CODES.has(code)

const normalizeProfileEntry = (profile) => {
  if (
    typeof profile?.id !== "string" ||
    !profile.id ||
    typeof profile?.label !== "string" ||
    !profile.label ||
    !["local", "hosted"].includes(profile?.locality) ||
    typeof profile?.available !== "boolean"
  ) {
    throw new TypeError("Invalid story profile entry")
  }
  if (profile.available === false && typeof profile.reason_code !== "string") {
    throw new TypeError("An unavailable story profile must carry a reason code")
  }
  if (
    typeof profile?.calibration?.status !== "string" ||
    !["calibrated", "provisional"].includes(profile.calibration.status)
  ) {
    throw new TypeError("Invalid story profile calibration")
  }
  return Object.freeze({
    id: profile.id,
    label: profile.label,
    locality: profile.locality,
    available: profile.available,
    reasonCode: profile.available ? null : profile.reason_code,
    calibration: Object.freeze({
      status: profile.calibration.status,
      dataset: typeof profile.calibration.dataset === "string" ? profile.calibration.dataset : null,
      date: typeof profile.calibration.date === "string" ? profile.calibration.date : null,
      precisionAt10: normalizePrecision(profile.calibration.precision_at_10),
      precisionAt20: normalizePrecision(profile.calibration.precision_at_20),
    }),
    thresholds:
      normalizeThresholds(profile.thresholds) ??
      Object.freeze({
        minScore: 2.125,
        maxRank: 10,
        minLocalSimilarity: 0.2,
        nearDupMinCosine: 0.92,
      }),
  })
}

export const normalizeStoryProfilesResponse = (response) => {
  if (
    typeof response?.default !== "string" ||
    !Array.isArray(response?.profiles) ||
    response.profiles.length === 0
  ) {
    throw new TypeError("Invalid story profiles response")
  }
  const profiles = response.profiles.map((profile) => normalizeProfileEntry(profile))
  const ids = new Set(profiles.map((profile) => profile.id))
  if (ids.size !== profiles.length || !ids.has(response.default)) {
    throw new TypeError("Story profiles response has duplicate ids or an unknown default")
  }
  return Object.freeze({ default: response.default, profiles: Object.freeze(profiles) })
}

export const normalizeStoryCandidateResponse = (response) => {
  if (!Array.isArray(response?.candidates)) {
    throw new TypeError("Invalid story candidate ranking response")
  }
  const embeddingBackend = embeddingBackendOf(response?.model)
  const rerankerBackend = rerankerBackendOf(response?.model)
  if (
    Number(response?.model?.candidate_k) !== STORY_CANDIDATE_K ||
    embeddingBackend === null ||
    rerankerBackend === null
  ) {
    throw new TypeError("Story candidate model contract mismatch")
  }

  const candidates = response.candidates
    .map((candidate) => normalizeCandidate(candidate))
    .toSorted((left, right) => left.rank - right.rank)
  const seenPairs = new Set()
  for (const [index, candidate] of candidates.entries()) {
    if (candidate.rank !== index + 1) {
      throw new TypeError("Story candidate ranks must be contiguous")
    }
    const pairKey = [candidate.entryAId, candidate.entryBId]
      .toSorted((left, right) => left - right)
      .join(":")
    if (seenPairs.has(pairKey)) {
      throw new TypeError("Story candidate response contains duplicate pairs")
    }
    seenPairs.add(pairKey)
  }

  const model = Object.freeze({
    candidateK: STORY_CANDIDATE_K,
    rerankerBackend,
    rerankerRevision: rerankerBackend === "qwen" ? STORY_RERANKER_REVISION : null,
    reranker: rerankerBackend === "qwen" ? null : response.model.reranker,
    embeddingBackend,
    embeddingDigest: embeddingBackend === "ollama" ? STORY_EMBEDDING_DIGEST : null,
  })

  return Object.freeze({
    candidates: Object.freeze(candidates),
    model,
    // The profile and thresholds the server actually used; null on an older sidecar (fallbacks apply).
    profile: typeof response?.profile === "string" && response.profile ? response.profile : null,
    thresholds: normalizeThresholds(response?.thresholds),
  })
}
