export const isNative = import.meta.env?.MODE === "native"

export const gatedFetch = (send, base) => async (input, options) => {
  const url = new URL(input?.url ?? input, base)
  if (
    url.protocol === base.protocol &&
    url.host === base.host &&
    url.pathname.startsWith("/api/")
  ) {
    return new Response(null, { status: 503 })
  }
  return send(input, options)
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
