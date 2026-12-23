import { expect, test } from "./support/fixtures.js"

test.use({ essentials: true })

/*
 * NF-0601 — the read-only "View briefing" sheet on Home Essentials.
 *
 * The sheet presents buildDeterministicBriefing(buildEssentialItems(...)): the SAME selection as
 * the Essentials list, in the same order, frozen to the snapshot's `now`. It works with AI off and
 * with the model unavailable, makes zero model requests and zero Miniflux writes, and adds no new
 * setting — opening the sheet is the explicit action.
 *
 * Devices use the existing e2e profiles: iPhone Air 420x912, iPhone Duo closed 466x678, Galaxy
 * Z Fold 8 closed 475x751, Z Fold 8 open 704x933 (measured on the phone), iPhone Duo open 951x669 with
 * the synthetic fold at x = 475.5 (WebKit, an iPhone user agent, utils/book-fold.js).
 */

const PHONE = { width: 390, height: 844, touch: true }
const IPHONE_AIR = { width: 420, height: 912, touch: true }
const DUO_CLOSED = { width: 466, height: 678, touch: true }
const ZFOLD8_CLOSED = { width: 475, height: 751, touch: true }
const ZFOLD8_OPEN = {
  width: 704,
  height: 933,
  touch: true,
  deviceScaleFactor: 2,
  userAgent:
    "Mozilla/5.0 (Linux; Android 16; SM-F9xx) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36",
}
const BOOK = { width: 951, height: 669, touch: true }
const IPHONE_UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 26_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.2 Mobile/15E148 Safari/604.1"
const SETTINGS = { markReadBy: "manually" }

const LONG_TITLE =
  "Supremo Tribunal Federal retoma julgamento sobre a responsabilidade das plataformas digitais por conteúdos publicados por usuários em todo o país"

const openHome = (openApp, { viewport = PHONE, scheme = "dark", settings = {}, ...rest } = {}) =>
  openApp({
    path: "/",
    ...viewport,
    settings: { ...SETTINGS, themeMode: scheme, ...settings },
    ...rest,
  })

const trigger = (page) => page.getByRole("button", { name: "View briefing" })
const sheet = (page) => page.getByRole("dialog", { name: "Essential stories" })
const sheetStories = (page) => sheet(page).locator(".home-briefing-story")
const essentialsTitles = (page) =>
  page.locator("li.home-essentials-item a.home-essentials-title").allTextContents()
const sheetTitles = (page) =>
  sheetStories(page).locator(".home-briefing-story-title").allTextContents()

// A story grouped across three sources: one member with a javascript: URL, two with valid ones.
const injectGroupedStory = async (mock) => {
  await mock.inject(1, {
    title: "NF-0601 shared story across three sources",
    feed: 1,
    url: "https://original-a.example.test/nf-0601",
  })
  await mock.inject(1, {
    title: "NF-0601 shared story across three sources",
    feed: 2,
    url: "javascript:alert(1)",
  })
  await mock.inject(1, {
    title: "NF-0601 shared story across three sources",
    feed: 3,
    url: "https://original-c.example.test/nf-0601",
  })
}

const openSheet = async (page) => {
  await trigger(page).click()
  await expect(sheet(page)).toBeVisible()
  return sheet(page)
}

// The sheet animates in (a zoom), so geometry is read only once the box has stopped moving.
const settledBox = async (page, locator) => {
  let previous = null
  let box = await locator.boundingBox()
  for (let attempt = 0; attempt < 40 && box; attempt += 1) {
    const key = `${box.x},${box.y},${box.width},${box.height}`
    if (key === previous) {
      return box
    }
    previous = key
    await page.waitForTimeout(50)
    box = await locator.boundingBox()
  }
  return box
}

// Titles wrap and are fully visible: no horizontal overflow, no ellipsis, no line clamp.
const expectTitlesFullyVisible = async (page) => {
  const titles = await sheet(page)
    .locator(".home-briefing-story-title, .home-briefing-coverage-title")
    .evaluateAll((elements) =>
      elements.map((element) => {
        const style = getComputedStyle(element)
        return {
          fits:
            element.scrollWidth <= element.clientWidth + 1 &&
            element.scrollHeight <= element.clientHeight + 1,
          textOverflow: style.textOverflow,
          lineClamp: style.webkitLineClamp,
          text: element.textContent?.slice(0, 40) ?? "",
        }
      }),
    )
  expect(titles.length).toBeGreaterThan(0)
  for (const title of titles) {
    expect(title.fits, title.text).toBe(true)
    expect(title.textOverflow).not.toBe("ellipsis")
    expect(["none", undefined]).toContain(title.lineClamp)
  }
}

test("NF-0601-BRIEFING-DUO-CLOSED: the sheet lists the Essentials stories in order, fully visible, on the Duo closed", async ({
  openApp,
  mock,
}) => {
  await mock.inject(1, { title: LONG_TITLE, feed: 5 })
  const { page, errors } = await openHome(openApp, { viewport: DUO_CLOSED })

  const essentials = page.getByRole("region", { name: "Essentials", exact: true })
  await expect(essentials).toBeVisible()
  const items = page.locator("li.home-essentials-item")
  await expect(items.first()).toBeVisible()
  const itemCount = await items.count()
  expect(itemCount).toBeGreaterThanOrEqual(1)

  // Entry point: a text button in the Essentials header with a 44x44 touch target.
  const triggerBox = await trigger(page).boundingBox()
  expect(triggerBox).not.toBeNull()
  expect(triggerBox.width).toBeGreaterThanOrEqual(44)
  expect(triggerBox.height).toBeGreaterThanOrEqual(44)

  const dialog = await openSheet(page)
  await expect(dialog.locator(".home-briefing-subtitle")).toHaveText(
    /^Published in the last 24 hours · \d+ sources? · \d+ categor(y|ies)$/,
  )
  // No generated text and no summary button anywhere in the sheet.
  await expect(dialog.getByRole("button", { name: /brief|summar/i })).toHaveCount(0)

  // Full-height sheet, single column, on the closed Duo.
  const dialogBox = await settledBox(page, dialog)
  expect(dialogBox.y).toBeLessThan(2)
  expect(Math.abs(dialogBox.height - DUO_CLOSED.height)).toBeLessThan(2)
  const listBox = await settledBox(page, sheet(page).locator(".home-briefing-list"))
  const storyBox = await settledBox(page, sheetStories(page).first())
  expect(Math.abs(storyBox.width - listBox.width)).toBeLessThan(2) // one story per row

  // The story order equals the Essentials order, numbers included.
  await expect(sheetStories(page)).toHaveCount(itemCount)
  expect(await sheetTitles(page)).toEqual(await essentialsTitles(page))
  const numbers = await sheetStories(page).locator(".home-briefing-number").allTextContents()
  expect(numbers).toEqual(await items.locator(".home-essentials-number").allTextContents())

  // Every title (the long one wraps over several lines) is fully visible.
  await expectTitlesFullyVisible(page)

  // Each story shows source, category and relative time.
  const firstMeta = await sheetStories(page)
    .first()
    .locator(".home-briefing-story-meta")
    .textContent()
  expect(firstMeta).toMatch(/Tecnologia|Mundo|Economia|Ciência/)
  expect(firstMeta).toMatch(/ago|now|min|hour/i)
  expect(
    await sheetStories(page).first().locator(".home-briefing-time time").getAttribute("dateTime"),
  ).toBeTruthy()

  // A persistent Close control; closing restores focus to the "View briefing" button.
  const close = dialog.getByRole("button", { name: "Close" })
  await expect(close).toBeVisible()
  await close.click()
  await expect(dialog).toBeHidden()
  await expect(trigger(page)).toBeFocused()

  expect(await mock.mutations()).toEqual([])
  expect(errors).toEqual([])
})

test("NF-0601-AI-OFF: with AI disabled the sheet works on the phone, closed Fold and open Fold profiles", async ({
  openApp,
  mock,
}) => {
  for (const [name, viewport] of [
    ["iphone-air", IPHONE_AIR],
    ["zfold8-closed", ZFOLD8_CLOSED],
    ["zfold8-open", ZFOLD8_OPEN],
  ]) {
    const { page, errors } = await openHome(openApp, { viewport })
    const aiRequests = []
    page.on("request", (request) => {
      if (new URL(request.url()).pathname.startsWith("/api/ai/")) {
        aiRequests.push(request.url())
      }
    })
    await expect(page.getByRole("region", { name: "Essentials", exact: true })).toBeVisible()
    // AI is off: no "Brief me" control anywhere.
    await expect(page.getByRole("button", { name: "Brief me" })).toHaveCount(0)

    const itemCount = await page.locator("li.home-essentials-item").count()
    expect(itemCount).toBeGreaterThanOrEqual(1)
    const dialog = await openSheet(page)
    await expect(sheetStories(page)).toHaveCount(itemCount)
    expect(await sheetTitles(page)).toEqual(await essentialsTitles(page))
    await expectTitlesFullyVisible(page)
    if (name === "zfold8-open") {
      // The Z Fold 8 open is one pane (an Android device gets no synthetic fold): the sheet is
      // the full window, single column.
      expect(await page.locator(".app").getAttribute("data-book-fold")).toBeNull()
      const box = await settledBox(page, dialog)
      expect(box.x).toBeLessThan(2)
      expect(Math.abs(box.width - viewport.width)).toBeLessThan(2)
    }
    await dialog.getByRole("button", { name: "Close" }).click()
    await expect(dialog).toBeHidden()
    await expect(trigger(page)).toBeFocused()

    expect(aiRequests, name).toEqual([])
    expect(await mock.mutations(), name).toEqual([])
    expect(errors, name).toEqual([])
  }
})

test("NF-0601-MODEL-UNAVAILABLE: every AI endpoint fails and the sheet still makes zero requests", async ({
  openApp,
  mock,
}) => {
  const { page, errors } = await openHome(openApp, {
    viewport: PHONE,
    provisionedApiKey: true,
  })
  // Every AI / summary / LiteLLM endpoint fails if anything tries it.
  await page.route("**/api/ai/**", (route) => route.abort("connectionfailed"))
  const attempted = []
  page.on("request", (request) => {
    const { pathname } = new URL(request.url())
    if (pathname.startsWith("/api/ai/")) {
      attempted.push(`${request.method()} ${pathname}`)
    }
  })

  await expect(page.getByRole("region", { name: "Essentials", exact: true })).toBeVisible()
  await injectGroupedStory(mock)
  await page.reload()
  await expect(page.locator("li.home-essentials-item").first()).toBeVisible()

  const itemCount = await page.locator("li.home-essentials-item").count()
  const dialog = await openSheet(page)
  await expect(sheetStories(page)).toHaveCount(itemCount)
  // Expand the coverage disclosure, close, reopen: still nothing reaches a model.
  const toggle = dialog.getByRole("button", { name: /^Also covered by \d+ sources?$/ }).first()
  await expect(toggle).toBeVisible()
  await toggle.click()
  await expect(dialog.locator(".home-briefing-coverage-item")).toHaveCount(2)
  await dialog.getByRole("button", { name: "Close" }).click()
  await expect(dialog).toBeHidden()
  await expect(trigger(page)).toBeFocused()
  await openSheet(page)
  await expect(sheetStories(page)).toHaveCount(itemCount)
  await dialog.getByRole("button", { name: "Close" }).click()

  expect(attempted).toEqual([])
  expect(await mock.mutations()).toEqual([])
  expect(errors).toEqual([])
})

test("NF-0601-ORIGINAL-LINKS: valid original URLs get the link, a javascript: URL gets none", async ({
  openApp,
  mock,
}) => {
  await injectGroupedStory(mock)
  const { page, errors } = await openHome(openApp, { viewport: PHONE })
  await expect(page.locator("li.home-essentials-item").first()).toBeVisible()

  const dialog = await openSheet(page)
  const story = dialog
    .locator(".home-briefing-story", { hasText: "NF-0601 shared story across three sources" })
    .first()
  await expect(story).toBeVisible()
  await expect(story.getByRole("button", { name: /^Also covered by 2 sources$/ })).toBeVisible()
  await story.getByRole("button", { name: /^Also covered by 2 sources$/ }).click()
  await expect(story.locator(".home-briefing-coverage-item")).toHaveCount(2)

  // Every "Open original" in the sheet is a safe absolute http(s) link in a new tab.
  const originals = dialog.locator(".home-briefing-original")
  const originalCount = await originals.count()
  expect(originalCount).toBeGreaterThanOrEqual(1)
  for (const link of await originals.all()) {
    expect(await link.getAttribute("href")).toMatch(/^https:\/\//)
    expect(await link.getAttribute("target")).toBe("_blank")
    expect(await link.getAttribute("rel")).toBe("noopener noreferrer")
  }

  // The row of the javascript: fixture ("Beta Mundo") has Read but no "Open original"; the valid
  // rows have both. (:scope > keeps each row's own actions and meta, not a nested row's.)
  const rows = story.locator(":scope > .home-briefing-story-body, .home-briefing-coverage-item")
  expect(await rows.count()).toBe(3)
  let sawSafeRow = false
  for (let index = 0; index < 3; index += 1) {
    const row = rows.nth(index)
    const sourceText = await row
      .locator(":scope > .home-briefing-story-meta .home-briefing-source")
      .textContent()
    const source = sourceText?.trim()
    const hasOriginal = await row
      .locator(":scope > .home-briefing-actions .home-briefing-original")
      .count()
    const hasRead = await row.locator(":scope > .home-briefing-actions .home-briefing-read").count()
    expect(hasRead).toBe(1)
    if (source === "Beta Mundo") {
      expect(hasOriginal).toBe(0)
    } else {
      expect(hasOriginal).toBe(1)
      sawSafeRow = true
    }
  }
  expect(sawSafeRow).toBe(true)

  expect(await mock.mutations()).toEqual([])
  expect(errors).toEqual([])
})

test("NF-0601-NO-WRITES: opening, expanding, closing and reopening the sheet makes zero Miniflux writes", async ({
  openApp,
  mock,
}) => {
  await injectGroupedStory(mock)
  const { page, errors } = await openHome(openApp, { viewport: DUO_CLOSED })
  await expect(page.locator("li.home-essentials-item").first()).toBeVisible()

  // Intercept every Miniflux mutation endpoint (PUT/POST entries status, bookmarks, feed writes),
  // matched by URL path (/v1/* on the mock server). A build with VITE_STORY_CANDIDATE_RANKING=1
  // also POSTs /api/story-candidates/v1/rank, a ranking read whose path merely contains /v1/; it
  // is not a Miniflux write, so it is left alone here.
  const writes = []
  await page.route(
    (url) => new URL(url).pathname.startsWith("/v1/"),
    (route) => {
      const method = route.request().method()
      if (method !== "GET" && method !== "HEAD" && method !== "OPTIONS") {
        writes.push(`${method} ${new URL(route.request().url()).pathname}`)
      }
      return route.continue()
    },
  )

  const dialog = await openSheet(page)
  await expect(sheetStories(page)).toHaveCount(
    await page.locator("li.home-essentials-item").count(),
  )
  const toggle = dialog.getByRole("button", { name: /^Also covered by \d+ sources?$/ }).first()
  await toggle.click()
  await expect(dialog.locator(".home-briefing-coverage-item").first()).toBeVisible()
  await dialog.getByRole("button", { name: "Close" }).click()
  await expect(dialog).toBeHidden()
  await expect(trigger(page)).toBeFocused()
  // Reopen: the sheet keeps its content mounted, so the disclosure is still expanded.
  await openSheet(page)
  await expect(sheetStories(page)).toHaveCount(
    await page.locator("li.home-essentials-item").count(),
  )
  await expect(dialog.locator(".home-briefing-coverage-item").first()).toBeVisible()
  await dialog.getByRole("button", { name: "Close" }).click()
  await expect(dialog).toBeHidden()

  expect(writes).toEqual([])
  expect(await mock.mutations()).toEqual([])
  expect(errors).toEqual([])
})

test(
  "NF-0601-DUO-OPEN-FOLD: on the Duo open no interactive element of the sheet crosses the crease band x 455-495",
  { tag: "@webkit" },
  async ({ openApp, mock }) => {
    const { page, errors } = await openHome(openApp, {
      viewport: { ...BOOK, userAgent: IPHONE_UA },
    })
    await expect(page.locator(".app")).toHaveAttribute("data-book-fold", "synthetic")
    await expect(page.getByRole("region", { name: "Essentials", exact: true })).toBeVisible()
    await expect(page.locator("li.home-essentials-item").first()).toBeVisible()

    const dialog = await openSheet(page)
    // The sheet sits on the right page, clear of the crease band.
    const dialogBox = await settledBox(page, dialog)
    expect(dialogBox.x).toBeGreaterThanOrEqual(495)
    expect(dialogBox.x + dialogBox.width).toBeLessThanOrEqual(951 + 1)

    // No interactive element of the sheet intersects x 455-495.
    const crossing = await dialog.evaluateAll((roots) => {
      const selector = [
        "a[href]",
        "button",
        "input",
        "select",
        "textarea",
        "summary",
        "label",
        "[role=button]",
        "[role=link]",
        "[role=switch]",
        "[role=tab]",
        "[role=checkbox]",
        "[role=radio]",
        "[role=option]",
      ].join(", ")
      return roots
        .flatMap((root) => [...root.querySelectorAll(selector)])
        .filter((element) => !element.closest("[inert], [aria-hidden=true]"))
        .map((element) => element.getBoundingClientRect())
        .filter(
          (box) =>
            box.width > 0 &&
            box.height > 0 &&
            box.bottom > 0 &&
            box.top < innerHeight &&
            box.left < 495 &&
            box.right > 455,
        )
        .map((box) => `${Math.round(box.left)}-${Math.round(box.right)}`)
    })
    expect(crossing).toEqual([])

    await expectTitlesFullyVisible(page)
    await dialog.getByRole("button", { name: "Close" }).click()
    await expect(dialog).toBeHidden()
    await expect(trigger(page)).toBeFocused()
    expect(await mock.mutations()).toEqual([])
    expect(errors.filter((message) => !message.includes("ResizeObserver loop"))).toEqual([])
  },
)
