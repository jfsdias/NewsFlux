// NewsFlux push service worker fragment (ADR 0003). Loaded by the generated worker through
// workbox `importScripts: ["push-sw.js"]`, so this file must stay a classic script: no imports,
// no exports. Everything hangs off globalThis, which in a service worker is the
// ServiceWorkerGlobalScope itself.
;(function () {
  // App icon from the web app manifest (vite.config.js), resolved relative to this worker's URL.
  var NOTIFICATION_ICON = "logo512.png"
  var FALLBACK_TITLE = "NewsFlux"
  // "Save" on a notification: the names are shared with src/utils/notification-saves.js.
  var SAVES_NAME = "newsflux-notification-saves"
  var SAVES_PATH = "/__notification-saves/"
  var SAVE_ACTION = "save"
  var SAVE_LABELS = { "en-US": "Save", "pt-BR": "Salvar" }

  // Only same-origin relative urls may be navigated to. Absolute urls, protocol-relative urls and
  // anything with a scheme are rejected, and a relative value that still resolves to another
  // origin (for example "/\\evil.example", where WHATWG URL treats the backslash as a slash) is
  // rejected too. Everything else becomes "/".
  var safeNotificationUrl = function (url, scopeUrl) {
    if (typeof url !== "string") {
      return "/"
    }
    var value = url.trim()
    if (!value || value.startsWith("//") || /^[a-z][a-z0-9+.-]*:/i.test(value)) {
      return "/"
    }
    try {
      var base =
        scopeUrl || (globalThis.location && globalThis.location.href) || "https://newsflux.invalid/"
      var resolved = new URL(value, base)
      if (resolved.origin !== new URL(base).origin) {
        return "/"
      }
      return value
    } catch {
      return "/"
    }
  }

  // Defensive parse: the payload is {"title","body","url","tag"}, but a malformed or missing
  // payload must still produce a notification (no silent push).
  var parsePushPayload = function (data) {
    var payload = {}
    try {
      var parsed = data && typeof data.json === "function" ? data.json() : null
      if (parsed && typeof parsed === "object") {
        payload = parsed
      }
    } catch {
      payload = {}
    }
    return {
      title: typeof payload.title === "string" && payload.title ? payload.title : FALLBACK_TITLE,
      body: typeof payload.body === "string" ? payload.body : undefined,
      url: typeof payload.url === "string" ? payload.url : undefined,
      tag: typeof payload.tag === "string" ? payload.tag : undefined,
    }
  }

  // Only a notification about one story has something to save ("/feed/7/entry/42").
  var getEntryId = function (url) {
    var match = /\/entry\/(\d+)$/.exec(safeNotificationUrl(url))
    return match ? match[1] : null
  }

  var getSaveLabel = async function () {
    try {
      var cache = await globalThis.caches.open(SAVES_NAME)
      var stored = await cache.match(`${SAVES_PATH}language`)
      return (stored && SAVE_LABELS[await stored.text()]) || SAVE_LABELS["en-US"]
    } catch {
      return SAVE_LABELS["en-US"]
    }
  }

  // Browsers without notification buttons (iOS) ignore `actions`.
  var handlePush = async function (event) {
    var payload = parsePushPayload(event.data)
    var options = {
      body: payload.body,
      tag: payload.tag,
      data: { url: payload.url },
      icon: NOTIFICATION_ICON,
    }
    if (getEntryId(payload.url)) {
      options.actions = [{ action: SAVE_ACTION, title: await getSaveLabel() }]
    }
    return globalThis.registration.showNotification(payload.title, options)
  }

  // The worker has no account key: it leaves the story's id for the app, which saves it now (an
  // open window) or the next time it opens. False when the id could not be kept.
  var keepSave = async function (url) {
    var entryId = getEntryId(url)
    if (!entryId) {
      return false
    }
    try {
      var cache = await globalThis.caches.open(SAVES_NAME)
      await cache.put(`${SAVES_PATH}entry/${entryId}`, new Response(""))
    } catch {
      return false
    }
    var clientList = await globalThis.clients.matchAll({
      type: "window",
      includeUncontrolled: true,
    })
    for (const client of clientList) {
      client.postMessage({ type: SAVES_NAME })
    }
    return true
  }

  var handleNotificationClick = async function (event) {
    event.notification.close()
    var url = safeNotificationUrl(event.notification.data && event.notification.data.url)
    await event.waitUntil(
      (async function () {
        // A save that could not be kept opens the story instead, so the tap is never lost.
        if (event.action === SAVE_ACTION && (await keepSave(url))) {
          return null
        }
        var clientList = await globalThis.clients.matchAll({
          type: "window",
          includeUncontrolled: true,
        })
        for (const client of clientList) {
          if (client && client.url && new URL(client.url).origin === globalThis.location.origin) {
            await client.focus()
            return client.navigate(url)
          }
        }
        return globalThis.clients.openWindow(url)
      })(),
    )
  }

  // Exposed for the Node unit tests (src/utils/push-sw.test.js); harmless in the worker.
  globalThis.NewsFluxPushSW = {
    safeNotificationUrl: safeNotificationUrl,
    parsePushPayload: parsePushPayload,
    handlePush: handlePush,
    handleNotificationClick: handleNotificationClick,
  }

  // Register only inside a real service worker scope, so importing this file in Node tests does
  // not try to add listeners to the test runner's global.
  var inServiceWorker =
    typeof globalThis.ServiceWorkerGlobalScope === "function" &&
    globalThis instanceof globalThis.ServiceWorkerGlobalScope

  if (inServiceWorker) {
    globalThis.addEventListener("push", function (event) {
      event.waitUntil(handlePush(event))
    })

    globalThis.addEventListener("notificationclick", function (event) {
      event.waitUntil(handleNotificationClick(event))
    })

    // pushsubscriptionchange: best-effort re-subscribe is out of scope for this client (ADR 0003,
    // Phase 2). The server deletes subscriptions that the push service reports as gone (404/410),
    // and the Settings switch state always derives from pushManager.getSubscription(), so a stale
    // subscription simply shows as off until the user re-enables it.
  }
})()
