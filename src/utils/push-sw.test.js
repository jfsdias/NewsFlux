import assert from "node:assert/strict"
import test from "node:test"

// The service worker fragment is a classic script in public/, imported here so the Node tests
// exercise the exact code the generated worker loads via importScripts("push-sw.js").
// eslint-disable-next-line import/extensions, import/no-relative-parent-imports
await import("../../public/push-sw.js")

const { handleNotificationClick, handlePush, parsePushPayload, safeNotificationUrl } =
  globalThis.NewsFluxPushSW

const SCOPE = "https://app.example/sw.js"

const makeClickEvent = (url) => ({
  notification: { close: () => {}, data: { url } },
  waitUntil: (promise) => promise,
})

test("notificationclick guard keeps same-origin relative urls", () => {
  assert.equal(safeNotificationUrl("/entry/123", SCOPE), "/entry/123")
  assert.equal(safeNotificationUrl("entry/123?x=1#y", SCOPE), "entry/123?x=1#y")
  assert.equal(safeNotificationUrl("  /entry/123  ", SCOPE), "/entry/123")
})

test("notificationclick guard sends everything else to /", () => {
  for (const url of [
    "https://evil.example/x",
    "https://app.example/entry/123", // absolute, not relative
    "//evil.example/x", // protocol-relative
    String.raw`/\evil.example`, // backslash resolves to another origin in WHATWG URL
    "javascript:alert(1)",
    "",
    " ".repeat(3),
    undefined,
    null,
    42,
    {},
  ]) {
    assert.equal(safeNotificationUrl(url, SCOPE), "/", String(url))
  }
})

test("push payload parsing is defensive and falls back to the NewsFlux title", () => {
  assert.deepEqual(
    parsePushPayload({ json: () => ({ title: "T", body: "B", url: "/e/1", tag: "t" }) }),
    {
      title: "T",
      body: "B",
      url: "/e/1",
      tag: "t",
    },
  )
  const fallback = { title: "NewsFlux", body: undefined, url: undefined, tag: undefined }
  assert.deepEqual(parsePushPayload({ json: () => ({}) }), fallback)
  assert.deepEqual(
    parsePushPayload({
      json: () => {
        throw new Error("not json")
      },
    }),
    fallback,
  )
  assert.deepEqual(parsePushPayload(null), fallback)
  assert.deepEqual(parsePushPayload({ json: () => "a string" }), fallback)
  assert.deepEqual(
    parsePushPayload({ json: () => ({ title: 5, body: null, url: "/e/1", tag: 7 }) }),
    { title: "NewsFlux", body: undefined, url: "/e/1", tag: undefined },
  )
})

test("push always shows a notification with body, tag, data.url and the manifest icon", async () => {
  const shown = []
  const previousRegistration = globalThis.registration
  globalThis.registration = {
    showNotification: async (title, options) => {
      shown.push({ title, options })
    },
  }
  try {
    await handlePush({
      data: {
        json: () => ({ title: "New from Priority", body: "3 new", url: "/source/7", tag: "src-7" }),
      },
    })
    await handlePush({
      data: {
        json: () => {
          throw new Error("encrypted blob missing")
        },
      },
    })
    await handlePush({ data: null })
  } finally {
    if (previousRegistration === undefined) {
      delete globalThis.registration
    } else {
      globalThis.registration = previousRegistration
    }
  }

  assert.equal(shown.length, 3)
  assert.deepEqual(shown[0], {
    title: "New from Priority",
    options: {
      body: "3 new",
      tag: "src-7",
      data: { url: "/source/7" },
      icon: "logo512.png",
    },
  })
  for (const fallback of shown.slice(1)) {
    assert.equal(fallback.title, "NewsFlux")
    assert.equal(fallback.options.icon, "logo512.png")
    assert.deepEqual(fallback.options.data, { url: undefined })
  }
})

test("notificationclick closes, focuses an existing same-origin client and navigates it", async () => {
  const previousClients = globalThis.clients
  const previousLocation = globalThis.location
  const calls = { close: 0, focus: 0, navigate: null, openWindow: null }
  globalThis.location = { href: SCOPE, origin: "https://app.example" }
  globalThis.clients = {
    matchAll: async () => [
      {
        url: "https://app.example/home",
        focus: async () => {
          calls.focus += 1
        },
        navigate: async (url) => {
          calls.navigate = url
          return {}
        },
      },
    ],
    openWindow: async (url) => {
      calls.openWindow = url
      return {}
    },
  }
  const event = {
    notification: {
      close: () => {
        calls.close += 1
      },
      data: { url: "/entry/42" },
    },
    waitUntil: (promise) => promise,
  }
  try {
    await handleNotificationClick(event)
  } finally {
    if (previousClients === undefined) {
      delete globalThis.clients
    } else {
      globalThis.clients = previousClients
    }
    if (previousLocation === undefined) {
      delete globalThis.location
    } else {
      globalThis.location = previousLocation
    }
  }

  assert.equal(calls.close, 1)
  assert.equal(calls.focus, 1)
  assert.equal(calls.navigate, "/entry/42")
  assert.equal(calls.openWindow, null)
})

test("notificationclick opens a window when no client exists and guards foreign urls to /", async () => {
  const previousClients = globalThis.clients
  const previousLocation = globalThis.location
  const opened = []
  globalThis.location = { href: SCOPE, origin: "https://app.example" }
  globalThis.clients = {
    matchAll: async () => [],
    openWindow: async (url) => {
      opened.push(url)
      return {}
    },
  }
  try {
    await handleNotificationClick(makeClickEvent("/entry/9"))
    await handleNotificationClick(makeClickEvent("https://evil.example/phish"))
    await handleNotificationClick(makeClickEvent())
  } finally {
    if (previousClients === undefined) {
      delete globalThis.clients
    } else {
      globalThis.clients = previousClients
    }
    if (previousLocation === undefined) {
      delete globalThis.location
    } else {
      globalThis.location = previousLocation
    }
  }

  assert.deepEqual(opened, ["/entry/9", "/", "/"])
})
