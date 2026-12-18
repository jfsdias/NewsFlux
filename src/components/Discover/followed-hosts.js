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

// The stamp a followed-hosts set is bound to: the data session revision plus the signed-in account.
// The revision alone restarts at 0 after a reload, so it cannot tell two accounts on one tab apart.
export const followedHostsStamp = (sessionRevision, server, username) =>
  JSON.stringify([sessionRevision, server ?? "", username ?? ""])

// The hosts hidden in this session. A stamp from another session (account switch) is removed and
// reads as empty, so one account's follows never hide another account's Discover.
export const readFollowedHosts = (storage, sessionRevision) => {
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
