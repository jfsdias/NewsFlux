import assert from "node:assert/strict"
import test from "node:test"

// Node's direct test runner requires the extension; Vite resolves the same module.
// eslint-disable-next-line import/extensions
const api = await import("./discover-api.js")
const {
  buildHeadlinesQuery,
  discoverHeadlinesEndpoint,
  getDiscoverHeadlines,
  isDiscoverBuildEnabled,
} = api

const ENDPOINT = "/api/discover/v1/headlines"
const auth = { server: "https://miniflux.example.test", token: "synthetic-key" }

const jsonResponse = (body, { status = 200, type = "application/json; charset=utf-8" } = {}) => ({
  ok: status >= 200 && status < 300,
  status,
  headers: { get: (name) => (name.toLowerCase() === "content-type" ? type : null) },
  json: async () => body,
})

test("Discover is on only when the build flag is exactly 1", () => {
  assert.equal(discoverHeadlinesEndpoint(ENDPOINT, "1"), ENDPOINT)
  for (const configured of [undefined, "", "0", "true", " 1", "1 "]) {
    assert.equal(discoverHeadlinesEndpoint(ENDPOINT, configured), null, String(configured))
  }
  assert.equal(discoverHeadlinesEndpoint(), null)
  assert.equal(isDiscoverBuildEnabled(), false)
})

test("the query carries editions only for World", () => {
  assert.equal(
    buildHeadlinesQuery({ region: "BR", topic: "TOP", editions: ["US"] }),
    "region=BR&topic=TOP",
  )
  assert.equal(
    buildHeadlinesQuery({ region: "WORLD", topic: "SPORTS", editions: ["US", "PT"] }),
    "region=WORLD&topic=SPORTS&editions=US%2CPT",
  )
  assert.equal(
    buildHeadlinesQuery({ region: "WORLD", topic: "TOP", editions: [] }),
    "region=WORLD&topic=TOP",
  )
})

test("headlines are fetched same-origin with the Miniflux key and no cookies", async () => {
  const calls = []
  const result = await getDiscoverHeadlines(
    { region: "WORLD", topic: "TOP", editions: ["US"] },
    {
      auth,
      endpoint: ENDPOINT,
      fetchImpl: async (url, init) => {
        calls.push({ url, init })
        return jsonResponse({ items: [], fetched_at: "2026-12-10T21:45:00Z", stale: false })
      },
    },
  )
  assert.deepEqual(result, { items: [], fetchedAt: "2026-12-10T21:45:00.000Z", stale: false })
  assert.equal(calls.length, 1)
  assert.equal(calls[0].url, `${ENDPOINT}?region=WORLD&topic=TOP&editions=US`)
  assert.equal(calls[0].init.method, "GET")
  assert.equal(calls[0].init.mode, "same-origin")
  assert.equal(calls[0].init.credentials, "omit")
  assert.equal(calls[0].init.redirect, "error")
  assert.deepEqual(calls[0].init.headers, {
    "X-Miniflux-API-Key": "synthetic-key",
    "X-NewsFlux-Miniflux-Server": "https://miniflux.example.test",
  })
})

test("without the flag, a key or a JSON answer, nothing is shown as headlines", async () => {
  const neverFetch = async () => assert.fail("must not fetch")
  await assert.rejects(
    getDiscoverHeadlines({ region: "BR", topic: "TOP" }, { auth, fetchImpl: neverFetch }),
    { reason: "disabled" },
  )
  await assert.rejects(
    getDiscoverHeadlines(
      { region: "BR", topic: "TOP" },
      { auth: { server: auth.server, token: "" }, endpoint: ENDPOINT, fetchImpl: neverFetch },
    ),
    { reason: "api_key_required" },
  )
  await assert.rejects(
    getDiscoverHeadlines(
      { region: "BR", topic: "TOP" },
      { auth, endpoint: ENDPOINT, fetchImpl: async () => jsonResponse({}, { status: 401 }) },
    ),
    { reason: "http", status: 401 },
  )
  await assert.rejects(
    getDiscoverHeadlines(
      { region: "BR", topic: "TOP" },
      { auth, endpoint: ENDPOINT, fetchImpl: async () => jsonResponse({}, { type: "text/html" }) },
    ),
    { reason: "not_json" },
  )
})
