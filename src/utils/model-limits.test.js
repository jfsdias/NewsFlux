import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"

import Polyglot from "node-polyglot"

/* eslint-disable import/extensions -- Node's native ESM runner requires explicit extensions. */
import formatModelLimits from "./model-limits.js"
/* eslint-enable import/extensions */

const makePolyglot = (locale) =>
  new Polyglot({
    locale,
    phrases: JSON.parse(
      readFileSync(new URL(`../locales/${locale}.json`, import.meta.url), "utf8"),
    ),
  })

const en = makePolyglot("en-US")
const pt = makePolyglot("pt-BR")

test("prints all known limits when input, output, and rpm are present", () => {
  const limits = { max_input_tokens: 16_000, max_output_tokens: 4096, requests_per_minute: 30 }
  assert.equal(
    formatModelLimits(en, limits),
    "Limits: 16000 input / 4096 output tokens, 30 requests/min",
  )
  assert.equal(
    formatModelLimits(pt, limits),
    "Limites: 16000 tokens de entrada / 4096 de saída, 30 requisições/min",
  )
})

test("omits requests_per_minute instead of printing %{rpm} when gateway omits it", () => {
  const limits = { max_input_tokens: 128_000, max_output_tokens: 8192, requests_per_minute: null }
  assert.equal(formatModelLimits(en, limits), "Limits: 128000 input / 8192 output tokens")
  assert.equal(formatModelLimits(pt, limits), "Limites: 128000 tokens de entrada / 8192 de saída")
})

test("prints only the known limit fields for partial limit objects", () => {
  assert.equal(
    formatModelLimits(en, {
      max_input_tokens: null,
      max_output_tokens: null,
      requests_per_minute: 12,
    }),
    "Limits: 12 requests/min",
  )
  assert.equal(
    formatModelLimits(en, {
      max_input_tokens: 32_000,
      max_output_tokens: null,
      requests_per_minute: 10,
    }),
    "Limits: 32000 input tokens, 10 requests/min",
  )
  assert.equal(
    formatModelLimits(en, {
      max_input_tokens: null,
      max_output_tokens: 2048,
      requests_per_minute: null,
    }),
    "Limits: 2048 output tokens",
  )
  assert.equal(
    formatModelLimits(pt, {
      max_input_tokens: 32_000,
      max_output_tokens: null,
      requests_per_minute: null,
    }),
    "Limites: 32000 tokens de entrada",
  )
  assert.equal(
    formatModelLimits(pt, {
      max_input_tokens: null,
      max_output_tokens: 2048,
      requests_per_minute: null,
    }),
    "Limites: 2048 tokens de saída",
  )
})

test("returns null when no limit is known", () => {
  assert.equal(formatModelLimits(en, null), null)
  assert.equal(
    formatModelLimits(en, {
      max_input_tokens: null,
      max_output_tokens: null,
      requests_per_minute: null,
    }),
    null,
  )
  assert.equal(formatModelLimits(en, {}), null)
})
