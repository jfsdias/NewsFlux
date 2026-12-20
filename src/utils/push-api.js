// Client for the owner-only Web Push sidecar (ADR 0003), under /api/push on the same origin.
// Same authentication as the story-candidate and reading-signals clients: the caller's Miniflux
// API key and server travel in headers. The contract is frozen:
//   GET    /api/push/v1/key           -> {"publicKey":"<base64url P-256>"}
//   PUT    /api/push/v1/subscription  {"endpoint","keys":{"p256dh","auth"}} -> 204
//   DELETE /api/push/v1/subscription  {"endpoint"}                          -> 204
//   POST   /api/push/v1/test          {"endpoint"}                          -> 202 (429 rate-limited)

export const PUSH_KEY_ENDPOINT = "/api/push/v1/key"
export const PUSH_SUBSCRIPTION_ENDPOINT = "/api/push/v1/subscription"
export const PUSH_TEST_ENDPOINT = "/api/push/v1/test"

// A real Origin header is required: under the page's no-referrer policy browsers send
// `Origin: null` for these requests, which the service refuses, so the referrer policy is relaxed.
const baseRequest = {
  mode: "same-origin",
  credentials: "omit",
  cache: "no-store",
  redirect: "error",
  referrerPolicy: "strict-origin",
}

const authHeaders = (auth) => {
  if (!auth?.token || !auth?.server) {
    throw new Error("Web push requires a Miniflux API key")
  }
  return { "X-Miniflux-API-Key": auth.token, "X-NewsFlux-Miniflux-Server": auth.server }
}

// `status` lets the caller tell a rate-limited test push (429) from other failures.
export class PushApiError extends Error {
  constructor(message, status) {
    super(message)
    this.name = "PushApiError"
    this.status = status
  }
}

const requireFetch = (fetchImpl) => {
  if (typeof fetchImpl !== "function") {
    throw new TypeError("Web push requires fetch")
  }
}

// Exactly PushSubscription.toJSON() minus expirationTime, as the contract requires.
export const subscriptionToPushJSON = (subscription) => {
  const json = typeof subscription?.toJSON === "function" ? subscription.toJSON() : subscription
  const endpoint = json?.endpoint
  const keys = json?.keys
  if (
    typeof endpoint !== "string" ||
    !endpoint ||
    typeof keys?.p256dh !== "string" ||
    typeof keys?.auth !== "string"
  ) {
    throw new TypeError("Web push needs a subscription with an endpoint and keys")
  }
  return { endpoint, keys: { p256dh: keys.p256dh, auth: keys.auth } }
}

export const getPushPublicKey = async ({ fetchImpl = globalThis.fetch, signal, auth } = {}) => {
  requireFetch(fetchImpl)
  const response = await fetchImpl(PUSH_KEY_ENDPOINT, {
    ...baseRequest,
    method: "GET",
    headers: authHeaders(auth),
    signal,
  })
  if (!response?.ok) {
    throw new PushApiError(
      `Fetching the push key failed with HTTP ${response?.status ?? "unknown"}`,
      response?.status,
    )
  }
  const payload = await response.json()
  if (typeof payload?.publicKey !== "string" || !payload.publicKey) {
    throw new TypeError("The push key response has no publicKey")
  }
  return payload.publicKey
}

export const putPushSubscription = async (
  subscription,
  { fetchImpl = globalThis.fetch, signal, auth } = {},
) => {
  requireFetch(fetchImpl)
  const response = await fetchImpl(PUSH_SUBSCRIPTION_ENDPOINT, {
    ...baseRequest,
    method: "PUT",
    headers: { ...authHeaders(auth), "content-type": "application/json" },
    body: JSON.stringify(subscriptionToPushJSON(subscription)),
    signal,
  })
  if (!response?.ok) {
    throw new PushApiError(
      `Saving the push subscription failed with HTTP ${response?.status ?? "unknown"}`,
      response?.status,
    )
  }
}

export const deletePushSubscription = async (
  endpoint,
  { fetchImpl = globalThis.fetch, signal, auth } = {},
) => {
  requireFetch(fetchImpl)
  if (typeof endpoint !== "string" || !endpoint) {
    throw new TypeError("Web push needs the subscription endpoint")
  }
  const response = await fetchImpl(PUSH_SUBSCRIPTION_ENDPOINT, {
    ...baseRequest,
    method: "DELETE",
    headers: { ...authHeaders(auth), "content-type": "application/json" },
    body: JSON.stringify({ endpoint }),
    signal,
  })
  if (!response?.ok) {
    throw new PushApiError(
      `Deleting the push subscription failed with HTTP ${response?.status ?? "unknown"}`,
      response?.status,
    )
  }
}

// 202 means the test push was accepted; 429 means rate-limited (error.status === 429).
export const sendPushTest = async (
  endpoint,
  { fetchImpl = globalThis.fetch, signal, auth } = {},
) => {
  requireFetch(fetchImpl)
  if (typeof endpoint !== "string" || !endpoint) {
    throw new TypeError("Web push needs the subscription endpoint")
  }
  const response = await fetchImpl(PUSH_TEST_ENDPOINT, {
    ...baseRequest,
    method: "POST",
    headers: { ...authHeaders(auth), "content-type": "application/json" },
    body: JSON.stringify({ endpoint }),
    signal,
  })
  if (!response?.ok) {
    throw new PushApiError(
      `Sending the test notification failed with HTTP ${response?.status ?? "unknown"}`,
      response?.status,
    )
  }
}
