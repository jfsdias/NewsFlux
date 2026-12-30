import assert from "node:assert/strict"
import { beforeEach, test } from "node:test"

const { forgetSession, recallSession, rememberSession } = await import(
  new URL("session-memory.js", import.meta.url)
)

const store = new Map()
const storage = {
  getItem: (key) => store.get(key) ?? null,
  setItem: (key, value) => store.set(key, value),
  removeItem: (key) => store.delete(key),
}
const useStorage = (value) =>
  Object.defineProperty(globalThis, "localStorage", { configurable: true, get: value })

const ACCOUNT = { server: "https://news.example.test", username: "reader", token: "fixture-token" }
const USER = { id: 7, username: "reader" }
const NOTHING = { version: null, user: null }

beforeEach(() => {
  store.clear()
  useStorage(() => storage)
})

test("a session is recalled for the same server and user name only, without its key", () => {
  assert.deepEqual(recallSession(ACCOUNT), NOTHING)
  rememberSession(ACCOUNT, { version: "2.3.2" })
  assert.deepEqual(recallSession(ACCOUNT), { version: "2.3.2", user: null })
  rememberSession(ACCOUNT, { user: { ...USER, is_admin: true, google_id: "private" } })
  assert.deepEqual(recallSession(ACCOUNT), { version: "2.3.2", user: USER })
  assert.doesNotMatch([...store.values()].join(""), /fixture-token|private|is_admin/u)

  const other = { ...ACCOUNT, server: "https://other.example.test" }
  assert.deepEqual(recallSession(other), NOTHING)
  assert.deepEqual(recallSession({ ...ACCOUNT, username: "somebody" }), NOTHING)
  // Another account takes the place of the last one, and nothing of it stays.
  rememberSession(other, { version: "2.4.0" })
  assert.deepEqual(recallSession(other), { version: "2.4.0", user: null })
  assert.deepEqual(recallSession(ACCOUNT), NOTHING)

  forgetSession()
  assert.deepEqual(recallSession(other), NOTHING)
  assert.equal(store.size, 0)
})

test("what cannot be read or kept counts as nothing", () => {
  const strange = { ...ACCOUNT, version: 2, user: { id: "7", username: "reader" } }
  for (const kept of ["{", "null", "[]", "3", JSON.stringify(strange)]) {
    store.set("nf-session-memory-v1", kept)
    assert.deepEqual(recallSession(ACCOUNT), NOTHING)
  }
  useStorage(() => {
    throw new Error("Storage is off")
  })
  rememberSession(ACCOUNT, { version: "2.3.2", user: USER })
  forgetSession()
  assert.deepEqual(recallSession(ACCOUNT), NOTHING)
})
