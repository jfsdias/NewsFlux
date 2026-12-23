import assert from "node:assert/strict"
import { existsSync } from "node:fs"
import { registerHooks } from "node:module"
import path from "node:path"
import { test } from "node:test"
import { fileURLToPath, pathToFileURL } from "node:url"

const sourceRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
let fetchImplementation = null
const nativeFetch = globalThis.fetch
globalThis.__testAuthState = {
  server: "https://example.invalid",
  token: "fixture",
  username: "",
  password: "",
}
globalThis.__testDataSessionRevision = 0
globalThis.fetch = (...args) =>
  fetchImplementation ? fetchImplementation(...args) : nativeFetch(...args)
const moduleMocks = {
  "@/routes":
    'const router = { state: { location: { pathname: "/", search: "", hash: "" } }, navigate: async () => {} }; export default router',
  "@/store/authState": "export const authState = { get: () => globalThis.__testAuthState }",
  "@/store/contentState": "export const contentState = { get: () => ({ filterDate: null }) }",
  "@/store/dataState":
    "export const getDataSessionRevision = () => globalThis.__testDataSessionRevision; export const isEntryScopeFullyVisible = () => false",
  "@/store/settingsState":
    'export const getSettings = (key) => key === "updateContentOnFetch" ? globalThis.__updateContentOnFetch : false',
  "@/utils/constants":
    "export const ENTRY_UPDATE_BATCH_SIZE = 1; export const MAX_ENTRIES_PER_PAGE = 20; export const MAX_ENTRY_IDS_PER_PAGE = 100",
  "@/utils/date":
    "export const get24HoursAgoTimestamp = () => 0; export const getDayEndTimestamp = () => 0; export const getTimestamp = () => 0",
  "@/utils/entry-id-batches": "export const updateEntryIdsInBatches = async () => ({})",
  "@/utils/home-entry-request":
    "export const buildHomeEntryRequest = () => ({}); export const buildHomeRecentReadRequest = () => ({}); export const buildPanoramaEntriesRequest = () => ({}); export const buildPanoramaUnreadIdsRequest = () => ({})",
  "@/utils/auth":
    'export default () => true; export const getAuthHeaders = () => ({}); export const getSafeAuthErrorDetails = (error) => ({ message: error?.message ?? String(error ?? "Unknown error"), status: error?.status ?? error?.response?.status })',
  "@/utils/session": "export const clearSession = () => {}",
}

registerHooks({
  resolve(specifier, context, nextResolve) {
    let target = null
    if (moduleMocks[specifier]) {
      return {
        shortCircuit: true,
        url: `data:text/javascript,${encodeURIComponent(moduleMocks[specifier])}`,
      }
    }
    if (specifier.startsWith("@/")) {
      target = path.resolve(sourceRoot, specifier.slice(2))
    } else if (
      (specifier.startsWith("./") || specifier.startsWith("../")) &&
      context.parentURL?.startsWith("file:") &&
      !path.extname(specifier)
    ) {
      target = path.resolve(path.dirname(fileURLToPath(context.parentURL)), specifier)
    }

    if (target) {
      if (!path.extname(target)) {
        const jsTarget = `${target}.js`
        const jsxTarget = `${target}.jsx`
        target = existsSync(jsTarget) ? jsTarget : jsxTarget
      }
      if (existsSync(target)) {
        return nextResolve(pathToFileURL(target).href, context)
      }
    }

    return nextResolve(specifier, context)
  },
})

Object.defineProperty(globalThis, "localStorage", {
  configurable: true,
  value: {
    getItem: () => null,
    removeItem: () => {},
    setItem: () => {},
  },
})

const [
  { default: apiClient },
  { deleteFeed, discoverFeeds, getFeeds, updateFeed },
  { getAllEntries, getEntry, getOriginalContent, saveEntryContent },
  { takeRecentSnapshot },
] = await Promise.all([
  import("./ofetch"),
  import("./feeds"),
  import("./entries"),
  import("./offline-snapshot"),
])

const validEntryResponse = (overrides = {}) => ({
  id: 42,
  status: "unread",
  starred: false,
  title: "Example",
  content: "<p>Example</p>",
  feed: { id: 3, category: null },
  ...overrides,
})

test("entry API rejects malformed and mismatched HTTP 200 payloads as safe response errors", async () => {
  try {
    for (const response of [
      {},
      validEntryResponse({ id: 43 }),
      validEntryResponse({ feed: null }),
      validEntryResponse({ status: undefined }),
      validEntryResponse({ starred: undefined }),
    ]) {
      fetchImplementation = async () => Response.json(response)

      await assert.rejects(getEntry(42), (error) => {
        assert.equal(error.name, "SafeRequestError")
        assert.equal(error.category, "invalid-response")
        assert.equal(error.status, 200)
        assert.equal(error.message, "Invalid server response")
        return true
      })
    }
  } finally {
    fetchImplementation = null
  }
})

test("entry API accepts nullable and empty article fields while validating list members", async () => {
  try {
    const entry = validEntryResponse({ title: null, content: "" })
    fetchImplementation = async () => Response.json(entry)
    assert.deepEqual(await getEntry(42), entry)

    fetchImplementation = async () =>
      Response.json({
        total: 2,
        entries: [validEntryResponse(), { ...validEntryResponse(), starred: undefined }],
      })
    const page = await getAllEntries()
    assert.deepEqual(page.entries, [validEntryResponse()])
    assert.equal(page.skippedCount, 1)
    assert.equal(page.consumedCount, 2)
  } finally {
    fetchImplementation = null
  }
})

test("late Miniflux response from a previous session is discarded after logout or account switch", async () => {
  let resolveFetch
  fetchImplementation = () =>
    new Promise((resolve) => {
      resolveFetch = resolve
    })
  const pending = apiClient.get("/v1/me")

  await new Promise((resolve) => setTimeout(resolve, 0))
  globalThis.__testAuthState = {
    server: "https://other.example",
    token: "other-session-fixture",
    username: "other-user",
    password: "",
  }
  globalThis.__testDataSessionRevision += 1
  resolveFetch(Response.json({ id: 7, username: "former-user", is_admin: true }))

  try {
    await assert.rejects(pending)
  } finally {
    fetchImplementation = null
    globalThis.__testAuthState = {
      server: "https://example.invalid",
      token: "fixture",
      username: "",
      password: "",
    }
    globalThis.__testDataSessionRevision = 0
  }
})

test("mutating requests are not replayed after a transport failure", async () => {
  let attempts = 0
  let simulatedProviderApplications = 0
  fetchImplementation = async () => {
    attempts += 1
    simulatedProviderApplications += 1
    if (attempts === 1) {
      throw new TypeError("connection reset after provider applied the request")
    }
    return new Response(null, { status: 204 })
  }

  let requestError = null
  try {
    await apiClient.post("/v1/feeds", { feed_url: "https://example.test/feed.xml" })
  } catch (error) {
    requestError = error
  } finally {
    fetchImplementation = null
  }

  assert.equal(attempts, 1)
  assert.equal(simulatedProviderApplications, 1)
  assert.ok(requestError instanceof Error)
})

const runAfterOneTransportFailure = async (request) => {
  let attempts = 0
  fetchImplementation = async () => {
    attempts += 1
    if (attempts === 1) {
      throw new TypeError("connection reset after provider applied the request")
    }
    return new Response(null, { status: 204 })
  }

  let requestError = null
  try {
    await request()
  } catch (error) {
    requestError = error
  } finally {
    fetchImplementation = null
  }

  return { attempts, requestError }
}

test("PUT mutations are not replayed after a transport failure", async () => {
  const { attempts, requestError } = await runAfterOneTransportFailure(() =>
    apiClient.put("/v1/entries", { entry_ids: [3], status: "read" }),
  )

  assert.equal(attempts, 1)
  assert.ok(requestError instanceof Error)
})

test("raw DELETE mutations do not inherit a replaying retry policy", async () => {
  const { attempts, requestError } = await runAfterOneTransportFailure(() =>
    apiClient.raw("/v1/categories/4", { method: "DELETE" }),
  )

  assert.equal(attempts, 1)
  assert.ok(requestError instanceof Error)
})

test("raw mutation retry policy is explicit and allows deliberate opt-in", async () => {
  const { applyRawMutationRetryPolicy } = await import("./ofetch")

  assert.equal(typeof applyRawMutationRetryPolicy, "function")
  assert.deepEqual(applyRawMutationRetryPolicy({ method: "DELETE" }), {
    method: "DELETE",
    retry: false,
  })
  assert.deepEqual(applyRawMutationRetryPolicy({ method: "POST", retry: 2 }), {
    method: "POST",
    retry: 2,
  })
  assert.deepEqual(applyRawMutationRetryPolicy({ method: "GET" }), { method: "GET" })
})

test("raw mutation retry opt-in remains available when deliberate", async () => {
  const { attempts, requestError } = await runAfterOneTransportFailure(() =>
    apiClient.raw("/v1/categories/4", { method: "DELETE", retry: 1 }),
  )

  assert.equal(attempts, 2)
  assert.equal(requestError, null)
})

test("provider-updating original-content GET is not replayed after a lost response", async () => {
  globalThis.__updateContentOnFetch = true
  let attempts = 0
  let simulatedProviderUpdates = 0
  let requestedUrl = ""
  fetchImplementation = async (request, options) => {
    attempts += 1
    requestedUrl = String(request)
    assert.equal(options.method, "GET")
    simulatedProviderUpdates += 1
    throw new TypeError("connection reset after provider updated content")
  }

  let requestError = null
  try {
    await getOriginalContent(42)
  } catch (error) {
    requestError = error
  } finally {
    fetchImplementation = null
    globalThis.__updateContentOnFetch = false
  }

  assert.equal(
    requestedUrl,
    "https://example.invalid/v1/entries/42/fetch-content?update_content=true",
  )
  assert.equal(attempts, 1)
  assert.equal(simulatedProviderUpdates, 1)
  assert.ok(requestError instanceof Error)
})

test("non-updating original-content GET keeps safe transient retries", async () => {
  globalThis.__updateContentOnFetch = false
  let attempts = 0
  let requestedUrl = ""
  fetchImplementation = async (request) => {
    attempts += 1
    requestedUrl = String(request)
    if (attempts === 1) {
      throw new TypeError("temporary network failure")
    }
    return Response.json({ content: "original" })
  }

  try {
    const response = await getOriginalContent(42)
    assert.deepEqual(response, { content: "original" })
  } finally {
    fetchImplementation = null
  }

  assert.equal(requestedUrl, "https://example.invalid/v1/entries/42/fetch-content")
  assert.equal(attempts, 2)
})

test("an explicit save asks Miniflux to store the fetched content once, whatever the setting", async () => {
  globalThis.__updateContentOnFetch = false
  let attempts = 0
  let requestedUrl = ""
  fetchImplementation = async (request) => {
    attempts += 1
    requestedUrl = String(request)
    throw new TypeError("connection reset after provider updated content")
  }

  try {
    await assert.rejects(getOriginalContent(42, { save: true }))
  } finally {
    fetchImplementation = null
  }

  assert.equal(
    requestedUrl,
    "https://example.invalid/v1/entries/42/fetch-content?update_content=true",
  )
  assert.equal(attempts, 1)
})

test("saving the displayed content stores exactly that body once, without a second origin fetch", async () => {
  const requests = []
  fetchImplementation = async (request, options) => {
    requests.push({ url: String(request), method: options.method, body: options.body })
    throw new TypeError("connection reset after provider updated content")
  }

  try {
    await assert.rejects(saveEntryContent(42, "<p>The full article.</p>"))
  } finally {
    fetchImplementation = null
  }

  assert.equal(requests.length, 1, "a write is never replayed")
  assert.equal(requests[0].url, "https://example.invalid/v1/entries/42")
  assert.equal(requests[0].method, "PUT")
  // Only the content: Miniflux keeps the title, status and star as they are.
  assert.deepEqual(JSON.parse(requests[0].body), { content: "<p>The full article.</p>" })
})

test("saving the displayed content returns the entry Miniflux stored", async () => {
  fetchImplementation = async () =>
    Response.json(validEntryResponse({ content: "<p>Stored.</p>", reading_time: 3 }), {
      status: 201,
    })

  try {
    const entry = await saveEntryContent(42, "<p>Stored.</p>")
    assert.equal(entry.content, "<p>Stored.</p>")
    assert.equal(entry.reading_time, 3)
  } finally {
    fetchImplementation = null
  }
})

test("safe GET requests keep the transient transport retry", async () => {
  const { attempts, requestError } = await runAfterOneTransportFailure(() =>
    apiClient.get("/v1/feeds"),
  )

  assert.equal(attempts, 2)
  assert.equal(requestError, null)
})

test("discoverFeeds calls the Miniflux discovery endpoint with the website URL", async () => {
  let request
  const originalPost = apiClient.post
  apiClient.post = async (url, body) => {
    request = { url, body }
    return [{ url: "https://example.test/feed.xml", title: "Example", type: "rss" }]
  }

  try {
    const response = await discoverFeeds("https://example.test")
    assert.equal(request.url, "/v1/discover")
    assert.deepEqual(request.body, { url: "https://example.test" })
    assert.equal(response[0].url, "https://example.test/feed.xml")
  } finally {
    apiClient.post = originalPost
  }
})

test("discoverFeeds treats Miniflux 404 as no discovered feeds", async () => {
  const originalPost = apiClient.post
  apiClient.post = async () => {
    const error = new Error("Not Found")
    error.status = 404
    throw error
  }

  try {
    assert.deepEqual(await discoverFeeds("https://example.test"), [])
  } finally {
    apiClient.post = originalPost
  }
})

test("discoverFeeds rethrows errors other than Miniflux 404", async () => {
  const originalPost = apiClient.post
  const expectedError = Object.assign(new Error("Service unavailable"), { status: 503 })
  apiClient.post = async () => {
    throw expectedError
  }

  try {
    await assert.rejects(discoverFeeds("https://example.test"), (error) => error === expectedError)
  } finally {
    apiClient.post = originalPost
  }
})

test("deleteFeed uses one non-retried DELETE and preserves the provider response", async () => {
  let request
  const expectedResponse = { status: 204 }
  const originalRaw = apiClient.raw
  apiClient.raw = async (url, options) => {
    request = { url, options }
    return expectedResponse
  }

  try {
    assert.equal(await deleteFeed(140), expectedResponse)
    assert.deepEqual(request, {
      url: "/v1/feeds/140",
      options: { method: "DELETE", retry: false },
    })
  } finally {
    apiClient.raw = originalRaw
  }
})

test("deleteFeed treats Miniflux 404 as an already-absent success", async () => {
  const originalRaw = apiClient.raw
  apiClient.raw = async () => {
    throw Object.assign(new Error("Not Found"), { status: 404 })
  }

  try {
    const response = await deleteFeed(140)
    assert.ok(response instanceof Response)
    assert.equal(response.status, 204)
  } finally {
    apiClient.raw = originalRaw
  }
})

test("deleteFeed rethrows non-404 provider errors", async () => {
  const originalRaw = apiClient.raw
  const expectedError = Object.assign(new Error("Service unavailable"), { status: 503 })
  apiClient.raw = async () => {
    throw expectedError
  }

  try {
    await assert.rejects(deleteFeed(140), (error) => error === expectedError)
  } finally {
    apiClient.raw = originalRaw
  }
})

test("deleteFeed does not retry or swallow network failures", async () => {
  let request
  const originalRaw = apiClient.raw
  const networkError = new TypeError("Failed to fetch")
  apiClient.raw = async (url, options) => {
    request = { url, options }
    throw networkError
  }

  try {
    await assert.rejects(deleteFeed(140), (error) => error === networkError)
    assert.deepEqual(request, {
      url: "/v1/feeds/140",
      options: { method: "DELETE", retry: false },
    })
  } finally {
    apiClient.raw = originalRaw
  }
})

const captureUpdatePayload = async (newDetails) => {
  let request
  const originalPut = apiClient.put
  apiClient.put = async (url, body) => {
    request = { url, body }
    return { id: 71 }
  }

  try {
    await updateFeed(71, newDetails)
    return request
  } finally {
    apiClient.put = originalPut
  }
}

test("legacy partial feed edit never sends provider filtering-rule fields", async () => {
  const { body } = await captureUpdatePayload({ title: "Renamed feed" })

  assert.equal(Object.hasOwn(body, "blocklist_rules"), false)
  assert.equal(Object.hasOwn(body, "keeplist_rules"), false)
})

test("explicit blocklist value is sent byte-for-byte without a keeplist default", async () => {
  const rawBlocklist = String.raw`  ^https://example\.test/[a-z]+$\nsecond line  `
  const { body } = await captureUpdatePayload({ blocklistRules: rawBlocklist })

  assert.equal(body.blocklist_rules, rawBlocklist)
  assert.equal(Object.hasOwn(body, "keeplist_rules"), false)
})

test("explicit keeplist value is sent byte-for-byte without a blocklist default", async () => {
  const rawKeeplist = String.raw`  (local|world)\s+news  `
  const { body } = await captureUpdatePayload({ keeplistRules: rawKeeplist })

  assert.equal(body.keeplist_rules, rawKeeplist)
  assert.equal(Object.hasOwn(body, "blocklist_rules"), false)
})

test("explicit empty strings intentionally clear their corresponding provider rules", async () => {
  const blocklist = await captureUpdatePayload({ blocklistRules: "" })
  const keeplist = await captureUpdatePayload({ keeplistRules: "" })

  assert.equal(blocklist.body.blocklist_rules, "")
  assert.equal(Object.hasOwn(blocklist.body, "keeplist_rules"), false)
  assert.equal(keeplist.body.keeplist_rules, "")
  assert.equal(Object.hasOwn(keeplist.body, "blocklist_rules"), false)
})

test("advanced entry filtering fields are never serialized by updateFeed", async () => {
  const { body } = await captureUpdatePayload({
    blocklistRules: "^ad$",
    blockFilterEntryRules: "advanced block rule",
    keepFilterEntryRules: "advanced keep rule",
  })

  assert.equal(Object.hasOwn(body, "block_filter_entry_rules"), false)
  assert.equal(Object.hasOwn(body, "keep_filter_entry_rules"), false)
})

test("the offline sync can reuse a snapshot answer only from the last minute and the same sign-in", async () => {
  const feeds = [{ id: 1, title: "Alpha Tech" }]
  fetchImplementation = async () => Response.json(feeds)
  try {
    assert.equal(takeRecentSnapshot("/v1/categories"), undefined)
    assert.deepEqual(await getFeeds(), feeds)
    assert.deepEqual(takeRecentSnapshot("/v1/feeds"), feeds)
    assert.equal(takeRecentSnapshot("/v1/feeds", Date.now() + 61_000), undefined)

    const previousAuth = globalThis.__testAuthState
    globalThis.__testAuthState = { ...previousAuth, token: "another" }
    assert.equal(takeRecentSnapshot("/v1/feeds"), undefined)
    globalThis.__testAuthState = previousAuth
  } finally {
    fetchImplementation = null
  }
})

test("list retries a transient 503 before isolation", async () => {
  const limits = []
  try {
    fetchImplementation = async (url) => {
      limits.push(new URL(url).searchParams.get("limit"))
      return limits.length === 1
        ? new Response(null, { status: 503 })
        : Response.json({ total: 1, entries: [validEntryResponse()] })
    }
    const page = await getAllEntries("unread", { limit: 4 })
    assert.equal(page.entries.length, 1)
    assert.deepEqual(limits, ["4", "4"])
  } finally {
    fetchImplementation = null
  }
})

test("a transient probe failure retains the healthy half", async () => {
  let attempts = 0
  try {
    fetchImplementation = async (url) => {
      const query = new URL(url).searchParams
      if (query.get("limit") === "2") {
        return Response.json(null)
      }
      const id = Number(query.get("offset")) + 1
      if (id === 1) {
        attempts += 1
        if (attempts === 1) {
          throw new TypeError("temporary")
        }
      }
      return Response.json({ total: 2, entries: [validEntryResponse({ id })] })
    }
    const page = await getAllEntries("unread", { limit: 2 })
    assert.deepEqual(
      page.entries.map(({ id }) => id),
      [1, 2],
    )
    assert.equal(attempts, 2)
  } finally {
    fetchImplementation = null
  }
})
