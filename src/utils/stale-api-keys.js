// Ids of Miniflux API keys this installation created that may still exist on the server: the key
// of a session that ended without a sign-out (a 401, an unsupported server version) or whose
// revocation failed. The next password sign-in to the same account deletes them (D8 in
// docs/PWA_ARCHITECTURE.md), so keys do not pile up. Only ids are kept (never a token or a
// secret), at most STALE_API_KEY_LIMIT, the oldest dropped first.

import { normalizeApiKeyId } from "@/store/authState"

export const STALE_API_KEYS_STORAGE_KEY = "newsflux_stale_api_key_ids"
export const STALE_API_KEY_LIMIT = 5

const canonicalServer = (server) => {
  if (typeof server !== "string" || !server.trim()) {
    return ""
  }
  try {
    const parsed = new URL(server.trim())
    return `${parsed.origin}${parsed.pathname.replace(/\/+$/, "")}`
  } catch {
    return server.trim().replace(/\/+$/, "")
  }
}

const accountOf = (server, username) => {
  const canonical = canonicalServer(server)
  return canonical && typeof username === "string" && username ? { canonical, username } : null
}

const isEntry = (entry) =>
  Boolean(entry) &&
  typeof entry.server === "string" &&
  entry.server !== "" &&
  typeof entry.username === "string" &&
  entry.username !== "" &&
  normalizeApiKeyId(entry.apiKeyId) !== null

export const readStaleApiKeys = (storage = globalThis.localStorage) => {
  try {
    const parsed = JSON.parse(storage?.getItem(STALE_API_KEYS_STORAGE_KEY) ?? "[]")
    return Array.isArray(parsed)
      ? parsed
          .filter((entry) => isEntry(entry))
          .map(({ server, username, apiKeyId }) => ({
            server,
            username,
            apiKeyId: normalizeApiKeyId(apiKeyId),
          }))
          .slice(-STALE_API_KEY_LIMIT)
      : []
  } catch {
    return []
  }
}

const writeStaleApiKeys = (entries, storage) => {
  try {
    if (entries.length === 0) {
      storage?.removeItem(STALE_API_KEYS_STORAGE_KEY)
    } else {
      storage?.setItem(
        STALE_API_KEYS_STORAGE_KEY,
        JSON.stringify(entries.slice(-STALE_API_KEY_LIMIT)),
      )
    }
  } catch {
    // Storage full or unavailable: the key stays on the server, as before this list existed.
  }
}

/**
 * Remembers the key of a session that is ending without its key being revoked. `auth` is the
 * stored auth; a session without an installation key (a pasted token, a legacy password) adds
 * nothing.
 */
export const rememberStaleApiKey = (auth, storage = globalThis.localStorage) => {
  const apiKeyId = normalizeApiKeyId(auth?.apiKeyId)
  const account = accountOf(auth?.server, auth?.username)
  if (apiKeyId === null || account === null) {
    return
  }
  const entries = readStaleApiKeys(storage).filter((entry) => entry.apiKeyId !== apiKeyId)
  entries.push({ server: account.canonical, username: account.username, apiKeyId })
  writeStaleApiKeys(entries, storage)
}

export const forgetStaleApiKey = (apiKeyId, storage = globalThis.localStorage) => {
  const id = normalizeApiKeyId(apiKeyId)
  const entries = readStaleApiKeys(storage)
  const kept = entries.filter((entry) => entry.apiKeyId !== id)
  if (kept.length !== entries.length) {
    writeStaleApiKeys(kept, storage)
  }
}

/** The remembered key ids of one account, never `exceptId` (the key just created). */
export const staleApiKeyIdsFor = (
  { server, username, exceptId },
  storage = globalThis.localStorage,
) => {
  const account = accountOf(server, username)
  const except = normalizeApiKeyId(exceptId)
  if (account === null) {
    return []
  }
  return readStaleApiKeys(storage)
    .filter(
      (entry) =>
        entry.server === account.canonical &&
        entry.username === account.username &&
        entry.apiKeyId !== except,
    )
    .map(({ apiKeyId }) => apiKeyId)
}
