import assert from "node:assert/strict"
import test from "node:test"

// Node's direct test runner requires the extension; Vite resolves the same module.
// eslint-disable-next-line import/extensions
const apiModule = await import("./push-api.js")
const {
  deletePushSubscription,
  getPushPublicKey,
  PUSH_KEY_ENDPOINT,
  PUSH_SUBSCRIPTION_ENDPOINT,
  PUSH_TEST_ENDPOINT,
  PushApiError,
  putPushSubscription,
  sendPushTest,
  subscriptionToPushJSON,
} = apiModule

const auth = { server: "https://miniflux.example", token: "synthetic-key" }

const recordingFetch =
  (response, calls) =>
  async (...args) => {
    calls.push(args)
    return response
  }

const noContent = { ok: true, status: 204 }
const accepted = { ok: true, status: 202 }

test("subscriptionToPushJSON is PushSubscription.toJSON() minus expirationTime", () => {
  const subscription = {
    endpoint: "https://push.example/sub/123",
    expirationTime: 1_767_225_600_000,
    toJSON: () => ({
      endpoint: subscription.endpoint,
      expirationTime: subscription.expirationTime,
      keys: { p256dh: "p256dh-key", auth: "auth-secret" },
    }),
  }
  assert.deepEqual(subscriptionToPushJSON(subscription), {
    endpoint: "https://push.example/sub/123",
    keys: { p256dh: "p256dh-key", auth: "auth-secret" },
  })
  assert.throws(() => subscriptionToPushJSON({ endpoint: "x", keys: {} }), TypeError)
  assert.throws(() => subscriptionToPushJSON(null), TypeError)
})

test("getPushPublicKey GETs the key with the Miniflux auth headers", async () => {
  const calls = []
  const fetchImpl = recordingFetch({ ok: true, json: async () => ({ publicKey: "BN isi" }) }, calls)

  const key = await getPushPublicKey({ fetchImpl, auth })

  assert.equal(key, "BN isi")
  assert.equal(calls.length, 1)
  assert.equal(calls[0][0], PUSH_KEY_ENDPOINT)
  assert.equal(calls[0][0], "/api/push/v1/key")
  assert.equal(calls[0][1].method, "GET")
  assert.equal(calls[0][1].mode, "same-origin")
  assert.equal(calls[0][1].credentials, "omit")
  assert.equal(calls[0][1].referrerPolicy, "strict-origin")
  assert.deepEqual(calls[0][1].headers, {
    "X-Miniflux-API-Key": "synthetic-key",
    "X-NewsFlux-Miniflux-Server": "https://miniflux.example",
  })
  assert.equal(calls[0][1].body, undefined)
})

test("getPushPublicKey rejects a response without publicKey", async () => {
  const fetchImpl = recordingFetch({ ok: true, json: async () => ({}) }, [])
  await assert.rejects(() => getPushPublicKey({ fetchImpl, auth }), TypeError)
})

test("putPushSubscription PUTs the subscription JSON to the same-origin endpoint", async () => {
  const calls = []
  const fetchImpl = recordingFetch(noContent, calls)
  const subscription = {
    endpoint: "https://push.example/sub/123",
    toJSON: () => ({
      endpoint: "https://push.example/sub/123",
      expirationTime: null,
      keys: { p256dh: "p256dh-key", auth: "auth-secret" },
    }),
  }

  await putPushSubscription(subscription, { fetchImpl, auth })

  assert.equal(calls.length, 1)
  assert.equal(calls[0][0], PUSH_SUBSCRIPTION_ENDPOINT)
  assert.equal(calls[0][0], "/api/push/v1/subscription")
  assert.equal(calls[0][1].method, "PUT")
  assert.deepEqual(calls[0][1].headers, {
    "content-type": "application/json",
    "X-Miniflux-API-Key": "synthetic-key",
    "X-NewsFlux-Miniflux-Server": "https://miniflux.example",
  })
  assert.deepEqual(JSON.parse(calls[0][1].body), {
    endpoint: "https://push.example/sub/123",
    keys: { p256dh: "p256dh-key", auth: "auth-secret" },
  })
})

test("deletePushSubscription sends DELETE with the endpoint in the body", async () => {
  const calls = []
  const fetchImpl = recordingFetch(noContent, calls)

  await deletePushSubscription("https://push.example/sub/123", { fetchImpl, auth })

  assert.equal(calls.length, 1)
  assert.equal(calls[0][0], "/api/push/v1/subscription")
  assert.equal(calls[0][1].method, "DELETE")
  assert.deepEqual(JSON.parse(calls[0][1].body), { endpoint: "https://push.example/sub/123" })
  assert.deepEqual(calls[0][1].headers["X-Miniflux-API-Key"], "synthetic-key")
})

test("sendPushTest POSTs the endpoint and accepts 202", async () => {
  const calls = []
  const fetchImpl = recordingFetch(accepted, calls)

  await sendPushTest("https://push.example/sub/123", { fetchImpl, auth })

  assert.equal(calls.length, 1)
  assert.equal(calls[0][0], PUSH_TEST_ENDPOINT)
  assert.equal(calls[0][0], "/api/push/v1/test")
  assert.equal(calls[0][1].method, "POST")
  assert.deepEqual(JSON.parse(calls[0][1].body), { endpoint: "https://push.example/sub/123" })
})

test("a rate-limited test push throws a PushApiError with status 429", async () => {
  const fetchImpl = recordingFetch({ ok: false, status: 429 }, [])
  const error = await sendPushTest("https://push.example/sub/123", { fetchImpl, auth }).catch(
    (error_) => error_,
  )
  assert.ok(error instanceof PushApiError)
  assert.equal(error.status, 429)
  assert.match(error.message, /429/u)
})

test("HTTP failures throw PushApiError with the status", async () => {
  const fetchImpl = recordingFetch({ ok: false, status: 503 }, [])
  const error = await getPushPublicKey({ fetchImpl, auth }).catch((error_) => error_)
  assert.ok(error instanceof PushApiError)
  assert.equal(error.status, 503)
})

test("the client refuses to call the sidecar without the Miniflux credential", async () => {
  let called = false
  const fetchImpl = async () => {
    called = true
    return noContent
  }
  await assert.rejects(() => getPushPublicKey({ fetchImpl }), /Miniflux API key/u)
  await assert.rejects(
    () => putPushSubscription({ endpoint: "e", keys: { p256dh: "p", auth: "a" } }, { fetchImpl }),
    /Miniflux API key/u,
  )
  await assert.rejects(() => deletePushSubscription("e", { fetchImpl }), /Miniflux API key/u)
  await assert.rejects(() => sendPushTest("e", { fetchImpl }), /Miniflux API key/u)
  assert.equal(called, false)
})
