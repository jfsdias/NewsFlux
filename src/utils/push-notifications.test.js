import assert from "node:assert/strict"
import test from "node:test"

// Node's direct test runner requires the extension; Vite resolves the same module.
// eslint-disable-next-line import/extensions
const notificationsModule = await import("./push-notifications.js")
const {
  base64UrlToUint8Array,
  isValidApplicationServerKey,
  isStandaloneDisplayMode,
  isWebPushAvailable,
} = notificationsModule

const toBase64Url = (bytes) =>
  btoa(String.fromCodePoint(...bytes))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/u, "")

test("base64UrlToUint8Array decodes a base64url VAPID key byte for byte", () => {
  // Uncompressed P-256 point: 0x04 followed by 64 bytes, including values that encode to
  // "+" and "/" in standard base64 and to padding.
  const bytes = new Uint8Array(65)
  bytes[0] = 0x04
  for (let index = 1; index < 65; index += 1) {
    bytes[index] = (index * 7 + 250) % 256
  }
  const base64Url = toBase64Url(bytes)

  const decoded = base64UrlToUint8Array(base64Url)

  assert.ok(decoded instanceof Uint8Array)
  assert.deepEqual([...decoded], [...bytes])
  assert.ok(isValidApplicationServerKey(decoded))
})

test("base64UrlToUint8Array handles every padding length", () => {
  for (const length of [1, 2, 3, 4, 65]) {
    const bytes = new Uint8Array(length).map((_, index) => (index * 37 + 1) % 256)
    const decoded = base64UrlToUint8Array(toBase64Url(bytes))
    assert.deepEqual([...decoded], [...bytes], `length ${length}`)
  }
})

test("base64UrlToUint8Array rejects non-strings and empty keys", () => {
  for (const invalid of [undefined, null, "", 42, {}]) {
    assert.throws(() => base64UrlToUint8Array(invalid), TypeError)
  }
})

test("isValidApplicationServerKey only accepts 65-byte uncompressed P-256 points", () => {
  assert.equal(
    isValidApplicationServerKey(base64UrlToUint8Array(toBase64Url(new Uint8Array(65).fill(5)))),
    false,
  )
  const key = new Uint8Array(65)
  key[0] = 0x04
  assert.equal(isValidApplicationServerKey(key), true)
  assert.equal(isValidApplicationServerKey(new Uint8Array(64)), false)
  assert.equal(isValidApplicationServerKey("not bytes"), false)
})

test("standalone detection accepts navigator.standalone or a standalone display-mode", () => {
  assert.equal(isStandaloneDisplayMode({ navigator: { standalone: true } }), true)
  assert.equal(
    isStandaloneDisplayMode({
      navigator: {},
      matchMedia: (query) => ({ matches: query === "(display-mode: standalone)" }),
    }),
    true,
  )
  assert.equal(
    isStandaloneDisplayMode({ navigator: {}, matchMedia: () => ({ matches: false }) }),
    false,
  )
  assert.equal(isStandaloneDisplayMode({}), false)
})

test("the Notifications controls need PushManager and a standalone install", () => {
  const pushManager = class PushManager {}
  assert.equal(
    isWebPushAvailable({ PushManager: pushManager, navigator: { standalone: true } }),
    true,
  )
  assert.equal(
    isWebPushAvailable({
      PushManager: pushManager,
      navigator: {},
      matchMedia: () => ({ matches: true }),
    }),
    true,
  )
  // Plain browser tab with PushManager: not installed, so only the hint shows.
  assert.equal(isWebPushAvailable({ PushManager: pushManager, navigator: {} }), false)
  // Installed app in a browser without PushManager.
  assert.equal(isWebPushAvailable({ navigator: { standalone: true } }), false)
  assert.equal(isWebPushAvailable({}), false)
})
