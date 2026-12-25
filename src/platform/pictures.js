import { callNative } from "./bridge.js" // eslint-disable-line import/extensions -- also run by Node tests

// Not every phone has the first one yet.
const toBytes = (text) =>
  Uint8Array.fromBase64?.(text) ??
  Uint8Array.from(atob(text), (char) => Number(char.codePointAt(0)))

const ended = (signal) =>
  new Promise((resolve) => {
    signal?.addEventListener("abort", () => resolve(null), { once: true })
  })

/**
 * A picture as the phone reads it. A page may only read the pictures of sites that allow it, and
 * many news sites do not. `kept`: only one that the phone kept while the app was closed.
 * @param {string} url
 * @param {{ kept?: boolean, signal?: AbortSignal }} [options]
 */
const phonePicture = async (url, { kept = false, signal } = {}) => {
  const picture = await Promise.race([callNative("fetchImage", { url, kept }), ended(signal)])
  if (!picture) {
    throw new TypeError("Load failed")
  }
  return new Response(toBytes(picture.data), { headers: { "Content-Type": picture.type } })
}

export default phonePicture
