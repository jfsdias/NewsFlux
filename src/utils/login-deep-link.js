// Sign-in links (`/login?server=…&token=…`) come from outside the app, so they never sign in on
// their own: the form is prefilled, the target host is shown, and the user has to tap Login.

const CREDENTIAL_PARAMS = ["server", "token", "username", "password"]
const LOOPBACK_HOSTNAMES = new Set(["localhost", "127.0.0.1", "[::1]"])

// "ok": https, or http on this device only. "insecure": http to any other host. "invalid": anything else.
export const getLoginServerTarget = (server) => {
  let url
  try {
    url = new URL(server)
  } catch {
    return { status: "invalid", host: "" }
  }
  if (url.username || url.password) {
    return { status: "invalid", host: url.host }
  }
  if (url.protocol === "https:") {
    return { status: "ok", host: url.host }
  }
  if (url.protocol === "http:") {
    return { status: LOOPBACK_HOSTNAMES.has(url.hostname) ? "ok" : "insecure", host: url.host }
  }
  return { status: "invalid", host: "" }
}

// Reads credential parameters from a login URL. Returns null when there are none; otherwise the
// values to prefill (only for an acceptable server), the target, and the URL without any of them.
// A password is never taken from a URL.
export const readLoginDeepLink = (href) => {
  const url = new URL(href)
  if (!CREDENTIAL_PARAMS.some((name) => url.searchParams.has(name))) {
    return null
  }

  const server = url.searchParams.get("server")?.trim() ?? ""
  const token = url.searchParams.get("token")?.trim() ?? ""
  const username = url.searchParams.get("username")?.trim() ?? ""
  for (const name of CREDENTIAL_PARAMS) {
    url.searchParams.delete(name)
  }
  const search = url.searchParams.size > 0 ? `?${url.searchParams}` : ""
  const cleanUrl = `${url.pathname}${search}${url.hash}`

  if (!server) {
    return { cleanUrl, fields: { username }, target: null }
  }
  const target = getLoginServerTarget(server)
  return {
    cleanUrl,
    fields: target.status === "ok" ? { server, token, username } : { username },
    target,
  }
}
