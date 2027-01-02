import assert from "node:assert/strict"
import { existsSync, readFileSync } from "node:fs"
import { registerHooks } from "node:module"
import path from "node:path"
import { beforeEach, test } from "node:test"
import { fileURLToPath, pathToFileURL } from "node:url"

const sourceRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const sourceRootUrlPrefix = pathToFileURL(`${sourceRoot}${path.sep}`).href

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "validator/lib/isURL") {
      return nextResolve("validator/lib/isURL.js", context)
    }
    let target = null
    if (specifier.startsWith("@/")) {
      target = path.resolve(sourceRoot, specifier.slice(2))
    } else if (
      (specifier.startsWith("./") || specifier.startsWith("../")) &&
      context.parentURL?.startsWith(sourceRootUrlPrefix) &&
      !path.extname(specifier)
    ) {
      target = path.resolve(path.dirname(fileURLToPath(context.parentURL)), specifier)
    }

    if (target) {
      if (!path.extname(target)) {
        const jsTarget = `${target}.js`
        const jsxTarget = `${target}.jsx`
        target = existsSync(jsTarget) ? jsTarget : jsxTarget
      }
      if (existsSync(target)) {
        return nextResolve(pathToFileURL(target).href, context)
      }
    }

    return nextResolve(specifier, context)
  },
})

const storageMap = new Map()
Object.defineProperty(globalThis, "localStorage", {
  configurable: true,
  value: {
    getItem: (key) => (storageMap.has(key) ? storageMap.get(key) : null),
    setItem: (key, value) => storageMap.set(key, String(value)),
    removeItem: (key) => storageMap.delete(key),
    clear: () => storageMap.clear(),
  },
})

const [
  { authState },
  { dataState },
  { clearSession, endRefusedSession, startSession },
  { isSessionRefused },
] = await Promise.all([
  import("@/store/authState"),
  import("@/store/dataState"),
  import("@/utils/session"),
  import("@/utils/session-state"),
])

beforeEach(() => {
  clearSession()
  storageMap.clear()
})

test("auth-apikey and session have no static import cycle", () => {
  const authApiKeySource = readFileSync(path.join(sourceRoot, "utils/auth-apikey.js"), "utf8")
  const sessionStateSource = readFileSync(path.join(sourceRoot, "utils/session-state.js"), "utf8")
  const sessionSource = readFileSync(path.join(sourceRoot, "utils/session.js"), "utf8")

  assert.doesNotMatch(authApiKeySource, /@\/utils\/session["']/)
  assert.doesNotMatch(sessionStateSource, /@\/utils\/(auth-apikey|session)["']/)
  assert.match(sessionSource, /@\/utils\/session-state/)
})

test("startSession and clearSession maintain auth and verified server state", () => {
  startSession(
    {
      server: "https://miniflux.example.test",
      token: "fixture-token",
      apiKeyId: 42,
      username: "reader",
      password: "",
    },
    "2.3.4",
    { id: 7, username: "reader" },
  )

  assert.equal(authState.get().apiKeyId, 42)
  assert.equal(dataState.get().version, "2.3.4")
  assert.deepEqual(dataState.get().currentUser, { id: 7, username: "reader" })

  clearSession()
  assert.equal(authState.get().token, "")
  assert.equal(authState.get().apiKeyId, null)
  assert.equal(dataState.get().version, "")
  assert.equal(dataState.get().currentUser, null)
})

test("the saves waiting from notifications never outlive a session, nor enter a new one", () => {
  const deleted = []
  Object.defineProperty(globalThis, "caches", {
    configurable: true,
    value: { delete: async (name) => deleted.push(name) },
  })
  try {
    clearSession()
    assert.ok(deleted.includes("newsflux-notification-saves"))
    deleted.length = 0
    startSession({ server: "https://miniflux.example.test", token: "t" }, "2.3.4", { id: 8 })
    assert.ok(deleted.includes("newsflux-notification-saves"))
  } finally {
    delete globalThis.caches
  }
})

test("a refused key ends the session and says so while it does", () => {
  const auth = { server: "https://miniflux.example.test", token: "fixture-token" }
  const seen = []
  const stop = authState.listen(({ token }) => seen.push([token, isSessionRefused()]))

  startSession(auth)
  endRefusedSession()
  // A second request that met the refusal finds the session already ended.
  endRefusedSession()
  startSession(auth)
  clearSession()
  stop()

  assert.deepEqual(seen, [
    ["fixture-token", false],
    ["", true],
    ["fixture-token", false],
    ["", false],
  ])
  assert.equal(isSessionRefused(), false)
})
