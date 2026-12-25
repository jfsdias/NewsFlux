import { expect, test } from "./support/fixtures.js"

/*
 * LIST-COVER — on a phone, the list of one source or one folder opens on its first story's photo:
 * it reaches the top edge, behind the clock and the header, and its headline sits on the faded end
 * (ListCover.css). Sizes and top insets of the owner's phones.
 */

const PHONES = [
  { width: 420, height: 912, top: 62 },
  { width: 475, height: 751, top: 42 },
  { width: 466, height: 678, top: 0 },
]
const [AIR] = PHONES
const COVER = ".editorial-item-cover"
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

const boxes = async (page) => ({
  copy: await boxOf(page, `${COVER} .grid-card-copy`),
  header: await boxOf(page, HEADER),
  photo: await boxOf(page, `${COVER} .grid-card-media`),
  title: await boxOf(page, `${COVER} .grid-card-title`),
})

const headerGlass = (page) =>
  page.locator(HEADER).evaluate((element) => {
    const { backdropFilter } = getComputedStyle(element)
    return backdropFilter !== "none"
  })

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
    expect(photo.bottom).toBeLessThan(phone.height * 0.52)
    // The next story is on the first screen.
    const next = await boxOf(page, `.editorial-item:not(${COVER}) .article-entry-title`)
    expect(next.top).toBeLessThan(phone.height - 90)

    // One photo, one name: the header has the icon and the name, the stories no longer repeat them.
    const icon = await boxOf(page, ".list-header-favicon")
    expect([icon.right - icon.left, icon.bottom - icon.top]).toEqual([28, 28])
    await expect(page.locator(`${COVER} img`)).toHaveCount(1)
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
  const { page } = await openList({ mock, openApp }, "/feed/21", AIR, {}, withoutPhotos)
  await expect(page.locator(".list-header-favicon")).toBeVisible()
  await expect(page.locator(".editorial-section-title").first()).toBeVisible()
  await expect(page.locator(COVER)).toHaveCount(0)
  await expect(column(page)).not.toHaveAttribute("data-list-cover")
  expect(await headerGlass(page)).toBe(true)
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

test("LIST-COVER-elsewhere: other lists, a search and wide windows have none", async ({
  mock,
  openApp,
}) => {
  const { page } = await openList({ mock, openApp }, "/all")
  await expect(page.locator(".editorial-section-title").first()).toBeVisible()
  await expect(page.locator(COVER)).toHaveCount(0)
  await expect(page.locator(".entry-list .source-mark").first()).toBeVisible()

  const wide = await openList({ mock, openApp }, "/feed/21", { width: 951, height: 669 })
  await expect(wide.page.locator(".list-hero")).toBeVisible()
  await expect(wide.page.locator(COVER)).toHaveCount(0)
})

/**
 * The lowest WCAG contrast of a text against what is really painted behind it: the text is made
 * transparent, its rectangle photographed, and its colour compared with every pixel there.
 */
const paintedContrast = async (page, selector) => {
  const { box, color } = await page
    .locator(selector)
    .first()
    .evaluate((element) => {
      const range = document.createRange()
      range.selectNodeContents(element)
      const { height, width, x, y } = range.getBoundingClientRect()
      const probe = document.createElement("canvas").getContext("2d")
      probe.fillStyle = getComputedStyle(element).color
      probe.fillRect(0, 0, 1, 1)
      return {
        box: { height, width, x, y },
        color: [...probe.getImageData(0, 0, 1, 1).data].slice(0, 3),
      }
    })
  const style = await page.addStyleTag({
    content: `${selector}, ${selector} * { color: transparent !important; }
      ${selector}::before { background: none !important; }`,
  })
  await page.waitForTimeout(250)
  const shot = await page.screenshot({ clip: box })
  await style.evaluate((element) => element.remove())
  return page.evaluate(
    async ({ data, rgb }) => {
      const bytes = Uint8Array.from(atob(data), (character) => character.codePointAt(0))
      const bitmap = await createImageBitmap(new Blob([bytes], { type: "image/png" }))
      const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext("2d")
      context.drawImage(bitmap, 0, 0)
      const pixels = context.getImageData(0, 0, bitmap.width, bitmap.height).data
      // eslint-disable-next-line unicorn/consistent-function-scoping -- Runs inside the page.
      const luminance = (channels) => {
        const [r, g, b] = channels.map((value) => {
          const channel = value / 255
          return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
        })
        return 0.2126 * r + 0.7152 * g + 0.0722 * b
      }
      const text = luminance(rgb)
      let lowest = Number.POSITIVE_INFINITY
      for (let index = 0; index < pixels.length; index += 4) {
        const back = luminance([pixels[index], pixels[index + 1], pixels[index + 2]])
        lowest = Math.min(lowest, (Math.max(text, back) + 0.05) / (Math.min(text, back) + 0.05))
      }
      return lowest
    },
    { data: shot.toString("base64"), rgb: color },
  )
}

for (const { themeMode, photo } of [
  { themeMode: "dark", photo: "#fff" },
  { themeMode: "light", photo: "#000" },
]) {
  test(`LIST-COVER-contrast-${themeMode}: text reads over the least favourable photo`, async ({
    mock,
    openApp,
  }) => {
    // With both notices the list can show: one muted story, and one the server failed to send.
    const { page } = await openList({ mock, openApp }, "/feed/21", AIR, { themeMode }, withNotices)
    await expect(column(page)).toHaveAttribute("data-list-cover", "over")
    await page.addStyleTag({
      content: `${COVER} .grid-card-media { background: ${photo} !important; }
        ${COVER} img { visibility: hidden; }`,
    })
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
        .soft(await paintedContrast(page, selector), `${selector} over ${photo}`)
        .toBeGreaterThanOrEqual(minimum)
    }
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
  expect(await shell.evaluate((element) => getComputedStyle(element).overflowY)).toBe("visible")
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

  await page.locator(".list-header-row .list-header-button").last().tap()
  await page.getByRole("menuitem", { name: /^Select/ }).tap()
  await expect(page.locator(".list-header-selection")).toBeVisible()
  await expect.poll(() => headerGlass(page)).toBe(true)
  const { photo, title } = await boxes(page)
  expect([photo.top, photo.left, photo.right]).toEqual([0, 0, AIR.width])
  await page.touchscreen.tap(24, title.top + 10)
  await expect(page.locator(`${COVER} input[type="checkbox"]`)).toBeChecked()
})
