import { cards } from "./support/app.js"
import { expect, test } from "./support/fixtures.js"

/*
 * DUO-BOOK / DUO-SPLIT: the iPhone Duo (a foldable phone, WebKit, no Viewport Segments API), from
 * the owner's capture (diagnosis of 2026-12-18).
 *
 * DUO-BOOK (open flat in landscape, the app full screen, 951x669 with touch): a synthetic fold sits
 * on the crease at x = 475.5 (utils/book-fold.js) and feeds the paths the real segments feed. The
 * rail and the list fill the left page and the reader the right page, the divider on the crease
 * (decision of 2026-12-18, reversing #410 for this device; WIDE-SPLIT-4/5/6 keep #410 in browsers
 * without the synthetic fold). Catch up is a two-page spread; Home and Settings leave a gap over the
 * crease; the rail labels are at least 12px.
 *
 * DUO-SPLIT (Split View: the window is a part of the 951x669 screen, 384 or 467 wide): no fold.
 * The list runs under the floating glass bar instead of stopping at a hard line above it, and the
 * reader's hero is low enough for the headline to show early. 390x844 is the phone control.
 *
 * These scenarios run in WebKit, the iPhone's engine: the heuristic only applies where the browser
 * has no Viewport Segments API, and Chromium has one.
 */

test.use({ browserName: "webkit", launchOptions: {} })

test.beforeEach(({ browserName }) => {
  expect(browserName).toBe("webkit")
})

const FOLD = 951 / 2
const BOOK = { width: 951, height: 669, touch: true }
const DUO_SCREEN = { width: 951, height: 669 }
const SETTINGS = { showStatus: "all", markReadBy: "manually", markReadOnScroll: false }
const MIN_TARGET = 44

// WebKit reports "ResizeObserver loop completed with undelivered notifications." as a page error
// on every load of this app (N2 of the diagnosis): benign (the observers settle on the next frame)
// and WebKit's alone. Only these WebKit scenarios drop it, and only that exact message.
const WEBKIT_RESIZE_OBSERVER_LOOP = "ResizeObserver loop completed with undelivered notifications."
const pageErrors = (errors) => errors.filter((message) => message !== WEBKIT_RESIZE_OBSERVER_LOOP)

const reader = (page) => page.locator(".article-container")
const entryColumn = (page) => page.locator(".entry-col")
const listScroller = (page) =>
  page.locator(".entry-list.adaptive-scroll-area-native, .entry-list .simplebar-content-wrapper")

/**
 * Lines of text inside `selector` that cross the fold: every text node's line boxes, cut to what
 * its scrolling or clipping ancestors show (a chip strip clipped at the page edge shows nothing
 * past it), inside the window, off inert and hidden layers.
 */
const textAcrossFold = (page, selector) =>
  page.evaluate(
    ({ fold, rootSelector }) => {
      const crossing = []
      for (const root of document.querySelectorAll(rootSelector)) {
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          const element = node.parentElement
          if (
            !node.textContent.trim() ||
            !element ||
            element.closest("[inert], [aria-hidden=true], .a11y-visually-hidden")
          ) {
            continue
          }
          const style = getComputedStyle(element)
          if (style.visibility === "hidden" || Number(style.opacity) === 0) {
            continue
          }
          const range = document.createRange()
          range.selectNodeContents(node)
          for (const rect of range.getClientRects()) {
            let { left, right } = rect
            for (let clip = element; clip && clip !== document.body; clip = clip.parentElement) {
              const overflow = getComputedStyle(clip).overflowX
              if (overflow !== "visible") {
                const box = clip.getBoundingClientRect()
                left = Math.max(left, box.left)
                right = Math.min(right, box.right)
              }
            }
            const visible =
              right - left > 0.5 &&
              rect.height > 0 &&
              rect.bottom > 0 &&
              rect.top < innerHeight &&
              left < innerWidth
            if (visible && left < fold - 0.5 && right > fold + 0.5) {
              crossing.push(
                `${node.textContent.trim().slice(0, 40)} ${Math.round(left)}-${Math.round(right)}`,
              )
            }
          }
        }
      }
      return crossing
    },
    { fold: FOLD, rootSelector: selector },
  )

// Visible controls outside inert or hidden layers that are smaller than a 44px touch target (the
// WIDE-SPLIT-5 rule, including a target extended by an absolutely positioned ::after).
const smallTargets = (page) =>
  page.evaluate((min) => {
    const selector = [
      "button",
      "[role=button]",
      "[role=radio]",
      "[role=tab]",
      "select",
      "textarea",
      "input:not(.arco-input-inner-wrapper input)",
      ".arco-input-inner-wrapper",
      "a[href]:not(.article-body a)",
    ].join(", ")
    return [...document.querySelectorAll(selector)]
      .filter((element) => !element.closest("[inert], [aria-hidden=true], .visually-hidden"))
      .map((element) => {
        const box = element.getBoundingClientRect()
        const after = getComputedStyle(element, "::after")
        const extended =
          after.content !== "none" && after.position === "absolute"
            ? {
                width: Math.max(box.width, Number.parseFloat(after.width) || 0),
                height: Math.max(box.height, Number.parseFloat(after.height) || 0),
              }
            : box
        return { element, box, extended }
      })
      .filter(
        ({ box }) =>
          box.width > 0 &&
          box.height > 0 &&
          box.bottom > 0 &&
          box.right > 0 &&
          box.top < innerHeight &&
          box.left < innerWidth,
      )
      .filter(({ extended }) => extended.width < min - 0.5 || extended.height < min - 0.5)
      .map(
        ({ element, extended }) =>
          `${element.getAttribute("aria-label") ?? element.textContent.trim().slice(0, 30)} ${Math.round(extended.width)}x${Math.round(extended.height)}`,
      )
  }, MIN_TARGET)

const boxOf = (locator) => locator.evaluate((element) => element.getBoundingClientRect().toJSON())

test.describe("DUO-BOOK the iPhone Duo open flat in landscape (WebKit)", () => {
  test("DUO-BOOK-1: [touch] the list puts its gap on the crease, an article opens on the right page beside it, and Back returns", async ({
    openApp,
  }) => {
    const { page, errors } = await openApp({ path: "/all", ...BOOK, settings: SETTINGS })
    await expect(page.locator(".app")).toHaveAttribute("data-book-fold", "synthetic")
    await expect(page.locator(".app")).toHaveAttribute("data-window-class", "MEDIUM")
    await expect(cards(page).first()).toBeVisible()

    // Two columns with the gap over the crease: no card crosses it, cards sit on both pages.
    await expect
      .poll(() =>
        cards(page).evaluateAll((links, fold) => {
          const boxes = links
            .map((link) => link.getBoundingClientRect())
            .filter((box) => box.width > 0 && box.bottom > 0 && box.top < innerHeight)
          return {
            crossing: boxes.filter((box) => box.left < fold && box.right > fold).length,
            left: boxes.filter((box) => box.right <= fold - 4).length,
            right: boxes.filter((box) => box.left >= fold + 4).length,
          }
        }, FOLD),
      )
      .toEqual(expect.objectContaining({ crossing: 0 }))
    const columns = await cards(page).evaluateAll(
      (links, fold) => ({
        left: links.some((link) => link.getBoundingClientRect().right <= fold - 4),
        right: links.some((link) => link.getBoundingClientRect().left >= fold + 4),
      }),
      FOLD,
    )
    expect(columns).toEqual({ left: true, right: true })

    // The rail's labels are at least 12px (N1).
    const labelSizes = await page
      .locator(".medium-navigation-label")
      .evaluateAll((labels) =>
        labels.map((label) => Number.parseFloat(getComputedStyle(label).fontSize)),
      )
    expect(labelSizes.length).toBeGreaterThan(0)
    expect(labelSizes.every((size) => size >= 12)).toBe(true)

    const first = await cards(page)
      .first()
      .evaluate((link) => Number(link.dataset.entryId))
    await cards(page).first().tap()
    await expect(page).toHaveURL(new RegExp(`/all/entry/${first}$`))
    await expect(reader(page)).toHaveClass(/article-container-docked/)
    await expect(reader(page).locator(".article-title")).toContainText(`Notícia ${first}:`)
    await expect(entryColumn(page)).not.toHaveAttribute("inert", /.*/)
    await expect(page.getByTestId("medium-navigation-rail")).toBeVisible()

    // The divider is the crease: the list column ends on it and the reader starts on it.
    const column = await boxOf(entryColumn(page))
    const pane = await boxOf(reader(page))
    expect(Math.abs(column.right - FOLD)).toBeLessThanOrEqual(1)
    expect(Math.abs(pane.left - FOLD)).toBeLessThanOrEqual(1)
    expect(Math.abs(pane.right - BOOK.width)).toBeLessThanOrEqual(1)
    // Nothing of the list or the reader crosses it.
    expect(await textAcrossFold(page, ".app")).toEqual([])
    const listCards = await cards(page).evaluateAll((links) =>
      links.map((link) => link.getBoundingClientRect().right),
    )
    expect(listCards.every((right) => right <= FOLD + 0.5)).toBe(true)
    expect(await smallTargets(page)).toEqual([])

    await page.getByRole("button", { name: "Back to list" }).first().tap()
    await expect(page).toHaveURL(/\/all$/)
    await expect(reader(page)).toHaveCount(0)
    await expect(cards(page).first()).toBeVisible()
    expect(pageErrors(errors)).toEqual([])
  })

  test("DUO-BOOK-2: [touch] Catch up is a two-page spread and no text crosses the crease", async ({
    openApp,
    mock,
  }) => {
    await mock.dataset("morning")
    const { page, errors } = await openApp({
      path: "/catch-up",
      ...BOOK,
      settings: { markReadBy: "manually" },
    })
    await expect(page.getByTestId("magazine-lead").first()).toBeVisible()
    await expect(page.locator(".morning-edition--spread")).toBeVisible()
    await expect(page.getByTestId("magazine-page")).toHaveCount(2)
    const [left, right] = await page
      .getByTestId("magazine-page")
      .evaluateAll((nodes) => nodes.map((node) => node.getBoundingClientRect().toJSON()))
    expect(left.right).toBeLessThanOrEqual(FOLD)
    expect(right.left).toBeGreaterThanOrEqual(FOLD)
    expect(await textAcrossFold(page, ".morning-edition--spread")).toEqual([])
    expect(pageErrors(errors)).toEqual([])
  })

  test.describe("with Essentials", () => {
    test.use({ essentials: true })

    test("DUO-BOOK-3: [touch] Home and Settings leave a gap over the crease", async ({
      openApp,
    }) => {
      const { page, errors } = await openApp({ path: "/", ...BOOK, settings: SETTINGS })
      await expect(page.getByText("Highlights").first()).toBeVisible()
      await expect(page.locator(".home-essentials-item").first()).toBeVisible()
      expect(await textAcrossFold(page, ".home-editorial-content")).toEqual([])
      // Tiles and rows keep to one page each.
      const tilesAcross = await page
        .locator(".home-essentials-item, .home-row, .home-highlight-slot")
        .evaluateAll(
          (nodes, fold) =>
            nodes
              .map((node) => node.getBoundingClientRect())
              .filter((box) => box.width > 0 && box.left < fold - 0.5 && box.right > fold + 0.5)
              .length,
          FOLD,
        )
      expect(tilesAcross).toBe(0)

      await page.getByTestId("medium-nav-settings").tap()
      const sheet = page.locator(".settings-modal")
      await expect(sheet).toBeVisible()
      await expect(sheet.getByRole("tab", { name: /General/ })).toBeVisible()
      const box = await boxOf(sheet)
      expect(box.left).toBeGreaterThanOrEqual(FOLD)
      expect(box.right).toBeLessThanOrEqual(BOOK.width)
      expect(await textAcrossFold(page, ".settings-modal")).toEqual([])
      // The sheet's own controls: its tabs (and their scroll arrows) and Close.
      const sheetTargets = await sheet
        .locator(".arco-tabs-header-title, .arco-tabs-header-scroll-arrow, .arco-modal-close-icon")
        .evaluateAll((nodes) =>
          nodes
            .map((node) => node.getBoundingClientRect())
            .filter((box) => box.width > 0 && box.height > 0)
            .map((box) => Math.min(box.width, box.height)),
        )
      expect(sheetTargets.length).toBeGreaterThan(0)
      expect(sheetTargets.every((size) => size >= MIN_TARGET - 0.5)).toBe(true)
      expect(pageErrors(errors)).toEqual([])
    })
  })
})

const expectListUnderGlass = async (page, height) => {
  await expect(cards(page).first()).toBeVisible()
  const bar = await boxOf(page.getByTestId("compact-nav-bar"))
  // The list runs to the bottom of the screen, under the glass bar, not to a line above it.
  const list = await boxOf(listScroller(page))
  expect(Math.abs(list.bottom - height)).toBeLessThanOrEqual(1)
  expect(list.bottom).toBeGreaterThan(bar.top)
  // A row shows through the glass.
  const underBar = await cards(page).evaluateAll(
    (links, top) =>
      links.some((link) => {
        const box = link.getBoundingClientRect()
        return box.top < innerHeight && box.bottom > top
      }),
    bar.top,
  )
  expect(underBar).toBe(true)
  // Scrolled to the end (more pages load on the way), the last row clears the bar. The virtualized
  // list renders a few rows past the screen while scrolling, so this is read at the very end.
  const scroller = listScroller(page)
  await expect
    .poll(async () => {
      await scroller.evaluate((node) => {
        node.scrollTop = node.scrollHeight
      })
      await page.waitForTimeout(150)
      return scroller.evaluate((node, barTop) => {
        const atEnd = node.scrollTop + node.clientHeight >= node.scrollHeight - 1
        const bottoms = [...node.querySelectorAll("a.article-entry")].map(
          (link) => link.getBoundingClientRect().bottom,
        )
        return atEnd && bottoms.length > 0 && Math.max(...bottoms) <= barTop
      }, bar.top)
    })
    .toBe(true)
}

test.describe("DUO-SPLIT the iPhone Duo in Split View (WebKit)", () => {
  for (const width of [384, 467]) {
    test(`DUO-SPLIT-1-${width}: [touch] in a ${width}px Split View there is no fold, the list runs under the glass bar and the headline shows early`, async ({
      openApp,
    }) => {
      const { page, errors } = await openApp({
        path: "/all",
        width,
        height: 669,
        touch: true,
        screen: DUO_SCREEN,
        settings: SETTINGS,
      })
      await expect(page.locator(".app")).toHaveAttribute("data-window-class", "COMPACT")
      await expect(page.locator(".app")).not.toHaveAttribute("data-book-fold", /.*/)
      await expectListUnderGlass(page, 669)

      await page.goto("/all/entry/3")
      const title = reader(page).locator(".article-title")
      await expect(title).toBeVisible()
      // The hero leaves the headline in the top third (it began at 248 of 669 before).
      const box = await boxOf(title)
      expect(box.top).toBeLessThan(669 * 0.3)
      expect(box.bottom).toBeLessThan(669 * 0.45)
      expect(pageErrors(errors)).toEqual([])
    })
  }

  test("DUO-SPLIT-2: [touch] the phone control (390x844): the list runs under the glass bar", async ({
    openApp,
  }) => {
    const { page, errors } = await openApp({
      path: "/all",
      width: 390,
      height: 844,
      touch: true,
      settings: SETTINGS,
    })
    await expect(page.locator(".app")).not.toHaveAttribute("data-book-fold", /.*/)
    await expectListUnderGlass(page, 844)
    expect(pageErrors(errors)).toEqual([])
  })
})
