import assert from "node:assert/strict"
import test from "node:test"

import { getContentErrorActions, shouldResetContentBoundary } from "./content-error-boundary.js" // eslint-disable-line import/extensions -- Node ESM tests require the explicit extension.

test("CONTENT_BOUNDARY_RESETS_ONLY_WHEN_FAILED_AND_KEY_CHANGED", () => {
  assert.equal(
    shouldResetContentBoundary({ hasError: true, previousResetKey: "a", resetKey: "b" }),
    true,
  )
  assert.equal(
    shouldResetContentBoundary({ hasError: true, previousResetKey: "a", resetKey: "a" }),
    false,
  )
  assert.equal(
    shouldResetContentBoundary({ hasError: false, previousResetKey: "a", resetKey: "b" }),
    false,
  )
})

test("CONTENT_BOUNDARY_OFFERS_OPEN_ORIGINAL_ONLY_FOR_WEB_LINKS", () => {
  assert.deepEqual(getContentErrorActions("https://example.com/story"), {
    originalUrl: "https://example.com/story",
    canRetry: true,
  })
  assert.equal(getContentErrorActions("javascript:alert(1)").originalUrl, null)
  assert.equal(getContentErrorActions().originalUrl, null)
  assert.equal(getContentErrorActions("").canRetry, true)
})
