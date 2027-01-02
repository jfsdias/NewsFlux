import path from "node:path"
import process from "node:process"

import { hitExtent, horizontalOverflow } from "./support/app.js"
import { createChoicesServer } from "./support/choices-server.js"
import { IPHONE_UA } from "./support/duo.js"
import { expect, test } from "./support/fixtures.js"

/*
 * CHOICES: "choices on every device" (ADR 0006, docs/CHOICES_SYNC.md). Two browser contexts are two
 * phones of one account; the server between them is the in-memory one of the app's unit tests. The
 * choices are made on the screens where that is cheap, and put in storage where it is not.
 */

test.use({ essentials: true })

const AIR = { width: 420, height: 912 }
const DUO_CLOSED = { width: 466, height: 678, userAgent: IPHONE_UA, insets: { right: 84 } }
const CHOICES_API = "**/api/reading-signals/v1/choices/**"
const SWITCH = "Keep my choices the same on every device"
const UP_TO_DATE = /^Last updated: \d/
const WAITS_FOR_SERVER = "Your server did not answer. What you change here is kept and goes later."
const ERASED =
  "Your choices were erased from the server on another device. Everything stays here, and this device stopped sharing."
const HIGHLIGHT_ACCOUNT = "1:audit"
const STORY_TITLE = "Canal boats carry the early shift across the old harbour"
const MIN_TARGET = 44
// Pictures for the eye are kept only when asked for.
const SHOTS = process.env.CHOICES_SHOTS
// Longer than the app waits before it asks again on coming back.
const AWAY_MS = 31_000
// Longer than the app waits after a change before it sends.
const SEND_WINDOW_MS = 10_000

/** The wire of one phone to the server both share; with `online` false nothing gets through. */
const connect = async (page, server) => {
  const link = { online: true, sent: [] }
  page.on("request", (request) => {
    const { pathname } = new URL(request.url())
    if (pathname.startsWith("/api/reading-signals/v1/choices/")) {
      link.sent.push(pathname)
    }
  })
  await page.route(CHOICES_API, async (route) => {
    if (!link.online) {
      await route.abort("internetdisconnected")
      return
    }
    const request = route.request()
    const pathname = new URL(request.url()).pathname.replace("/api/reading-signals", "")
    const { answer, status } = server.answer(pathname, request.postDataJSON())
    await route.fulfill({ status, json: answer })
  })
  return link
}

// Once for each phone: a reload must show what the app kept, not the seed again.
const seedOnce = (entries) => {
  if (sessionStorage.getItem("choices-seeded") === null) {
    sessionStorage.setItem("choices-seeded", "1")
    for (const [key, value] of Object.entries(entries)) {
      localStorage.setItem(key, JSON.stringify(value))
    }
  }
}

const openPhone = async (
  openApp,
  server,
  { path: start = "/", device = AIR, seeds, clock = false, provisionedApiKey = true } = {},
) => {
  const { insets, ...size } = device
  const app = await openApp({ ...size, touch: true, provisionedApiKey, path: null })
  const link = await connect(app.page, server)
  if (insets) {
    const cdp = await app.context.newCDPSession(app.page)
    await cdp.send("Emulation.setSafeAreaInsetsOverride", { insets })
  }
  if (seeds) {
    await app.context.addInitScript(seedOnce, seeds)
  }
  if (clock) {
    await app.page.clock.install()
  }
  await app.page.goto(start)
  return { ...app, link }
}

const stored = (page, key) =>
  page.evaluate((name) => JSON.parse(localStorage.getItem(name) ?? "null"), key)

// Inside the app, without loading the page again.
const openSources = async (page) => {
  await page.getByTestId("compact-nav-sources").tap()
  await expect(page.getByRole("heading", { name: "Sources", level: 1 })).toBeVisible()
}

const openSettings = async (page, tab) => {
  await openSources(page)
  await page.getByRole("button", { name: "User menu" }).tap()
  await page.getByRole("menuitem", { name: "Settings", exact: true }).tap()
  await page.locator(`[data-settings-tab-key="${tab}"]`).tap()
}

// From a page of Settings: back to its list first.
const closeSettings = async (page) => {
  await page.getByRole("button", { name: "Back to Settings" }).tap()
  await page.getByRole("button", { name: "Close Settings" }).tap()
  await expect(page.locator(".settings-modal")).toHaveCount(0)
}

const theSwitch = (page) => page.getByRole("switch", { name: SWITCH })
const devices = (page, name = "Your devices") => page.getByRole("region", { name })
const line = (page, name) => devices(page, name).getByRole("status")

const turnOn = async (page) => {
  await openSettings(page, "offline-data")
  await expect(theSwitch(page)).not.toBeChecked()
  await theSwitch(page).tap()
  await expect(theSwitch(page)).toBeChecked()
  await expect(line(page)).toHaveText(UP_TO_DATE)
}

const muteWord = async (page, word) => {
  await openSettings(page, "reading")
  await page.getByRole("textbox", { name: "Word or phrase" }).first().fill(word)
  await page.getByRole("button", { name: "Mute", exact: true }).tap()
  await expect(page.getByRole("button", { name: `Unmute ${word}` })).toBeVisible()
  await closeSettings(page)
}

const openSourceActions = async (page, folder, source) => {
  await openSources(page)
  const actions = page.getByRole("button", { name: `Actions for ${source}`, exact: true })
  const expander = page.getByRole("button", { name: `Expand ${folder}` })
  await expect(actions.or(expander).first()).toBeVisible()
  if (!(await actions.isVisible())) {
    await expander.tap()
  }
  await actions.tap()
}

const pinSource = async (page, folder, source) => {
  await openSourceActions(page, folder, source)
  await page.getByRole("menuitem", { name: "Pin to top" }).tap()
  await expect(page.getByRole("menuitem", { name: "Pin to top" })).toBeHidden()
}

const expectPinned = async (page, folder, source) => {
  await openSourceActions(page, folder, source)
  await expect(page.getByRole("menuitem", { name: "Unpin" })).toBeVisible()
  // A tap outside puts the menu away.
  await page.getByRole("heading", { name: "Sources", level: 1 }).tap()
  await expect(page.getByRole("menuitem", { name: "Unpin" })).toBeHidden()
}

// A story long enough to be left half read, with every sentence naming its paragraph.
const LONG_BODY = Array.from(
  { length: 60 },
  (_, index) =>
    `<p>${`Keeper ${index + 1} wrote the water level down before noon. `.repeat(6)}</p>`,
).join("")
const PLACE = "place|recent"

const serveLongStory = async (mock, { context }) => {
  const entry = await mock.json("/v1/entries/501")
  await context.route(`${mock.url}/v1/entries/501`, (route) =>
    route.fulfill({ json: { ...entry, content: LONG_BODY } }),
  )
}

const sharedPlaces = async (page) => {
  const record = await stored(page, "shared-places-v1")
  return record?.places
}
const savedPlaces = async (page) => {
  const record = await stored(page, "reading-continuity-v1")
  return (record?.records ?? []).filter(({ entryId }) => entryId === 501)
}

const openStory = async (page) => {
  await page.goto("/all/entry/501")
  await expect(page.locator(".article-body p").first()).toBeVisible()
  // Until the asynchronous fingerprint and restoration setup is complete.
  await page.waitForTimeout(500)
}

const story = (page) =>
  page.locator(".adaptive-scroll-area-native", { has: page.locator(".article-body") })
const scrollTop = (page) => story(page).evaluate((node) => node.scrollTop)

const scrollBy = async (page, distance) => {
  const before = await scrollTop(page)
  await story(page).hover()
  await page.mouse.wheel(0, distance)
  await expect.poll(() => scrollTop(page)).toBeGreaterThanOrEqual(before + distance - 2)
}

/** The words that many characters into the story, and how far they are from its top edge. */
const wordsAt = (page, { text }) =>
  page.evaluate((position) => {
    const body = document.querySelector(".article-body")
    const edge = body.closest(".adaptive-scroll-area-native").getBoundingClientRect().top
    const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT)
    let before = 0
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const offset = position - before
      if (offset < node.length) {
        const range = document.createRange()
        range.setStart(node, offset)
        range.setEnd(node, offset + 1)
        return {
          words: node.data.slice(offset, offset + 40),
          gap: range.getBoundingClientRect().top - edge,
        }
      }
      before += node.length
    }
    return null
  }, text)

const hide = (page) =>
  page.evaluate(() => {
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" })
    document.dispatchEvent(new Event("visibilitychange"))
  })

// What the app asks of the network about the choices, and whether it may outlive the page.
const noteKeepalive = () => {
  const send = globalThis.fetch
  globalThis.keptAlive = []
  globalThis.fetch = (input, init) => {
    if (String(input).includes("/v1/choices/")) {
      globalThis.keptAlive.push(init.keepalive)
    }
    return send(input, init)
  }
}

/** Half read on one phone, opened at the same words on the other, and finished there. */
const readOnOneFinishOnTheOther = async (mock, server, first, second) => {
  await serveLongStory(mock, first)
  await serveLongStory(mock, second)
  await first.context.addInitScript(noteKeepalive)
  await openStory(first.page)
  await expect(line(first.page)).toHaveCount(0)
  await first.page.clock.pauseAt(await first.page.evaluate(() => Date.now() + 1000))

  // Just under a minute of scrolling asks the server for nothing.
  const quiet = first.link.sent.length
  for (let turn = 0; turn < 14; turn += 1) {
    await scrollBy(first.page, 150)
    await first.page.clock.runFor(4000)
  }
  expect(first.link.sent).toHaveLength(quiet)
  expect(server.values[PLACE]).toBeUndefined()
  // Then once.
  await first.page.clock.runFor(10_000)
  await expect.poll(() => server.values[PLACE]?.length).toBe(1)
  expect(first.link.sent).toHaveLength(quiet + 1)
  const [{ line: early }] = server.values[PLACE]

  // Further down, and to the background: it goes at once, with the clock standing still.
  await scrollBy(first.page, 450)
  await first.page.clock.runFor(200)
  await hide(first.page)
  await expect.poll(() => server.values[PLACE][0].line.text).toBeGreaterThan(early.text)
  expect(await first.page.evaluate(() => globalThis.keptAlive.at(-1))).toBe(true)
  const [kept] = server.values[PLACE]
  expect(Object.keys(kept).toSorted()).toEqual(["at", "entryId", "line", "scope"])
  const there = await wordsAt(first.page, kept.line)
  expect(Math.abs(there.gap - kept.line.gap)).toBeLessThanOrEqual(2)
  await first.page.clock.resume()

  // A narrower screen and larger text: the same words, as far from the top.
  await comeBack(second.page)
  await expect.poll(() => sharedPlaces(second.page)).toMatchObject([{ line: kept.line }])
  await second.page.setViewportSize({ width: 360, height: 700 })
  await second.context.addInitScript(() => {
    const settings = JSON.parse(localStorage.getItem("settings") ?? "{}")
    localStorage.setItem("settings", JSON.stringify({ ...settings, fontSize: 1.4 }))
  })
  await openStory(second.page)
  await expect
    .poll(async () => {
      const { gap } = await wordsAt(second.page, kept.line)
      return Math.abs(gap - kept.line.gap)
    })
    .toBeLessThanOrEqual(2)
  const here = await wordsAt(second.page, kept.line)
  expect(here.words).toBe(there.words)

  // Finished there and closed in the same breath, before the scroll rests: the first phone forgets it.
  await story(second.page).evaluate((node) => {
    node.addEventListener("scroll", () => {
      if (node.scrollTop + node.clientHeight >= node.scrollHeight - 1) {
        document.body.dispatchEvent(
          new KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true }),
        )
      }
    })
  })
  await story(second.page).hover()
  await second.page.mouse.wheel(0, 100_000)
  await expect(second.page.locator(".article-body")).toHaveCount(0)
  await expect.poll(() => server.values[PLACE]).toBeUndefined()
  await comeBack(first.page)
  await expect.poll(() => sharedPlaces(first.page)).toEqual([])
  expect(await savedPlaces(first.page)).toEqual([])
  await openStory(first.page)
  expect(await scrollTop(first.page)).toBeLessThan(20)
}

const select = (page) =>
  page.evaluate(() => {
    const node = document.querySelector(".article-body p")
    node.scrollIntoView({ block: "center" })
    const text = [...node.childNodes].find((child) => child.nodeType === Node.TEXT_NODE)
    const range = document.createRange()
    range.setStart(text, 4)
    range.setEnd(text, 64)
    const selection = document.getSelection()
    selection.removeAllRanges()
    selection.addRange(range)
  })

const highlightRecord = (overrides) => ({
  account: HIGHLIGHT_ACCOUNT,
  entryId: 501,
  url: "https://feed21.example.invalid/story/501",
  title: STORY_TITLE,
  source: "Morning Lantern",
  publishedAt: "2026-01-02T06:00:00Z",
  prefix: "",
  suffix: "",
  position: 4,
  note: "",
  createdAt: 1_700_000_000_000,
  updatedAt: 1_700_000_000_000,
  ...overrides,
})

const highlights = (...records) => ({ version: 1, highlights: records })

const savedView = (id, name, query) => ({
  id,
  name,
  query,
  source: "all",
  sourceId: null,
  showStatus: "unread",
  orderBy: "published_at",
  orderDirection: "desc",
  filterDate: null,
})

const byAccount = (mock, field, value) => ({
  version: 1,
  accounts: [{ key: JSON.stringify([mock.url, 1]), [field]: value }],
})

/** The reader comes back after a while: another app, and then this one again. */
const comeBack = async (page) => {
  await page.clock.fastForward(AWAY_MS)
  await page.evaluate(() => {
    let state = "hidden"
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => state })
    document.dispatchEvent(new Event("visibilitychange"))
    state = "visible"
    document.dispatchEvent(new Event("visibilitychange"))
  })
}

test("CHOICES-1: with sharing off, choosing asks the server for nothing", async ({
  openApp,
  mock,
}) => {
  await mock.dataset("morning")
  const server = createChoicesServer()
  const { page, link, errors } = await openPhone(openApp, server, {
    path: "/catch-up/entry/501",
    clock: true,
  })
  await expect(page.locator(".article-body p").first()).toBeVisible()
  await select(page)
  await page
    .getByRole("toolbar", { name: "Selected passage" })
    .getByRole("button", { name: "Highlight", exact: true })
    .tap()
  await expect.poll(() => stored(page, "highlights-v1")).not.toBeNull()

  await page.goto("/")
  await muteWord(page, "regatta")
  await pinSource(page, "Cities", "Harbour Notes")
  await openSettings(page, "offline-data")
  await expect(theSwitch(page)).not.toBeChecked()
  await expect(line(page)).toHaveCount(0)
  await page.clock.runFor(SEND_WINDOW_MS)

  expect(link.sent).toEqual([])
  expect(server.requests).toEqual([])
  expect(await stored(page, "choices-sync-v1")).toBeNull()
  expect(errors).toEqual([])
})

test("CHOICES-2: two phones with different choices both show all of them", async ({
  openApp,
  mock,
}) => {
  await mock.dataset("morning")
  const server = createChoicesServer()
  const first = await openPhone(openApp, server, {
    seeds: {
      "highlights-v1": highlights(highlightRecord({ id: "a", quote: "crew arrives before" })),
      "smart-views-v1": byAccount(mock, "views", [savedView("view-a", "Harbour", "harbour")]),
      "home-preferences-v1": byAccount(mock, "preferences", {
        sources: { 21: 1 },
        categories: {},
      }),
    },
  })
  const second = await openPhone(openApp, server, {
    seeds: {
      "highlights-v1": highlights(highlightRecord({ id: "b", quote: "the kettles start" })),
      "smart-views-v1": byAccount(mock, "views", [savedView("view-b", "Kettles", "kettle")]),
      "home-preferences-v1": byAccount(mock, "preferences", {
        sources: {},
        categories: { 12: -1 },
      }),
    },
  })
  await muteWord(first.page, "regatta")
  await pinSource(first.page, "Cities", "Harbour Notes")
  await muteWord(second.page, "sourdough")
  await pinSource(second.page, "Kitchen", "Slow Oven")

  await turnOn(first.page)
  await turnOn(second.page)
  // The first one hears of the second's when it opens again.
  for (const { page } of [first, second]) {
    await page.goto("/")
    await expect.poll(() => stored(page, "mutes-v1")).toHaveLength(2)
    await openSettings(page, "reading")
    await expect(page.getByRole("button", { name: "Unmute regatta" })).toBeVisible()
    await expect(page.getByRole("button", { name: "Unmute sourdough" })).toBeVisible()
    await closeSettings(page)

    await expectPinned(page, "Cities", "Harbour Notes")
    await expectPinned(page, "Kitchen", "Slow Oven")

    await page.getByTestId("sources-highlights").tap()
    const list = page.getByTestId("highlights-page")
    await expect(list.getByRole("button", { name: "crew arrives before" })).toBeVisible()
    await expect(list.getByRole("button", { name: "the kettles start" })).toBeVisible()

    await page.goto("/")
    await page.getByRole("button", { name: "Home tools" }).tap()
    const tools = page.getByRole("dialog", { name: "Home tools" })
    const saved = tools.getByRole("list", { name: "Saved choices" }).getByRole("listitem")
    await expect(saved.filter({ hasText: "Morning Lantern" })).toContainText(
      "More from this source",
    )
    await expect(saved.filter({ hasText: "Kitchen" })).toContainText("Less from this folder")
    await page.keyboard.press("Escape")
    await expect(tools).toBeHidden()

    await page.getByRole("button", { name: "Search", exact: true }).first().tap()
    const search = page.getByRole("dialog")
    await expect(search.getByRole("button", { name: "Open Harbour" })).toBeVisible()
    await expect(search.getByRole("button", { name: "Open Kettles" })).toBeVisible()
    expect([...first.errors, ...second.errors]).toEqual([])
  }
})

test("CHOICES-3: a change on one phone is on the other when it comes back, with no reload", async ({
  openApp,
  mock,
}) => {
  await mock.dataset("morning")
  const server = createChoicesServer()
  const seeds = {
    "highlights-v1": highlights(highlightRecord({ id: "a", quote: "crew arrives before" })),
    "mutes-v1": [
      { id: "m", kind: "word", term: "regatta", createdAt: Date.now(), expiresAt: null },
    ],
  }
  const first = await openPhone(openApp, server, { seeds, clock: true })
  await turnOn(first.page)
  await closeSettings(first.page)
  const second = await openPhone(openApp, server, { clock: true })
  await turnOn(second.page)
  await closeSettings(second.page)
  await openSettings(second.page, "reading")
  const unmute = second.page.getByRole("button", { name: "Unmute regatta" })
  await expect(unmute).toBeVisible()
  await second.page.evaluate(() => {
    globalThis.choicesNotReloaded = true
  })

  await openSettings(first.page, "reading")
  await first.page.getByRole("button", { name: "Unmute regatta" }).tap()
  await closeSettings(first.page)
  await pinSource(first.page, "Kitchen", "Slow Oven")
  await openSources(first.page)
  await first.page.getByTestId("sources-highlights").tap()
  await first.page.getByRole("button", { name: "crew arrives before" }).tap()
  const sheet = first.page.getByRole("dialog", { name: "Highlight", exact: true })
  await sheet.getByRole("textbox", { name: "Note" }).fill("Ask at the harbour office.")
  await sheet.getByRole("button", { name: "Done" }).tap()
  await expect
    .poll(() => server.values)
    .toMatchObject({
      "pin|26": true,
      "highlight|a": { note: "Ask at the harbour office." },
    })
  await expect.poll(() => server.values["mute|word:regatta"]).toBeUndefined()
  await expect(unmute).toBeVisible() // not asked for yet

  await comeBack(second.page)

  await expect(unmute).toHaveCount(0)
  await closeSettings(second.page)
  await expectPinned(second.page, "Kitchen", "Slow Oven")
  await second.page.getByTestId("sources-highlights").tap()
  await expect(second.page.getByText("Ask at the harbour office.")).toBeVisible()
  expect(await second.page.evaluate(() => globalThis.choicesNotReloaded)).toBe(true)

  await readOnOneFinishOnTheOther(mock, server, first, second)
  expect([...first.errors, ...second.errors]).toEqual([])
})

test("CHOICES-4: a change made without a connection is kept and goes when it returns", async ({
  openApp,
  mock,
}) => {
  await mock.dataset("morning")
  const server = createChoicesServer()
  const { context, page, link, errors } = await openPhone(openApp, server)
  await turnOn(page)
  await closeSettings(page)

  link.online = false
  await context.setOffline(true)
  await muteWord(page, "regatta")
  await openSettings(page, "offline-data")
  await expect(line(page)).toHaveText(WAITS_FOR_SERVER)
  expect(server.values).toEqual({})

  link.online = true
  await context.setOffline(false)
  await expect.poll(() => Object.keys(server.values)).toContain("mute|word:regatta")
  await expect(line(page)).toHaveText(UP_TO_DATE)
  expect(errors).toEqual([])
})

test("CHOICES-5: erased from one phone, the other keeps everything and stops sharing", async ({
  openApp,
  mock,
}) => {
  await mock.dataset("morning")
  const server = createChoicesServer()
  const first = await openPhone(openApp, server, {
    seeds: {
      "highlights-v1": highlights(highlightRecord({ id: "a", quote: "crew arrives before" })),
    },
  })
  await muteWord(first.page, "regatta")
  await turnOn(first.page)
  await closeSettings(first.page)
  const second = await openPhone(openApp, server, { clock: true })
  await turnOn(second.page)
  await closeSettings(second.page)
  await expect.poll(() => stored(second.page, "mutes-v1")).toHaveLength(1)

  await openSettings(first.page, "offline-data")
  await first.page.getByRole("button", { name: "Erase my choices from the server" }).tap()
  const question = first.page.getByRole("dialog", {
    name: "Erase your choices from the server?",
  })
  await expect(question).toContainText("up to 7 more days")
  await question.getByRole("button", { name: "Erase from the server" }).tap()
  await expect(first.page.getByText("The server's copy was erased.")).toBeVisible()
  await expect(theSwitch(first.page)).not.toBeChecked()
  await expect(
    first.page.getByRole("button", { name: "Erase my choices from the server Off" }),
  ).toBeVisible()
  expect(server.values).toEqual({})

  // On Home, wherever the reader is, the other phone hears of it.
  await second.page.getByTestId("compact-nav-home").tap()
  await comeBack(second.page)
  await expect(second.page.getByText(ERASED)).toBeVisible()
  await openSettings(second.page, "offline-data")
  await expect(theSwitch(second.page)).not.toBeChecked()
  await expect(line(second.page)).toHaveText(ERASED)
  await closeSettings(second.page)

  // It keeps everything, and sends nothing back, whatever is chosen next.
  const requests = second.link.sent.length
  await muteWord(second.page, "sourdough")
  await second.page.evaluate(() => globalThis.dispatchEvent(new Event("online")))
  await second.page.clock.runFor(SEND_WINDOW_MS)
  expect(second.link.sent).toHaveLength(requests)
  expect(server.values).toEqual({})
  expect(await stored(second.page, "choices-sync-v1")).toBeNull()
  const mutes = await stored(second.page, "mutes-v1")
  expect(mutes.map(({ term }) => term)).toEqual(["regatta", "sourdough"])
  const kept = await stored(second.page, "highlights-v1")
  expect(kept.highlights).toHaveLength(1)

  // Seen once: the line is not there the next time.
  await openSettings(second.page, "offline-data")
  await expect(theSwitch(second.page)).not.toBeChecked()
  await expect(line(second.page)).toHaveCount(0)
  expect([...first.errors, ...second.errors]).toEqual([])
})

test("CHOICES-6: a server that cannot take the choices leaves it off and says why", async ({
  openApp,
}) => {
  const server = createChoicesServer()
  const { page, errors } = await openPhone(openApp, server)
  const missing = "This server does not offer this yet, so it stays off."
  const answers = [
    [missing, (route) => route.fulfill({ status: 404, json: { error: "not_found" } })],
    [
      missing,
      (route) =>
        route.fulfill({ status: 403, contentType: "text/html", body: "<title>Blocked</title>" }),
    ],
    [
      "Your server did not answer, so it stays off. Check the connection and try again.",
      (route) => route.abort(),
    ],
  ]
  for (const [message, answer] of answers) {
    await page.goto("/")
    await page.route(CHOICES_API, answer, { times: 1 })
    await openSettings(page, "offline-data")
    await theSwitch(page).tap()
    await expect(page.getByText(message)).toBeVisible()
    await expect(theSwitch(page)).not.toBeChecked()
    await expect(line(page)).toHaveCount(0)
    expect(await stored(page, "choices-sync-v1")).toBeNull()
  }
  expect(server.requests).toEqual([])
  expect(errors).toEqual([])

  // Signed in without an API key: the server is not asked, and not blamed.
  const keyless = await openPhone(openApp, server, { provisionedApiKey: false })
  await openSettings(keyless.page, "offline-data")
  await theSwitch(keyless.page).tap()
  await expect(
    keyless.page.getByText("This works when you sign in with a Miniflux API key, so it stays off."),
  ).toBeVisible()
  await expect(theSwitch(keyless.page)).not.toBeChecked()
  expect(keyless.link.sent).toEqual([])
  expect(keyless.errors).toEqual([])
})

const BACKUP = {
  format: "reactflux-settings",
  schemaVersion: 1,
  data: { settings: {}, hotkeys: {}, sidebar: { expandedCategories: [] } },
}

const chooseBackup = (page) =>
  page.locator('input[type="file"][accept*="json"]').setInputFiles({
    name: "backup.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(BACKUP)),
  })

test("CHOICES-8: what also changes the other devices says so before it is done", async ({
  openApp,
  mock,
}) => {
  await mock.dataset("morning")
  const server = createChoicesServer()
  const { page, errors } = await openPhone(openApp, server, {
    seeds: {
      "smart-views-v1": byAccount(mock, "views", [savedView("view-a", "Harbour", "harbour")]),
    },
  })
  const alsoViews = "They will also be deleted on your other devices."
  const alsoBackup =
    "Your other devices change too. Pinned sources, their colors and any muted words and sources in the file replace theirs. Its highlights and notes are added to theirs and to your server."

  const ask = async (title, sentence, isSharing) => {
    const question = page.getByRole("dialog", { name: title })
    await expect(question).toBeVisible()
    await expect(question.getByText(sentence)).toHaveCount(isSharing ? 1 : 0)
    await question.getByRole("button", { name: "Cancel", exact: true }).tap()
    await expect(question).toBeHidden()
  }
  const askBoth = async (isSharing) => {
    await page.goto("/")
    await page.getByRole("button", { name: "Search", exact: true }).first().tap()
    await page.getByRole("button", { name: "Reset views" }).tap()
    await ask("Delete all views for this account?", alsoViews, isSharing)
    await page.goto("/")
    await openSettings(page, "general")
    await chooseBackup(page)
    await ask("Import settings backup?", alsoBackup, isSharing)
  }

  await askBoth(false)
  await page.goto("/")
  await turnOn(page)
  await askBoth(true)
  expect(server.values).toHaveProperty(["view|view-a"])
  expect(errors).toEqual([])
})

const WORDS = {
  "en-US": {
    section: "Your devices",
    label: SWITCH,
    line: UP_TO_DATE,
    erase: /^Erase my choices from the server/,
    eraseTitle: "Erase your choices from the server?",
    reset: "Reset all settings",
    resetTitle: "Confirm reset",
    alsoCleared: "Your pinned sources and their colors will also be cleared on your other devices.",
    cancel: "Cancel",
    data: "Data",
    sevenDays: "up to 7 more days",
    importTitle: "Import settings backup?",
    alsoReplaced: "Your other devices change too.",
  },
  "pt-BR": {
    section: "Seus dispositivos",
    label: "Manter minhas escolhas iguais em todos os dispositivos",
    line: /^Última atualização: \d/,
    erase: /^Apagar minhas escolhas do servidor/,
    eraseTitle: "Apagar suas escolhas do servidor?",
    reset: "Redefinir todos os ajustes",
    resetTitle: "Confirmar redefinição",
    alsoCleared:
      "As fontes fixadas e as cores delas também serão apagadas nos seus outros dispositivos.",
    cancel: "Cancelar",
    data: "Dados",
    sevenDays: "por até mais 7 dias",
    importTitle: "Importar backup de ajustes?",
    alsoReplaced: "Seus outros dispositivos também mudam.",
  },
}

// What the screen keeps for itself on the right, as the styles see it (the closed Duo: the camera).
const rightInset = (page) =>
  page.evaluate(() => {
    const probe = document.createElement("div")
    probe.style.paddingRight = "env(safe-area-inset-right, 0px)"
    document.body.append(probe)
    const inset = Number.parseFloat(getComputedStyle(probe).paddingRight)
    probe.remove()
    return inset
  })

// Words that leave the screen, are clipped, or are broken in the middle.
const cut = (locator, inset) =>
  locator.evaluate((root, inset) => {
    const found = []
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
    while (walker.nextNode()) {
      const node = walker.currentNode
      for (const { 0: word, index } of node.data.matchAll(/[^\s\-/·]+/gu)) {
        const range = document.createRange()
        range.setStart(node, index)
        range.setEnd(node, index + word.length)
        const rects = [...range.getClientRects()]
        if (new Set(rects.map(({ top }) => Math.round(top))).size > 1) {
          found.push(`split: ${word}`)
        }
        if (rects.some(({ left, right }) => left < -0.5 || right > innerWidth - inset + 0.5)) {
          found.push(`off screen: ${word}`)
        }
      }
    }
    for (const node of [root, ...root.querySelectorAll("*")]) {
      const { overflowX, textOverflow } = getComputedStyle(node)
      const isClipping = overflowX === "hidden" || textOverflow === "ellipsis"
      if (isClipping && node.textContent.trim() && node.scrollWidth > node.clientWidth + 1) {
        found.push(`clipped: ${node.className}`)
      }
    }
    return found
  }, inset)

const picture = async (page, name) => {
  if (SHOTS) {
    // Dialogs and notices are still arriving when they first count as visible.
    await page.screenshot({ path: path.join(SHOTS, `${name}.png`), animations: "disabled" })
  }
}

const expectWhole = async (page, locator) => {
  expect(await cut(locator, await rightInset(page))).toEqual([])
  expect(await horizontalOverflow(page)).toBe(false)
}

// The larger of the box and of what answers a tap: a switch's target reaches past its box, and the
// half-pixel scan of a 44px button can come out a pixel short.
const expectTouchable = async (locator) => {
  await locator.scrollIntoViewIfNeeded()
  const { box, hit } = await hitExtent(locator)
  expect(Math.max(box.width, hit.width)).toBeGreaterThanOrEqual(MIN_TARGET - 0.5)
  expect(Math.max(box.height, hit.height)).toBeGreaterThanOrEqual(MIN_TARGET - 0.5)
}

const expectQuestion = async (page, { title, open, words, name, says }) => {
  await open()
  const dialog = page.getByRole("dialog", { name: title })
  await expect(dialog).toBeVisible()
  await expect(dialog).toContainText(says)
  await expect(dialog).toHaveCSS("opacity", "1")
  await expectWhole(page, dialog)
  for (const button of await dialog.getByRole("button").all()) {
    await expectTouchable(button)
  }
  await picture(page, name)
  // At 200% the question is taller than a closed Duo: it scrolls, and its title is still there.
  const heading = dialog.getByText(title, { exact: true })
  await heading.scrollIntoViewIfNeeded()
  await expect(heading).toBeInViewport({ ratio: 1 })
  await picture(page, `${name}-top`)
  await dialog.getByRole("button", { name: words.cancel, exact: true }).tap()
  await expect(dialog).toBeHidden()
}

for (const [id, device] of [
  ["air", AIR],
  ["duo-closed", DUO_CLOSED],
]) {
  for (const [short, language] of [
    ["en", "en-US"],
    ["pt", "pt-BR"],
  ]) {
    test(`CHOICES-7-${id}-${short}: the section and the three questions fit, at 200% too`, async ({
      openApp,
    }) => {
      const words = WORDS[language]
      const { page, errors } = await openPhone(openApp, createChoicesServer(), {
        device,
        seeds: {
          settings: { language, languageChosen: true, themeMode: "dark" },
        },
      })
      // By its address: the names of the buttons on the way there are translated.
      await page.goto("/settings")
      await page.locator('[data-settings-tab-key="offline-data"]').tap()
      expect(await rightInset(page)).toBe(device.insets?.right ?? 0)
      const section = devices(page, words.section)
      const control = section.getByRole("switch", { name: words.label })
      const erase = page.getByRole("button", { name: words.erase })

      for (const size of [100, 200]) {
        const name = `${id}-${short}-${size}`
        await page.addStyleTag({ content: `html { font-size: ${size}% !important }` })
        if (size === 100) {
          await section.scrollIntoViewIfNeeded()
          await expectWhole(page, section)
          await expectTouchable(control)
          await picture(page, `${name}-off`)
          await control.tap()
        }
        await expect(control).toBeChecked()
        await expect(section.getByRole("status")).toHaveText(words.line)
        await section.getByRole("status").scrollIntoViewIfNeeded()
        await expectWhole(page, section)
        await expectTouchable(control)
        await control.scrollIntoViewIfNeeded()
        await picture(page, `${name}-on`)
        await section.getByRole("status").scrollIntoViewIfNeeded()
        await picture(page, `${name}-line`)

        await erase.scrollIntoViewIfNeeded()
        await expectWhole(page, page.getByRole("region", { name: words.data, exact: true }))
        await expectTouchable(erase)
        await picture(page, `${name}-data`)
        await expectQuestion(page, {
          title: words.eraseTitle,
          open: () => erase.tap(),
          words,
          says: words.sevenDays,
          name: `${name}-erase`,
        })
        await expectQuestion(page, {
          title: words.resetTitle,
          open: () => page.getByRole("button", { name: words.reset, exact: true }).tap(),
          words,
          says: words.alsoCleared,
          name: `${name}-reset`,
        })
      }
      for (const size of [100, 200]) {
        await page.goto("/settings")
        await page.locator('[data-settings-tab-key="general"]').tap()
        await page.addStyleTag({ content: `html { font-size: ${size}% !important }` })
        await expectQuestion(page, {
          title: words.importTitle,
          open: () => chooseBackup(page),
          words,
          says: words.alsoReplaced,
          name: `${id}-${short}-${size}-import`,
        })
      }
      expect(errors).toEqual([])
    })
  }
}
