/* eslint import/extensions: off -- Native Node ESM tests require explicit file extensions. */
import assert from "node:assert/strict"
import { registerHooks } from "node:module"
import { test } from "node:test"

// The same specifier shim the other utils tests use: src/utils/auth.js imports
// "validator/lib/isURL" without an extension, which plain Node ESM does not resolve.
const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "validator/lib/isURL") {
      return nextResolve("validator/lib/isURL.js", context)
    }
    return nextResolve(specifier, context)
  },
})

const {
  default: isValidAuth,
  hasProvisionedApiKey,
  isLegacyPasswordAuth,
} = await import("./auth.js")

hooks.deregister()

test("accepts a server address whose host has no dot (QA-009)", () => {
  for (const server of ["http://localhost:8081", "http://miniflux:8080"]) {
    assert.equal(isValidAuth({ server, token: "token" }), true, server)
    assert.equal(isLegacyPasswordAuth({ server, username: "reader", password: "pw" }), true)
  }
})

test("still rejects what is not a server address", () => {
  const rejected = ["miniflux", "http://", "not a url", "http://not a url", ""]
  // No dot is needed, but the protocol still has to be a web one.
  for (const server of [...rejected, "javascript:alert(1)", "data:text/html,x", "ws://miniflux"]) {
    assert.equal(isValidAuth({ server, token: "token" }), false, server)
    assert.equal(isLegacyPasswordAuth({ server, username: "reader", password: "pw" }), false)
  }
})

test("the server's AI takes a pasted key in the phone app only", () => {
  const pasted = { server: "https://miniflux.example", token: "key", apiKeyId: null }
  assert.equal(hasProvisionedApiKey(pasted), false)
  assert.equal(hasProvisionedApiKey({ ...pasted, apiKeyId: 9 }), true)
  assert.equal(hasProvisionedApiKey(pasted, true), true)
  // A password is never sent to it.
  assert.equal(hasProvisionedApiKey({ username: "reader", password: "pw" }, true), false)
})
