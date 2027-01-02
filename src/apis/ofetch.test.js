import assert from "node:assert/strict"
import { existsSync } from "node:fs"
import { registerHooks } from "node:module"
import path from "node:path"
import { beforeEach, test } from "node:test"
import { fileURLToPath, pathToFileURL } from "node:url"

const sourceRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const SERVER = "https://reader.example.com"
const TOKEN = "fixture-token-value"

let fetchImplementation = null
const fetchCalls = []
const navigations = []
let clearedSessions = 0

globalThis.__testAuthState = { server: SERVER, token: TOKEN, username: "", password: "" }
globalThis.__testDataSessionRevision = 0
globalThis.__testNavigations = navigations
globalThis.__testClearSession = () => {
  clearedSessions += 1
}
globalThis.fetch = async (input, init = {}) => {
  fetchCalls.push({ input, init })
  return fetchImplementation(input, init)
}

const moduleMocks = {
  "@/routes":
    'const router = { state: { location: { pathname: "/feeds", search: "?a=1", hash: "#top" } }, navigate: async (...args) => { globalThis.__testNavigations.push(args) } }; export default router',
  "@/store/authState": "export const authState = { get: () => globalThis.__testAuthState }",
  "@/store/dataState":
    "export const getDataSessionRevision = () => globalThis.__testDataSessionRevision",
  "@/utils/session": "export const endRefusedSession = () => globalThis.__testClearSession()",
}

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (moduleMocks[specifier]) {
      return {
        shortCircuit: true,
        url: `data:text/javascript,${encodeURIComponent(moduleMocks[specifier])}`,
      }
    }
    if (specifier === "validator/lib/isURL") {
      return nextResolve("validator/lib/isURL.js", context)
    }
    let target = null
    if (specifier.startsWith("@/")) {
      target = path.resolve(sourceRoot, specifier.slice(2))
    } else if (
      (specifier.startsWith("./") || specifier.startsWith("../")) &&
      context.parentURL?.startsWith(pathToFileURL(sourceRoot).href) &&
      !path.extname(specifier)
    ) {
      target = path.resolve(path.dirname(fileURLToPath(context.parentURL)), specifier)
    }
    if (target) {
      if (!path.extname(target)) {
        const jsTarget = `${target}.js`
        target = existsSync(jsTarget) ? jsTarget : `${target}.jsx`
      }
      if (existsSync(target)) {
        return nextResolve(pathToFileURL(target).href, context)
      }
    }
    return nextResolve(specifier, context)
  },
})

const { default: apiClient, applyRawMutationRetryPolicy } = await import("./ofetch.js") // eslint-disable-line import/extensions -- Node ESM tests require the explicit extension.

const loggedErrors = []
console.error = (...args) => {
  loggedErrors.push(args)
}

const headerOf = (call, name) => new Headers(call.init.headers).get(name)
const urlOf = (call) => String(call.input?.url ?? call.input)

beforeEach(() => {
  fetchImplementation = null
  fetchCalls.length = 0
  navigations.length = 0
  loggedErrors.length = 0
  clearedSessions = 0
  globalThis.__testDataSessionRevision = 0
  globalThis.__testAuthState = { server: SERVER, token: TOKEN, username: "", password: "" }
})

test("OFETCH_SENDS_TOKEN_HEADER_TO_THE_CONFIGURED_SERVER", async () => {
  fetchImplementation = async () => Response.json({ ok: true })

  assert.deepEqual(await apiClient.get("/v1/me"), { ok: true })

  assert.equal(fetchCalls.length, 1)
  assert.equal(urlOf(fetchCalls[0]), `${SERVER}/v1/me`)
  assert.equal(headerOf(fetchCalls[0], "X-Auth-Token"), TOKEN)
  assert.equal(headerOf(fetchCalls[0], "Authorization"), null)
})

test("OFETCH_FALLS_BACK_TO_BASIC_AUTH_WITHOUT_A_TOKEN", async () => {
  globalThis.__testAuthState = { server: SERVER, token: "", username: "alice", password: "s3cret" }
  fetchImplementation = async () => Response.json({})

  await apiClient.get("/v1/me")

  assert.equal(headerOf(fetchCalls[0], "Authorization"), `Basic ${btoa("alice:s3cret")}`)
  assert.equal(headerOf(fetchCalls[0], "X-Auth-Token"), null)
})

test("OFETCH_REJECTS_INVALID_AUTH_BEFORE_ANY_NETWORK_REQUEST", async () => {
  globalThis.__testAuthState = { server: "", token: "", username: "", password: "" }
  fetchImplementation = async () => Response.json({})

  await assert.rejects(apiClient.get("/v1/me", { retry: false }), (error) => {
    assert.equal(error.name, "SafeRequestError")
    assert.equal(error.category, "network")
    return true
  })
  assert.equal(fetchCalls.length, 0)
})

test("OFETCH_DISCARDS_RESPONSES_WHEN_THE_SESSION_CHANGED_MID_REQUEST", async () => {
  fetchImplementation = async () => {
    globalThis.__testDataSessionRevision += 1
    return Response.json({ secret: "previous-account-data" })
  }

  await assert.rejects(apiClient.get("/v1/entries", { retry: false }), (error) => {
    assert.equal(error.name, "SafeRequestError")
    assert.equal(error.message, "Request failed")
    return true
  })
})

test("OFETCH_CLEARS_THE_SESSION_AND_REDIRECTS_TO_LOGIN_ON_401", async () => {
  fetchImplementation = async () => new Response("denied", { status: 401 })

  await assert.rejects(apiClient.get("/v1/me", { retry: false }), (error) => {
    assert.equal(error.category, "authentication")
    assert.equal(error.status, 401)
    return true
  })

  assert.equal(clearedSessions, 1)
  assert.deepEqual(navigations, [["/login", { replace: true, state: { from: "/feeds?a=1#top" } }]])
})

test("OFETCH_DOES_NOT_LOG_OUT_FOR_A_401_FROM_A_STALE_SESSION", async () => {
  fetchImplementation = async () => {
    globalThis.__testAuthState = { ...globalThis.__testAuthState, token: "another-token" }
    return new Response("denied", { status: 401 })
  }

  await assert.rejects(apiClient.get("/v1/me", { retry: false }))

  assert.equal(clearedSessions, 0)
  assert.equal(navigations.length, 0)
})

test("OFETCH_MAPS_HTTP_FAILURES_TO_SAFE_ERRORS_WITHOUT_LEAKING_DETAILS", async () => {
  const cases = [
    [403, "forbidden"],
    [404, "http"],
    [429, "rate-limited"],
    [503, "server"],
  ]
  for (const [status, category] of cases) {
    fetchImplementation = async () =>
      Response.json({ error_message: `leaked ${TOKEN}` }, { status })

    await assert.rejects(apiClient.get("/v1/entries", { retry: false }), (error) => {
      assert.equal(error.name, "SafeRequestError")
      assert.equal(error.category, category)
      assert.equal(error.status, status)
      assert.equal(error.message, "Request failed")
      return true
    })
  }
  assert.ok(!JSON.stringify(loggedErrors).includes(TOKEN))
})

test("OFETCH_GET_RETRIES_THREE_TIMES_ON_RETRYABLE_STATUS_THEN_FAILS", async () => {
  fetchImplementation = async () => new Response("down", { status: 503 })

  await assert.rejects(apiClient.get("/v1/entries"), (error) => error.status === 503)

  assert.equal(fetchCalls.length, 4)
})

test("OFETCH_GET_RECOVERS_WHEN_A_RETRY_SUCCEEDS", async () => {
  let attempts = 0
  fetchImplementation = async () => {
    attempts += 1
    return attempts < 3 ? new Response("busy", { status: 502 }) : Response.json({ ok: true })
  }

  assert.deepEqual(await apiClient.get("/v1/entries"), { ok: true })
  assert.equal(fetchCalls.length, 3)
})

test("OFETCH_MUTATIONS_ARE_NOT_RETRIED_BY_DEFAULT", async () => {
  fetchImplementation = async () => new Response("down", { status: 500 })

  await assert.rejects(apiClient.post("/v1/feeds", { feed_url: "https://example.com/rss" }))
  await assert.rejects(apiClient.put("/v1/entries", { status: "read" }))
  await assert.rejects(apiClient.raw("/v1/entries/1", { method: "DELETE" }))
  await assert.rejects(apiClient.raw("/v1/entries/1", { method: "PATCH" }))

  assert.equal(fetchCalls.length, 4)
  assert.equal(fetchCalls[0].init.method, "POST")
  assert.equal(fetchCalls[0].init.body, JSON.stringify({ feed_url: "https://example.com/rss" }))
  assert.equal(fetchCalls[1].init.method, "PUT")
})

test("OFETCH_RAW_RETRY_POLICY_ONLY_DISABLES_RETRIES_FOR_MUTATING_METHODS", () => {
  assert.deepEqual(applyRawMutationRetryPolicy({ method: "post" }), {
    method: "post",
    retry: false,
  })
  assert.deepEqual(applyRawMutationRetryPolicy({ method: "DELETE", retry: 2 }), {
    method: "DELETE",
    retry: 2,
  })
  assert.deepEqual(applyRawMutationRetryPolicy({ method: "GET" }), { method: "GET" })
  assert.deepEqual(applyRawMutationRetryPolicy(), {})
})

test("OFETCH_NETWORK_FAILURES_BECOME_SAFE_NETWORK_ERRORS", async () => {
  fetchImplementation = async () => {
    throw new TypeError(`fetch failed for ${SERVER}`)
  }

  await assert.rejects(apiClient.get("/v1/me", { retry: false }), (error) => {
    assert.equal(error.name, "SafeRequestError")
    assert.equal(error.category, "network")
    assert.equal(error.status, undefined)
    assert.ok(!error.message.includes(SERVER))
    return true
  })
  assert.ok(!JSON.stringify(loggedErrors).includes(SERVER))
})

test("OFETCH_PASSES_THE_ABORT_SIGNAL_THROUGH_AND_DOES_NOT_RETRY_ABORTS", async () => {
  const controller = new AbortController()
  fetchImplementation = (_input, init) =>
    new Promise((_resolve, reject) => {
      init.signal.addEventListener("abort", () => reject(init.signal.reason), { once: true })
    })

  const request = apiClient.get("/v1/entries", { signal: controller.signal })
  await new Promise((resolve) => setTimeout(resolve, 0))
  controller.abort(new DOMException("Aborted", "AbortError"))

  await assert.rejects(request, (error) => {
    assert.equal(error.name, "SafeRequestError")
    assert.equal(error.category, "network")
    return true
  })
  assert.equal(fetchCalls.length, 1)
})

test("OFETCH_TIMEOUT_ABORTS_A_HANGING_REQUEST", async () => {
  fetchImplementation = (_input, init) =>
    new Promise((_resolve, reject) => {
      init.signal.addEventListener("abort", () => reject(init.signal.reason), { once: true })
    })

  await assert.rejects(apiClient.get("/v1/entries", { retry: false, timeout: 20 }), (error) => {
    assert.equal(error.name, "SafeRequestError")
    assert.equal(error.category, "network")
    return true
  })
  assert.equal(fetchCalls.length, 1)
})
