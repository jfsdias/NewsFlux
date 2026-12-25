import { expect, test } from "./support/fixtures.js"

/*
 * DUO-HOME — the iPhone Duo open in landscape, a story opened from Home (owner's decision of
 * 2026-12-25). It opens on the right page with Home on the left one; its Full screen button gives it
 * both pages until it is closed, and the next story opens split again. Home keeps its place through
 * all of it. Held upright there is no fold, and the story opens full size, as on a phone.
 */

test.use({ browserName: "webkit", launchOptions: {} })

const FOLD = 951 / 2
const IPHONE_UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 26_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.2 Mobile/15E148 Safari/604.1"
const LANDSCAPE = { width: 951, height: 669 }
const PORTRAIT = { width: 669, height: 951 }
const RESIZE_LOOP = "ResizeObserver loop completed with undelivered notifications."

const reader = (page) => page.locator(".article-container")
const home = (page) => page.locator(".entry-col")
const scroller = (page) => page.locator(".home-editorial-scroll")
const story = (page, id) => page.locator(`.home-editorial a[data-entry-id="${id}"]`).first()
const fullScreen = (page) => reader(page).getByRole("button", { name: "Full screen" })
const splitView = (page) => reader(page).getByRole("button", { name: "Split view" })
const box = (locator) => locator.evaluate((node) => node.getBoundingClientRect().toJSON())
const scrollTop = (page) => scroller(page).evaluate((node) => Math.round(node.scrollTop))

const openHome = async ({ mock, openApp }, viewport = LANDSCAPE, settings = {}) => {
  await mock.dataset("morning")
  const app = await openApp({
    path: "/",
    ...viewport,
    touch: true,
    userAgent: IPHONE_UA,
    settings: { markReadBy: "manually", ...settings },
  })
  await expect(app.page.locator(".home-editorial a[data-entry-id]").first()).toBeVisible()
  return app
}

/** The stories in the window, whole, from the top: `{ id, left, top }`. */
const storiesInView = (page) =>
  scroller(page).evaluate((node) =>
    [...node.querySelectorAll("a[data-entry-id]")]
      .map((link) => ({ box: link.getBoundingClientRect(), id: link.dataset.entryId }))
      .filter(({ box: { bottom, height, top } }) => height > 0 && top > 120 && bottom < innerHeight)
      .map(({ box: { left, top }, id }) => ({ id, left, top })),
  )

const expectSplit = async (page) => {
  await expect(reader(page)).toHaveClass(/article-container-docked/)
  await expect(home(page)).not.toHaveAttribute("inert", /.*/)
  const left = await box(home(page))
  const right = await box(reader(page))
  expect(Math.abs(left.right - FOLD)).toBeLessThanOrEqual(1)
  expect(Math.abs(right.left - FOLD)).toBeLessThanOrEqual(1)
  expect(right.right).toBe(LANDSCAPE.width)
}

const expectFullSize = async (page, { width, height }) => {
  await expect(reader(page)).toHaveClass(/article-container-full-size/)
  await expect(home(page)).toHaveAttribute("inert", /.*/)
  expect(await box(reader(page))).toMatchObject({ left: 0, top: 0, width, height })
}

test("DUO-HOME-1: [touch] a story opens beside Home, Full screen gives it both pages, and Home keeps its place", async ({
  mock,
  openApp,
}) => {
  const { page, errors } = await openHome({ mock, openApp })
  await expect(page.locator(".app")).toHaveAttribute("data-book-fold", "synthetic")
  await scroller(page).evaluate((node) => {
    node.scrollTop = 620
  })
  await page.waitForTimeout(200)
  const before = await scrollTop(page)
  expect(before).toBeGreaterThan(300)
  const inView = await storiesInView(page)
  const tapped = inView.at(-1)

  await story(page, tapped.id).tap()
  await expect(page).toHaveURL(new RegExp(`/entry/${tapped.id}$`))
  await expectSplit(page)
  // The tapped story stays under the finger, on the left page now.
  await expect
    .poll(async () => {
      const { top } = await box(story(page, tapped.id))
      return Math.abs(top - tapped.top)
    })
    .toBeLessThan(2)
  // Nothing of Home crosses the crease.
  const inBand = await home(page)
    .locator("a, button, h1, h2, h3, img")
    .evaluateAll((nodes) =>
      nodes
        .filter((node) => node.getBoundingClientRect().right > 467)
        .map((node) => `${node.tagName}.${node.className} ${node.getBoundingClientRect().right}`),
    )
  expect(inBand).toEqual([])

  const place = await scrollTop(page)
  await fullScreen(page).tap()
  await expectFullSize(page, LANDSCAPE)
  await expect(page.getByTestId("medium-navigation-rail")).toHaveCount(0)
  await splitView(page).tap()
  await expectSplit(page)
  expect(await scrollTop(page)).toBe(place)

  await reader(page).getByRole("button", { name: "Back to list" }).first().tap()
  await expect(reader(page)).toHaveCount(0)
  await expect.poll(() => scrollTop(page)).toBe(before)
  expect(errors.filter((message) => message !== RESIZE_LOOP)).toEqual([])
})

test("DUO-HOME-2: [touch] full screen lasts until the story is closed; the next one opens split", async ({
  mock,
  openApp,
}) => {
  const { page } = await openHome({ mock, openApp })
  const [first] = await storiesInView(page)
  await story(page, first.id).tap()
  await expectSplit(page)

  // Another story from the left page replaces the one on the right.
  const inView = await storiesInView(page)
  const other = inView.find(({ id }) => id !== first.id)
  await story(page, other.id).tap()
  await expect(page).toHaveURL(new RegExp(`/entry/${other.id}$`))
  await expectSplit(page)

  await fullScreen(page).tap()
  await expectFullSize(page, LANDSCAPE)
  await page.goBack()
  await page.goBack()
  await expect(reader(page)).toHaveCount(0)
  await story(page, first.id).tap()
  await expectSplit(page)
  await expect(fullScreen(page)).toBeVisible()
})

test("DUO-HOME-3: [touch] held upright a story opens full size, and turning the Duo splits it", async ({
  mock,
  openApp,
}) => {
  const { page } = await openHome({ mock, openApp }, PORTRAIT)
  await scroller(page).evaluate((node) => {
    node.scrollTop = 500
  })
  await page.waitForTimeout(200)
  const inView = await storiesInView(page)
  const tapped = inView.at(-1)
  await story(page, tapped.id).tap()
  await expectFullSize(page, PORTRAIT)
  await expect(fullScreen(page)).toHaveCount(0)
  await expect(splitView(page)).toHaveCount(0)

  await page.setViewportSize(LANDSCAPE)
  await expectSplit(page)
  // The open story is on show on Home's page too, though the page was laid out again.
  await expect
    .poll(async () => {
      const { bottom, top } = await box(story(page, tapped.id))
      // WebKit scrolls by whole pixels.
      return top >= 0 && bottom <= LANDSCAPE.height + 1
    })
    .toBe(true)
  await fullScreen(page).tap()
  await expectFullSize(page, LANDSCAPE)
  await page.setViewportSize(PORTRAIT)
  await expectFullSize(page, PORTRAIT)
})

test("DUO-HOME-4: [touch] a source's list has the button too, in the classic reader as well", async ({
  mock,
  openApp,
}) => {
  await mock.dataset("morning")
  for (const immersiveReader of [true, false]) {
    const { page } = await openApp({
      path: "/all",
      ...LANDSCAPE,
      touch: true,
      userAgent: IPHONE_UA,
      settings: { immersiveReader, markReadBy: "manually", showStatus: "all" },
    })
    await page.locator("a.article-entry").first().tap()
    await expectSplit(page)
    const target = await box(fullScreen(page))
    expect(Math.min(target.width, target.height)).toBeGreaterThanOrEqual(44)
    await fullScreen(page).tap()
    await expectFullSize(page, LANDSCAPE)
    await splitView(page).tap()
    await expectSplit(page)
    await page.close()
  }
})

/** Texts and controls on show that enter the band, once cut to what their clipping ancestors show. */
const inBand = (page, selector, [from, to], { controlsOnly = false } = {}) =>
  page.locator(selector).evaluateAll(
    (roots, band) => {
      const found = []
      for (const node of roots.flatMap((root) => [...root.querySelectorAll("*")])) {
        // The headline and the links of the text are text.
        const isControl =
          node.matches("a[href], button, input, [role=button]") &&
          !(band.controlsOnly && node.matches("h1 a, .article-body a"))
        const hasText = [...node.childNodes].some(
          (child) => child.nodeType === 3 && child.data.trim(),
        )
        const isOff = node.closest(
          "[inert], [aria-hidden=true], .a11y-visually-hidden, .visually-hidden",
        )
        if ((!isControl && (band.controlsOnly || !hasText)) || isOff) {
          continue
        }
        let { left, right, top, bottom, width, height } = node.getBoundingClientRect()
        for (let clip = node.parentElement; clip; clip = clip.parentElement) {
          if (getComputedStyle(clip).overflowX !== "visible") {
            const box = clip.getBoundingClientRect()
            left = Math.max(left, box.left)
            right = Math.min(right, box.right)
          }
        }
        const isShown = width > 0 && height > 0 && right > left && bottom > 0 && top < innerHeight
        if (isShown && left < band.to && right > band.from) {
          found.push(`${node.tagName}.${node.className} ${Math.round(left)}-${Math.round(right)}`)
        }
      }
      return found
    },
    { controlsOnly, from, to },
  )

const setSegments = (page, widths) =>
  page.addInitScript(([left, hinge, right]) => {
    Object.defineProperty(globalThis, "viewport", {
      configurable: true,
      value: {
        segments: [
          new DOMRect(0, 0, left, innerHeight),
          new DOMRect(left + hinge, 0, right, innerHeight),
        ],
      },
    })
  }, widths)

test.describe("with Essentials", () => {
  test.use({ essentials: true })

  test("DUO-HOME-5: [touch] the whole of Home beside a story keeps off the crease, on a real hinge too", async ({
    openApp,
  }) => {
    for (const { band, segments } of [
      { band: [467, 483], segments: null },
      { band: [460, 491], segments: [460, 31, 460] },
    ]) {
      const { page } = await openApp({
        path: null,
        ...LANDSCAPE,
        touch: true,
        userAgent: IPHONE_UA,
        settings: { markReadBy: "manually" },
      })
      if (segments) {
        await setSegments(page, segments)
      }
      await page.goto("/")
      await expect(page.locator("li.home-essentials-item").first()).toBeVisible()
      await scroller(page).locator("a[data-entry-id]").first().tap()
      await expect(reader(page)).toHaveClass(/article-container-docked/)
      const height = await scroller(page).evaluate((node) => node.scrollHeight)
      for (let top = 0; top < height; top += 500) {
        await scroller(page).evaluate((node, to) => {
          node.scrollTop = to
        }, top)
        await page.waitForTimeout(80)
        expect(await inBand(page, ".entry-col, .article-container", band), `at ${top}`).toEqual([])
      }
      // One column: every story starts at the same edge.
      const edges = await scroller(page)
        .locator(".home-row, li.home-essentials-item")
        .evaluateAll((nodes) => [
          ...new Set(
            nodes
              .map((node) => node.getBoundingClientRect())
              .filter(({ width }) => width > 0)
              .map(({ left }) => Math.round(left)),
          ),
        ])
      expect(edges).toHaveLength(1)

      // In full screen the text may cross the crease, by choice; a control may not.
      await fullScreen(page).tap()
      await expect(reader(page)).toHaveClass(/article-container-full-size/)
      await page.waitForTimeout(300)
      const controls = await inBand(page, ".article-container", band, { controlsOnly: true })
      expect(controls).toEqual([])
      await page.close()
    }
  })
})

test("DUO-HOME-6: [touch] pages as narrow as the Fold's, held upright, leave the story full size", async ({
  mock,
  openApp,
}) => {
  await mock.dataset("morning")
  const { page } = await openApp({
    path: null,
    width: 616,
    height: 816,
    touch: true,
    settings: { markReadBy: "manually" },
  })
  await setSegments(page, [308, 0, 308])
  await page.goto("/")
  await expect(page.locator(".app")).toHaveAttribute("data-narrow-book", /.*/)
  await scroller(page).locator("a[data-entry-id]").first().tap()
  await expectFullSize(page, { width: 616, height: 816 })
  await expect(fullScreen(page)).toHaveCount(0)
})

test("DUO-HOME-7: [touch] a story cut by the edge of the window stays where it was tapped, and Home comes back", async ({
  mock,
  openApp,
}) => {
  const { page } = await openHome({ mock, openApp })
  await scroller(page).evaluate((node) => {
    node.scrollTop = 620
  })
  await page.waitForTimeout(200)
  // Leaves the top 40px of a story showing at the bottom of the window.
  const id = await scroller(page).evaluate((node) => {
    const link = [...node.querySelectorAll("a[data-entry-id]")].find(
      (candidate) => candidate.getBoundingClientRect().top > innerHeight - 40,
    )
    node.scrollTop += link.getBoundingClientRect().top - (innerHeight - 40)
    return link.dataset.entryId
  })
  await page.waitForTimeout(200)
  const before = await scrollTop(page)
  const cut = await box(story(page, id))
  expect(cut.bottom).toBeGreaterThan(LANDSCAPE.height)

  await page.touchscreen.tap(cut.left + 60, cut.top + 16)
  await expect(page).toHaveURL(new RegExp(`/entry/${id}$`))
  await expectSplit(page)
  await page.waitForTimeout(300)
  const { top } = await box(story(page, id))
  expect(Math.abs(top - cut.top)).toBeLessThan(2)

  await reader(page).getByRole("button", { name: "Back to list" }).first().tap()
  await expect(reader(page)).toHaveCount(0)
  await expect.poll(() => scrollTop(page)).toBe(before)

  // The next stories, reached from the reader, are brought into view on Home.
  await story(page, id).evaluate((link) => link.scrollIntoView({ block: "end" }))
  await story(page, id).tap()
  await expectSplit(page)
  for (let step = 0; step < 3; step += 1) {
    const from = page.url()
    await page.keyboard.press("j")
    await expect(page).not.toHaveURL(from)
    const next = page.url().split("/").at(-1)
    await expect
      .poll(async () => {
        const { bottom, top } = await box(story(page, next))
        // WebKit scrolls by whole pixels.
        return top >= 0 && bottom <= LANDSCAPE.height + 1
      })
      .toBe(true)
  }
})

for (const { id, path, list, rows } of [
  { id: "DUO-HOME-8-home", path: "/", list: ".home-editorial-scroll", rows: "a[data-entry-id]" },
  {
    id: "DUO-HOME-8-list",
    path: "/all",
    list: ".entry-list.adaptive-scroll-area-native, .entry-list .simplebar-content-wrapper",
    rows: "a.article-entry",
  },
]) {
  test(`${id}: [touch] with "mark read on scroll" on, opening and closing a story reads no other`, async ({
    mock,
    openApp,
  }) => {
    await mock.dataset("morning")
    if (path === "/all") {
      await mock.inject(60)
    }
    const { page } = await openApp({
      path,
      ...LANDSCAPE,
      touch: true,
      userAgent: IPHONE_UA,
      settings: { markReadBy: "manually", markReadOnScroll: true, showStatus: "all" },
    })
    const scrollable = page.locator(list)
    await expect(scrollable.locator(rows).first()).toBeVisible()
    await page.waitForTimeout(300)
    await scrollable.evaluate((node) => {
      node.scrollTop = 620
    })
    // The scroll itself reads what it passes; the setting is at work.
    await expect.poll(() => mock.mutations()).not.toEqual([])
    await page.waitForTimeout(400)
    const before = await mock.mutations()

    const last = await scrollable.locator(rows).evaluateAll((links) => {
      const shown = links
        .map((link) => link.getBoundingClientRect())
        .filter(({ bottom, height }) => height > 0 && bottom < innerHeight - 8)
      const { left, top } = shown.at(-1)
      return { left, top }
    })
    await page.touchscreen.tap(last.left + 40, last.top + 24)
    await expectSplit(page)
    await page.waitForTimeout(500)
    expect(await mock.mutations()).toEqual(before)

    await reader(page).getByRole("button", { name: "Back to list" }).first().tap()
    await expect(reader(page)).toHaveCount(0)
    await page.waitForTimeout(500)
    expect(await mock.mutations()).toEqual(before)

    // Scrolling still reads.
    await scrollable.evaluate((node) => {
      node.scrollTop += 500
    })
    await expect.poll(() => mock.mutations()).not.toEqual(before)
  })
}
