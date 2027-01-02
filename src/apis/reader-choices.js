import { authenticatedHeaders, baseRequest, isJson } from "@/apis/reading-signals"
import { authState } from "@/store/authState"
import { getAuthSessionKey } from "@/utils/auth"
import { ChoicesRefusal } from "@/utils/choices-sync"
import { READING_SIGNALS_BASE_PATH } from "@/utils/reading-signals"

// The reader's choices on their server (ADR 0006), in the service that keeps the reading signals.
const TIMEOUT_MS = 20_000
// The browser lets a page that is going away send this much at most (64 KiB).
const MAX_KEEPALIVE_BYTES = 60 * 1024
const REFUSALS = new Set(["erased", "resync"])

/** `isMissing`: the server answered, and it does not offer this. */
class ChoicesRequestError extends Error {
  constructor(status, isMissing) {
    super(`The choices were not exchanged (${status})`)
    this.status = status
    this.isMissing = isMissing
  }
}

/** @param {AbortSignal} [signal] also ends the request; without `any` it runs on, and nobody listens */
const withTimeout = (signal) => {
  const timeout = AbortSignal.timeout(TIMEOUT_MS)
  return signal && typeof AbortSignal.any === "function"
    ? AbortSignal.any([signal, timeout])
    : timeout
}

const post = async (path, body, signal) => {
  const { headers, sessionKey } = authenticatedHeaders()
  const payload = JSON.stringify(body)
  const response = await fetch(`${READING_SIGNALS_BASE_PATH}${path}`, {
    ...baseRequest,
    method: "POST",
    headers: { ...headers, "Content-Type": "application/json" },
    body: payload,
    // Leaving for another app: the request outlives the page, which the other device relies on.
    keepalive:
      globalThis.document?.visibilityState === "hidden" &&
      new TextEncoder().encode(payload).length <= MAX_KEEPALIVE_BYTES,
    signal: withTimeout(signal),
  })
  if (getAuthSessionKey(authState.get()) !== sessionKey) {
    throw new Error("The session changed")
  }
  if (response.status === 409 && isJson(response)) {
    const { error } = await response.json()
    if (REFUSALS.has(error)) {
      throw new ChoicesRefusal(error)
    }
  }
  if (!response.ok || !isJson(response)) {
    // An older service says 404, an older route 403, and with neither the app itself answers, in HTML.
    const isMissing = response.ok || response.status === 403 || response.status === 404
    throw new ChoicesRequestError(response.status, isMissing)
  }
  return response.json()
}

export const sendChoices = (request, signal) => post("/v1/choices/sync", request, signal)
export const eraseChoices = () => post("/v1/choices/reset", {})
