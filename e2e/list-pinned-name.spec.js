import { box, inBand, IPHONE_UA, LANDSCAPE, PORTRAIT } from "./support/duo.js"
import { expect, test } from "./support/fixtures.js"

/*
 * LIST-NAME — on wide windows the list's header scrolls away; its name then joins the status pills,
 * which stay pinned (PinnedListName.jsx). The sizes are the owner's phones, open and on their side.
 */

const FOLD_OPEN = { width: 933, height: 704 }
const AIR_SIDEWAYS = { width: 912, height: 420 }
const LONG_NAME = "Neighbourhood associations, libraries and the regional transport plan"
const ADDRESS_NAME = "https://www.example.com/feeds/rss/sections/technology.xml"
const CREASE = [467, 483]
const bar = (page) => page.locator(".list-pill-bar")
const name = (page) => page.locator(".list-pinned-name")

const openList = async (
  { mock, openApp },
  { path = "/feed/21", rename, layout, age = 0, ...viewport },
) => {
  await mock.dataset("lists")
  // Enough stories for the header to leave the largest of these screens.
  await mock.inject(16, { feed: 21, age })
  const { context, page } = await openApp({
    path: null,
    ...viewport,
    touch: true,
    userAgent: IPHONE_UA,
    settings: { articleListLayout: layout, markReadBy: "manually", themeMode: "dark" },
  })
  if (rename) {
    await context.route(/\/v1\/feeds(\?|$)/, async (route) => {
      const response = await route.fetch()
      const feeds = await response.json()
      const json = feeds.map((feed) => (feed.id === 21 ? { ...feed, title: rename } : feed))
      await route.fulfill({ response, json })
    })
  }
  await page.goto(path)
  await expect(page.locator(".entry-list a.article-entry").first()).toBeVisible()
  if (rename) {
    // The stories can come before the names: the header has its height only with both.
    await expect(page.locator(".list-title-text")).toHaveText(rename)
  }
  await page.evaluate(() => document.fonts.ready)
  return page
}

const scrollList = (page, top) =>
  bar(page).evaluate(async (node, to) => {
    let scroller = node.parentElement
    while (!/auto|scroll/.test(getComputedStyle(scroller).overflowY)) {
      scroller = scroller.parentElement
    }
    scroller.scrollTop = to
    for (let frame = 0; frame < 3; frame += 1) {
      await new Promise((resolve) => {
        requestAnimationFrame(resolve)
      })
    }
    return scroller.scrollTop
  }, top)

/** The name is whole, inside the bar and clear of everything else that is pinned there. */
const expectWhole = async (page, title) => {
  await expect(name(page)).toBeVisible()
  // Still by now: a tap on a moving name makes Playwright scroll it, and the list, into view again.
  await name(page).evaluate((node) =>
    Promise.all(node.getAnimations().map((animation) => animation.finished)),
  )
  await expect(name(page).locator(".list-pinned-name-text")).toHaveText(title)
  const seen = await bar(page).evaluate((node) => {
    const text = node.querySelector(".list-pinned-name-text")
    const range = document.createRange()
    range.selectNodeContents(text)
    const letters = range.getBoundingClientRect()
    const inner = node.getBoundingClientRect()
    const others = [
      ...node.querySelectorAll(".arco-radio-button, .active-date-filter"),
      ...document.querySelectorAll(".list-control-rail button"),
    ].map((element) => element.getBoundingClientRect())
    return {
      // Measured on the pinned bar itself, which can be wider than the bar at rest.
      room:
        Math.floor(
          node.clientWidth -
            Number.parseFloat(getComputedStyle(node).paddingInlineStart) -
            Number.parseFloat(getComputedStyle(node).paddingInlineEnd),
        ) === Number.parseFloat(node.style.getPropertyValue("--pinned-name-room")),
      cut:
        text.scrollWidth > text.clientWidth + 1 ||
        getComputedStyle(text).textOverflow === "ellipsis",
      inside:
        letters.top >= inner.top - 0.5 &&
        letters.bottom <= inner.bottom + 0.5 &&
        letters.left >= inner.left &&
        letters.right <= inner.right + 0.5,
      covered: others.some(
        (other) =>
          other.width > 0 &&
          letters.left < other.right - 0.5 &&
          other.left < letters.right - 0.5 &&
          letters.top < other.bottom - 0.5 &&
          other.top < letters.bottom - 0.5,
      ),
    }
  })
  expect(seen).toEqual({ room: true, cut: false, inside: true, covered: false })
  const target = await box(name(page))
  expect(target.height).toBeGreaterThanOrEqual(44)
  expect(target.width).toBeGreaterThanOrEqual(44)
}

/** The height the bar takes from the list: the same with the name and without it. */
const footprint = (page) =>
  bar(page).evaluate(
    (node) => node.offsetHeight + Number.parseFloat(getComputedStyle(node).marginBottom),
  )

test.describe("LIST-NAME", () => {
  for (const [id, viewport, title] of [
    ["duo-column", { ...LANDSCAPE, layout: "column" }, "Morning Lantern"],
    ["duo-magazine", { ...LANDSCAPE, layout: "editorial" }, "Morning Lantern"],
    ["duo-upright", { ...PORTRAIT, layout: "editorial" }, "Morning Lantern"],
    ["duo-long", { ...LANDSCAPE, layout: "column", rename: LONG_NAME }, LONG_NAME],
    ["fold", { ...FOLD_OPEN, layout: "editorial" }, "Morning Lantern"],
    ["fold-folder", { ...FOLD_OPEN, layout: "column", path: "/category/11" }, "Cities"],
    ["air-sideways", { ...AIR_SIDEWAYS, layout: "column", path: "/all" }, "All"],
  ]) {
    test(`LIST-NAME-${id}: the name stays in sight once the header scrolls away`, async ({
      mock,
      openApp,
    }) => {
      const page = await openList({ mock, openApp }, viewport)
      await expect(name(page)).toBeHidden()

      await scrollList(page, 700)
      await expectWhole(page, title)
      if (viewport.width === LANDSCAPE.width) {
        await expect(page.locator(".app")).toHaveAttribute("data-book-fold", "synthetic")
        expect(await inBand(page, ".list-pill-bar", CREASE)).toEqual([])
      }

      await page.getByRole("button", { name: `Back to the top of ${title}` }).tap()
      await expect(name(page)).toBeHidden()
      await expect(page.locator(".list-title-text")).toBeInViewport()
    })
  }

  for (const [id, title] of [
    ["story", LONG_NAME],
    ["story-address", ADDRESS_NAME],
  ]) {
    test(`LIST-NAME-${id}: it stays beside an open story, on the list's page`, async ({
      mock,
      openApp,
    }) => {
      const viewport = { ...LANDSCAPE, layout: "column", rename: title }
      const page = await openList({ mock, openApp }, viewport)
      await page.locator(".entry-list a.article-entry").first().tap()
      await expect(page.locator(".article-container")).toBeVisible()
      // Opening the story brings its row back into view once the list has taken its page.
      await expect(async () => {
        await scrollList(page, 700)
        await expect(name(page)).toBeVisible({ timeout: 500 })
      }).toPass()
      await expectWhole(page, title)
      expect(await inBand(page, ".list-pill-bar", CREASE)).toEqual([])
    })
  }

  test("LIST-NAME-over: over the source's photo the name has the whole bar, not only the photo's column", async ({
    mock,
    openApp,
  }) => {
    // Older stories: the first one keeps its photo, which makes the cover.
    const viewport = { width: 1280, height: 800, layout: "editorial", rename: LONG_NAME, age: 9000 }
    const page = await openList({ mock, openApp }, viewport)
    const header = await box(page.locator(".list-hero"))
    await scrollList(page, Math.ceil(header.height) + 24)
    await expect(page.locator(".entry-col")).toHaveAttribute("data-list-cover", "over")
    await expectWhole(page, LONG_NAME)
  })

  test("LIST-NAME-steady: the stories do not move when a long name makes the bar grow", async ({
    mock,
    openApp,
  }) => {
    const viewport = { ...PORTRAIT, layout: "column", rename: `${LONG_NAME}, ${LONG_NAME}` }
    const page = await openList({ mock, openApp }, viewport)
    const place = async (top) => {
      const scrolled = await scrollList(page, top)
      const { top: seen } = await box(page.locator(".entry-list a.article-entry").first())
      return Math.round(seen + scrolled)
    }
    const barAtRest = await box(bar(page))
    const atRest = await place(0)
    const header = await box(page.locator(".list-hero"))
    const pinned = await place(Math.ceil(header.height) + 24)
    await expect(name(page)).toBeVisible()
    const barPinned = await box(bar(page))
    expect(barPinned.height).toBeGreaterThan(barAtRest.height)
    expect(pinned).toBe(atRest)
    await expectWhole(page, viewport.rename)
  })

  test("LIST-NAME-refit: what changes in the bar while the name is there never moves the stories", async ({
    mock,
    openApp,
  }) => {
    const viewport = { ...LANDSCAPE, layout: "column", rename: "Neighbourhood" }
    const page = await openList({ mock, openApp }, viewport)
    await page.locator(".entry-list a.article-entry").first().tap()
    await expect(page.locator(".article-container")).toBeVisible()
    await expect(async () => {
      await scrollList(page, 700)
      await expect(name(page)).toBeVisible({ timeout: 500 })
    }).toPass()

    // Once its entrance has played, nothing below makes it play again.
    await expect(name(page)).not.toHaveAttribute("data-entering")
    await page.evaluate(() => {
      globalThis.nameEntrances = 0
      document.addEventListener("animationstart", (event) => {
        globalThis.nameEntrances += event.animationName === "list-pinned-name-in" ? 1 : 0
      })
    })

    // Larger text: the word has no room beside the pills any more, but its own line holds it whole.
    await page.evaluate(() => {
      document.documentElement.style.fontSize = "150%"
    })
    await expectWhole(page, "Neighbourhood")
    const text = await box(name(page).locator(".list-pinned-name-text"))
    expect(text.height).toBeLessThan(45)
    const pinned = await footprint(page)

    // The bar grows by a chip and loses it.
    await bar(page).evaluate((node) => {
      const chip = document.createElement("span")
      chip.className = "probe-chip"
      chip.style.cssText = "flex:none;width:90px;height:44px"
      node.querySelector(".list-pinned-name").before(chip)
    })
    await expectWhole(page, "Neighbourhood")
    await page.locator(".probe-chip").evaluate((node) => node.remove())
    expect(await footprint(page)).toBe(pinned)

    expect(await page.evaluate(() => globalThis.nameEntrances)).toBe(0)

    // Back at the top the focus is on the title, not on the button that left.
    await name(page).focus()
    await name(page).press("Enter")
    await expect(name(page)).toBeHidden()
    await expect(page.locator(".list-title-button")).toBeFocused()
    expect(await footprint(page)).toBe(pinned)
  })
})
