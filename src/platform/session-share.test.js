import assert from "node:assert/strict"
import { test } from "node:test"

import followSession from "./session-share.js" // eslint-disable-line import/extensions

const value = (initial) => {
  let current = initial
  const listeners = []
  return {
    get: () => current,
    set: (next) => {
      current = next
      for (const listener of listeners) {
        listener()
      }
    },
    listen: (listener) => listeners.push(listener),
    subscribe: (listener) => {
      listeners.push(listener)
      listener()
    },
  }
}

const follow = (initial) => {
  const authState = value(initial)
  const readerAddressState = value("")
  const sent = []
  const refused = { now: false }
  followSession({
    authState,
    readerAddressState,
    read: () => authState.get(),
    isRefused: () => refused.now,
    send: (method, options) => sent.push([method, options.keepWaiting]),
  })
  return { authState, readerAddressState, refused, sent }
}

const session = { server: "https://example.org", token: "key" }

test("the phone keeps what waits unless the reader signs out", () => {
  const { authState, readerAddressState, refused, sent } = follow(null)
  // Opened signed out, and then an address typed on the sign-in page.
  readerAddressState.set("https://reader.example.org")
  authState.set(session)
  refused.now = true
  authState.set(null)
  refused.now = false
  authState.set(session)
  authState.set(null)

  assert.deepEqual(sent, [
    ["clearSession", true],
    ["clearSession", true],
    ["setSession", undefined],
    ["clearSession", true],
    ["setSession", undefined],
    ["clearSession", false],
  ])
})
