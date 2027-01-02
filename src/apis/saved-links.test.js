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
globalThis.__testFeeds = []
globalThis.__testCategories = [{ id: 1, title: "Tecnologia" }]
globalThis.fetch = (...args) =>
  fetchImplementation ? fetchImplementation(...args) : nativeFetch(...args)
const moduleMocks = {
  "@/routes":
    'const router = { state: { location: { pathname: "/", search: "", hash: "" } }, navigate: async () => {} }; export default router',
  "@/store/authState": "export const authState = { get: () => globalThis.__testAuthState }",
  "@/store/dataState":
    "export const getDataSessionRevision = () => globalThis.__testDataSessionRevision; export const catalogFeedsState = { get: () => globalThis.__testFeeds }; export const catalogCategoriesState = { get: () => globalThis.__testCategories }",
  "@/utils/auth":
    'export default () => true; export const getAuthHeaders = () => ({}); export const getAuthSessionKey = (auth) => JSON.stringify(auth); export const getSafeAuthErrorDetails = (error) => ({ message: error?.message ?? String(error ?? "Unknown error"), status: error?.status ?? error?.response?.status })',
  "@/utils/session": "export const endRefusedSession = () => {}",
  "./entries":
    "export const getEntry = async (id) => globalThis.__testGetEntry(id); export const getOriginalContent = async (id, options) => globalThis.__testFetchContent(id, options); export const setEntriesStarred = async (ids, starred) => globalThis.__testStarEntry(ids, starred)",
}

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (moduleMocks[specifier]) {
      return {
        shortCircuit: true,
        url: `data:text/javascript,${encodeURIComponent(moduleMocks[specifier])}`,
      }
    }
    let target = null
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

const { createSavedLinksHolder, importSavedLink, saveSharedLink } = await import("./saved-links")
const { SAVED_LINKS_FEED_URL } = await import("@/utils/saved-links")

const bodyOf = (options) => {
  const body = options?.body
  return typeof body === "string" ? JSON.parse(body) : body
}

test("the import call carries the story and answers 201 as new, 200 as already there", async () => {
  const requests = []
  fetchImplementation = async (request, options) => {
    requests.push({ url: String(request), method: options.method, body: bodyOf(options) })
    if (String(request).endsWith("/entries/import") && options.method === "POST") {
      return Response.json(
        { id: 77 },
        { status: Number(options.headers?.["x-test-status"] ?? 201) },
      )
    }
    return Response.json({}, { status: 404 })
  }
  try {
    const created = await importSavedLink(9, {
      url: "https://example.org/a",
      title: "A page",
      status: "unread",
      starred: true,
    })
    assert.deepEqual(created, { alreadyThere: false, entryId: 77 })
    assert.deepEqual(requests[0], {
      url: "https://example.invalid/v1/feeds/9/entries/import",
      method: "POST",
      body: { url: "https://example.org/a", title: "A page", status: "unread", starred: true },
    })
  } finally {
    fetchImplementation = null
  }
})

test("the import call reports 200 as already there and 400 as a refusal with status", async () => {
  try {
    fetchImplementation = async () => Response.json({ id: 77 }, { status: 200 })
    assert.deepEqual(await importSavedLink(9, { url: "https://example.org/a" }), {
      alreadyThere: true,
      entryId: 77,
    })
    fetchImplementation = async () =>
      Response.json({ error_message: "tombstoned" }, { status: 400 })
    await assert.rejects(importSavedLink(9, { url: "https://example.org/a" }), (error) => {
      assert.equal(error.name, "SafeRequestError")
      assert.equal(error.status, 400)
      return true
    })
  } finally {
    fetchImplementation = null
  }
})

test("the holder is created paused in the first folder, at this repository's feed address", async () => {
  const requests = []
  fetchImplementation = async (request, options) => {
    requests.push({ url: String(request), method: options.method, body: bodyOf(options) })
    return Response.json({ feed_id: 9 }, { status: 201 })
  }
  try {
    assert.deepEqual(await createSavedLinksHolder(1), { feed_id: 9 })
    assert.deepEqual(requests, [
      {
        url: "https://example.invalid/v1/feeds",
        method: "POST",
        body: { feed_url: SAVED_LINKS_FEED_URL, category_id: 1, disabled: true },
      },
    ])
  } finally {
    fetchImplementation = null
  }
})

// Each scenario runs under its own server, so the module's one-runner-per-sign-in memo gives it a
// fresh holder-creation slot.
const useServer = (name) => {
  globalThis.__testAuthState = {
    server: `https://${name}.example.invalid`,
    token: "fixture",
    username: "",
    password: "",
  }
}

test("saveSharedLink with no holder: create, import, fetch the text, in that order", async () => {
  useServer("absent")
  globalThis.__testFeeds = []
  globalThis.__testCategories = [{ id: 1, title: "Tecnologia" }]
  const requests = []
  fetchImplementation = async (request, options) => {
    requests.push(`${options.method ?? "GET"} ${String(request)}`)
    const url = String(request)
    if (url.endsWith("/v1/feeds")) {
      return options.method === "POST"
        ? Response.json({ feed_id: 9 }, { status: 201 })
        : Response.json([])
    }
    if (url.endsWith("/entries/import")) {
      return Response.json({ id: 55 }, { status: 201 })
    }
    return Response.json({ error_message: "unhandled" }, { status: 404 })
  }
  globalThis.__testFetchContent = async (id, options) => {
    requests.push(`STUB fetch-content ${id} ${JSON.stringify(options)}`)
    return { content: "<p>text</p>" }
  }
  try {
    const result = await saveSharedLink({ url: "https://example.org/a?x=1", title: "A page" })
    assert.deepEqual(result, { outcome: "saved", entryId: 55 })
    assert.deepEqual(requests, [
      // The server says that there is no holder; the offline copy is not asked.
      "GET https://absent.example.invalid/v1/feeds",
      "POST https://absent.example.invalid/v1/feeds",
      "POST https://absent.example.invalid/v1/feeds/9/entries/import",
      'STUB fetch-content 55 {"save":true}',
    ])
  } finally {
    fetchImplementation = null
  }
})

test("saveSharedLink with the holder already there: no creation call", async () => {
  useServer("present")
  globalThis.__testFeeds = [{ id: 9, feed_url: SAVED_LINKS_FEED_URL, disabled: true }]
  const requests = []
  fetchImplementation = async (request, options) => {
    requests.push(`${options.method ?? "GET"} ${String(request)}`)
    if (String(request).endsWith("/entries/import")) {
      return Response.json({ id: 55 }, { status: 201 })
    }
    return Response.json({ error_message: "unhandled" }, { status: 404 })
  }
  globalThis.__testFetchContent = async (id, options) => {
    requests.push(`STUB fetch-content ${id} ${JSON.stringify(options)}`)
    return { content: "<p>text</p>" }
  }
  try {
    const result = await saveSharedLink({ url: "https://example.org/a", title: "" })
    assert.deepEqual(result, { outcome: "saved", entryId: 55 })
    assert.deepEqual(requests, [
      "POST https://present.example.invalid/v1/feeds/9/entries/import",
      'STUB fetch-content 55 {"save":true}',
    ])
  } finally {
    fetchImplementation = null
  }
})

test("saveSharedLink twice at the same moment with no holder: one creation, two imports", async () => {
  useServer("race")
  globalThis.__testFeeds = []
  const posts = []
  fetchImplementation = async (request, options) => {
    const url = String(request)
    if (url.endsWith("/v1/feeds") && options.method === "POST") {
      posts.push(bodyOf(options))
      return Response.json({ feed_id: 9 }, { status: 201 })
    }
    if (url.endsWith("/v1/feeds")) {
      return Response.json([])
    }
    if (url.endsWith("/entries/import")) {
      posts.push(bodyOf(options))
      return Response.json({ id: posts.length + 54 }, { status: 201 })
    }
    return Response.json({ error_message: "unhandled" }, { status: 404 })
  }
  globalThis.__testFetchContent = async () => ({ content: "<p>text</p>" })
  try {
    const [first, second] = await Promise.all([
      saveSharedLink({ url: "https://example.org/a", title: "" }),
      saveSharedLink({ url: "https://example.org/b", title: "" }),
    ])
    assert.equal(first.outcome, "saved")
    assert.equal(second.outcome, "saved")
    assert.equal(posts.length, 3)
    assert.deepEqual(posts[0], { feed_url: SAVED_LINKS_FEED_URL, category_id: 1, disabled: true })
    assert.deepEqual(
      posts.slice(1).map((body) => body.url),
      ["https://example.org/a", "https://example.org/b"],
    )
  } finally {
    fetchImplementation = null
  }
})

test("saveSharedLink answers: already saved stars when needed, without text, removed, refused", async () => {
  useServer("answers")
  globalThis.__testFeeds = [{ id: 9, feed_url: SAVED_LINKS_FEED_URL, disabled: true }]
  let importStatus = 200
  fetchImplementation = async (request, options) => {
    if (String(request).endsWith("/entries/import")) {
      return Response.json({ id: 55 }, { status: importStatus })
    }
    if (String(request).endsWith("/v1/feeds")) {
      return Response.json(globalThis.__testFeeds)
    }
    return Response.json({ error_message: "unhandled" }, { status: 404 })
  }
  const stubs = []
  globalThis.__testGetEntry = async (id) => {
    stubs.push(`getEntry ${id}`)
    return { id, starred: false }
  }
  globalThis.__testStarEntry = async (ids, starred) => {
    stubs.push(`star ${JSON.stringify(ids)} ${starred}`)
  }
  globalThis.__testFetchContent = async (id) => {
    stubs.push(`fetchContent ${id}`)
    if (importStatus === 201) {
      throw Object.assign(new Error("no connection"), {
        name: "SafeRequestError",
        category: "network",
      })
    }
    return { content: "<p>text</p>" }
  }
  try {
    // Already there, not starred: it gets starred, no text fetch.
    assert.deepEqual(await saveSharedLink({ url: "https://example.org/a", title: "T" }), {
      outcome: "already-saved",
      entryId: 55,
    })
    assert.deepEqual(stubs, ["getEntry 55", "star [55] true"])
    // New, but the text does not come.
    importStatus = 201
    stubs.length = 0
    assert.deepEqual(await saveSharedLink({ url: "https://example.org/b", title: "" }), {
      outcome: "saved-without-text",
      entryId: 55,
    })
    assert.deepEqual(stubs, ["fetchContent 55"])
    // Removed before: 400 on the import.
    importStatus = 400
    assert.deepEqual(await saveSharedLink({ url: "https://example.org/c", title: "" }), {
      outcome: "removed",
    })
    // Refused outright: the save rejects so the sheet can offer Try again.
    importStatus = 500
    await assert.rejects(saveSharedLink({ url: "https://example.org/d", title: "" }), {
      status: 500,
    })
  } finally {
    fetchImplementation = null
  }
})
