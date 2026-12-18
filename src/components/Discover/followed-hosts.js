/* eslint-disable unicorn/filename-case -- the Discover directory is PascalCase for its components; this plain-js helper lives beside them. */
/*
 * Hosts hidden from Discover because the user just followed them (ADR 0004). The set lives in
 * sessionStorage, stamped with the data session revision: it survives revisiting /discover in
 * this tab, and a stamp from another account or session is dropped on read. Pure and nearly
 * dependency-free so Node's test runner imports it directly.
 */
import { normalizeSourceHost } from "@/utils/discover"

export const FOLLOWED_HOSTS_STORAGE_KEY = "newsflux.discover.followedHosts"
export const MAX_FOLLOWED_HOSTS = 100

const readJson = (storage, key) => {
  try {
    const raw = storage?.getItem(key)
    return raw ? JSON.parse(raw) : null
  } catch {
    return null
  }
}

const writeJson = (storage, key, value) => {
  try {
    if (value === null) {
      storage?.removeItem(key)
    } else {
      storage?.setItem(key, JSON.stringify(value))
    }
  } catch {
    // Private mode or a full quota: the in-memory set still hides the source for this page.
  }
}

// A plain list of valid, unique hosts, newest last, capped at MAX_FOLLOWED_HOSTS.
export const sanitizeFollowedHosts = (value) => {
  if (!Array.isArray(value)) {
    return []
  }
  const hosts = []
  for (const item of value) {
    const host = normalizeSourceHost(item)
    if (host && !hosts.includes(host)) {
      hosts.push(host)
    }
  }
  return hosts.slice(-MAX_FOLLOWED_HOSTS)
}

// FNV-1a: a short, one-way fingerprint so the stamp never carries the credential itself.
const fingerprint = (text) => {
  let hash = 0x81_1c_9d_c5
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.codePointAt(index)
    hash = Math.imul(hash, 0x01_00_01_93) >>> 0
  }
  return hash.toString(36)
}

// The stamp a followed-hosts set is bound to: the signed-in account, as the server plus a one-way
// fingerprint of its credential (a token, or a username with its password). The username alone can
// be empty, and the data session revision restarts at 0 on every reload, so neither is part of it:
// the same account keeps its set across reloads, and another account never matches. Without a
// complete identity the stamp is null and nothing is persisted.
export const followedHostsStamp = (auth) => {
  const server = typeof auth?.server === "string" ? auth.server : ""
  const credential =
    auth?.token || (auth?.username && auth?.password ? `${auth.username}:${auth.password}` : "")
  if (!server || !credential) {
    return null
  }
  return JSON.stringify([server, fingerprint(credential)])
}

// The hosts hidden in this session. A stamp from another session (account switch) is removed and
// reads as empty, so one account's follows never hide another account's Discover.
export const readFollowedHosts = (storage, sessionRevision) => {
  if (sessionRevision === null) {
    return []
  }
  const stored = readJson(storage, FOLLOWED_HOSTS_STORAGE_KEY)
  if (!stored) {
    return []
  }
  if (stored.revision !== sessionRevision) {
    writeJson(storage, FOLLOWED_HOSTS_STORAGE_KEY, null)
    return []
  }
  return sanitizeFollowedHosts(stored.hosts)
}

// Stamps the set with the current session revision, replacing any stamp from an older one.
// Accepts an array or any iterable of hosts (a Set, for example).
export const writeFollowedHosts = (storage, sessionRevision, hosts) => {
  const list = typeof hosts === "string" || hosts == null ? [] : [...hosts]
  const sanitized = sanitizeFollowedHosts(list)
  if (sessionRevision === null) {
    return sanitized
  }
  writeJson(storage, FOLLOWED_HOSTS_STORAGE_KEY, { revision: sessionRevision, hosts: sanitized })
  return sanitized
}

// Removes the stamp only when it belongs to `sessionRevision`, so a stale clear never wipes a
// newer session's set.
export const clearFollowedHosts = (storage, sessionRevision) => {
  const stored = readJson(storage, FOLLOWED_HOSTS_STORAGE_KEY)
  if (stored && stored.revision === sessionRevision) {
    writeJson(storage, FOLLOWED_HOSTS_STORAGE_KEY, null)
  }
}
