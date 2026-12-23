export const isNative = import.meta.env?.MODE === "native"

/** An app has no tabs: there the original simply opens. */
export const openLinkLabel = isNative
  ? "reader_chrome.open_original"
  : "article_card.open_link_externally_tooltip"

/** The apps have no browser to remove the downloaded articles: the phone does. */
export const offlineBestEffortKey = (native = isNative) =>
  `settings.offline_storage_best_effort${native ? "_app" : ""}`

const RESPONSE_WITHOUT_BODY = new Set([101, 204, 205, 304])
const SERVICE_TIMEOUT_MS = 120_000

const abortError = (signal) =>
  signal.reason ?? new DOMException("The operation was aborted.", "AbortError")

/**
 * fetch for the bundled reader. Its own origin has no services, so `/api/...` goes through
 * `service` (the native bridge, which reaches the address the reader typed) or answers 503 without
 * leaving the phone. Everything else goes out as usual.
 *
 * @param {(request: { path: string, method: string, headers: Record<string, string>, body: string, timeoutMs: number }) => Promise<{ status: number, headers: Record<string, string>, body: string }> | null} [service]
 */
export const gatedFetch =
  (send, base, service = () => null) =>
  async (input, options) => {
    const url = new URL(input?.url ?? input, base)
    if (
      url.protocol !== base.protocol ||
      url.host !== base.host ||
      !url.pathname.startsWith("/api/")
    ) {
      return send(input, options)
    }
    const request = new Request(url, { ...options, signal: undefined, referrerPolicy: undefined })
    const signal = options?.signal ?? input?.signal
    if (signal?.aborted) {
      throw abortError(signal)
    }
    const answer = service({
      path: `${url.pathname}${url.search}`,
      method: request.method,
      headers: Object.fromEntries(request.headers),
      body: ["GET", "HEAD"].includes(request.method) ? "" : await request.text(),
      timeoutMs: SERVICE_TIMEOUT_MS,
    })
    if (!answer) {
      return new Response(null, { status: 503 })
    }
    const aborted = signal
      ? new Promise((_resolve, reject) => {
          signal.addEventListener("abort", () => reject(abortError(signal)), { once: true })
        })
      : null
    let result
    try {
      result = await (aborted ? Promise.race([answer, aborted]) : answer)
    } catch (error) {
      if (signal?.aborted) {
        throw error
      }
      // The reader treats this like any request that got no answer.
      throw new TypeError("Load failed", { cause: error })
    }
    return new Response(RESPONSE_WITHOUT_BODY.has(result.status) ? null : result.body, {
      status: result.status,
      headers: result.headers,
    })
  }

export const goBack = (history, leave) => (history.state?.idx > 0 ? history.back() : leave())

export const externalLink = (value, base, launch) => {
  const url = new URL(value, base)
  // The system browser takes plain http links too; the reader itself only talks HTTPS.
  if (!["http:", "https:"].includes(url.protocol) || url.origin === base.origin) {
    return false
  }
  void launch({ url: url.href })
  return true
}
