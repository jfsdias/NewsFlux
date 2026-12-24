import assert from "node:assert/strict"
import { existsSync } from "node:fs"
import { registerHooks } from "node:module"
import path from "node:path"
import test from "node:test"
import { fileURLToPath, pathToFileURL } from "node:url"

const sourceRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")

registerHooks({
  resolve(specifier, context, nextResolve) {
    let target = null
    if (specifier.startsWith("@/")) {
      target = path.resolve(sourceRoot, specifier.slice(2))
    } else if (specifier.startsWith(".") && context.parentURL?.startsWith("file:")) {
      target = path.resolve(path.dirname(fileURLToPath(context.parentURL)), specifier)
    }
    if (target && !path.extname(target)) {
      target += ".js"
    }
    return target && existsSync(target)
      ? nextResolve(pathToFileURL(target).href, context)
      : nextResolve(specifier, context)
  },
})

const NAME = "home-preferences-v1"
const engine = {}
let full = false
const write = (target, name, value) => {
  if (full) {
    throw new Error("QuotaExceededError")
  }
  target[name] = value
  return true
}
// Like the browser's: written by name or by setItem, and both refuse when it is full.
Object.defineProperty(globalThis, "localStorage", {
  configurable: true,
  value: new Proxy(engine, {
    get: (target, name) =>
      name === "setItem" ? (key, value) => write(target, key, value) : target[name],
    set: write,
  }),
})

const { setAuth } = await import("@/store/authState")
const { commitIdentityData, resetData } = await import("@/store/dataState")
const { currentHomePreferencesState, saveCurrentHomePreferences } =
  await import("@/store/homePreferencesState")

const signIn = (userId) => {
  setAuth({ server: "https://reader.example", token: "synthetic", username: "", password: "" })
  resetData()
  if (userId) {
    commitIdentityData({ id: userId })
  }
}
const more = (id) => ({ sources: { [id]: 1 }, categories: {} })

test("a refused first choice is not tried again, and thrown, when Home opens later", (t) => {
  // A store lets go a second after its last reader, and reads the storage again for the next one.
  t.mock.timers.enable({ apis: ["setTimeout"] })
  signIn(1)
  full = true
  assert.equal(saveCurrentHomePreferences(more(4)), false)
  t.mock.timers.tick(1500)
  const leave = currentHomePreferencesState.listen(() => {})
  assert.deepEqual(currentHomePreferencesState.get(), { sources: {}, categories: {} })
  leave()
  full = false
  assert.equal(engine[NAME], undefined)
})

test("choices stay with the account that made them", () => {
  signIn(1)
  assert.equal(saveCurrentHomePreferences(more(4)), true)
  assert.deepEqual(currentHomePreferencesState.get(), more(4))

  signIn(2)
  assert.deepEqual(currentHomePreferencesState.get(), { sources: {}, categories: {} })
  assert.equal(saveCurrentHomePreferences(more(7)), true)

  signIn(1)
  assert.deepEqual(currentHomePreferencesState.get(), more(4))
  assert.equal(JSON.parse(engine[NAME]).accounts.length, 2)
  assert.doesNotMatch(engine[NAME], /synthetic/u)
})

test("nothing is kept before the account is known", () => {
  signIn(null)
  const before = engine[NAME]
  assert.equal(saveCurrentHomePreferences(more(9)), false)
  assert.equal(engine[NAME], before)
})

test("a browser that refuses to write leaves the choices as they were and says so", () => {
  signIn(1)
  full = true
  assert.equal(saveCurrentHomePreferences(more(9)), false)
  full = false
  assert.deepEqual(currentHomePreferencesState.get(), more(4))
})
