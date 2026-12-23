import { App } from "@capacitor/app"
import { AppLauncher } from "@capacitor/app-launcher"
import { Capacitor, registerPlugin } from "@capacitor/core"

import { closeTopLayer, topLayer } from "./back"
import { callNative, connectBridge, onNative } from "./bridge"
import { externalLink, gatedFetch, goBack, isNative } from "./runtime"
import startNativeSync from "./sync"

import { readerAddressState } from "@/store/nativeAppState"
import { setNativeFold } from "@/utils/book-fold"
import { offlineImageFallbackPlugin } from "@/utils/pwa-offline-image-route"

const native = isNative && Capacitor.isNativePlatform() ? registerPlugin("NewsFluxNative") : null
globalThis.fetch = gatedFetch(globalThis.fetch.bind(globalThis), location, (request) =>
  native && readerAddressState.get() ? native.request(request) : null,
)
if (native) {
  connectBridge(native)
  startNativeSync()
  const applyFold = (fold) => {
    if (setNativeFold(fold)) {
      globalThis.dispatchEvent(new Event("resize"))
    }
  }
  onNative("foldPosture", applyFold)
  // eslint-disable-next-line unicorn/prefer-top-level-await -- the reader does not wait for it
  void callNative("foldPosture").then(applyFold)
  const open = (url) => externalLink(url, location, (options) => AppLauncher.openUrl(options))
  globalThis.open = (url) => {
    open(url)
    return null
  }
  document.addEventListener(
    "click",
    (event) => {
      const link = event.target.closest?.("a[href]")
      if (link && open(link.href)) {
        event.preventDefault()
        event.stopPropagation()
      }
    },
    true,
  )
  if (Capacitor.getPlatform() === "android") {
    void App.addListener("backButton", () => {
      if (!closeTopLayer()) {
        goBack(history, () => App.minimizeApp())
      }
    })
    leaveLastBackToAndroid()
  }
}

// With nothing left to close or to go back to, the gesture belongs to the system, which shows the
// Home screen behind the app while the finger moves. The sheets push their own entry without the
// router; what opens over the page does so after a tap or a focus change, some frames later.
function leaveLastBackToAndroid() {
  let ours = null
  const update = () => {
    const next = history.state?.idx > 0 || topLayer() !== null
    if (next !== ours) {
      ours = next
      void App.toggleBackButtonHandler({ enabled: next }).catch(() => {})
    }
  }
  for (const name of ["pushState", "replaceState"]) {
    const original = history[name].bind(history)
    history[name] = (...entry) => {
      original(...entry)
      update()
    }
  }
  globalThis.addEventListener("popstate", update)
  let timers = []
  const updateSoon = () => {
    for (const timer of timers) {
      clearTimeout(timer)
    }
    timers = [50, 500].map((delay) => setTimeout(update, delay))
  }
  for (const name of ["click", "contextmenu", "focusin"]) {
    document.addEventListener(name, updateSoon, { capture: true, passive: true })
  }
  update()
}

// A bundled reader has no Workbox route. Recover failed images from the same
// direct and responsive-image alias entries used by the web reader.
document.addEventListener(
  "error",
  (event) => {
    const image = event.target
    if (event.isTrusted && image instanceof HTMLImageElement && globalThis.caches) {
      const url = image.currentSrc || image.src
      if (!url.startsWith("https:")) {
        return
      }
      // React removes failed hero images. Give the saved copy a chance first.
      event.stopImmediatePropagation()
      void recoverImage(image, url).catch(() => {
        if (image.isConnected && (image.currentSrc || image.src) === url) {
          image.dispatchEvent(new Event("error"))
        }
      })
    }
  },
  true,
)

async function recoverImage(image, url) {
  const response = await offlineImageFallbackPlugin.handlerDidError({ request: { url } })
  if (!response) {
    throw new Error("Image unavailable offline")
  }
  const blob = await response.blob()
  if (!image.isConnected || (image.currentSrc || image.src) !== url) {
    return
  }
  const local = URL.createObjectURL(blob)
  for (const source of image.closest("picture")?.querySelectorAll("source") ?? []) {
    source.removeAttribute("srcset")
  }
  image.removeAttribute("srcset")
  image.src = local
  try {
    await image.decode()
  } finally {
    URL.revokeObjectURL(local)
  }
}
