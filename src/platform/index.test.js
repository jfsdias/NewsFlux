import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import test from "node:test"

import { externalLink, gatedFetch, goBack, isNative, offlineBestEffortKey } from "./runtime.js" // eslint-disable-line import/extensions

const base = new URL("https://reader.invalid/")
const textKey = (native) => offlineBestEffortKey(native).replace("settings.", "")
test("web defaults to ordinary browser behavior", () => {
  assert.equal(isNative, false)
})
test("only the web mentions a browser for downloaded articles", async () => {
  assert.equal(offlineBestEffortKey(), "settings.offline_storage_best_effort")
  for (const locale of ["en-US", "pt-BR"]) {
    const file = new URL(`../locales/${locale}.json`, import.meta.url)
    const { settings } = JSON.parse(await readFile(file))
    assert.match(settings[textKey(false)], /browser|navegador/iu)
    assert.doesNotMatch(settings[textKey(true)], /browser|navegador/iu)
  }
})
test("external web destinations leave the reader, nothing else does", () => {
  const urls = []
  for (const value of [
    "/all",
    "ftp://example.invalid",
    "javascript:void(0)",
    "https://reader.invalid/all",
    "https://example.invalid/",
    // eslint-disable-next-line unicorn/prefer-https -- old feeds still publish plain links
    "http://old.example.invalid/story",
  ]) {
    externalLink(value, base, ({ url }) => urls.push(url))
  }
  // eslint-disable-next-line unicorn/prefer-https -- old feeds still publish plain links
  assert.deepEqual(urls, ["https://example.invalid/", "http://old.example.invalid/story"])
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
