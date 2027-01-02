/**
 * The phone app's native side (docs/native-bridge.md), or nothing on the web. Only
 * src/platform/native.js connects it, so the web bundle never loads Capacitor. Every helper here is
 * safe to call on the web: it does nothing, or uses what the browser offers.
 */
/** @type {Record<string, any> | null} The native plugin, none on the web. */
let plugin = null

// A page that ships a web implementation of the plugin (Capacitor's `Plugins` global) gets it
// connected too; the bundled reader connects its own in native.js, before this could see one.
const shippedPlugin = globalThis.Capacitor?.Plugins?.NewsFluxNative
if (shippedPlugin) {
  plugin = shippedPlugin
}

export const connectBridge = (next) => {
  plugin = next
}

export const nativeBridge = () => plugin

const safeCodes = new Set([
  "BACKGROUND",
  "BUSY",
  "CANCELLED",
  "INVALID_ARGUMENT",
  "LANGUAGE",
  "LIMIT",
  "SAME_LANGUAGE",
  "UNAVAILABLE",
  "UNSUPPORTED_LANGUAGE",
])

const keepFailure = async (phone, method, error) => {
  const code = error?.code
  // A few calls exist on one of the phones only (native-contract.test.js): the other did not fail.
  if (code === "UNIMPLEMENTED") {
    return
  }
  try {
    const status = typeof code === "string" || typeof code === "number" ? String(code) : ""
    const safe = safeCodes.has(code) || /^[45][0-9]{2}$/.test(status) ? String(code) : "FAILED"
    await phone.recordBridgeFailure({ method, code: safe })
  } catch {
    // The record may be unavailable too. Never route its own failure through callNative.
  }
}

// Fire and forget: a missing or failing native feature never breaks the reader.
export const callNative = (method, options) => {
  const phone = plugin
  if (!phone) {
    return Promise.resolve(null)
  }
  const failed = (error) => {
    void keepFailure(phone, method, error)
    return null
  }
  try {
    if (typeof phone[method] !== "function") {
      return Promise.resolve(null)
    }
    return Promise.resolve(phone[method](options)).catch(failed)
  } catch (error) {
    return Promise.resolve(failed(error))
  }
}

/** Subscribes to a native event; returns the function that stops it. */
export const onNative = (event, listener) => {
  if (!plugin) {
    return () => {}
  }
  const handle = Promise.resolve(plugin.addListener(event, listener)).catch(() => null)
  return () => {
    void handle.then((active) => active?.remove?.())
  }
}

/** A short tap: "selection", "light", "success" or "warning". */
export const haptic = (kind) => {
  if (plugin) {
    void callNative("haptic", { kind })
  } else if (kind === "light") {
    globalThis.navigator?.vibrate?.(12)
  }
}

export const canShareLinks = () =>
  plugin !== null || typeof globalThis.navigator?.share === "function"

/**
 * Opens the system share sheet with one link, or with a text that holds several. Closing it is not
 * an error; a sheet that cannot open is.
 *
 * @param {{ title?: string, url?: string, text?: string }} content A `url`, or a `text`.
 */
export const shareLink = async ({ title, url, text }) => {
  if (plugin) {
    await plugin.share({ title: title ?? "", url: url ?? "", text: text ?? "" })
    return
  }
  const data = { title, ...(url ? { url } : { text }) }
  if (navigator.canShare && !navigator.canShare(data)) {
    throw new Error("This content cannot be shared")
  }
  try {
    await navigator.share(data)
  } catch (error) {
    if (error.name !== "AbortError") {
      throw error
    }
  }
}
