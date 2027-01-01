import { cards } from "./support/app.js"
import { expect, test } from "./support/fixtures.js"
import { EVERY_LIST_TOOL } from "./support/list-tools.js"
import { scrollStandsStill } from "./support/touch.js"

/*
 * WIDE-SPLIT / WIDE-SOURCES: when the content beside the navigation is at least 1100px wide (a
 * desktop window of 1340px with the sidebar), the article list and the reader sit side by side
 * (NNW-05). The route stays the source of truth (/all/entry/:id), the list stays usable, and
 * narrowing the window to phone size and back keeps the route, the list position and the reading
 * position. Below that, the open Duo (951x669) included, the reader opens full size, as on a phone.
 * Home stays a single pane here (on the open book it splits: duo-home-split.spec.js). The Sources
 * page is the Sources navigation at every width. Touch targets are at least 44px on wide touch
 * screens.
 *
 * These run in Chromium, which has the Viewport Segments API and reports one segment here: no fold,
 * so 951x669 keeps the full-size reader (#410). A vertical fold changes that for a MEDIUM window:
 * the iPhone Duo in WebKit gets a synthetic one and splits at the crease (owner's decision of
 * 2026-12-18), covered by DUO-BOOK-1 in iphone-duo-webkit.spec.js.
 */

const WIDE = { width: 1440, height: 900, touch: true }
// As tall as the open Duo: the fixture article is short, and in a taller reader its quote could not
// scroll to the top edge, which is where WIDE-SPLIT-3 measures the reading position from.
const WIDE_SHORT = { width: 1440, height: 669, touch: true }
const DUO_OPEN = { width: 951, height: 669, touch: true }
const DUO_CLOSED = { width: 466, height: 678 }
const MIN_TARGET = 44
// The pre-#484 default (column), which these scenarios measure; editorial is the default since #484.
const SETTINGS = {
  articleListLayout: "column",
  articleListLayoutChosen: true,
  showStatus: "all",
  markReadBy: "manually",
  markReadOnScroll: false,
}

const entryColumn = (page) => page.locator(".entry-col")
const reader = (page) => page.locator(".article-container")
const readerTitle = (page) => reader(page).locator(".article-title")
const readerScroller = (page) =>
  reader(page).locator(".adaptive-scroll-area-native, .simplebar-content-wrapper").first()
const listScroller = (page) =>
  page.locator(".entry-list.adaptive-scroll-area-native, .entry-list .simplebar-content-wrapper")
const selectedCard = (page) => page.locator('a.article-entry[aria-current="true"]')
const entryIdFromUrl = (page) => Number(new URL(page.url()).pathname.split("/").at(-1))

const expectFullSize = async (page) => {
  await expect(reader(page)).toHaveClass(/article-container-full-size/)
  await expect(reader(page)).not.toHaveClass(/article-container-docked/)
  await expect(readerTitle(page)).toBeVisible()
  await expect(entryColumn(page)).toHaveAttribute("inert", /.*/)
}

const expectSplit = async (page) => {
  await expect(reader(page)).toHaveClass(/article-container-docked/)
  await expect(readerTitle(page)).toBeVisible()
  await expect(cards(page).first()).toBeVisible()
  await expect(entryColumn(page)).not.toHaveAttribute("inert", /.*/)
  await expect(entryColumn(page)).not.toHaveAttribute("aria-hidden", /.*/)
}

// Visible controls outside inert or hidden layers that are smaller than a 44px touch target.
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
        // A target can be an absolutely positioned ::after that extends the box (the immersive
        // reader's source link); it is what a finger hits, so it counts.
        const after = getComputedStyle(element, "::after")
        const extended =
          after.content !== "none" && after.position === "absolute"
            ? {
                width: Math.max(box.width, Number.parseFloat(after.width) || 0),
                height: Math.max(box.height, Number.parseFloat(after.height) || 0),
              }
            : box
        return {
          element,
          box: {
            bottom: box.bottom,
            height: extended.height,
            left: box.left,
            right: box.right,
            top: box.top,
            width: extended.width,
          },
        }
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
      .filter(({ box }) => box.width < min - 0.5 || box.height < min - 0.5)
      .map(
        ({ element, box }) =>
          `${element.getAttribute("aria-label") ?? element.textContent.trim().slice(0, 30)} ${Math.round(box.width)}x${Math.round(box.height)}`,
      )
  }, MIN_TARGET)

test.describe("WIDE-SPLIT list and reader side by side", () => {
  test("WIDE-SPLIT-1: [touch] selecting an article opens it beside the list and history follows the route", async ({
    openApp,
  }) => {
    const { page, errors } = await openApp({ path: "/all", ...WIDE, settings: SETTINGS })
    await expect(cards(page).first()).toBeVisible()
    await expect(page.locator(".article-container")).toHaveCount(0)

    const [first, second] = await cards(page).evaluateAll((links) =>
      links.slice(0, 2).map((link) => Number(link.dataset.entryId)),
    )
    await cards(page).first().tap()
    await expect(page).toHaveURL(new RegExp(`/all/entry/${first}$`))
    await expectSplit(page)
    await expect(selectedCard(page)).toHaveAttribute("data-entry-id", String(first))

    await page.locator(`a.article-entry[data-entry-id="${second}"]`).tap()
    await expect(page).toHaveURL(new RegExp(`/all/entry/${second}$`))
    await expect(readerTitle(page)).toContainText(`Notícia ${second}:`)
    await expect(selectedCard(page)).toHaveAttribute("data-entry-id", String(second))

    await page.goBack()
    await expect(page).toHaveURL(new RegExp(`/all/entry/${first}$`))
    await expect(readerTitle(page)).toContainText(`Notícia ${first}:`)
    await page.goForward()
    await expect(page).toHaveURL(new RegExp(`/all/entry/${second}$`))
    await expect(readerTitle(page)).toContainText(`Notícia ${second}:`)

    await page.getByRole("button", { name: "Back to list" }).first().tap()
    await expect(page).toHaveURL(/\/all$/)
    await expect(page.locator(".article-container")).toHaveCount(0)
    await expect(cards(page).first()).toBeVisible()
    expect(errors).toEqual([])
  })

  test("WIDE-SPLIT-2: [touch] a deep link opens both panes and j/k move through the list", async ({
    openApp,
  }) => {
    const { page, errors } = await openApp({
      path: "/all/entry/3",
      ...WIDE,
      settings: SETTINGS,
    })
    await expectSplit(page)
    await expect(readerTitle(page)).toContainText("Notícia 3:")
    await expect(selectedCard(page)).toHaveAttribute("data-entry-id", "3")

    await page.keyboard.press("j")
    await expect(page).not.toHaveURL(/\/all\/entry\/3$/)
    const next = entryIdFromUrl(page)
    await expect(readerTitle(page)).toContainText(`Notícia ${next}:`)
    await expect(selectedCard(page)).toHaveAttribute("data-entry-id", String(next))
    await expectSplit(page)

    await page.keyboard.press("k")
    await expect(page).toHaveURL(/\/all\/entry\/3$/)
    await expect(readerTitle(page)).toContainText("Notícia 3:")
    expect(errors).toEqual([])
  })

  test("WIDE-SPLIT-3: [touch] narrowing a split window to phone size and back keeps the route, the list position and the reading position", async ({
    openApp,
    mock,
  }) => {
    const { page, errors } = await openApp({ path: "/all", ...WIDE_SHORT, settings: SETTINGS })
    // Safari on the iPhone has no native scroll anchoring; switch Chromium's off so the reader's
    // own anchoring is what keeps the position.
    await page.addStyleTag({ content: "* { overflow-anchor: none !important; }" })
    await expect(cards(page).first()).toBeVisible()
    const list = listScroller(page)
    await list.evaluate((node) => node.scrollTo(0, 900))
    await expect.poll(() => list.evaluate((node) => node.scrollTop)).toBeGreaterThan(600)
    // The cards are about 336px tall, so whether one sits wholly in view at a fixed offset depends
    // on the pane height to the pixel (a few px taller footer control is enough to hide it). Bring the first row
    // that starts inside the pane to its top edge; the virtualized list renders the rows for the
    // new offset on a later frame, so retry until there is one.
    await expect
      .poll(() =>
        list.evaluate((node) => {
          const root = node.getBoundingClientRect()
          const next = [...node.querySelectorAll("a.article-entry")].find(
            (link) => link.getBoundingClientRect().top >= root.top,
          )
          if (!next) {
            return false
          }
          node.scrollTop += next.getBoundingClientRect().top - root.top
          return true
        }),
      )
      .toBe(true)
    const fullyVisibleEntryId = () =>
      list.evaluate((node) => {
        const root = node.getBoundingClientRect()
        return [...node.querySelectorAll("a.article-entry")].find((link) => {
          const box = link.getBoundingClientRect()
          return box.top >= root.top && box.bottom <= root.bottom
        })?.dataset.entryId
      })
    await expect.poll(fullyVisibleEntryId).toBeTruthy()
    const entryId = await fullyVisibleEntryId()
    expect(entryId).toBeTruthy()
    const entry = page.locator(`a.article-entry[data-entry-id="${entryId}"]`)
    // The list may still be sliding, and the pill bar still settling over its top: wait until the
    // story's own centre is the one a tap there would land on, or the tap only stops the slide.
    await scrollStandsStill(page)
    await expect
      .poll(async () => {
        const box = await entry.boundingBox()
        if (!box) {
          return false
        }
        const hit = await page.evaluate(
          ([x, y]) =>
            document.elementFromPoint(x, y)?.closest("a.article-entry")?.dataset.entryId ?? null,
          [box.x + box.width / 2, box.y + box.height / 2],
        )
        return hit === String(entryId)
      })
      .toBe(true)
    await entry.tap()
    await expect(page).toHaveURL(new RegExp(`/all/entry/${entryId}$`))
    await expectSplit(page)

    // Bring the quote, in the middle of the article, to the top of the reader.
    const scroller = readerScroller(page)
    const quote = reader(page).locator(".article-body blockquote").first()
    await expect(quote).toBeVisible()
    await scroller.evaluate((node) => {
      const target = node.querySelector(".article-body blockquote")
      node.scrollTop += target.getBoundingClientRect().top - node.getBoundingClientRect().top
    })
    await expect.poll(() => scroller.evaluate((node) => node.scrollTop)).toBeGreaterThan(200)
    await page.waitForTimeout(300)

    const quoteOffset = () =>
      scroller.evaluate((node) => {
        const target = node.querySelector(".article-body blockquote")
        const root = node.getBoundingClientRect()
        const box = target.getBoundingClientRect()
        return { top: box.top - root.top, bottom: box.bottom - root.top, height: root.height }
      })
    const listAnchorVisible = () =>
      list.evaluate((node, id) => {
        const root = node.getBoundingClientRect()
        const box = node
          .querySelector(`[data-entry-id="${CSS.escape(id)}"]`)
          ?.getBoundingClientRect()
        return Boolean(box) && box.bottom > root.top && box.top < root.bottom
      }, entryId)

    const mutationsBefore = await mock.mutations()
    for (const viewport of [DUO_CLOSED, WIDE_SHORT, DUO_CLOSED, WIDE_SHORT]) {
      await page.setViewportSize({ width: viewport.width, height: viewport.height })
      await page.waitForTimeout(600)
      await expect(page).toHaveURL(new RegExp(`/all/entry/${entryId}$`))
      await expect(readerTitle(page)).toBeAttached()
      const offset = await quoteOffset()
      // The quote that was at the top stays at the top of the reader after the reflow (without
      // anchoring, the first fold leaves it about 20px lower).
      expect(Math.abs(offset.top), JSON.stringify(offset)).toBeLessThanOrEqual(8)
      if (viewport === WIDE_SHORT) {
        await expectSplit(page)
        expect(await listAnchorVisible()).toBe(true)
      } else {
        await expect(entryColumn(page)).toHaveAttribute("inert", /.*/)
      }
    }
    // In the middle of a paragraph the word that starts the top line stays on the top line, however
    // often it folds.
    const lineTop = (index) =>
      scroller.evaluate((node, wanted) => {
        const paragraph = [...node.querySelectorAll(".article-body p")].find(
          (element) => element.textContent.length > 300,
        )
        const text = document.createTreeWalker(paragraph, NodeFilter.SHOW_TEXT).nextNode()
        const range = document.createRange()
        const topOf = (offset) => {
          range.setStart(text, offset)
          range.setEnd(text, offset + 1)
          return range.getBoundingClientRect().top
        }
        let offset = wanted ?? 200
        while (wanted === undefined && offset > 0 && topOf(offset - 1) === topOf(offset)) {
          offset -= 1
        }
        const root = node.getBoundingClientRect().top
        if (wanted === undefined) {
          node.scrollTop += topOf(offset) - root
        }
        return { offset, top: topOf(offset) - root }
      }, index)
    const { offset } = await lineTop()
    await page.waitForTimeout(300)
    for (const viewport of [DUO_CLOSED, WIDE_SHORT, DUO_CLOSED, WIDE_SHORT]) {
      await page.setViewportSize({ width: viewport.width, height: viewport.height })
      await page.waitForTimeout(600)
      const anchored = await lineTop(offset)
      expect(Math.abs(anchored.top), String(viewport.width)).toBeLessThanOrEqual(2)
    }
    expect(await mock.mutations()).toEqual(mutationsBefore)
    expect(errors).toEqual([])
  })

  test("WIDE-SPLIT-4: the split starts at 1100px of content beside the navigation; Home stays single", async ({
    openApp,
  }) => {
    const { page } = await openApp({ path: "/all/entry/3", settings: SETTINGS })
    for (const { width, height, split } of [
      { width: 884, height: 1104, split: false },
      { width: 951, height: 669, split: false },
      { width: 1024, height: 768, split: false },
      { width: 1280, height: 800, split: false },
      { width: 1440, height: 900, split: true },
    ]) {
      await page.setViewportSize({ width, height })
      await expect(readerTitle(page)).toBeVisible()
      await (split ? expectSplit(page) : expectFullSize(page))
    }

    await page.goto("/")
    await expect(page.getByText("Highlights").first()).toBeVisible()
    await page.locator("a.article-entry").first().click()
    await expect(page).toHaveURL(/\/entry\/\d+$/)
    await expect(reader(page)).toHaveClass(/article-container-full-size/)
  })

  test("WIDE-SPLIT-5: [touch] every visible control is at least 44px on the open Duo", async ({
    openApp,
  }) => {
    const { page } = await openApp({
      path: "/all",
      ...DUO_OPEN,
      settings: { ...SETTINGS, listTools: EVERY_LIST_TOOL },
    })
    await expect(cards(page).first()).toBeVisible()
    await expect(page.getByRole("button", { name: "Refresh" })).toBeVisible()
    expect(await smallTargets(page)).toEqual([])

    await page.goto("/all/entry/3")
    await expectFullSize(page)
    expect(await smallTargets(page)).toEqual([])

    const login = await openApp({ path: "/login", ...DUO_OPEN, authenticated: false })
    await expect(login.page.getByRole("button", { name: "Login", exact: true })).toBeVisible()
    expect(await smallTargets(login.page)).toEqual([])
  })

  test("WIDE-SPLIT-6: [touch] on the open Duo an article opens full size, as on a phone, and Back returns to the list", async ({
    openApp,
  }) => {
    const { page, errors } = await openApp({ path: "/all", ...DUO_OPEN, settings: SETTINGS })
    await expect(cards(page).first()).toBeVisible()
    await expect(page.getByTestId("medium-navigation-rail")).toBeVisible()
    await expect(reader(page)).toHaveCount(0)

    const first = await cards(page)
      .first()
      .evaluate((link) => Number(link.dataset.entryId))
    await cards(page).first().tap()
    await expect(page).toHaveURL(new RegExp(`/all/entry/${first}$`))
    await expectFullSize(page)
    await expect(readerTitle(page)).toContainText(`Notícia ${first}:`)

    // Folding and unfolding keeps the article open full size.
    for (const viewport of [DUO_CLOSED, DUO_OPEN]) {
      await page.setViewportSize({ width: viewport.width, height: viewport.height })
      await expect(page).toHaveURL(new RegExp(`/all/entry/${first}$`))
      await expectFullSize(page)
    }

    await page.getByRole("button", { name: "Back to list" }).first().tap()
    await expect(page).toHaveURL(/\/all$/)
    await expect(reader(page)).toHaveCount(0)
    await expect(cards(page).first()).toBeVisible()
    await expect(entryColumn(page)).not.toHaveAttribute("inert", /.*/)
    await expect(page.getByTestId("medium-navigation-rail")).toBeVisible()
    expect(errors).toEqual([])
  })
})

test.describe("WIDE-SOURCES Sources page on wide screens", () => {
  test("WIDE-SOURCES-1: [touch] /sources renders the Sources page on the open Duo", async ({
    openApp,
  }) => {
    const { page, errors } = await openApp({ path: "/sources", ...DUO_OPEN, settings: SETTINGS })
    await expect(page).toHaveURL(/\/sources$/)
    await expect(page.getByTestId("sources-page")).toBeVisible()
    await expect(page.getByRole("heading", { name: "Sources", level: 1 })).toBeVisible()
    await expect(page.getByTestId("medium-nav-sources")).toHaveAttribute("aria-current", "page")
    await expect(page.getByTestId("medium-nav-sources")).toContainText("Sources")
    await expect(page.locator("section.sources-category").first()).toBeVisible()
    await expect(page.getByRole("button", { name: "Add source", exact: true })).toBeVisible()
    await expect(page.getByText("Feeds", { exact: true })).toHaveCount(0)
    expect(await smallTargets(page)).toEqual([])

    // Unfolding on the Sources page keeps it.
    await page.setViewportSize({ width: DUO_CLOSED.width, height: DUO_CLOSED.height })
    await expect(page).toHaveURL(/\/sources$/)
    await expect(page.getByTestId("sources-page")).toBeVisible()
    expect(errors).toEqual([])
  })
})
