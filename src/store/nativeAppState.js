import { persistentAtom } from "@nanostores/persistent"
import { atom } from "nanostores"

import { isNative } from "@/platform/runtime"

/**
 * Phone app only. The NewsFlux web address, which serves the optional services (AI, Discover,
 * story grouping, reading signals): the app is not served from there, so the reader types it once.
 */
export const readerAddressState = persistentAtom("nativeReaderAddress", /** @type {string} */ (""))

/** What the phone itself can do (`Intelligence` in docs/native-bridge.md). */
export const deviceIntelligenceState = atom({
  summarize: false,
  translate: false,
  name: "",
  reason: "",
  progress: null,
})

/** Set once the app put the phone's own AI first; what the reader chooses later is kept. */
export const phoneAiOfferedState = persistentAtom("nativePhoneAiOffered", "")

/** The story open when the app was put away (src/platform/last-place.js), or "". */
export const lastPlaceState = persistentAtom("nativeLastPlace", "")

/** Ids of the sources opened last on this phone, newest first. */
export const recentSourcesState = persistentAtom("nativeRecentSources", [], {
  encode: JSON.stringify,
  decode: (value) => {
    try {
      const ids = JSON.parse(value)
      return Array.isArray(ids) ? ids.filter((id) => Number.isSafeInteger(id) && id > 0) : []
    } catch {
      return []
    }
  },
})

/** What the system can add to the Home screen when asked: "essentials", "shortcut"... */
export const addableItemsState = atom(/** @type {string[]} */ ([]))

/** The reading-aloud state of the native player (SpeechState in docs/native-bridge.md). */
export const nativeSpeechState = atom({
  status: "idle",
  entryId: null,
  title: "",
  itemIndex: 0,
  itemCount: 0,
  chunk: 0,
  block: 0,
  blockCount: 0,
  rate: 1,
})

/** `https://host[:port][/path]` without a trailing slash, "" for empty, null when not usable. */
export const normalizeReaderAddress = (value) => {
  const text = String(value ?? "").trim()
  if (!text) {
    return ""
  }
  try {
    const url = new URL(/^[a-z][a-z0-9+.-]*:\/\//iu.test(text) ? text : `https://${text}`)
    if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash) {
      return null
    }
    return `${url.origin}${url.pathname.replace(/\/+$/u, "")}`
  } catch {
    return null
  }
}

/** Whether `/api/...` services can be asked at all. The web app always can (same origin). */
export const hasOptionalServices = () => !isNative || readerAddressState.get() !== ""
