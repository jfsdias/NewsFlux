import assert from "node:assert/strict"
import test from "node:test"

import { externalLink, gatedFetch, goBack, isNative } from "./runtime.js" // eslint-disable-line import/extensions

const base = new URL("https://reader.invalid/")
test("web defaults to ordinary browser behavior", () => {
  assert.equal(isNative, false)
})
test("only external HTTPS destinations leave the reader", () => {
  const urls = []
  for (const value of [
    "/all",
    "ftp://example.invalid",
    "javascript:void(0)",
    "https://example.invalid/",
  ]) {
    externalLink(value, base, ({ url }) => urls.push(url))
  }
  assert.deepEqual(urls, ["https://example.invalid/"])
})
test("sheet and route history precede leaving Android", () => {
  const actions = []
  for (const idx of [2, 1, 0]) {
    goBack({ state: { idx }, back: () => actions.push("back") }, () => actions.push("leave"))
  }
  assert.deepEqual(actions, ["back", "back", "leave"])
})
test("optional services never reach the transport", async () => {
  const sent = []
  const request = gatedFetch((url) => sent.push(url), base)
  for (const service of ["ai", "push", "reading-signals", "discover", "story-candidates"]) {
    const response = await request(`/api/${service}`)
    assert.equal(response.status, 503)
  }
  await request("/v1/me")
  assert.deepEqual(sent, ["/v1/me"])
})
