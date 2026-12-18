/* eslint-disable unicorn/filename-case -- sits beside the PascalCase components it serves. */
import assert from "node:assert/strict"
import { existsSync } from "node:fs"
import { registerHooks } from "node:module"
import path from "node:path"
import test from "node:test"
import { fileURLToPath, pathToFileURL } from "node:url"

// Resolve the "@/..." alias for Node's direct test runner, the way the other alias-using suites do.
const sourceRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..")

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith("@/")) {
      const target = path.resolve(sourceRoot, specifier.slice(2))
      for (const candidate of [`${target}.js`, `${target}.jsx`]) {
        if (existsSync(candidate)) {
          return nextResolve(pathToFileURL(candidate).href)
        }
      }
    }
    return nextResolve(specifier, context)
  },
})

// Node's direct test runner requires the extension; Vite resolves the same module.
// eslint-disable-next-line import/extensions
const followedHostsModule = await import("./followed-hosts.js")
const {
  clearFollowedHosts,
  followedHostsStamp,
  FOLLOWED_HOSTS_STORAGE_KEY,
  MAX_FOLLOWED_HOSTS,
  readFollowedHosts,
  sanitizeFollowedHosts,
  writeFollowedHosts,
} = followedHostsModule

const createStorage = () => {
  const map = new Map()
  return {
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => map.set(key, String(value)),
    removeItem: (key) => map.delete(key),
    has: (key) => map.has(key),
  }
}

test("write then read returns the hosts, newest last, stamped with the session revision", () => {
  const storage = createStorage()
  const written = writeFollowedHosts(storage, 7, ["b.test", "a.test", "b.test"])
  assert.deepEqual(written, ["b.test", "a.test"])
  assert.deepEqual(readFollowedHosts(storage, 7), ["b.test", "a.test"])
  assert.deepEqual(JSON.parse(storage.getItem(FOLLOWED_HOSTS_STORAGE_KEY)).revision, 7)
  // A Set (what the component passes) works too.
  writeFollowedHosts(storage, 7, new Set(["x.test", "y.test"]))
  assert.deepEqual(readFollowedHosts(storage, 7), ["x.test", "y.test"])
})

test("read with another session revision clears the stamp and reads as empty", () => {
  const storage = createStorage()
  writeFollowedHosts(storage, 7, ["a.test"])
  assert.deepEqual(readFollowedHosts(storage, 8), [])
  assert.equal(storage.has(FOLLOWED_HOSTS_STORAGE_KEY), false)
  // A later write under the new revision is kept.
  writeFollowedHosts(storage, 8, ["c.test"])
  assert.deepEqual(readFollowedHosts(storage, 8), ["c.test"])
  assert.deepEqual(readFollowedHosts(storage, 7), [])
})

test("clear removes only the stamp of the given session", () => {
  const storage = createStorage()
  writeFollowedHosts(storage, 7, ["a.test"])
  clearFollowedHosts(storage, 8)
  assert.equal(storage.has(FOLLOWED_HOSTS_STORAGE_KEY), true)
  clearFollowedHosts(storage, 7)
  assert.equal(storage.has(FOLLOWED_HOSTS_STORAGE_KEY), false)
  assert.deepEqual(readFollowedHosts(storage, 7), [])
})

test("sanitize drops invalid hosts, normalises and dedupes", () => {
  assert.deepEqual(
    sanitizeFollowedHosts(["not a host", "https://www.Example.test/x", "example.test", "", null]),
    ["example.test"],
  )
  assert.deepEqual(sanitizeFollowedHosts(null), [])
  assert.deepEqual(sanitizeFollowedHosts("example.test"), [])
})

test("sanitize caps the list at MAX_FOLLOWED_HOSTS, keeping the newest", () => {
  const many = Array.from({ length: MAX_FOLLOWED_HOSTS + 10 }, (_, index) => `s${index}.test`)
  const sanitized = sanitizeFollowedHosts(["example.test", ...many])
  assert.equal(sanitized.length, MAX_FOLLOWED_HOSTS)
  // The cap keeps the newest hosts; the oldest fall off first.
  assert.equal(sanitized[0], "s10.test")
  assert.equal(sanitized.at(-1), `s${MAX_FOLLOWED_HOSTS + 9}.test`)
  assert.equal(new Set(sanitized).size, sanitized.length)
})

test("a corrupted or wrongly shaped stamp reads as empty and is replaced on write", () => {
  const storage = createStorage()
  storage.setItem(FOLLOWED_HOSTS_STORAGE_KEY, "{not json")
  assert.deepEqual(readFollowedHosts(storage, 3), [])
  storage.setItem(FOLLOWED_HOSTS_STORAGE_KEY, JSON.stringify({ hosts: ["a.test"] }))
  assert.deepEqual(readFollowedHosts(storage, 3), [])
  writeFollowedHosts(storage, 3, ["a.test"])
  assert.deepEqual(readFollowedHosts(storage, 3), ["a.test"])
})

test("a missing or throwing storage is a no-op", () => {
  assert.deepEqual(readFollowedHosts(null, 1), [])
  assert.deepEqual(writeFollowedHosts(undefined, 1, ["a.test"]), ["a.test"])
  const throwing = {
    getItem: () => {
      throw new Error("denied")
    },
    setItem: () => {
      throw new Error("denied")
    },
    removeItem: () => {
      throw new Error("denied")
    },
  }
  assert.deepEqual(readFollowedHosts(throwing, 1), [])
  clearFollowedHosts(throwing, 1)
  writeFollowedHosts(throwing, 1, ["a.test"])
})

test("another account on the same tab never inherits followed hosts after a reload", () => {
  const values = new Map()
  const storage = {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
  }
  // Neither account has a username: only the credential tells the two users apart.
  const accountA = followedHostsStamp({ server: "https://rss.example", token: "token-a" })
  const accountB = followedHostsStamp({ server: "https://rss.example", token: "token-b" })
  assert.notEqual(accountA, accountB)
  assert.ok(!accountA.includes("token-a"), "the stamp never carries the credential")
  writeFollowedHosts(storage, accountA, ["news.example"])
  assert.deepEqual(readFollowedHosts(storage, accountA), ["news.example"])
  assert.deepEqual(readFollowedHosts(storage, accountB), [])
  assert.deepEqual(readFollowedHosts(storage, accountA), [], "the other account's set was dropped")
})

test("without a known account nothing is persisted or read", () => {
  const values = new Map()
  const storage = {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
  }
  const stamp = followedHostsStamp({ server: "https://rss.example", token: "", username: "" })
  assert.equal(stamp, null)
  writeFollowedHosts(storage, stamp, ["news.example"])
  assert.equal(values.size, 0)
  assert.deepEqual(readFollowedHosts(storage, stamp), [])
})

test("the same account keeps its followed hosts across a reload and a new login", () => {
  const values = new Map()
  const storage = {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
  }
  const auth = { server: "https://rss.example", token: "token-a", username: "" }
  // Login bumps the in-memory session revision and a reload restarts it; the stamp ignores both.
  writeFollowedHosts(storage, followedHostsStamp(auth), ["news.example"])
  assert.deepEqual(readFollowedHosts(storage, followedHostsStamp({ ...auth })), ["news.example"])
})

test("a username without a password or token is not an identity", () => {
  assert.equal(
    followedHostsStamp({ server: "https://rss.example", username: "alice", password: "" }),
    null,
  )
})
