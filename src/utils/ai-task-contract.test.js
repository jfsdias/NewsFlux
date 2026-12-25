/* eslint-disable unicorn/no-await-expression-member -- Local response fixtures. */
/* eslint import/extensions: off -- Native node:test ESM requires explicit extensions. */
import assert from "node:assert/strict"
import { test } from "node:test"

import {
  buildBriefingBody,
  buildTranslationBody,
  parseTaskResponse,
  validateBriefingResponse,
  validateTranslationResponse,
} from "./ai-task-contract.js"

const requestId = "123e4567-e89b-42d3-a456-426614174000"
const provenance = (changes = {}) => ({
  content_origin: "ORIGINAL_MINIFLUX",
  content_fingerprint: "a".repeat(64),
  provider_id: "litellm",
  model_id: "s5-free",
  effective_model_id: "synthetic-alias",
  prompt_version: "essentials-briefing-v1-litellm",
  task_version: "ai-task-v1",
  fallback_used: false,
  ...changes,
})
const briefing = (changes = {}) => ({
  schema_version: "4",
  task: "briefing",
  request_id: requestId,
  entry_id: 11,
  entry_ids: [11, 12, 13],
  status: "partial",
  language: "pt-BR",
  bullets: [
    { text: "First grounded bullet.", entry_ids: [11, 12] },
    { text: "Second grounded bullet.", entry_ids: [13] },
  ],
  limitations: ["Built only from titles and short excerpts."],
  provenance: provenance(),
  ...changes,
})
const briefingOptions = {
  requestId,
  entryIds: [11, 12, 13],
  routing: { modelId: "s5-free" },
  language: "pt-BR",
}
const block = (changes = {}) => ({
  id: "b1",
  kind: "paragraph",
  level: null,
  list: null,
  continues: false,
  text: "Translated text.",
  ...changes,
})
const translation = (changes = {}) => ({
  schema_version: "4",
  task: "translate",
  request_id: requestId,
  entry_id: 42,
  status: "partial",
  target_language: "en",
  chunk_index: 0,
  chunk_count: 2,
  blocks: [
    block({ kind: "heading", level: 2, text: "Heading" }),
    block({ id: "b2" }),
    block({ id: "b3", kind: "list_item", list: "ordered" }),
    block({ id: "b4", kind: "code", text: "x = 1" }),
  ],
  limitations: [],
  provenance: provenance({ prompt_version: "article-translation-v1-litellm" }),
  ...changes,
})
const translationOptions = {
  requestId,
  entryId: 42,
  routing: { modelId: "s5-free" },
  targetLanguage: "en",
  chunkIndex: 0,
}

test("request bodies carry closed identifiers only", () => {
  const brief = buildBriefingBody({
    requestId,
    routing: { modelId: "s5-free" },
    entryIds: [11, 12],
    language: "original",
  })
  assert.deepEqual(Object.keys(brief).toSorted(), [
    "entry_ids",
    "language",
    "model_id",
    "request_id",
    "schema_version",
    "task",
  ])
  assert.equal(brief.schema_version, "4")
  const translate = buildTranslationBody({
    requestId,
    routing: { modelId: "s5-free" },
    targetLanguage: "de",
    chunkIndex: 3,
  })
  assert.deepEqual(translate, {
    schema_version: "4",
    request_id: requestId,
    task: "translate",
    model_id: "s5-free",
    target_language: "de",
    chunk_index: 3,
  })
  assert.doesNotMatch(JSON.stringify([brief, translate]), /title|text|content|url|prompt/u)
})

test("a backup is named with its consent, and only then may it have answered", () => {
  const routing = {
    modelId: "s5-free",
    entry: { label: "S5" },
    fallbackModelId: "backup",
    consent: { paid: false, cross_provider: true },
  }
  const named = {
    fallback_model_id: "backup",
    fallback_consent: { paid: false, cross_provider: true },
  }
  const { fallback_model_id: briefingBackup, fallback_consent: briefingConsent } =
    buildBriefingBody({ requestId, routing, entryIds: [11, 12], language: "original" })
  assert.deepEqual({ fallback_model_id: briefingBackup, fallback_consent: briefingConsent }, named)
  assert.deepEqual(
    buildTranslationBody({ requestId, routing, targetLanguage: "en", chunkIndex: 0 }),
    {
      schema_version: "4",
      request_id: requestId,
      task: "translate",
      model_id: "s5-free",
      ...named,
      target_language: "en",
      chunk_index: 0,
    },
  )

  const byBackup = provenance({ fallback_used: true })
  const cases = [
    [validateBriefingResponse, briefing, briefingOptions],
    [validateTranslationResponse, translation, translationOptions],
  ]
  for (const [validate, document, options] of cases) {
    assert.ok(validate(document({ provenance: byBackup }), { ...options, routing }))
    assert.ok(validate(document(), { ...options, routing }))
    assert.equal(validate(document({ provenance: byBackup }), options), null)
    const unclear = provenance({ fallback_used: "yes" })
    assert.equal(validate(document({ provenance: unclear }), { ...options, routing }), null)
  }
})

test("a briefing must describe exactly the request and cite only its entries", () => {
  assert.deepEqual(validateBriefingResponse(briefing(), briefingOptions), briefing())
  for (const changed of [
    briefing({ request_id: "123e4567-e89b-42d3-a456-426614174001" }),
    briefing({ entry_ids: [11, 13, 12] }),
    briefing({ entry_id: 12 }),
    briefing({ language: "original" }),
    briefing({ bullets: [{ text: "Invented source.", entry_ids: [99] }] }),
    briefing({ bullets: [{ text: "No source.", entry_ids: [] }] }),
    briefing({ bullets: [] }),
    briefing({ status: "unavailable" }),
    briefing({ provenance: provenance({ fallback_used: true }) }),
    briefing({ provenance: provenance({ content_origin: "BROWSER" }) }),
    briefing({ provenance: provenance({ model_id: "mistral-small" }) }),
    { ...briefing(), extra: true },
  ]) {
    assert.equal(validateBriefingResponse(changed, briefingOptions), null)
  }
  assert.ok(
    validateBriefingResponse(briefing({ status: "insufficient", bullets: [] }), briefingOptions),
  )
})

test("a translation chunk keeps its identity, kinds and generated-only text", () => {
  assert.deepEqual(validateTranslationResponse(translation(), translationOptions), translation())
  for (const changed of [
    translation({ chunk_index: 1 }),
    translation({ entry_id: 43 }),
    translation({ target_language: "fr" }),
    translation({ chunk_count: 0 }),
    translation({ blocks: [block({ kind: "script" })] }),
    translation({ blocks: [block({ level: 2 })] }),
    translation({ blocks: [block({ list: "ordered" })] }),
    translation({ blocks: [block(), block()] }),
    translation({ blocks: [block({ text: "" })] }),
    translation({ blocks: [] }),
    translation({ status: "unavailable" }),
    translation({ status: "insufficient", blocks: [], chunk_count: 2 }),
  ]) {
    assert.equal(validateTranslationResponse(changed, translationOptions), null)
  }
  assert.ok(
    validateTranslationResponse(
      translation({ status: "insufficient", blocks: [], chunk_count: 0 }),
      translationOptions,
    ),
  )
  assert.ok(
    validateTranslationResponse(
      translation({ status: "unavailable", blocks: [] }),
      translationOptions,
    ),
  )
})

test("responses are parsed like summaries: task documents for 200/422/503, errors otherwise", async () => {
  const response = (body, status) =>
    Response.json(body, { status, headers: { "content-type": "application/json" } })
  const ok = await parseTaskResponse(
    response(translation(), 200),
    validateTranslationResponse,
    translationOptions,
  )
  assert.equal(ok.kind, "result")
  const unavailable = await parseTaskResponse(
    response(translation({ status: "unavailable", blocks: [] }), 503),
    validateTranslationResponse,
    translationOptions,
  )
  assert.equal(unavailable.result.status, "unavailable")
  const busy = await parseTaskResponse(
    response(
      {
        schema_version: "1",
        request_id: requestId,
        error: { code: "SUMMARY_BUSY", retryable: true },
      },
      429,
    ),
    validateTranslationResponse,
    translationOptions,
  )
  assert.deepEqual(busy, { kind: "error", error: { code: "SUMMARY_BUSY", retryable: true } })
  const refused = response(translation({ status: "unavailable", blocks: [] }), 503)
  refused.headers.set("X-NewsFlux-Account-Failure", "KEY_REFUSED")
  assert.deepEqual(
    await parseTaskResponse(refused, validateTranslationResponse, translationOptions),
    { kind: "error", error: { code: "MODEL_KEY_REFUSED", retryable: false } },
  )
  // The backup answered: the reason never turns a good answer into an error.
  const answered = response(translation(), 200)
  answered.headers.set("X-NewsFlux-Account-Failure", "KEY_REFUSED")
  assert.equal(
    (await parseTaskResponse(answered, validateTranslationResponse, translationOptions)).kind,
    "result",
  )
  const wrongStatus = await parseTaskResponse(
    response(translation({ status: "unavailable", blocks: [] }), 422),
    validateTranslationResponse,
    translationOptions,
  )
  assert.equal(wrongStatus.kind, "invalid")
  const html = new Response("<html></html>", { headers: { "content-type": "text/html" } })
  assert.equal(
    (await parseTaskResponse(html, validateTranslationResponse, translationOptions)).kind,
    "invalid",
  )
})
