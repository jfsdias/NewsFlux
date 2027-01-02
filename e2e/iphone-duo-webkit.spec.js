// eslint-disable-next-line import/no-relative-parent-imports -- exercise every layout offered by the product.
import { ARTICLE_LIST_LAYOUT_OPTIONS } from "../src/utils/settings-options.js"

import { cards, customizeText, hitExtents } from "./support/app.js"
import { expect, test } from "./support/fixtures.js"
import { savedHoldsAll } from "./support/saved-list.js"

/*
 * DUO-BOOK / DUO-SPLIT: the iPhone Duo (a foldable phone, WebKit), from the owner's capture
 * (diagnosis of 2026-12-18). Playwright's WebKit has no Viewport Segments API; iOS 27.3 has one,
 * with a single segment while the phone lies flat (DUO-BOOK-15).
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
 * These scenarios run in WebKit, the iPhone's engine: the heuristic is the iPhone's alone.
 */

test.use({ browserName: "webkit", launchOptions: {} })

test.beforeEach(({ browserName }) => {
  expect(browserName).toBe("webkit")
})

const AI_BUILD = process.env.VITE_ARTICLE_INTELLIGENCE_ENABLED === "1"
const FOLD = 951 / 2
// The synthetic fold is the iPhone Duo's alone: an iPhone user agent on the Duo's screen.
const IPHONE_UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 26_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.2 Mobile/15E148 Safari/604.1"
const ANDROID_UA =
  "Mozilla/5.0 (Linux; Android 16; Pixel Fold) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36"
const BOOK = { width: 951, height: 669, touch: true, userAgent: IPHONE_UA }
const DUO_SCREEN = { width: 951, height: 669 }
const SETTINGS = { showStatus: "all", markReadBy: "manually", markReadOnScroll: false }
const MIN_TARGET = 44

// WebKit reports "ResizeObserver loop completed with undelivered notifications." as a page error
// on every load of this app (N2 of the diagnosis): benign (the observers settle on the next frame)
// and WebKit's alone. Only these WebKit scenarios drop it, and only that exact message.
const WEBKIT_RESIZE_OBSERVER_LOOP = "ResizeObserver loop completed with undelivered notifications."
// It also reports a request cut short by a navigation as an access control failure. Here the app and
// its API share one origin, where no such failure exists, and the scenarios open one page after another.
const WEBKIT_CUT_REQUEST = /^\/localhost:\d+\/api\/\S+ due to access control checks\.$/u
const pageErrors = (errors) =>
  errors.filter(
    (message) => message !== WEBKIT_RESIZE_OBSERVER_LOOP && !WEBKIT_CUT_REQUEST.test(message),
  )

const reader = (page) => page.locator(".article-container")
const entryColumn = (page) => page.locator(".entry-col")
const listScroller = (page) =>
  page.locator(".entry-list.adaptive-scroll-area-native, .entry-list .simplebar-content-wrapper")

/**
 * Lines of text inside `selector` that cross the fold: every text node's line boxes, cut to what
 * its scrolling or clipping ancestors show (a chip strip clipped at the page edge shows nothing
 * past it), inside the window, off inert and hidden layers.
 */
const textAcrossFold = (page, selector, band = null) =>
  page.evaluate(
    ({ fold, rootSelector, band }) => {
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
            if (visible && left < (band?.to ?? fold - 0.5) && right > (band?.from ?? fold + 0.5)) {
              crossing.push(
                `${node.textContent.trim().slice(0, 40)} ${Math.round(left)}-${Math.round(right)}`,
              )
            }
          }
        }
      }
      return crossing
    },
    { fold: FOLD, rootSelector: selector, band },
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

// The band over the crease (the review's 470-482): no touch target may answer a tap there.
const BAND = { from: 470, to: 482 }
const TARGET_SELECTOR = [
  "a[href]",
  "button",
  "input",
  "select",
  "textarea",
  "label",
  "[role=button]",
  "[role=link]",
  "[role=switch]",
  "[role=tab]",
  "[role=checkbox]",
  "[role=radio]",
  "[role=option]",
].join(", ")

/** Touch targets elementFromPoint finds in the band, every pixel column, every 6px down. */
const targetsInBand = (page, { from = BAND.from, to = BAND.to } = {}) =>
  page.evaluate(
    ({ selector, from: left, to: right }) => {
      const hits = new Set()
      for (let x = left; x <= right; x += 1) {
        for (let y = 0; y < innerHeight; y += 6) {
          const target = document.elementFromPoint(x, y)?.closest(selector)
          if (target) {
            const label =
              target.getAttribute("aria-label") ?? target.textContent.trim().slice(0, 30)
            hits.add(`${target.tagName.toLowerCase()} "${label}" at ${x},${y}`)
          }
        }
      }
      return [...hits].slice(0, 12)
    },
    { selector: TARGET_SELECTOR, from, to },
  )

/** Boxes of `selector` that intersect the band [left, right] (a real hinge). */
const boxesInBand = (page, selector, left, right) =>
  page.locator(selector).evaluateAll(
    (nodes, band) =>
      nodes
        .map((node) => ({ node, box: node.getBoundingClientRect() }))
        .filter(
          ({ box }) =>
            box.width > 0 &&
            box.height > 0 &&
            box.bottom > 0 &&
            box.top < innerHeight &&
            box.left < band.right - 0.5 &&
            box.right > band.left + 0.5,
        )
        .map(
          ({ node, box }) =>
            `${node.className || node.tagName} ${Math.round(box.left)}-${Math.round(box.right)}`,
        ),
    { left, right },
  )

// Controls in the Settings sheet smaller than 44px, counting a target extended by an absolutely
// positioned ::before or ::after (the switch's).
const sheetSmallTargets = (page) =>
  page.locator(".settings-modal").evaluate((sheet, min) => {
    const selector =
      "button, [role=button], [role=switch], [role=tab], [role=radio], select, input:not([type=hidden]), a[href]"
    return [...sheet.querySelectorAll(selector)]
      .filter((element) => !element.closest("[inert], [aria-hidden=true], .arco-tabs-pane-hidden"))
      .map((element) => {
        const box = element.getBoundingClientRect()
        let { width, height } = box
        for (const pseudo of ["::before", "::after"]) {
          const style = getComputedStyle(element, pseudo)
          if (style.content !== "none" && style.position === "absolute") {
            width = Math.max(width, Number.parseFloat(style.width) || 0)
            height = Math.max(height, Number.parseFloat(style.height) || 0)
          }
        }
        return { element, box, width, height }
      })
      .filter(({ box }) => box.width > 0 && box.height > 0)
      .filter(({ width, height }) => width < min - 0.5 || height < min - 0.5)
      .map(
        ({ element, width, height }) =>
          `${element.getAttribute("aria-label") ?? element.textContent.trim().slice(0, 30)} ${Math.round(width)}x${Math.round(height)}`,
      )
  }, MIN_TARGET)

const boxOf = (locator) => locator.evaluate((element) => element.getBoundingClientRect().toJSON())

// The sheet opens with a zoom that overshoots: read its box once it stops moving.
const settledBoxOf = async (locator) => {
  let previous = null
  let box = null
  await expect
    .poll(async () => {
      previous = box
      box = await boxOf(locator)
      return previous?.left === box.left && previous?.right === box.right
    })
    .toBe(true)
  return box
}

test.describe("DUO-BOOK the iPhone Duo open flat in landscape (WebKit)", () => {
  test.use({ appTour: true, readerCoach: true })
  test("DUO-BOOK-1: [touch] the list puts its gap on the crease, an article opens on the right page beside it, and Back returns", async ({
    openApp,
    mock,
  }) => {
    const { page: tour } = await openApp({ path: "/", ...BOOK, settings: SETTINGS })
    await expect(tour.locator(".app-tour")).toBeVisible()
    const tourBox = await boxOf(tour.locator(".app-tour"))
    expect.soft(tourBox.right).toBeLessThan(467)
    await tour.close()
    const { page, errors } = await openApp({ path: "/all", ...BOOK, settings: SETTINGS })
    await expect(page.locator(".app")).toHaveAttribute("data-book-fold", "synthetic")
    await expect(page.locator(".app")).toHaveAttribute("data-window-class", "MEDIUM")
    await expect(cards(page).first()).toBeVisible()

    await page.evaluate(() => localStorage.setItem("app-tour-seen", "1"))
    await page.reload()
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

    await expect(page.locator(".reader-coach")).toBeVisible()
    const coachBox = await boxOf(page.locator(".reader-coach"))
    expect.soft(coachBox.left).toBeGreaterThan(483)
    await page.keyboard.press("Escape")
    for (const [action, name] of [
      ["text", "Text"],
      ["more", "More"],
    ]) {
      const rail = page.getByTestId("reader-rail")
      await (
        action === "text"
          ? rail.locator('[data-action="text"]')
          : rail.getByRole("button", { name: "More actions" })
      ).click()
      const modal = page.locator(".reader-sheet-wrap .arco-modal:visible")
      await expect(modal).toBeVisible()
      const sheetBox = await boxOf(modal)
      expect.soft(sheetBox.left, name).toBeGreaterThan(483)
      if (action === "text") {
        await customizeText(modal)
        const cutLabels = await modal
          .locator(".reader-sheet__style > span:last-child, .reader-sheet__theme > span:last-child")
          .evaluateAll((labels) =>
            labels
              .filter((label) => label.scrollWidth > label.clientWidth + 1)
              .map((label) => label.textContent),
          )
        expect.soft(cutLabels, "style and theme names in full").toEqual([])
      }
      await page.keyboard.press("Escape")
      await expect(modal).toBeHidden()
    }
    // The divider is the crease: the list column ends on it and the reader starts on it.
    const column = await boxOf(entryColumn(page))
    const pane = await boxOf(reader(page))
    expect(Math.abs(column.right - FOLD)).toBeLessThanOrEqual(1)
    expect(Math.abs(pane.left - FOLD)).toBeLessThanOrEqual(1)
    expect(Math.abs(pane.right - BOOK.width)).toBeLessThanOrEqual(1)
    // A source name wraps between words, never inside one.
    const splitNames = await entryColumn(page)
      .locator(".grid-card-source-title")
      .evaluateAll((names) =>
        names
          .filter((name) => {
            const lines = Math.round(
              name.getBoundingClientRect().height /
                Number.parseFloat(getComputedStyle(name).lineHeight),
            )
            return lines > name.textContent.trim().split(/\s+/).length
          })
          .map((name) => name.textContent),
      )
    expect(splitNames).toEqual([])
    // Nothing of the list or the reader crosses it.
    expect(await textAcrossFold(page, ".app")).toEqual([])
    const listCards = await cards(page).evaluateAll((links) =>
      links.map((link) => link.getBoundingClientRect().right),
    )
    expect(listCards.every((right) => right <= FOLD + 0.5)).toBe(true)
    expect(await smallTargets(page)).toEqual([])
    // A title of one line keeps the target too (whether this one wraps depends on the fonts).
    const oneLineTitle = await reader(page)
      .locator(".article-title a")
      .evaluate((link) => {
        const text = document.createTreeWalker(link, NodeFilter.SHOW_TEXT).nextNode()
        const original = text.nodeValue
        text.nodeValue = "Short"
        const { height } = link.getBoundingClientRect()
        text.nodeValue = original
        return height
      })
    expect(oneLineTitle).toBeGreaterThanOrEqual(MIN_TARGET)

    // The list keeps all its buttons beside an open story, and marking all leaves the story open.
    const markAll = entryColumn(page).getByRole("button", { name: "Mark all as read", exact: true })
    await expect(markAll).toBeVisible()
    const markAllBox = await boxOf(markAll)
    expect(markAllBox.right).toBeLessThanOrEqual(467)
    await markAll.tap()
    await expect
      .poll(async () => {
        const { unread } = await mock.state()
        return unread
      })
      .toBe(0)
    await expect(reader(page).locator(".article-title")).toContainText(`Notícia ${first}:`)

    await page.getByRole("button", { name: "Back to list" }).first().tap()
    await expect(page).toHaveURL(/\/all$/)
    await expect(reader(page)).toHaveCount(0)
    await expect(cards(page).first()).toBeVisible()
    for (const [path, ready] of [
      ["/sources", ".sources-category"],
      ["/discover", ".discover-row:not(.discover-row--skeleton)"],
    ]) {
      await page.goto(path)
      await expect(page.locator(ready).first()).toBeVisible()
      const sides = await page
        .locator(ready)
        .evaluateAll((nodes) => nodes.map((node) => node.getBoundingClientRect().left > 483))
      expect.soft(new Set(sides), path).toEqual(new Set([true, false]))
      expect.soft(await targetsInBand(page, { from: 467, to: 483 }), path).toEqual([])
      expect
        .soft(
          await textAcrossFold(page, ".sources-page,.discover-page", { from: 467, to: 483 }),
          path,
        )
        .toEqual([])
    }
    await mock.fault("entries", "500")
    await page.goto("/today")
    const retry = page.locator(".article-list-state[role=alert] button")
    await expect(retry).toBeVisible()
    const retryBox = await boxOf(retry)
    expect.soft(retryBox.right).toBeLessThan(467)
    expect(pageErrors(errors)).toEqual([])
  })
})
test.describe("DUO-BOOK the iPhone Duo open flat in landscape (WebKit)", () => {
  test("DUO-BOOK-2: [touch] Catch up is a two-page spread and no text crosses the crease", async ({
    openApp,
    mock,
  }) => {
    await mock.dataset("morning")
    const { page, errors } = await openApp({
      path: "/catch-up",
      ...BOOK,
      provisionedApiKey: true,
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
    // The section chips are drawn 36px tall; their pseudo-element carries the 44px touch target,
    // verified with elementFromPoint across every chip.
    const chipAreas = await hitExtents(page.locator(".morning-chip"))
    expect(chipAreas.length).toBeGreaterThan(0)
    for (const area of chipAreas) {
      expect(area.box.height).toBeLessThanOrEqual(36.5)
      expect(area.hit.height).toBeGreaterThanOrEqual(MIN_TARGET)
      expect(area.hit.width).toBeGreaterThanOrEqual(MIN_TARGET)
    }
    // A summary opens on the page of its story.
    for (const [position, side] of [
      [0, "left"],
      [1, "right"],
    ]) {
      await page
        .getByTestId("magazine-page")
        .nth(position)
        .getByRole("button", { name: /summarize/i })
        .click()
      const sheet = page.locator(".summary-sheet-wrap .arco-modal:visible")
      await expect(sheet).toBeVisible()
      const sheetBox = await boxOf(sheet)
      expect(side === "left" ? sheetBox.right <= 467 : sheetBox.left >= 483, side).toBe(true)
      await page.keyboard.press("Escape")
      await expect(sheet).toBeHidden()
    }
    if (AI_BUILD) {
      // Holding a smaller story of the right page, and Summarize in the docked reader.
      const sheet = page.locator(".summary-sheet-wrap .arco-modal:visible")
      const story = await boxOf(
        page.getByTestId("magazine-page").nth(1).getByTestId("magazine-secondary").first(),
      )
      await page.mouse.move(story.left + story.width / 2, story.top + story.height / 2)
      await page.mouse.down()
      await expect(sheet).toBeVisible()
      await page.mouse.up()
      const heldBox = await boxOf(sheet)
      expect(heldBox.left).toBeGreaterThanOrEqual(483)
      await page.keyboard.press("Escape")
      await expect(sheet).toBeHidden()
      await page.goto("/all/entry/501")
      await page
        .getByTestId("reader-rail")
        .getByRole("button", { name: "Summarize", exact: true })
        .click()
      await expect(sheet).toBeVisible()
      const readerBox = await boxOf(sheet)
      expect(readerBox.left).toBeGreaterThanOrEqual(483)
      await page.goto("/catch-up")
    }
    const exit = page.locator(".mag-spread-header").getByRole("button", { name: "Back" })
    await expect(exit).toBeVisible()
    const size = await boxOf(exit)
    expect(Math.min(size.width, size.height)).toBeGreaterThanOrEqual(44)
    await exit.click()
    await expect(page).toHaveURL("/")
    await page.locator('.medium-navigation-item[href="/sources"]').click()
    // The side rail leads to Catch up here; the Sources page does not repeat it.
    await expect(page.locator(".sources-category").first()).toBeVisible()
    await expect(page.getByTestId("sources-catch-up")).toHaveCount(0)
    await page.locator('.medium-navigation-item[href="/catch-up"]').click()
    await exit.click()
    await expect(page).toHaveURL("/sources")
    expect(pageErrors(errors)).toEqual([])
  })

  test.describe("with Essentials", () => {
    test.use({ essentials: true })

    test("DUO-BOOK-3: [touch] Home and Settings leave a gap over the crease", async ({
      openApp,
    }) => {
      const { page, errors } = await openApp({ path: "/", ...BOOK, settings: SETTINGS })
      await expect(page.getByText("Highlights").first()).toBeVisible()
      await expect(page.locator("li.home-essentials-item").first()).toBeVisible()
      expect(await textAcrossFold(page, ".home-editorial-content")).toEqual([])
      // Tiles and rows keep to one page each.
      const tilesAcross = await page
        .locator("li.home-essentials-item, .home-row, .home-highlight-slot")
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
      await expect(sheet.locator('[data-settings-tab-key="general"]')).toBeVisible()
      const box = await settledBoxOf(sheet)
      expect([box.left, box.right]).toEqual([0, BOOK.width])
      // The categories fill the left page and the open one the right page, whichever it is.
      const rows = sheet.locator("nav button[data-settings-tab-key]")
      const count = await rows.count()
      expect(count).toBeGreaterThanOrEqual(6)
      for (let index = 0; index < count; index += 1) {
        const row = rows.nth(index)
        const name = await row.textContent()
        await row.tap()
        const panel = sheet.locator("[data-settings-panel-key]")
        await expect(panel).toBeVisible()
        await expect(sheet.getByRole("heading", { name, exact: true, level: 2 })).toBeVisible()
        const listBox = await boxOf(row)
        const pageBox = await boxOf(panel)
        expect(listBox.right, name).toBeLessThanOrEqual(467)
        expect(pageBox.left, name).toBeGreaterThanOrEqual(FOLD)
        expect(await textAcrossFold(page, ".settings-modal"), name).toEqual([])
        expect(await targetsInBand(page), name).toEqual([])
        // Half a screen is a phone's width: a title and its text take the whole line and the control
        // goes under them. Only a switch keeps the end of the row, and one drop-down where it fits.
        const settingRows = panel.locator(".setting-row:has(> .setting-row-header)")
        const squeezed = await settingRows.evaluateAll((nodes) =>
          nodes
            .filter((node) => node.getClientRects().length > 0)
            .filter((node) => {
              const text = node.querySelector(".setting-row-header").getBoundingClientRect()
              const control = node.querySelector(".setting-control")
              const beside = control.getBoundingClientRect().top < text.bottom - 1
              return (
                beside && !control.querySelector(":scope > :is(.arco-switch, .arco-select-single)")
              )
            })
            .map((node) => node.querySelector("h6")?.textContent),
        )
        expect(squeezed, name).toEqual([])
        // Under its title, a control starts at the title's edge.
        const indented = await settingRows.evaluateAll((nodes) =>
          nodes
            .filter((node) => node.getClientRects().length > 0)
            .filter((node) => {
              const text = node.querySelector(".setting-row-header").getBoundingClientRect()
              const control = node.querySelector(".setting-control > *").getBoundingClientRect()
              return control.top >= text.bottom - 1 && Math.abs(control.left - text.left) > 1
            })
            .map((node) => node.querySelector("h6")?.textContent),
        )
        expect(indented, name).toEqual([])
      }
      await sheet.locator('[data-settings-tab-key="appearance"]').tap()
      const colours = await sheet
        .locator(".theme-color-swatch")
        .evaluateAll((nodes) => nodes.map((node) => Math.round(node.getBoundingClientRect().top)))
      expect(colours).toHaveLength(6)
      expect(new Set(colours).size).toBe(1)
      expect(pageErrors(errors)).toEqual([])
    })
  })
})

test.describe("DUO-BOOK the list layouts and the crease (WebKit)", () => {
  // Every list layout the Appearance settings offer: none may put a row, a line of text or a touch
  // target on the crease (review of cf244311, blocker 1).
  for (const { value: layout } of ARTICLE_LIST_LAYOUT_OPTIONS) {
    test(`DUO-BOOK-4-${layout}: [touch] the ${layout} layout keeps every row and target off the crease`, async ({
      openApp,
    }) => {
      const { page, errors } = await openApp({
        path: "/all",
        ...BOOK,
        settings: { ...SETTINGS, articleListLayout: layout },
      })
      await expect(page.locator(".app")).toHaveAttribute("data-book-fold", "synthetic")
      await expect(page.locator(`.entry-list-layout-${layout}`)).toBeVisible()
      await expect(cards(page).first()).toBeVisible()

      // Editorial fills the left page before the right one; the others put two stories side by side.
      // On All it is the magazine: the cover on the left page, the next stories beside it.
      const isEditorial = layout === "editorial"
      const [first, second] = await Promise.all([
        boxOf(cards(page).first()),
        boxOf(
          isEditorial
            ? page.locator(".feedmag-column:nth-child(2) a.article-entry").first()
            : cards(page).nth(1),
        ),
      ])
      expect
        .soft([first.right <= 467, second.left >= 483, Math.abs(first.top - second.top) < 2])
        .toEqual([true, true, true])
      // Rows on both pages, none across the crease.
      await expect
        .poll(() =>
          cards(page).evaluateAll((links, fold) => {
            const boxes = links
              .map((link) => link.getBoundingClientRect())
              .filter((box) => box.width > 0 && box.bottom > 0 && box.top < innerHeight)
            return {
              crossing: boxes.filter((box) => box.left < fold + 6 && box.right > fold - 6).length,
              left: boxes.some((box) => box.right <= fold - 6),
              right: boxes.some((box) => box.left >= fold + 6),
            }
          }, FOLD),
        )
        .toEqual({ crossing: 0, left: true, right: true })
      expect(await targetsInBand(page)).toEqual([])
      expect(await textAcrossFold(page, ".entry-list")).toEqual([])

      // Further down the list too.
      await listScroller(page).evaluate((node) => {
        node.scrollTop = 900
      })
      await page.waitForTimeout(200)
      expect(await targetsInBand(page)).toEqual([])
      expect(await textAcrossFold(page, ".entry-list")).toEqual([])
      if (isEditorial) {
        for (const path of ["/today", "/starred", "/feed/1"]) {
          const { page: list } = await openApp({
            path,
            ...BOOK,
            settings: { ...SETTINGS, articleListLayout: layout },
          })
          await expect(cards(list).nth(1)).toBeVisible()
          // Today and one source are a magazine: the cover says the day, and the right page starts
          // beside it.
          const isMagazine = path !== "/starred"
          const [left, right] = await Promise.all(
            isMagazine
              ? [
                  boxOf(cards(list).first()),
                  boxOf(list.locator(".feedmag-column:nth-child(2) a.article-entry").first()),
                ]
              : [0, 1].map((side) => boxOf(list.locator(".article-fold-page").nth(side))),
          )
          if (!isMagazine) {
            const heading = await boxOf(list.locator(".editorial-section").first())
            expect(heading.height, path).toBeLessThan(64)
          }
          expect(await targetsInBand(list), path).toEqual([])
          expect(await textAcrossFold(list, ".entry-list"), path).toEqual([])
          expect(left.right, path).toBeLessThanOrEqual(467)
          expect(right.left, path).toBeGreaterThanOrEqual(483)
          expect(Math.abs(left.top - right.top), path).toBeLessThan(2)
          await list.close()
        }
      }
      expect(pageErrors(errors)).toEqual([])
    })
  }
})

// The sheet's mark and its visibility agree after every step (the DUO-BOOK-9 check).
const sheetHistory = (page) => {
  const sheet = page.locator(".settings-modal")
  const expectCoherent = async (pathname, open) => {
    await expect.poll(() => new URL(page.url()).pathname).toBe(pathname)
    await (open ? expect(sheet).toBeVisible() : expect(sheet).toBeHidden())
    await expect.poll(() => page.evaluate(() => Boolean(history.state?.nfSettingsSheet))).toBe(open)
  }
  const openAll = async () => {
    await page.getByTestId("medium-nav-all").tap()
    await expect(page).toHaveURL(/\/all$/)
    await expect(cards(page).first()).toBeVisible()
  }
  const openSheet = async (pathname) => {
    await page.getByTestId("medium-nav-settings").tap()
    await expectCoherent(pathname, true)
  }
  const historyIndex = () => page.evaluate(() => history.state?.idx)
  return { expectCoherent, historyIndex, openAll, openSheet, sheet }
}

test.describe("DUO-BOOK Home, Settings and Back (WebKit)", () => {
  test.use({ essentials: true })

  test("DUO-BOOK-5: [touch] Home answers no tap on the crease, and a real hinge band stays clear", async ({
    openApp,
  }) => {
    const { page, errors } = await openApp({ path: "/", ...BOOK, settings: SETTINGS })
    await expect(page.locator("li.home-essentials-item").first()).toBeVisible()
    const expand = page.locator(".home-essentials-expand")
    await expect(expand).toBeVisible()
    // The expand action keeps to the left page (it spanned 104-927 before).
    const expandBox = await boxOf(expand)
    expect(expandBox.right).toBeLessThanOrEqual(FOLD - 6)
    expect(await targetsInBand(page)).toEqual([])
    await page.locator(".home-editorial-content").evaluate((node) => {
      const scroller = node.closest(".adaptive-scroll-area-native") ?? document.scrollingElement
      scroller.scrollTop = 700
    })
    await page.waitForTimeout(200)
    expect(await targetsInBand(page)).toEqual([])

    // A real hinge (the Viewport Segments API, segments 0-460 and 491-951): nothing of Home sits in
    // the 31px band, and each page keeps 12px from it.
    const { page: hinged, errors: hingedErrors } = await openApp({
      path: null,
      ...BOOK,
      settings: SETTINGS,
    })
    await hinged.addInitScript(() => {
      Object.defineProperty(globalThis, "viewport", {
        configurable: true,
        value: {
          segments: [new DOMRect(0, 0, 460, innerHeight), new DOMRect(491, 0, 460, innerHeight)],
        },
      })
    })
    await hinged.goto("/")
    await expect(hinged.locator(".app")).toHaveAttribute("data-book-fold", "segments")
    await expect(hinged.locator("li.home-essentials-item").first()).toBeVisible()
    expect(
      await boxesInBand(
        hinged,
        "li.home-essentials-item, .home-row, .home-highlight-slot, .home-essentials-expand, .home-editorial-content a[href], .home-editorial-content button",
        460 - 12,
        491 + 12,
      ),
    ).toEqual([])
    expect(await targetsInBand(hinged, { from: 449, to: 502 })).toEqual([])
    expect(pageErrors(errors)).toEqual([])
    expect(pageErrors(hingedErrors)).toEqual([])
  })

  test("DUO-BOOK-6: [touch] Back closes the Settings sheet first and keeps the route; Escape leaves no stale entry", async ({
    openApp,
  }) => {
    const { page, errors } = await openApp({ path: "/", ...BOOK, settings: SETTINGS })
    await page.getByTestId("medium-nav-all").tap()
    await expect(page).toHaveURL(/\/all$/)
    await expect(cards(page).first()).toBeVisible()

    const sheet = page.locator(".settings-modal")
    await page.getByTestId("medium-nav-settings").tap()
    await expect(sheet).toBeVisible()
    await page.goBack()
    await expect(sheet).toBeHidden()
    await expect(page).toHaveURL(/\/all$/)
    await expect(cards(page).first()).toBeVisible()
    // The next Back leaves the page as it would have without Settings.
    await page.goBack()
    await expect(page).toHaveURL(/\/$/)

    // With a keyboard: focus goes into Settings, Escape closes it, focus goes back to the rail
    // button and the sheet's entry comes off the history.
    await page.getByTestId("medium-nav-all").tap()
    await expect(page).toHaveURL(/\/all$/)
    await page.getByTestId("medium-nav-settings").focus()
    await page.keyboard.press("Enter")
    await expect(sheet).toBeVisible()
    // Focus moves into the sheet (the modal's focus lock).
    await expect
      .poll(() => page.evaluate(() => Boolean(document.activeElement?.closest(".settings-modal"))))
      .toBe(true)
    await page.keyboard.press("Escape")
    await expect(sheet).toBeHidden()
    await expect(page).toHaveURL(/\/all$/)
    await expect(page.getByTestId("medium-nav-settings")).toBeFocused()
    await page.goBack()
    await expect(page).toHaveURL(/\/$/)
    await expect(sheet).toBeHidden()
    expect(pageErrors(errors)).toEqual([])
  })

  test("DUO-BOOK-9: [touch] every way out of the Settings sheet leaves the history as it is without it", async ({
    openApp,
  }) => {
    const { page, errors } = await openApp({ path: "/", ...BOOK, settings: SETTINGS })
    const sheet = page.locator(".settings-modal")
    const closeButton = sheet.getByRole("button", { name: "Close Settings" })
    // The sheet's mark and its visibility agree: the marked entry is the open sheet's, and only it.
    const expectCoherent = async (pathname, open) => {
      await expect.poll(() => new URL(page.url()).pathname).toBe(pathname)
      await (open ? expect(sheet).toBeVisible() : expect(sheet).toBeHidden())
      expect(await page.evaluate(() => Boolean(history.state?.nfSettingsSheet))).toBe(open)
    }
    const openAll = async () => {
      await page.getByTestId("medium-nav-all").tap()
      await expect(page).toHaveURL(/\/all$/)
      await expect(cards(page).first()).toBeVisible()
    }
    const openSheet = async () => {
      await page.getByTestId("medium-nav-settings").tap()
      await expectCoherent("/all", true)
    }
    // Back from /all goes to Home, once: /all is on the history a single time.
    const expectAllThenHome = async () => {
      await expectCoherent("/all", false)
      await page.goBack()
      await expectCoherent("/", false)
    }

    // A source followed from Settings › Sources takes the sheet's place: Back goes to /all, then
    // to Home, as without the sheet (Home, All, the source).
    await openAll()
    const length = await page.evaluate(() => history.length)
    await openSheet()
    await sheet.locator('[data-settings-tab-key="feeds"]').tap()
    const source = sheet.locator('a[href^="/feed/"]').first()
    await source.scrollIntoViewIfNeeded()
    const sourcePath = await source.getAttribute("href")
    await source.tap()
    await expectCoherent(sourcePath, false)
    expect(await page.evaluate(() => history.length)).toBe(length + 1)
    // Close has nothing left to close: the sheet went with the link.
    await expect(closeButton).toBeHidden()
    await page.goBack()
    await expectAllThenHome()

    // Back: the sheet closes, the route stays.
    await openAll()
    await openSheet()
    await page.goBack()
    await expectAllThenHome()

    // Close (X): the entry comes off; Forward onto it opens the sheet again, Back closes it.
    await openAll()
    await openSheet()
    await closeButton.tap()
    await expectCoherent("/all", false)
    await page.goForward()
    await expectCoherent("/all", true)
    await page.goBack()
    await expectAllThenHome()

    // Escape: the same.
    await openAll()
    await page.getByTestId("medium-nav-settings").focus()
    await page.keyboard.press("Enter")
    await expectCoherent("/all", true)
    await page.keyboard.press("Escape")
    await expectAllThenHome()
    expect(pageErrors(errors)).toEqual([])
  })

  test("DUO-BOOK-10: [touch] a reload with the Settings sheet open leaves no entry that Back reopens", async ({
    openApp,
  }) => {
    const { page, errors } = await openApp({ path: "/", ...BOOK, settings: SETTINGS })
    const { expectCoherent, historyIndex, openAll, openSheet } = sheetHistory(page)

    await openAll()
    const allIndex = await historyIndex()
    await openSheet("/all")
    await page.reload()
    await expect(cards(page).first()).toBeVisible()
    // The sheet starts closed after the reload, and so the entry it owned is gone with it.
    await expectCoherent("/all", false)
    expect(await historyIndex()).toBe(allIndex)

    // Today, then Back: /all with no sheet; the next Back is Home, with no step in between.
    await page.getByTestId("medium-nav-today").tap()
    await expectCoherent("/today", false)
    await page.goBack()
    await expectCoherent("/all", false)
    // Give a stray reopen the time to show.
    await page.waitForTimeout(300)
    await expectCoherent("/all", false)
    await page.goBack()
    await expectCoherent("/", false)
    expect(pageErrors(errors)).toEqual([])
  })

  test("DUO-BOOK-11: [touch] a link to the page already behind the Settings sheet closes it and stacks nothing", async ({
    openApp,
  }) => {
    const { page, errors } = await openApp({ path: "/", ...BOOK, settings: SETTINGS })
    const { expectCoherent, historyIndex, openAll, openSheet, sheet } = sheetHistory(page)
    const closeButton = sheet.getByRole("button", { name: "Close Settings" })
    const firstSource = () => sheet.locator('a[href^="/feed/"]').first()

    // Home, All, then a source followed from Settings › Sources (it takes the sheet's place).
    await openAll()
    await openSheet("/all")
    await sheet.locator('[data-settings-tab-key="feeds"]').tap()
    await firstSource().scrollIntoViewIfNeeded()
    const sourcePath = await firstSource().getAttribute("href")
    await firstSource().tap()
    await expectCoherent(sourcePath, false)
    const sourceIndex = await historyIndex()

    // On the source's page, Settings › Sources › the same source: the sheet closes, the page stays
    // and the history is as it was before the sheet opened.
    await openSheet(sourcePath)
    await sheet.locator('[data-settings-tab-key="feeds"]').tap()
    await firstSource().scrollIntoViewIfNeeded()
    expect(await firstSource().getAttribute("href")).toBe(sourcePath)
    await firstSource().tap()
    await expectCoherent(sourcePath, false)
    await expect(closeButton).toBeHidden()
    expect(await historyIndex()).toBe(sourceIndex)

    // Back goes to /all, then Home: no second entry for the source.
    await page.goBack()
    await expectCoherent("/all", false)
    await page.goBack()
    await expectCoherent("/", false)
    expect(pageErrors(errors)).toEqual([])
  })

  test("DUO-BOOK-12: [touch] deleting the source on show from the Settings sheet sends Home, and Close stays there", async ({
    openApp,
  }) => {
    const { page, errors } = await openApp({ path: "/", ...BOOK, settings: SETTINGS })
    const { expectCoherent, historyIndex, openAll, openSheet, sheet } = sheetHistory(page)
    const closeButton = sheet.getByRole("button", { name: "Close Settings" })
    const firstSource = () => sheet.locator('a[href^="/feed/"]').first()
    await page.route("**/feeds/*", (route) =>
      route.request().method() === "DELETE"
        ? route.fulfill({ status: 204, headers: { "Access-Control-Allow-Origin": "*" } })
        : route.fallback(),
    )

    // Home, All, a source followed from Settings › Sources, then Settings again on its page.
    await openAll()
    await openSheet("/all")
    await sheet.locator('[data-settings-tab-key="feeds"]').tap()
    await firstSource().scrollIntoViewIfNeeded()
    const sourcePath = await firstSource().getAttribute("href")
    await firstSource().tap()
    await expectCoherent(sourcePath, false)
    const sourceIndex = await historyIndex()
    await openSheet(sourcePath)

    // Settings › Sources › delete the source on show: the app replaces its page with Home. The
    // sheet stays open over Home, with no entry of its own (the entry it had is Home's now).
    await sheet.locator('[data-settings-tab-key="feeds"]').tap()
    const more = sheet.locator(".feed-more-action:visible").first()
    if (await more.count()) {
      await more.click()
      await page.getByRole("menuitem", { name: /Delete source/i }).click()
    } else {
      await sheet.locator(".feed-desktop-actions:visible").first().locator("button").last().click()
    }
    await page
      .locator(
        ".arco-modal-confirm .arco-btn-status-danger, .arco-modal-footer .arco-btn-status-danger",
      )
      .last()
      .click()
    await expect.poll(() => new URL(page.url()).pathname).toBe("/")
    await expect(sheet).toBeVisible()
    await expect
      .poll(() => page.evaluate(() => Boolean(history.state?.nfSettingsSheet)))
      .toBe(false)
    const homeIndex = await historyIndex()
    expect(homeIndex).toBe(sourceIndex + 1)

    // Close only closes the sheet: Home stays, nothing is taken off the history.
    await closeButton.tap()
    await expectCoherent("/", false)
    await page.waitForTimeout(300)
    await expectCoherent("/", false)
    expect(await historyIndex()).toBe(homeIndex)

    // Back follows the history as it stands: the source's page, then /all.
    await page.goBack()
    await expectCoherent(sourcePath, false)
    await page.goBack()
    await expectCoherent("/all", false)
    expect(pageErrors(errors)).toEqual([])
  })

  test("DUO-BOOK-13: [touch] outside the open book, a reload on the sheet's old entry leaves the history alone", async ({
    openApp,
  }) => {
    const { page, errors } = await openApp({ path: "/", ...BOOK, settings: SETTINGS })
    const { expectCoherent, historyIndex, openAll, openSheet, sheet } = sheetHistory(page)

    // The sheet's entry is left behind by Back (Forward would reopen it in the open book).
    await openAll()
    await openSheet("/all")
    const sheetIndex = await historyIndex()
    await page.goBack()
    await expectCoherent("/all", false)

    // The phone (no fold): Forward onto that entry, then a reload. The old mark is ignored: the
    // sheet stays closed and the reload consumes no entry.
    await page.setViewportSize({ width: 390, height: 844 })
    await expect(page.locator(".app")).not.toHaveAttribute("data-book-fold", /.+/)
    await page.goForward()
    await expect.poll(() => historyIndex()).toBe(sheetIndex)
    await page.reload()
    await expect(cards(page).first()).toBeVisible()
    await page.waitForTimeout(500)
    expect(await historyIndex()).toBe(sheetIndex)
    expect(new URL(page.url()).pathname).toBe("/all")
    await expect(sheet).toBeHidden()
    expect(pageErrors(errors)).toEqual([])
  })

  test("DUO-BOOK-14: [touch] the list header lines up with its stories and Discover gives the headline the row", async ({
    openApp,
  }) => {
    const { context, page, errors } = await openApp({
      path: null,
      ...BOOK,
      settings: { ...SETTINGS, articleListLayout: "editorial" },
    })
    // The plain editorial list: Saved, served the stories of All.
    await savedHoldsAll(context)
    await page.goto("/starred")
    await expect(cards(page).first()).toBeVisible()
    const starts = await page.evaluate(() => {
      const title = document.createTreeWalker(
        document.querySelector(".list-title-line"),
        NodeFilter.SHOW_TEXT,
      )
      const range = document.createRange()
      range.selectNodeContents(title.nextNode())
      return {
        header: range.getBoundingClientRect().left,
        story: document.querySelector(".grid-card-meta").getBoundingClientRect().left,
      }
    })
    expect(Math.abs(starts.header - starts.story)).toBeLessThan(2)

    // WebKit reports a request cut by leaving the page as an error of the page.
    await page.waitForLoadState("networkidle")
    await page.goto("/discover")
    const row = page.locator(".discover-row:not(.discover-row--skeleton)").first()
    await expect(row).toBeVisible()
    const shape = await row.evaluate((node) => {
      const rect = (selector) => node.querySelector(selector).getBoundingClientRect()
      return {
        actionsTop: rect(".discover-row-actions").top,
        linkBottom: rect(".discover-row-link").bottom,
      }
    })
    expect(shape.actionsTop).toBeGreaterThanOrEqual(shape.linkBottom)
    expect(pageErrors(errors)).toEqual([])
  })

  test("DUO-BOOK-7: [touch] the Settings sheet's own controls are 44px targets: Import, Export and the switch", async ({
    openApp,
  }) => {
    const { page, errors } = await openApp({ path: "/", ...BOOK, settings: SETTINGS })
    await page.getByTestId("medium-nav-settings").tap()
    const sheet = page.locator(".settings-modal")
    await expect(sheet).toBeVisible()
    await sheet.locator('[data-settings-tab-key="general"]').tap()
    await expect(sheet.locator('[data-settings-panel-key="general"]')).toBeVisible()
    await settledBoxOf(sheet)

    // Import, Export and Logout.
    const actions = await sheet
      .locator(".setting-actions > .arco-btn")
      .evaluateAll((buttons) => buttons.map((button) => button.getBoundingClientRect().height))
    expect(actions).toHaveLength(3)
    expect(actions.every((height) => height >= MIN_TARGET - 0.5)).toBe(true)
    await expect(sheet.locator(".arco-switch").first()).toBeVisible()
    // Every control in the sheet, the switch (40x24, extended by its ::before) included.
    expect(await sheetSmallTargets(page)).toEqual([])
    expect(pageErrors(errors)).toEqual([])
  })
})

test.describe("DUO-BOOK only the iPhone Duo gets the synthetic fold (WebKit)", () => {
  test("DUO-BOOK-8: [touch] a 951x669 touch window that is not the Duo (an ordinary 951x720 screen, Android) gets no fold", async ({
    openApp,
  }) => {
    for (const device of [
      // An ordinary touch screen: the browser's own user agent, a taller screen.
      { screen: { width: 951, height: 720 } },
      // An Android device on a screen of the Duo's size.
      { screen: { width: 951, height: 669 }, userAgent: ANDROID_UA },
    ]) {
      const { page, errors } = await openApp({
        path: "/all",
        width: 951,
        height: 669,
        touch: true,
        ...device,
        settings: SETTINGS,
      })
      await expect(cards(page).first()).toBeVisible()
      await expect(page.locator(".app")).toHaveAttribute("data-window-class", "MEDIUM")
      await expect(page.locator(".app")).not.toHaveAttribute("data-book-fold", /.*/)
      expect(pageErrors(errors)).toEqual([])
    }
  })
})

test.describe("DUO-BOOK as iOS 27.3 reports the open phone (WebKit)", () => {
  test("DUO-BOOK-15: [touch] one flat segment and the size of the cover screen still make a book", async ({
    openApp,
  }) => {
    // What the phone app and the simulator report: `screen` keeps the cover's size once opened.
    const { context, page, errors } = await openApp({
      path: null,
      ...BOOK,
      screen: { width: 466, height: 678 },
      settings: { ...SETTINGS, articleListLayout: "editorial" },
    })
    await context.addInitScript(() => {
      Object.defineProperty(globalThis, "viewport", {
        configurable: true,
        value: {
          get segments() {
            return [new DOMRect(0, 0, innerWidth, innerHeight)]
          },
        },
      })
    })
    await page.goto("/feed/1")
    await expect(cards(page).first()).toBeVisible()
    expect(await page.evaluate(() => [screen.width, globalThis.viewport.segments.length])).toEqual([
      466, 1,
    ])
    await expect(page.locator(".app")).toHaveAttribute("data-book-fold", "synthetic")
    expect(await targetsInBand(page)).toEqual([])
    expect(await textAcrossFold(page, ".entry-list")).toEqual([])

    await cards(page).first().click()
    await expect(reader(page)).toBeVisible()
    const list = await boxOf(entryColumn(page))
    const story = await boxOf(reader(page))
    expect(list.right).toBeLessThanOrEqual(Math.ceil(FOLD))
    expect(story.left).toBeGreaterThanOrEqual(Math.floor(FOLD))
    expect(pageErrors(errors)).toEqual([])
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
