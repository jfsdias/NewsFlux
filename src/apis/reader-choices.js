import { authenticatedHeaders, baseRequest, isJson } from "@/apis/reading-signals"
import { authState } from "@/store/authState"
import { getAuthSessionKey } from "@/utils/auth"
import { ChoicesRefusal } from "@/utils/choices-sync"
import { READING_SIGNALS_BASE_PATH } from "@/utils/reading-signals"

// The reader's choices on their server (ADR 0006), in the service that keeps the reading signals.
const TIMEOUT_MS = 20_000
const REFUSALS = new Set(["erased", "resync"])

/** `isMissing`: the server answered, and it does not offer this. */
export class ChoicesRequestError extends Error {
  constructor(status, isMissing) {
    super(`The choices were not exchanged (${status})`)
    this.status = status
    this.isMissing = isMissing
  }
}

const post = async (path, body) => {
  const { headers, sessionKey } = authenticatedHeaders()
  const response = await fetch(`${READING_SIGNALS_BASE_PATH}${path}`, {
    ...baseRequest,
    method: "POST",
    headers: { ...headers, "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(TIMEOUT_MS),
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

export const sendChoices = (request) => post("/v1/choices/sync", request)
export const eraseChoices = () => post("/v1/choices/reset", {})
