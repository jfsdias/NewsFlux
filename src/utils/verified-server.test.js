import assert from "node:assert/strict"
import { existsSync } from "node:fs"
import { registerHooks } from "node:module"
import path from "node:path"
import { beforeEach, test } from "node:test"
import { fileURLToPath, pathToFileURL } from "node:url"

const sourceRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "@/utils/miniflux-compatibility") {
      const source =
        "export const checkMinifluxCompatibility = (...args) => globalThis.__check(...args)"
      return { shortCircuit: true, url: `data:text/javascript,${encodeURIComponent(source)}` }
    }
    if (specifier === "validator/lib/isURL") {
      return nextResolve("validator/lib/isURL.js", context)
    }
    const base = specifier.startsWith("@/")
      ? path.resolve(sourceRoot, specifier.slice(2))
      : specifier.startsWith(".") &&
        context.parentURL?.startsWith(pathToFileURL(sourceRoot).href) &&
        path.resolve(path.dirname(fileURLToPath(context.parentURL)), specifier)
    if (base && !path.extname(base) && existsSync(`${base}.js`)) {
      return nextResolve(pathToFileURL(`${base}.js`).href, context)
    }
    if (base && existsSync(base)) {
      return nextResolve(pathToFileURL(base).href, context)
    }
    return nextResolve(specifier, context)
  },
})

const storage = new Map()
Object.defineProperty(globalThis, "localStorage", {
  configurable: true,
  value: {
    getItem: (key) => storage.get(key) ?? null,
    setItem: (key, value) => storage.set(key, String(value)),
    removeItem: (key) => storage.delete(key),
  },
})

const { openOnVerifiedServer } = await import(new URL("verified-server.js", import.meta.url))
const { recallSession } = await import(new URL("session-memory.js", import.meta.url))
const { clearSession, startSession } = await import(new URL("session-state.js", import.meta.url))
const { rememberWaitingChanges } = await import(new URL("offline/waiting-hint.js", import.meta.url))
const { dataState, resetData } = await import(new URL("../store/dataState.js", import.meta.url))

const AUTH = { server: "https://news.example", token: "a-key", username: "", password: "" }
const OTHER = { ...AUTH, server: "https://other.example", token: "another-key" }
const USER = { id: 4, username: "ana" }

const breathe = () => new Promise((resolve) => setTimeout(resolve))

// The next visit: what was on the screen is gone, what is kept beside the sign-in is not.
const openAgain = () => {
  resetData()
  const { promise, resolve, reject } = Promise.withResolvers()
  globalThis.__check = () => promise
  openOnVerifiedServer()
  return { answer: resolve, fail: reject }
}

beforeEach(() => {
  clearSession()
  storage.clear()
  startSession(AUTH, "2.3.2", { ...USER, is_admin: true })
})

test("the next visit starts from the server and the account of the last one", async () => {
  const { answer } = openAgain()
  assert.equal(dataState.get().version, "2.3.2")
  assert.deepEqual(dataState.get().currentUser, { ...USER, isRemembered: true })
  answer({ status: "supported", version: "2.4.0" })
  await breathe()
  assert.equal(dataState.get().version, "2.4.0")
  assert.equal(recallSession(AUTH).version, "2.4.0")
})

test("a first visit, and one with changes waiting, ask the server first", () => {
  rememberWaitingChanges(true)
  openAgain()
  assert.equal(dataState.get().version, "")
  rememberWaitingChanges(false)
  storage.delete("nf-session-memory-v1")
  openAgain()
  assert.equal(dataState.get().version, "")
})

test("a server that became too old loses its place at once", async () => {
  const { answer } = openAgain()
  answer({ status: "unsupported", version: "2.0.0", minimumVersion: "2.3.2" })
  await breathe()
  assert.equal(dataState.get().version, "")
  assert.equal(recallSession(AUTH).version, null)
})

test("an answer without a version leaves the screen, and the next visit asks first", async () => {
  const { answer } = openAgain()
  answer({ status: "unverifiable", version: "", minimumVersion: "2.3.2" })
  await breathe()
  assert.equal(dataState.get().version, "2.3.2")
  assert.equal(recallSession(AUTH).version, null)
})

test("no answer changes nothing", async () => {
  const { fail } = openAgain()
  fail(new Error("Compatibility request failed"))
  await breathe()
  assert.equal(dataState.get().version, "2.3.2")
  assert.equal(recallSession(AUTH).version, "2.3.2")
})

test("an answer that comes after another sign-in says nothing about it", async () => {
  for (const late of [
    { status: "supported", version: "9.9.9" },
    { status: "unsupported", version: "2.0.0" },
  ]) {
    startSession(AUTH, "2.3.2", USER)
    const { answer } = openAgain()
    clearSession()
    startSession(OTHER, "2.3.5", { id: 8, username: "bia" })
    answer(late)
    await breathe()
    assert.equal(dataState.get().version, "2.3.5")
    assert.deepEqual(recallSession(OTHER), { version: "2.3.5", user: { id: 8, username: "bia" } })
    assert.equal(recallSession(AUTH).version, null)
  }
})
