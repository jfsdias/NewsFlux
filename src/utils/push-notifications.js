// Client-side Web Push helpers (ADR 0003): the VAPID key conversion and the capability check that
// decides whether the Settings Notifications section shows its controls or the install hint.

// base64url (RFC 4648 §5, no padding) to the Uint8Array form applicationServerKey expects.
export const base64UrlToUint8Array = (base64Url) => {
  if (typeof base64Url !== "string" || !base64Url) {
    throw new TypeError("The VAPID public key must be a non-empty base64url string")
  }
  const base64 = base64Url.replaceAll("-", "+").replaceAll("_", "/")
  const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4)
  const binary = atob(padded)
  const bytes = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.codePointAt(index) ?? 0
  }
  return bytes
}

// A P-256 VAPID public key is an uncompressed point: 65 bytes starting with 0x04.
export const isValidApplicationServerKey = (key) =>
  key instanceof Uint8Array && key.length === 65 && key[0] === 0x04

// Web Push on iOS/iPadOS only works for an installed app, so the section's controls need both
// PushManager and a standalone display mode (Home Screen install or matching display-mode).
export const isStandaloneDisplayMode = (env = globalThis) =>
  env.navigator?.standalone === true ||
  Boolean(env.matchMedia?.("(display-mode: standalone)")?.matches)

export const isWebPushAvailable = (env = globalThis) =>
  "PushManager" in env && isStandaloneDisplayMode(env)
