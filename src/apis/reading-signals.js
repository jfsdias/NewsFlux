import { authState } from "@/store/authState"
import { getAuthSessionKey, hasProvisionedApiKey } from "@/utils/auth"
import { READING_SIGNALS_BASE_PATH } from "@/utils/reading-signals"
import { FLUSH_TIMEOUT_MS } from "@/utils/reading-signals-flush"

// Same-origin sidecar (ADR 0002). POST must carry a real Origin header: under the page's
// no-referrer policy browsers send `Origin: null`, which the service refuses.
/** @type {RequestInit} */
export const baseRequest = {
  mode: "same-origin",
  credentials: "omit",
  cache: "no-store",
  redirect: "error",
  referrerPolicy: "strict-origin",
}

export const authenticatedHeaders = () => {
  const auth = authState.get()
  if (!hasProvisionedApiKey(auth) || !auth.server) {
    throw new Error("Reading signals are unavailable")
  }
  return {
    sessionKey: getAuthSessionKey(auth),
    headers: { "X-Miniflux-API-Key": auth.token, "X-NewsFlux-Miniflux-Server": auth.server },
  }
}

export const isJson = (response) =>
  response.headers.get("content-type")?.toLowerCase().includes("application/json")

const PROBE_TIMEOUT_MS = 10_000

/**
 * Asked only when the user turns learning on: "ready"; "missing", this server does not have the
 * service (a missing route falls through to the app shell, HTML); or "unreachable", nobody
 * answered, which says nothing about the service.
 */
export const probeReadingSignals = async () => {
  const auth = authState.get()
  try {
    const response = await fetch(`${READING_SIGNALS_BASE_PATH}/healthz`, {
      ...baseRequest,
      // The service answers without the key. A proxy in front of the server may not.
      headers: hasProvisionedApiKey(auth) && auth.server ? authenticatedHeaders().headers : {},
      signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
    })
    if (response.status >= 500) {
      return "unreachable"
    }
    if (!response.ok || !isJson(response)) {
      return "missing"
    }
    const payload = await response.json()
    return payload?.status === "ok" ? "ready" : "missing"
  } catch {
    return "unreachable"
  }
}

// `status` lets the caller tell a batch the server will never accept (400) from a retryable failure.
class ReadingSignalsHttpError extends Error {
  constructor(status) {
    super("Reading signals were not accepted")
    this.status = status
  }
}

// `canSend` runs right before the request: the batch belongs to one account and must never go out
// with another account's credentials. `timeoutMs` aborts a request that never answers.
export const sendReadingSignals = async (
  batch,
  { keepalive = false, canSend = () => true, timeoutMs = FLUSH_TIMEOUT_MS } = {},
) => {
  const { headers, sessionKey } = authenticatedHeaders()
  if (!canSend()) {
    throw new Error("Reading signals account changed")
  }
  const controller = new AbortController()
  const timer = globalThis.setTimeout(() => controller.abort(), timeoutMs)
  try {
    const response = await fetch(`${READING_SIGNALS_BASE_PATH}/v1/signals`, {
      ...baseRequest,
      method: "POST",
      headers: { ...headers, "Content-Type": "application/json" },
      body: JSON.stringify(batch),
      keepalive,
      signal: controller.signal,
    })
    if (getAuthSessionKey(authState.get()) !== sessionKey) {
      throw new Error("Reading signals session changed")
    }
    if (!response.ok) {
      throw new ReadingSignalsHttpError(response.status)
    }
    if (!isJson(response)) {
      throw new Error("Reading signals were not accepted")
    }
    // The server skips rows it rejects and reports counts; any 2xx acknowledges the whole batch.
    const payload = await response.json()
    if (!Number.isInteger(payload?.accepted)) {
      throw new TypeError("Reading signals were not accepted")
    }
    return payload
  } finally {
    globalThis.clearTimeout(timer)
  }
}

export const resetReadingSignalsOnServer = async () => {
  const { headers } = authenticatedHeaders()
  const response = await fetch(`${READING_SIGNALS_BASE_PATH}/v1/signals/reset`, {
    ...baseRequest,
    method: "POST",
    headers,
  })
  if (!response.ok || !isJson(response)) {
    throw new Error("Reading signals could not be reset")
  }
  return response.json()
}

const getJson = async (path, failure, signal) => {
  const { headers, sessionKey } = authenticatedHeaders()
  const response = await fetch(`${READING_SIGNALS_BASE_PATH}${path}`, {
    ...baseRequest,
    method: "GET",
    headers,
    signal,
  })
  if (getAuthSessionKey(authState.get()) !== sessionKey) {
    throw new Error("Reading signals session changed")
  }
  if (!response.ok || !isJson(response)) {
    throw new Error(failure)
  }
  return response.json()
}

// NF-0904: read-only. Only called while learning is on and the page is open.
/** @param {{ signal?: AbortSignal }} [options] */
export const fetchReadingAffinity = ({ signal } = {}) =>
  getJson("/v1/affinity", "Your reading could not be loaded", signal)

/** @param {{ signal?: AbortSignal }} [options] */
export const fetchReadingExport = ({ signal } = {}) =>
  getJson("/v1/export", "Your reading could not be exported", signal)
