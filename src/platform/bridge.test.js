/* eslint import/extensions: off -- Native Node ESM tests require explicit file extensions. */
import assert from "node:assert/strict"
import test, { afterEach } from "node:test"

import { callNative, connectBridge, shareLink } from "./bridge.js"

const several = {
  title: "2 stories",
  text: "One\nhttps://example.com/1\n\nTwo\nhttps://example.com/2",
}

const installSheet = (share) => {
  Object.defineProperty(globalThis.navigator, "share", { configurable: true, value: share })
}

afterEach(() => {
  connectBridge(null)
  delete globalThis.navigator.share
})

test("the phone app gets one link, or a text without a link of its own", async () => {
  const calls = []
  connectBridge({ share: async (options) => calls.push(options) })
  await shareLink({ title: "One", url: "https://example.com/1" })
  await shareLink(several)
  assert.deepEqual(calls, [
    { title: "One", url: "https://example.com/1", text: "" },
    { title: "2 stories", url: "", text: several.text },
  ])
})

test("a share the phone app refuses is an error, so the caller can copy instead", async () => {
  connectBridge({
    share: async () => {
      throw new Error("INVALID")
    },
  })
  await assert.rejects(shareLink(several), /INVALID/)
})

test("the browser gets only what there is to share", async () => {
  const calls = []
  installSheet(async (data) => calls.push(data))
  await shareLink({ title: "One", url: "https://example.com/1" })
  await shareLink(several)
  assert.deepEqual(calls, [{ title: "One", url: "https://example.com/1" }, several])
})

test("a sheet closed by the reader is no error; one that cannot open is", async () => {
  installSheet(async () => {
    throw new DOMException("closed", "AbortError")
  })
  await shareLink(several)
  installSheet(async () => {
    throw new DOMException("refused", "NotAllowedError")
  })
  await assert.rejects(shareLink(several), { name: "NotAllowedError" })
})

test("swallowed native calls keep only safe codes and never wait on the record", async () => {
  const captured = []
  connectBridge({
    getSnapshot: async () => {
      throw Object.assign(new Error("private detail https://example.invalid"), {
        code: "UNAVAILABLE",
      })
    },
    getWaitingChanges: () => {
      throw Object.assign(new Error("private detail"), { code: "https://example.invalid" })
    },
    recordBridgeFailure: (note) => {
      captured.push(note)
      return new Promise(() => {})
    },
  })
  assert.equal(await callNative("getSnapshot"), null)
  assert.equal(await callNative("getWaitingChanges"), null)
  assert.equal(await callNative("getTroubleRecord"), null)
  assert.deepEqual(captured, [
    { method: "getSnapshot", code: "UNAVAILABLE" },
    { method: "getWaitingChanges", code: "FAILED" },
    { method: "getTroubleRecord", code: "UNIMPLEMENTED" },
  ])
})
