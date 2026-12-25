import { App } from "@capacitor/app"
import { AppLauncher } from "@capacitor/app-launcher"
import { Capacitor, registerPlugin } from "@capacitor/core"

import { closeTopLayer, leaveLastBackToSystem } from "./back"
import { callNative, connectBridge, onNative } from "./bridge"
import phonePicture from "./pictures"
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
    leaveLastBackToSystem((enabled) => {
      void App.toggleBackButtonHandler({ enabled }).catch(() => {})
    })
  }
}

// A bundled reader has no Workbox route. Recover failed images from the same
// direct and responsive-image alias entries used by the web reader, or from what the phone kept
// while the app was closed.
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
  const response =
    (await offlineImageFallbackPlugin.handlerDidError({ request: { url } })) ??
    (await phonePicture(image.src, { kept: true }))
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
