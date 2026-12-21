import { App } from "@capacitor/app"
import { AppLauncher } from "@capacitor/app-launcher"
import { Capacitor } from "@capacitor/core"

import { externalLink, gatedFetch, goBack, isNative } from "./runtime"

import { offlineImageFallbackPlugin } from "@/utils/pwa-offline-image-route"

globalThis.fetch = gatedFetch(globalThis.fetch.bind(globalThis), location)
if (isNative && Capacitor.isNativePlatform()) {
  const open = (url) => externalLink(url, location, (options) => AppLauncher.openUrl(options))
  globalThis.open = (url) => {
    open(url)
    return null
  }
  document.addEventListener(
    "click",
    (event) => {
      const link = event.target.closest?.("a[href]")
      if (link && (open(link.href) || link.protocol === "http:")) {
        event.preventDefault()
        event.stopPropagation()
      }
    },
    true,
  )
  if (Capacitor.getPlatform() === "android") {
    void App.addListener("backButton", () => goBack(history, () => App.minimizeApp()))
  }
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
