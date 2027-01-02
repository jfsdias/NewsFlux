/**
 * The phone app's native side (docs/native-bridge.md), or nothing on the web. Only
 * src/platform/native.js connects it, so the web bundle never loads Capacitor. Every helper here is
 * safe to call on the web: it does nothing, or uses what the browser offers.
 */
/** @type {Record<string, any> | null} The native plugin, none on the web. */
let plugin = null

export const connectBridge = (next) => {
  plugin = next
}

export const nativeBridge = () => plugin

// Fire and forget: a missing or failing native feature never breaks the reader.
export const callNative = (method, options) => {
  if (!plugin) {
    return Promise.resolve(null)
  }
  try {
    return Promise.resolve(plugin[method](options)).catch(() => null)
  } catch {
    return Promise.resolve(null)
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
