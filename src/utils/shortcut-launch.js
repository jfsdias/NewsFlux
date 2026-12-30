// Browser side of the Shortcut engine: platform checks, article text, and opening Shortcuts.
import { markShortcutTapped, setPendingShortcutRequest } from "@/store/shortcutSummaryState"
import {
  buildCallbackUrls,
  buildShortcutPayload,
  buildShortcutPrompt,
  buildShortcutUrl,
  createNonce,
  isAppleDevice,
  isAppleMobile,
} from "@/utils/shortcut-summary"

// Fired (cancelable) just before NewsFlux leaves for Shortcuts. Tests cancel it to see the URL
// without leaving the page; nothing in the app listens to it.
const SHORTCUT_LAUNCH_EVENT = "newsflux:shortcut-launch"
// Shortcuts normally takes the screen within a second; iOS may first ask "Open in Shortcuts?".
const SHORTCUT_OPEN_TIMEOUT_MS = 4000

const navigatorInfo = () => ({
  userAgent: globalThis.navigator?.userAgent ?? "",
  platform: globalThis.navigator?.platform ?? "",
  maxTouchPoints: globalThis.navigator?.maxTouchPoints ?? 0,
})

export const canRunShortcuts = () => isAppleMobile(navigatorInfo())

// Where anything about Shortcuts is drawn at all. Elsewhere a stored choice of it behaves as
// Automatic (the server), and is kept.
export const offersShortcuts = () => isAppleDevice(navigatorInfo())

export const shortcutDeviceKind = () =>
  /\b(?:iPhone|iPod)\b/u.test(navigatorInfo().userAgent) ? "iphone" : "ipad"

// An installed web app cannot be reopened by a URL (iOS opens Safari instead), so it gets no
// x-callback; a Safari tab does.
const isInstalledWebApp = () =>
  globalThis.navigator?.standalone === true ||
  globalThis.matchMedia?.("(display-mode: standalone)").matches === true

const BLOCK_SELECTOR = "p, li, h1, h2, h3, h4, h5, h6, blockquote, pre, figcaption, tr, br, div"

// The article as plain text: blocks on their own lines, no scripts, styles or images.
const articleTextFromHtml = (html) => {
  if (typeof html !== "string" || !html) {
    return ""
  }
  const document = new DOMParser().parseFromString(html, "text/html")
  for (const node of document.querySelectorAll("script, style, noscript, template, svg, iframe")) {
    node.remove()
  }
  for (const node of document.querySelectorAll(BLOCK_SELECTOR)) {
    node.append("\n")
  }
  return document.body?.textContent ?? ""
}

// Leaves for Shortcuts (unless a listener cancels the launch event). Must run inside the tap
// (no await before it), or iOS refuses to open another app.
export const openShortcutUrl = (url) => {
  const event = new CustomEvent(SHORTCUT_LAUNCH_EVENT, { cancelable: true, detail: { url } })
  if (globalThis.dispatchEvent(event)) {
    globalThis.location.assign(url)
  }
}

// Builds the request, records it as the one pending request, and opens Shortcuts.
// Returns the URL that was opened.
export const launchShortcutSummary = ({ entry, name, language, length }) => {
  const nonce = createNonce()
  const prompt = buildShortcutPrompt({
    title: entry?.title ?? "",
    text: articleTextFromHtml(entry?.content),
    language,
    length,
  })
  const { location } = globalThis
  const callbacks = isInstalledWebApp()
    ? null
    : buildCallbackUrls(location.origin, import.meta.env?.BASE_URL ?? "/")
  const url = buildShortcutUrl({
    name,
    payload: buildShortcutPayload({ nonce, prompt }),
    callbacks,
  })
  setPendingShortcutRequest({
    nonce,
    entryId: Number(entry.id),
    createdAt: Date.now(),
    returnPath: `${location.pathname}${location.search}`,
  })
  // This launch is a tap on Summarize: a Shortcut answer that comes back after it may open the
  // summary sheet by itself (see opensSummaryOnShortcutReturn).
  markShortcutTapped()
  openShortcutUrl(url)
  return url
}

// Calls `onResult(true)` once the page is hidden (Shortcuts opened) or `onResult(false)` after
// the timeout. Returns a function that stops watching.
export const watchShortcutOpened = (onResult, timeoutMs = SHORTCUT_OPEN_TIMEOUT_MS) => {
  let done = false
  const finish = (opened) => {
    if (done) {
      return
    }
    done = true
    stop()
    onResult(opened)
  }
  const handleVisibility = () => {
    if (document.visibilityState === "hidden") {
      finish(true)
    }
  }
  const handlePageHide = () => finish(true)
  const timer = globalThis.setTimeout(() => finish(false), timeoutMs)
  document.addEventListener("visibilitychange", handleVisibility)
  globalThis.addEventListener("pagehide", handlePageHide)
  function stop() {
    globalThis.clearTimeout(timer)
    document.removeEventListener("visibilitychange", handleVisibility)
    globalThis.removeEventListener("pagehide", handlePageHide)
  }
  return () => {
    done = true
    stop()
  }
}
