import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import test from "node:test"

import phoneAiReasonKey from "./phone-ai-text.js" // eslint-disable-line import/extensions -- Node ESM tests require the explicit extension.

const CASES = [
  { reason: "PREPARING", progress: 0.4, key: "reason_downloading" },
  { reason: "PREPARING", progress: null, key: "reason_preparing" },
  { reason: "UNSUPPORTED_DEVICE", progress: null, key: "reason_unsupported_device" },
]

test("no text promises the server without a NewsFlux address", async () => {
  for (const locale of ["en-US", "pt-BR"]) {
    const file = new URL(`../locales/${locale}.json`, import.meta.url)
    const text = JSON.parse(await readFile(file)).article_intelligence
    for (const { key, ...state } of CASES) {
      assert.equal(phoneAiReasonKey({ ...state, hasAddress: true }), key)
      assert.equal(phoneAiReasonKey({ ...state, hasAddress: false }), `${key}_no_address`)
      assert.match(text[`device_${key}_no_address`], /NewsFlux/u)
      assert.doesNotMatch(text[`device_${key}_no_address`], /server|servidor/iu)
    }
  }
})

test("texts that never mention the server are the same with and without an address", () => {
  for (const reason of ["TURNED_OFF", "NEEDS_DOWNLOAD", "NEEDS_UPDATE", "OTHER"]) {
    const state = { reason, progress: null }
    assert.equal(
      phoneAiReasonKey({ ...state, hasAddress: false }),
      phoneAiReasonKey({ ...state, hasAddress: true }),
    )
  }
})
