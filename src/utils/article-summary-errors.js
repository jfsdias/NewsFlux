// Maps Summary API error codes to a message the reader can act on. The code itself is
// shown next to the message so a failure can be diagnosed without browser dev tools.
const MESSAGE_BY_CODE = {
  NOT_AUTHORIZED: "error_session",
  HOST_NOT_AUTHORIZED: "error_session",
  HTTPS_REQUIRED: "error_session",
  UNAUTHENTICATED: "error_session",
  SUMMARY_BUSY: "error_busy",
  MODEL_NO_CREDIT: "error_no_credit",
  MODEL_KEY_REFUSED: "error_key_refused",
  STALE_SNAPSHOT: "error_stale",
  MODEL_OUTPUT_INVALID: "error_model_output",
  ENTRY_NOT_ACCESSIBLE: "error_entry",
  MINIFLUX_UNAVAILABLE: "error_miniflux",
  REQUEST_TOO_LARGE: "error_request",
  INVALID_REQUEST: "error_request",
  INVALID_JSON: "error_request",
  INVALID_RESPONSE: "error_request",
  NETWORK: "error_network",
  CATALOG_UNAVAILABLE: "error_catalog",
}
// The model's account at its provider is the reason: only another model can answer.
const ACCOUNT_FAILURE_CODES = new Set(["MODEL_NO_CREDIT", "MODEL_KEY_REFUSED"])
export const isAccountFailure = (code) => ACCOUNT_FAILURE_CODES.has(code)

// The phone's own AI (docs/native-bridge.md).
const DEVICE_MESSAGE_BY_CODE = {
  DEVICE_SAME_LANGUAGE: "error_same_language",
  DEVICE_UNSUPPORTED_LANGUAGE: "error_unsupported_language",
}

const DEVICE_SUMMARY_CODES = new Set(["BLOCKED", "BUSY", "LIMIT", "LANGUAGE", "BACKGROUND"])

// The phone's own codes add nothing to the plain sentence; server codes help diagnose it.
export const shownErrorCode = (code) => (code && !code.startsWith("DEVICE_") ? code : null)

// The address the reader opened NewsFlux at is not one the server accepts: only that address fixes it.
const ADDRESS_CODES = new Set(["HOST_NOT_AUTHORIZED", "HTTPS_REQUIRED"])

const summaryErrorMessageKey = (code) => {
  if (code?.startsWith("DEVICE_")) {
    const reason = code.slice("DEVICE_".length)
    return `article_intelligence.device_error_${DEVICE_SUMMARY_CODES.has(reason) ? reason.toLowerCase() : "unavailable"}`
  }
  if (ADDRESS_CODES.has(code)) {
    return "article_intelligence.error_address"
  }
  return `article_intelligence.${MESSAGE_BY_CODE[code] ?? "error"}`
}

// The same causes for the on-tap AI tasks (Essentials briefing, translation), worded for them.
export const aiTaskErrorMessageKey = (code) =>
  `ai_tasks.${MESSAGE_BY_CODE[code] ?? DEVICE_MESSAGE_BY_CODE[code] ?? "error"}`

// A thrown request: an HTTP status from the model catalog names the cause; anything else is
// the network (fetch itself failed) or an unreadable catalog.
export const requestErrorCode = (error) => {
  if (error?.status === 401 || error?.status === 403) {
    return "UNAUTHENTICATED"
  }
  if (Number.isInteger(error?.status)) {
    return "CATALOG_UNAVAILABLE"
  }
  return error?.name === "TypeError" && error?.message !== "Model catalog is unavailable"
    ? "NETWORK"
    : "CATALOG_UNAVAILABLE"
}

export default summaryErrorMessageKey
