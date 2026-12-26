import assert from "node:assert/strict"
import test from "node:test"

import { atom } from "nanostores"

// eslint-disable-next-line import/extensions -- Node's native ESM test runner requires it.
import followChoice from "./choice.js"

test("a choice reaches the phone at the start, when it changes and after the account changes", () => {
  const settingsState = atom({ hideCounts: true, theme: "dark" })
  const authState = atom({ token: "a" })
  const sent = []
  followChoice({
    authState,
    settingsState,
    read: () => settingsState.get().hideCounts,
    send: (on) => sent.push(on),
  })
  assert.deepEqual(sent, [true])

  settingsState.set({ hideCounts: true, theme: "light" })
  assert.deepEqual(sent, [true], "another setting says nothing new")

  settingsState.set({ hideCounts: false, theme: "light" })
  assert.deepEqual(sent, [true, false])

  authState.set({ token: "b" })
  assert.deepEqual(sent, [true, false, false], "the phone forgot it with the account")
})
