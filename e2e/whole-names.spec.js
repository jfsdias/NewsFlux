import { customizeText } from "./support/app.js"
import { expect, test } from "./support/fixtures.js"

/*
 * WHOLE-NAME — names are never cut (DESIGN.md section 3): saved views, the active view's banner and
 * chips, an attachment's file name, the reader's font names and Catch up's section line wrap; so do
 * the offline notice and the rail's labels. Every name here is invented.
 */

const VIEW = "Harbor reconstruction and night ferry timetable watch for the northern coast"
const FEED = "The Northern Harbor Gazette and Coastal Shipping Observer"
const FOLDER = "Shipping lanes, night ferries and coastal reconstruction works"
const FILE = "northern-harbor-reconstruction-night-ferry-interview-full-recording.mp3"
const SETTINGS = { markReadBy: "manually", themeMode: "dark" }
const PHONE = { width: 420, height: 912 }
const NARROW = { width: 344, height: 800 }
const FOLD = { width: 951, height: 669 }

// Nothing is cut: the element is on screen, holds the whole text and neither scrolls nor clips it.
const expectWhole = async (locator, text) => {
  await expect(locator).toContainText(text)
  // Retried as a whole: a resize can swap the header that holds the name.
  await expect(async () => {
    await locator.scrollIntoViewIfNeeded({ timeout: 1000 })
    const box = await locator.evaluate((node) => ({
      across: node.scrollWidth - node.clientWidth,
      down: node.scrollHeight - node.clientHeight,
      overflow: getComputedStyle(node).textOverflow,
      right: node.getBoundingClientRect().right,
      viewport: innerWidth,
    }))
    expect(box.across).toBeLessThanOrEqual(0)
    expect(box.down).toBeLessThanOrEqual(1)
    expect(box.overflow).not.toBe("ellipsis")
    expect(box.right).toBeLessThanOrEqual(box.viewport)
  }).toPass()
}

// How many stories the offline copy holds. Asked only once the app has created its database:
// opening it first would leave an empty one the app could not upgrade.
const savedEntries = (page) =>
  page.evaluate(async () => {
    const databases = await indexedDB.databases()
    if (!databases.some(({ name }) => name === "newsflux-offline")) {
      return 0
    }
    return new Promise((resolve) => {
      const open = indexedDB.open("newsflux-offline")
      open.onsuccess = () => {
        const database = open.result
        const count = database.transaction("entries").objectStore("entries").count()
        count.onsuccess = () => {
          database.close()
          resolve(count.result)
        }
      }
    })
  })

// The long file name, given to every audio attachment.
const withLongFileName = (entry) => ({
  ...entry,
  enclosures: (entry.enclosures ?? []).map((item) =>
    item.mime_type?.startsWith("audio")
      ? { ...item, url: item.url.replace(/[^/]+$/u, FILE) }
      : item,
  ),
})
// The long folder name, given to the Catch up folders (ids 11 and up).
const withLongFolder = (category) =>
  category && category.id >= 11 ? { ...category, title: `${FOLDER} ${category.id}` } : category

const openPhone = (openApp, path, settings = {}) =>
  openApp({
    path,
    ...PHONE,
    touch: true,
    deviceScaleFactor: 3,
    settings: { ...SETTINGS, ...settings },
  })

test("WHOLE-NAME-1-420: a long saved view and source name wrap in the list and in Sources", async ({
  openApp,
  mock,
}) => {
  await mock.renameFeed(1, FEED)
  const { page, errors } = await openPhone(openApp, "/feed/1")
  await page
    .getByRole("button", { name: /^Search(?::|$)/u })
    .first()
    .click()
  await page.getByRole("search").getByRole("textbox").first().fill("harbor OR ferry")
  await page.getByRole("button", { name: "My views", exact: true }).click()
  const region = page.getByRole("region", { name: "My views" })
  await region.getByRole("textbox").fill(VIEW)
  await region.getByRole("button", { name: "Save this view" }).click()
  await region.getByRole("button", { name: /^Open /u }).click()

  const banner = page.locator(".active-smart-view")
  for (const size of [PHONE, NARROW, FOLD]) {
    await page.setViewportSize(size)
    const name = banner.locator(".active-smart-view__name")
    await expectWhole(name, VIEW)
    // Never squeezed to a sliver beside the eyebrow and the button.
    expect(await name.evaluate((node) => node.clientWidth)).toBeGreaterThanOrEqual(140)
    await expectWhole(banner.locator('[data-chip="source"]'), FEED)
    const leave = await banner.locator(".active-smart-view__leave").boundingBox()
    expect(leave.width).toBeGreaterThanOrEqual(43.5)
  }

  await page.setViewportSize(PHONE)
  await page.goto("/sources")
  const label = page.locator(".saved-view-link__label")
  for (const size of [PHONE, FOLD]) {
    await page.setViewportSize(size)
    await expectWhole(label, VIEW)
    const row = await page.locator(".saved-view-link").boundingBox()
    const text = await label.boundingBox()
    expect(row.height).toBeGreaterThanOrEqual(Math.max(44, text.height))
  }
  expect(errors).toEqual([])
})

test("WHOLE-NAME-2-420: an attachment's file name and the reader's font names wrap", async ({
  openApp,
  mock,
}) => {
  await mock.dataset("lists")
  const { page, errors } = await openPhone(openApp, null)
  await page.route(/\/v1\/(.*\/)?entries(\/\d+)?(\?.*)?$/u, async (route) => {
    if (route.request().method() !== "GET") {
      return route.fallback()
    }
    const response = await route.fetch()
    const body = await response.json()
    await route.fulfill({
      response,
      json: body.entries
        ? { ...body, entries: body.entries.map((entry) => withLongFileName(entry)) }
        : withLongFileName(body),
    })
  })
  const { entries } = await mock.json("/v1/entries?limit=100")
  const podcast = entries.find((entry) =>
    entry.enclosures?.some((item) => item.mime_type?.startsWith("audio")),
  )
  // The reader hides its rail once scrolled (and comes back where it was left), so the Text button
  // is activated directly: reaching it is not what this scenario is about.
  for (const size of [PHONE, NARROW, FOLD]) {
    await page.setViewportSize(size)
    await page.goto(`/all/entry/${podcast.id}`)
    await page.locator("[data-reader-text-trigger]").first().dispatchEvent("click")
    const sheet = page.getByRole("dialog")
    await customizeText(sheet)
    await sheet.getByRole("button", { name: "More", exact: true }).click()
    for (const font of ["Source Sans Pro", "Source Serif Pro", "Sans-serif"]) {
      await expectWhole(sheet.locator(".reader-sheet__font span").getByText(font), font)
    }
    await page.keyboard.press("Escape")
    await expect(sheet).toBeHidden()

    const attachments = page.locator("details.article-enclosures")
    await attachments.evaluate((node) => (node.open = true))
    await expectWhole(page.locator(".article-enclosure-link"), FILE)
  }
  expect(errors).toEqual([])
})

test("WHOLE-NAME-3-420: Catch up shows a long folder name whole under the page", async ({
  openApp,
  mock,
}) => {
  await mock.dataset("morning")
  const { page, errors } = await openPhone(openApp, null)
  await page.route(/\/v1\/(categories|feeds)(\?.*)?$/u, async (route) => {
    const response = await route.fetch()
    const body = await response.json()
    await route.fulfill({
      response,
      json: route.request().url().includes("/v1/feeds")
        ? body.map((feed) => ({ ...feed, category: withLongFolder(feed.category) }))
        : body.map((category) => withLongFolder(category)),
    })
  })
  await page.goto("/catch-up")

  const indicator = page.getByTestId("magazine-indicator").first()
  for (const size of [PHONE, NARROW]) {
    await page.setViewportSize(size)
    await expectWhole(indicator, FOLDER)
    for (const button of await page.locator(".mag-turn-button:visible").all()) {
      const box = await button.boundingBox()
      expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(43.5)
    }
  }

  await page.setViewportSize(FOLD)
  await page.getByRole("button", { name: "Desk mode" }).click()
  await expectWhole(page.locator(".morning-desk-progress p"), FOLDER)
  expect(errors).toEqual([])
})

test("WHOLE-NAME-4-420: the offline notice and the rail are read in full in Portuguese", async ({
  openApp,
}) => {
  const { context, page, errors } = await openApp({
    path: "/all",
    ...NARROW,
    touch: true,
    // The offline copy is only kept under a controlling service worker.
    serviceWorkers: "allow",
    settings: { themeMode: "dark", markReadBy: "view", language: "pt-BR" },
  })
  await expect(page.locator("a.article-entry").first()).toBeVisible()
  // Every rail label fits its 64px button; the longest takes a second line.
  await page.setViewportSize(FOLD)
  const catchUp = page.locator(".medium-navigation-item", { hasText: "Colocar em dia" })
  await expectWhole(catchUp.locator(".medium-navigation-label"), "Colocar em dia")
  await expectWhole(catchUp, "Colocar em dia")
  for (const label of await page.locator(".medium-navigation-label").all()) {
    await expectWhole(label, /\S/u)
  }
  await page.setViewportSize(NARROW)

  await page.evaluate(() => navigator.serviceWorker.ready)
  await page.reload()
  await expect(page.locator("a.article-entry").first()).toBeVisible()
  // The offline copy is downloaded after the list is on screen.
  await expect.poll(() => savedEntries(page)).toBeGreaterThan(0)
  await context.setOffline(true)
  await page.locator("a.article-entry").first().click()

  const notice = page.locator(".offline-status span")
  for (const size of [NARROW, PHONE, FOLD]) {
    await page.setViewportSize(size)
    await expectWhole(notice, "para sincronizar")
  }
  expect(errors).toEqual([])
})
