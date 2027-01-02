import { inBand, IPHONE_UA, LANDSCAPE } from "./support/duo.js"
import { expect, test } from "./support/fixtures.js"
import { expectPlace, position, SCROLLER, settle } from "./support/list-place.js"
import { paintedContrast, solidPhotos } from "./support/painted-contrast.js"
import { savedHoldsAll } from "./support/saved-list.js"

/*
 * LIST-COVER — All, Today, one source or one folder open on their first story's photo: it reaches the
 * top edge, behind the clock and the header, and its headline sits on the faded end (ListCover.css,
 * FeedMagazine.css). Sizes and top insets of the owner's phones.
 */

const PHONES = [
  { width: 420, height: 912, top: 62 },
  { width: 475, height: 751, top: 42 },
  { width: 466, height: 678, top: 0 },
]
const [AIR] = PHONES
const COVER = ".feedmag-cell-cover"
const HEADER = ".list-header-overlay"
const column = (page) => page.locator(".entry-col")

const openList = async (
  { mock, openApp },
  path,
  { width, height, top = 0 } = AIR,
  settings = {},
  prepare,
) => {
  await mock.dataset("lists")
  const { context, page } = await openApp({
    path: null,
    width,
    height,
    touch: true,
    settings: { markReadBy: "manually", themeMode: "dark", ...settings },
  })
  await prepare?.(context)
  const cdp = await context.newCDPSession(page)
  await cdp.send("Emulation.setSafeAreaInsetsOverride", { insets: { top, bottom: 24 } })
  await page.goto(path)
  await expect(page.locator(".entry-list a.article-entry").first()).toBeVisible()
  return { cdp, page }
}

/** Every story of a feed without its picture. */
const withoutPhotos = (context) =>
  context.route(/\/v1\/(feeds\/\d+\/)?entries(\?|$)/, async (route) => {
    const response = await route.fetch()
    const body = await response.json()
    for (const entry of body.entries ?? []) {
      entry.content = entry.content.replaceAll(/<figure>.*?<\/figure>/g, "")
    }
    await route.fulfill({ response, json: body })
  })

/** One story hidden by a muted word, and one that arrives broken and is left out. */
const withNotices = async (context) => {
  await context.addInitScript(() => {
    const mute = { id: "w1", kind: "word", term: "bridge", createdAt: Date.now(), expiresAt: null }
    localStorage.setItem("mutes-v1", JSON.stringify([mute]))
  })
  await context.route(/\/v1\/(feeds\/\d+\/)?entries(\?|$)/, async (route) => {
    const response = await route.fetch()
    const body = await response.json()
    if (body.entries?.length > 2) {
      body.entries.at(-1).id = "broken"
    }
    await route.fulfill({ response, json: body })
  })
}

const boxOf = (page, selector) =>
  page
    .locator(selector)
    .first()
    .evaluate((element) => {
      const { bottom, left, right, top } = element.getBoundingClientRect()
      return { bottom, left, right, top }
    })

/** The header and its notices are on the cover alone: its name starts there, and no story is under them. */
const expectOnCover = (page, [header, ...notices]) =>
  expect(async () => {
    const cover = await boxOf(page, COVER)
    const head = await boxOf(page, header)
    expect(Math.abs(head.right - cover.right), header).toBeLessThanOrEqual(1)
    for (const selector of [".list-title-text", ...notices]) {
      const box = await boxOf(page, selector)
      expect(box.left, selector).toBeGreaterThanOrEqual(cover.left)
      expect(box.right, selector).toBeLessThanOrEqual(cover.right + 1)
    }
  }).toPass({ timeout: 5000 })

const boxes = async (page) => ({
  copy: await boxOf(page, `${COVER} .grid-card-copy`),
  header: await boxOf(page, HEADER),
  photo: await boxOf(page, `${COVER} .grid-card-media`),
  title: await boxOf(page, `${COVER} .grid-card-title`),
})

// Chromium loses the reply to an evaluation right after a scroll about 3 times in 1,000, while the
// page goes on working: ask again instead of waiting for it.
const headerGlass = (page) =>
  Promise.race([
    page.locator(HEADER).evaluate((element) => {
      const { backdropFilter } = getComputedStyle(element)
      return backdropFilter !== "none"
    }),
    page.waitForTimeout(2000).then(() => null),
  ])

const scrollTo = (page, top) =>
  page.locator(".entry-list").evaluate((element, value) => {
    element.scrollTop = value
  }, top)

for (const phone of PHONES) {
  test(`LIST-COVER-${phone.width}: the first photo opens a source from the top edge`, async ({
    mock,
    openApp,
  }) => {
    const { page } = await openList({ mock, openApp }, "/feed/21", phone)
    await expect(column(page)).toHaveAttribute("data-list-cover", "over")
    await expect.poll(() => headerGlass(page)).toBe(false)

    const { copy, header, photo, title } = await boxes(page)
    expect(photo.top).toBe(0)
    expect([photo.left, photo.right]).toEqual([0, phone.width])
    // The headline sits on the photo's end, clear of the header, and a piece of photo is left free.
    expect(copy.top).toBeGreaterThanOrEqual(header.bottom + 60)
    expect(title.top).toBeLessThan(photo.bottom)
    const cover = await boxOf(page, COVER)
    expect(cover.bottom).toBeLessThan(phone.height * 0.68)
    // The next story starts on the first screen, well above the bar.
    const next = await boxOf(page, `.feedmag-cell:not(${COVER})`)
    expect(next.top).toBeLessThan(phone.height - 200)

    // One photo, one name: the header has the icon and the name, the stories no longer repeat them.
    const plate = await boxOf(page, ".list-header-favicon")
    expect([plate.right - plate.left, plate.bottom - plate.top]).toEqual([40, 40])
    const icon = await boxOf(page, ".list-header-favicon .source-mark")
    expect([icon.right - icon.left, icon.bottom - icon.top]).toEqual([28, 28])
    await expect(page.locator(`${COVER} .grid-card-cover`)).toHaveCount(1)
    const names = page.locator(".entry-list").getByText("Morning Lantern", { exact: true })
    await expect(names.first()).toBeHidden()
    await expect(names.filter({ visible: true })).toHaveCount(0)
    await expect(page.locator(".entry-list .source-mark")).toHaveCount(0)
    await expect(page.locator(".entry-list a.article-entry").first()).toHaveAccessibleDescription(
      /Morning Lantern/,
    )
    // The day is still said, but takes no room.
    await expect(page.getByRole("heading", { name: "Today", level: 2 })).toHaveCount(1)
    await expect(page.locator(".editorial-section")).toHaveCount(0)

    // The photo leaves with the list, and the header turns back to glass under the headline.
    await scrollTo(page, copy.top - header.bottom + 30)
    await expect(column(page)).toHaveAttribute("data-list-cover", "past")
    await expect.poll(() => headerGlass(page)).toBe(true)
    await scrollTo(page, 0)
    await expect(column(page)).toHaveAttribute("data-list-cover", "over")

    // A tap on the open part of the photo opens the story.
    const story = await boxOf(page, `${COVER} a.article-entry`)
    await page
      .locator(`${COVER} a.article-entry`)
      .tap({ position: { x: phone.width / 2, y: copy.top - 30 - story.top } })
    await expect(page).toHaveURL(/\/feed\/21\/entry\/\d+$/)
  })
}

/** The same stories six times over, so that the list is many screens long. */
const manyStories = (context) =>
  context.route(/\/v1\/(feeds\/\d+\/)?entries(\?|$)/, async (route) => {
    const response = await route.fetch()
    const body = await response.json()
    const entries = Array.from({ length: 6 }, (_, copy) =>
      (body.entries ?? []).map((entry) => ({
        ...entry,
        id: entry.id + copy * 10_000,
        hash: `${entry.hash}-${copy}`,
        title: `${entry.title} ${copy + 1}`,
        url: `${entry.url}?copy=${copy}`,
      })),
    ).flat()
    await route.fulfill({ response, json: { ...body, entries, total: entries.length } })
  })

test("LIST-COVER-jump: a jump from far below to the top opens the photo again", async ({
  mock,
  openApp,
}) => {
  const { page } = await openList({ mock, openApp }, "/feed/21", AIR, {}, manyStories)
  await expect(column(page)).toHaveAttribute("data-list-cover", "over")
  await scrollTo(page, 2800)
  await expect(page.locator(COVER)).toHaveCount(0)
  await expect(column(page)).toHaveAttribute("data-list-cover", "past")
  await scrollTo(page, 0)
  await expect(page.locator(COVER)).toHaveCount(1)
  await expect(column(page)).toHaveAttribute("data-list-cover", "over")
  await expect.poll(() => headerGlass(page)).toBe(false)
})

test("LIST-COVER-folder: a folder has a cover and its stories keep their source", async ({
  mock,
  openApp,
}) => {
  const { page } = await openList({ mock, openApp }, "/category/11")
  await expect(column(page)).toHaveAttribute("data-list-cover", "over")
  await expect(page.locator(".list-header-favicon")).toHaveCount(0)
  await expect(page.locator(`${COVER} .grid-card-source-title`)).toBeVisible()
  await expect(page.locator(".entry-list").getByText("Harbour Notes").first()).toBeVisible()
})

test("LIST-COVER-no-photo: without a first photo the list opens as before", async ({
  mock,
  openApp,
}) => {
  const { page } = await openList(
    { mock, openApp },
    "/feed/21",
    AIR,
    { pureBlack: true },
    withoutPhotos,
  )
  const mark = page.locator(".list-header-favicon")
  await expect(mark).toBeVisible()
  await expect(page.locator(".editorial-section-title").first()).toBeVisible()
  await expect(page.locator(COVER)).toHaveCount(0)
  await expect(column(page)).not.toHaveAttribute("data-list-cover")
  await expect.poll(() => headerGlass(page)).toBe(true)

  // The mark wears the colour of the source's icon, with a halo on pure black: the reader can pick
  // another one or none, and the choice stays.
  const plate = () => mark.evaluate((node) => node.style.getPropertyValue("--source-tint-accent"))
  const halo = () => mark.evaluate((node) => getComputedStyle(node).boxShadow)
  await expect(mark).toHaveAttribute("data-source-tint", "")
  await expect.poll(halo).not.toBe("none")
  const fromIcon = await plate()
  const choose = async (name) => {
    await page.getByRole("button", { name: "More list options" }).click()
    await page.getByRole("menuitem", { name: "Look of this source" }).click()
    const sheet = page.getByRole("dialog", { name: "Look" })
    const choice = sheet.getByRole("radio", { name })
    await choice.click()
    await expect(choice).toBeChecked()
    for (const target of await sheet.getByRole("radio").all()) {
      const { height } = await target.boundingBox()
      expect(height).toBeGreaterThanOrEqual(44)
    }
    await sheet.getByRole("button", { name: "Close" }).click()
    await expect(sheet).toHaveCount(0)
  }
  await choose("Pink")
  await expect.poll(plate).not.toBe(fromIcon)
  await choose("No color")
  await expect(mark).not.toHaveAttribute("data-source-tint")
  await expect.poll(halo).toBe("none")
  const kept = () =>
    page.evaluate(() => JSON.parse(localStorage.getItem("settings") ?? "{}").sourceTints)
  await expect.poll(kept).toEqual({ 21: "off" })
  await choose("From its icon")
  await expect.poll(plate).toBe(fromIcon)
  await expect.poll(kept).toEqual({})
})

test("LIST-COVER-failed: a photo that does not load moves nothing", async ({ mock, openApp }) => {
  const { page } = await openList({ mock, openApp }, "/feed/21")
  await expect(page.locator(`${COVER} .grid-card-cover-ready`)).toBeVisible()
  const loaded = await boxes(page)
  const broken = await openList({ mock, openApp }, "/feed/21", AIR, {}, (context) =>
    context.route("**/*", (route) =>
      route.request().resourceType() === "image" ? route.abort() : route.fallback(),
    ),
  )
  await expect(broken.page.locator(`${COVER} .grid-card-media:empty`)).toHaveCount(1)
  await expect(column(broken.page)).toHaveAttribute("data-list-cover", "over")
  expect(await boxes(broken.page)).toEqual(loaded)
})

test("LIST-COVER-elsewhere: other lists have none; on a wide window the header stays on it", async ({
  mock,
  openApp,
}) => {
  const { page } = await openList(
    { mock, openApp },
    "/starred",
    AIR,
    { showStatus: "all" },
    savedHoldsAll,
  )
  await expect(page.locator(".editorial-section-title").first()).toBeVisible()
  await expect(page.locator(COVER)).toHaveCount(0)
  await expect(page.locator(".entry-list .source-mark").first()).toBeVisible()

  const wide = await openList({ mock, openApp }, "/feed/21", { width: 951, height: 669 })
  await expect(column(wide.page)).toHaveAttribute("data-list-cover", "over")
  const cover = await boxOf(wide.page, COVER)
  expect(cover.top).toBe(0)
  // The photo is shown once, in the story, and the header stands on it.
  await expect(wide.page.locator(".list-hero-media")).toHaveCount(0)
  for (const selector of [".list-hero", ".list-pill-bar"]) {
    const box = await boxOf(wide.page, selector)
    expect.soft(box.left, selector).toBeGreaterThanOrEqual(cover.left - 1)
    expect.soft(box.right, selector).toBeLessThanOrEqual(cover.right + 1)
  }
  // The list under the header still answers beside it.
  const beside = await boxOf(wide.page, ".feedmag-column + .feedmag-column a.article-entry")
  await wide.page.touchscreen.tap(beside.left + 30, beside.top + 30)
  await expect(wide.page).toHaveURL(/\/feed\/21\/entry\/\d+$/)

  // On the open Duo the header's mark opens the sheet, and the sheet is on the page that asked for it.
  const { page: book } = await openApp({
    path: "/feed/21",
    ...LANDSCAPE,
    touch: true,
    userAgent: IPHONE_UA,
    settings: { listTools: ["mark-all"] },
  })
  await expect(book.locator(".app")).toHaveAttribute("data-book-fold", "synthetic")
  const sheet = book.getByRole("dialog", { name: "Look" })
  const closeSheet = async () => {
    await sheet.getByRole("button", { name: "Close" }).click()
    await expect(sheet).toHaveCount(0)
  }
  // The page its choices are on, all clear of the crease, once the sheet stands still.
  const sheetPage = async () => {
    await sheet.getByRole("button", { name: "Close" }).click({ trial: true })
    return await sheet.getByRole("radio").evaluateAll((nodes) => {
      const edges = nodes.map((node) => node.getBoundingClientRect())
      if (edges.every(({ left, right }) => left >= 0 && right <= 467)) {
        return "left"
      }
      return edges.every(({ left, right }) => left >= 483 && right <= 951) ? "right" : "across"
    })
  }
  await book.getByRole("button", { name: "Look of this source" }).click()
  expect(await sheetPage()).toBe("left")
  await closeSheet()
  // With no story open the rail is on the right page, and so is what its menu opens.
  await book.getByRole("button", { name: "More list options" }).click()
  await book.getByRole("menuitem", { name: "Look of this source" }).click()
  expect(await sheetPage()).toBe("right")
  await closeSheet()
  await book.goto("/sources")
  // The folders stack in two columns: the first one on the left page, the others on the right.
  for (const [name, page] of [
    ["Cities", "left"],
    ["Kitchen", "right"],
  ]) {
    const category = book.getByRole("region", { name })
    await category.getByRole("button", { name: `Expand ${name}` }).click()
    await category.locator(".sources-feed .sources-more").first().click()
    await book.getByRole("menuitem", { name: "Look" }).click()
    expect(await sheetPage()).toBe(page)
    await closeSheet()
  }
})

/** Keeps All cut to a week as a saved view, and opens it. */
const openWeekView = async (page) => {
  const openViews = async () => {
    await page
      .getByRole("button", { name: /^Search(?::|$)/ })
      .first()
      .click()
    const toggle = page.getByRole("button", { name: "My views", exact: true })
    if ((await toggle.count()) > 0) {
      await toggle.click()
    }
  }
  await page.getByRole("button", { name: "More list options" }).first().click()
  await page.getByRole("menuitem", { name: /^Date/ }).click()
  await page.getByRole("button", { name: "Last 7 days" }).click()
  await openViews()
  await page.getByLabel("View name").fill("This week")
  await page.getByRole("button", { name: "Save this view" }).click()
  await expect(page.getByText("View saved.")).toBeVisible()
  await page.getByRole("button", { name: "Cancel", exact: true }).click()
  await page.goto("/all")
  await expect(page.locator(".entry-list a.article-entry").first()).toBeVisible()
  await openViews()
  await page.getByRole("button", { name: "Open This week" }).click()
  await expect(page.getByRole("region", { name: "Active smart view: This week" })).toBeVisible()
}

for (const { themeMode, photo } of [
  { themeMode: "dark", photo: "#fff" },
  { themeMode: "light", photo: "#000" },
]) {
  test(`LIST-COVER-contrast-${themeMode}: text reads over the least favourable photo`, async ({
    mock,
    openApp,
  }) => {
    for (const path of ["/feed/21", "/all"]) {
      // With both notices the list can show: one muted story, and one the server failed to send.
      const { page } = await openList(
        { mock, openApp },
        path,
        AIR,
        { themeMode },
        async (context) => {
          await withNotices(context)
          await solidPhotos(context, photo)
        },
      )
      await expect(column(page)).toHaveAttribute("data-list-cover", "over")
      await expect(page.locator(`${COVER} .grid-card-bleed`)).toBeVisible()
      // WCAG AA: 3:1 for the name (26px bold), 4.5:1 for everything smaller.
      for (const [selector, minimum] of [
        [".list-title-text", 3],
        [".list-header-count", 4.5],
        [".list-header-updated", 4.5],
        [".muted-notice__text", 4.5],
        [".muted-notice__action", 4.5],
        [".skipped-notice", 4.5],
        [`${COVER} .grid-card-time`, 4.5],
        [`${COVER} .grid-card-title`, 4.5],
        [`${COVER} .grid-card-summary[data-natural-lines]`, 4.5],
      ]) {
        expect
          .soft(await paintedContrast(page, selector), `${path} ${selector} over ${photo}`)
          .toBeGreaterThanOrEqual(minimum)
      }
    }
  })
}

for (const { themeMode, photo } of [
  { themeMode: "dark", photo: "#fff" },
  { themeMode: "light", photo: "#000" },
]) {
  test(`LIST-COVER-contrast-wide-${themeMode}: the header reads over the cover of a wide window`, async ({
    mock,
    openApp,
  }) => {
    const { page } = await openList(
      { mock, openApp },
      "/feed/21",
      { width: 951, height: 669 },
      { themeMode },
      async (context) => {
        await withNotices(context)
        await solidPhotos(context, photo)
      },
    )
    await expect(column(page)).toHaveAttribute("data-list-cover", "over")
    await expect(page.locator(`${COVER} .grid-card-bleed`)).toBeVisible()
    for (const [selector, minimum] of [
      [".list-title-text", 3],
      [".list-hero-count > span:first-child", 4.5],
      [".list-hero-count .list-header-updated", 4.5],
      [".muted-notice__text", 4.5],
      [".skipped-notice", 4.5],
      [`${COVER} .grid-card-title`, 4.5],
    ]) {
      expect
        .soft(await paintedContrast(page, selector), `${selector} over ${photo}`)
        .toBeGreaterThanOrEqual(minimum)
    }
    await expectOnCover(page, [".list-hero", ".muted-notice", ".skipped-notice"])

    const all = await openList(
      { mock, openApp },
      "/all",
      { width: 951, height: 669 },
      { themeMode },
      async (context) => {
        await solidPhotos(context, photo)
        await context.addInitScript(() => {
          const mute = { id: "w1", kind: "word", term: "bridge", createdAt: Date.now() }
          localStorage.setItem("mutes-v1", JSON.stringify([{ ...mute, expiresAt: null }]))
        })
      },
    )
    await openWeekView(all.page)
    await expect(column(all.page)).toHaveAttribute("data-list-cover", "over")
    await expect(all.page.locator(`${COVER} .grid-card-bleed`)).toBeVisible()
    for (const [selector, minimum] of [
      [".list-title-text", 3],
      [".list-title-count", 4.5],
      [".list-title-row .list-header-updated", 4.5],
      [".active-smart-view__name", 4.5],
      [".active-smart-view__chip", 4.5],
      [".muted-notice__text", 4.5],
      [`${COVER} .grid-card-title`, 4.5],
    ]) {
      expect
        .soft(await paintedContrast(all.page, selector), `All ${selector} over ${photo}`)
        .toBeGreaterThanOrEqual(minimum)
    }
    const header = [".list-title-row", ".active-smart-view", ".muted-notice"]
    await expectOnCover(all.page, header)
    // A list wider than the magazine, which then stands in its middle.
    await all.page.setViewportSize({ width: 1920, height: 900 })
    await expect(async () => {
      const cover = await boxOf(all.page, COVER)
      const list = await boxOf(all.page, ".entry-list")
      expect(cover.left).toBeGreaterThan(list.left + 100)
    }).toPass({ timeout: 5000 })
    await expectOnCover(all.page, header)
  })
}

test("LIST-COVER-in-use: search and selection bring the glass back, a swipe keeps the photo", async ({
  mock,
  openApp,
}) => {
  const { cdp, page } = await openList({ mock, openApp }, "/feed/21")
  await expect(column(page)).toHaveAttribute("data-list-cover", "over")

  // The photo follows the finger whole: nothing cuts it at the top of its row.
  const { copy } = await boxes(page)
  const y = copy.top + 60
  const touch = (type, x) =>
    cdp.send("Input.dispatchTouchEvent", {
      type,
      touchPoints: x === undefined ? [] : [{ id: 1, x, y }],
    })
  await touch("touchStart", 360)
  for (const x of [340, 320, 300, 290]) {
    await touch("touchMove", x)
  }
  const shell = page.locator(`${COVER} .article-entry-card-shell`)
  await expect(shell).toHaveClass(/entry-swiping/)
  const swiped = await boxes(page)
  expect(swiped.photo.top).toBe(0)
  expect(swiped.photo.right).toBeLessThan(AIR.width)
  await touch("touchMove", 358)
  await touch("touchEnd")
  await expect(shell).not.toHaveClass(/entry-swiping/)

  await page.getByRole("button", { name: "Search" }).first().tap()
  await expect(page.locator(".list-search-panel")).toBeVisible()
  await expect.poll(() => headerGlass(page)).toBe(true)
  await page.locator(".list-search-cancel").tap()
  await expect.poll(() => headerGlass(page)).toBe(false)

  await page.getByRole("button", { name: "More list options" }).tap()
  await page.getByRole("menuitem", { name: /^Select/ }).tap()
  await expect(page.locator(".list-header-selection")).toBeVisible()
  await expect.poll(() => headerGlass(page)).toBe(true)
  const { photo, title } = await boxes(page)
  expect([photo.top, photo.left, photo.right]).toEqual([0, 0, AIR.width])
  await page.touchscreen.tap(24, title.top + 10)
  await expect(page.locator(`${COVER} input[type="checkbox"]`)).toBeChecked()
})

for (const phone of PHONES.slice(0, 2)) {
  test(`LIST-EXCERPT-${phone.width}: without photos a story shows two lines, or as many as its source was given`, async ({
    mock,
    openApp,
  }) => {
    const open = async (settings) => {
      const { page: opened } = await openList(
        { mock, openApp },
        "/feed/21",
        phone,
        settings,
        withoutPhotos,
      )
      return opened
    }
    const page = await open({})
    const story = (list = page) => list.locator(".feedmag-cell-text").first()
    const excerpt = story().locator(".grid-card-summary")
    const lines = (list = page) =>
      story(list)
        .locator(".grid-card-summary")
        .evaluate((node) =>
          Math.round(node.clientHeight / Number.parseFloat(getComputedStyle(node).lineHeight)),
        )
    const kept = () =>
      page.evaluate(() => JSON.parse(localStorage.getItem("settings") ?? "{}").excerptLinesBySource)
    const openLook = async () => {
      await page.getByRole("button", { name: "More list options" }).click()
      await page.getByRole("menuitem", { name: "Look of this source" }).click()
      return page.getByRole("dialog", { name: "Look" })
    }
    const choose = async (name) => {
      const sheet = await openLook()
      const choice = sheet
        .getByRole("radiogroup", { name: "Excerpt lines" })
        .getByRole("radio", { name, exact: true })
      await choice.click()
      await expect(choice).toBeChecked()
      // The sheet may still be growing into its place.
      const target = async () => {
        const { height, width } = await choice.boundingBox()
        return Math.min(height, width)
      }
      await expect.poll(target).toBeGreaterThanOrEqual(44)
      await sheet.getByRole("button", { name: "Close" }).click()
      await expect(sheet).toHaveCount(0)
    }
    await expect.poll(() => lines()).toBe(2)

    await choose("4")
    await expect.poll(() => lines()).toBe(4)
    // The rows were measured again: the next story starts under this one.
    const overlaps = () =>
      page.locator(".feedmag-cell").evaluateAll((cells) => {
        const edges = cells.map((cell) => cell.getBoundingClientRect())
        return edges.some(({ top }, index) => index > 0 && top < edges[index - 1].bottom - 1)
      })
    await expect.poll(overlaps).toBe(false)
    await choose("1")
    await expect.poll(() => lines()).toBe(1)
    // What was stored is what the next visit reads.
    const later = await open({ excerptLinesBySource: await kept() })
    await expect.poll(() => lines(later)).toBe(1)

    await choose("None")
    await expect(excerpt).toHaveCount(0)
    await expect(story().locator(".article-entry-title")).toBeVisible()
    await expect.poll(kept).toEqual({ 21: 0 })
    await choose("Automatic")
    await expect.poll(() => lines()).toBe(2)
    await expect.poll(kept).toEqual({})

    // "None" also takes away the line under a large photo.
    for (const [settings, count] of [
      [{}, 1],
      [{ excerptLinesBySource: { 21: 0 } }, 0],
    ]) {
      const { page: photos } = await openList({ mock, openApp }, "/feed/21", phone, settings)
      await expect(photos.locator(`${COVER} .grid-card-cover-ready`)).toBeVisible()
      await expect(photos.locator(`${COVER} .grid-card-summary[data-card-deck-text]`)).toHaveCount(
        count,
      )
    }
  })
}

const storyIds = (page) =>
  page
    .locator(".entry-list a.article-entry")
    .evaluateAll((links) => links.map((link) => link.dataset.entryId))

test("LIST-WIDE-951: across the open Duo a lead has stories beside it down to its foot, in the order of the list", async ({
  mock,
  openApp,
}) => {
  await mock.dataset("lists")
  const open = async (size) => {
    const { context, page } = await openApp({
      path: null,
      ...size,
      touch: true,
      settings: { articleListLayout: "editorial", markReadBy: "manually", themeMode: "dark" },
    })
    await savedHoldsAll(context)
    await page.goto("/starred")
    await expect(page.locator('[data-editorial-module="lead"]').first()).toBeVisible()
    return page
  }
  const book = await open({ ...LANDSCAPE, userAgent: IPHONE_UA })
  const spread = book.locator(".article-fold-pair", {
    has: book.locator('[data-editorial-module="lead"]'),
  })
  const [left, right] = await spread
    .first()
    .locator(".article-fold-page")
    .evaluateAll((pages) =>
      pages.map((page) => ({
        bottom: page.getBoundingClientRect().bottom,
        stories: page.querySelectorAll("a.article-entry").length,
      })),
    )
  expect(left.stories).toBe(1)
  expect(right.stories).toBeGreaterThan(1)
  // Less than one more story would fit under the last one.
  expect(Math.abs(left.bottom - right.bottom)).toBeLessThan(120)
  expect(await inBand(book, ".entry-list", [467, 483])).toEqual([])

  const phone = await open(AIR)
  const shown = await storyIds(book)
  const listed = await storyIds(phone)
  const count = Math.min(shown.length, listed.length)
  expect(count).toBeGreaterThan(3)
  expect(shown.slice(0, count)).toEqual(listed.slice(0, count))
})

test("LIST-WIDE-933: on the open Fold the text of a lead fills the room beside its photo", async ({
  mock,
  openApp,
}) => {
  await mock.dataset("lists")
  const { context, page } = await openApp({
    path: null,
    width: 933,
    height: 704,
    touch: true,
    settings: { articleListLayout: "editorial", markReadBy: "manually", themeMode: "dark" },
  })
  await savedHoldsAll(context)
  await page.goto("/starred")
  await page.evaluate(() => document.fonts.ready)
  const lead = page.locator('[data-editorial-module="lead"]').first()
  const deck = lead.locator(".grid-card-summary[data-card-deck-text]")
  await expect(deck).toBeVisible()
  const lines = () =>
    deck.evaluate((node) =>
      Math.round(node.scrollHeight / Number.parseFloat(getComputedStyle(node).lineHeight)),
    )
  const isCut = () => deck.evaluate((node) => node.scrollHeight > node.clientHeight + 1)
  await expect.poll(lines).toBeGreaterThan(2)
  expect(await lines()).toBeLessThanOrEqual(4)
  expect(await isCut()).toBe(false)
  const [text, photo] = await Promise.all([
    deck.boundingBox(),
    lead.locator(".grid-card-media").boundingBox(),
  ])
  expect(text.x).toBeGreaterThan(photo.x + photo.width)
  expect(text.y + text.height).toBeLessThanOrEqual(photo.y + photo.height)
})

test("LIST-WIDE-466: a list opened and closed with the Duo keeps the story that was at its top", async ({
  mock,
  openApp,
}) => {
  const closed = { width: 466, height: 678 }
  await mock.dataset("lists")
  const { context, page } = await openApp({
    path: null,
    ...closed,
    touch: true,
    userAgent: IPHONE_UA,
    settings: { articleListLayout: "editorial", markReadBy: "manually", themeMode: "dark" },
  })
  await savedHoldsAll(context)
  await page.goto("/starred")
  const lead = page.locator('[data-editorial-module="lead"]').first()
  await expect(lead).toBeVisible()
  const leadId = await lead.locator("a.article-entry").getAttribute("data-entry-id")
  const ids = await storyIds(page)
  // The third one after the lead: across the open Duo it stands far down the right page.
  const id = ids[ids.indexOf(leadId) + 3]
  const story = page.locator(`.entry-list a.article-entry[data-entry-id="${id}"]`)
  const scroller = page.locator(SCROLLER).first()
  // Its headline is the first one whole below the bar. The bar folds as the list moves: twice.
  for (let step = 0; step < 2; step += 1) {
    await expect(story).toBeVisible()
    const { anchor } = await position(page, Number(id))
    await scroller.evaluate((node, distance) => {
      node.scrollTop += distance
    }, anchor.y - 12)
    await settle(page)
  }
  const { first } = await position(page)
  expect(first.id).toBe(Number(id))

  for (let turn = 0; turn < 2; turn += 1) {
    await page.setViewportSize(LANDSCAPE)
    await expect(page.locator(".article-fold-pair").first()).toBeVisible()
    await settle(page)
    await expectPlace(page, first, false, `opened ${turn}`)
    await page.setViewportSize(closed)
    await expect(page.locator(".article-fold-pair")).toHaveCount(0)
    await settle(page)
    await expectPlace(page, first, true, `closed ${turn}`)
  }

  // A slow finger on the open Duo, a few pixels a frame: from here on the list is where it left it.
  await page.setViewportSize(LANDSCAPE)
  await expect(page.locator(".article-fold-pair").first()).toBeVisible()
  await settle(page)
  await scroller.evaluate(async (node) => {
    for (let step = 0; step < 24; step += 1) {
      node.scrollTop += 5
      await new Promise((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(resolve))
      })
    }
  })
  await settle(page)
  const left = await position(page)
  expect(left.first.id).not.toBe(first.id)
  await page.setViewportSize(closed)
  await expect(page.locator(".article-fold-pair")).toHaveCount(0)
  await settle(page)
  await expectPlace(page, left.first, false, "after the finger")
})
