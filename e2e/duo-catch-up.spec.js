import {
  box,
  expectFullSize,
  expectSplit,
  fullScreen,
  inBand,
  IPHONE_UA,
  LANDSCAPE,
  PORTRAIT,
  reader,
  RESIZE_LOOP,
  splitView,
} from "./support/duo.js"
import { expect, test } from "./support/fixtures.js"

/*
 * DUO-CATCH — Catch up on the iPhone Duo open in landscape (owner's decision of 2026-12-25: split,
 * like Home). It is a two-page spread; a story opens on the right page and Catch up keeps one page
 * beside it, the page of that story, which still turns. Closing the story brings the spread back.
 */

test.use({ browserName: "webkit", launchOptions: {} })

const BAND = [467, 483]
const pages = (page) => page.getByTestId("magazine-page")
const spread = (page) => page.locator(".morning-edition--spread")
const story = (page, id) => page.locator(`.mag-story[data-entry-id="${id}"]`)
const link = (page, id) => story(page, id).locator(".mag-story-link")
const turn = (page, name) => page.locator(".morning-edition").getByRole("button", { name })
const close = (page) => reader(page).getByRole("button", { name: "Back to list" }).first().tap()
const idsOf = (locator) =>
  locator
    .locator(".mag-story")
    .evaluateAll((stories) => stories.map((node) => Number(node.dataset.entryId)))
const labelOf = (locator) => locator.getAttribute("aria-label")
const readIds = async (mock) => {
  const mutations = await mock.mutations()
  return mutations.filter(({ status }) => status === "read").flatMap(({ entryIds }) => entryIds)
}

const openCatchUp = async ({ mock, openApp }, viewport = LANDSCAPE, options = {}) => {
  await mock.dataset("morning")
  const app = await openApp({
    path: "/catch-up",
    ...viewport,
    touch: true,
    userAgent: IPHONE_UA,
    settings: { markReadBy: "manually" },
    ...options,
  })
  await expect(pages(app.page).first()).toBeVisible()
  return app
}

test("DUO-CATCH-1: [touch] a story of the spread opens beside its own page, and closing brings the spread back", async ({
  mock,
  openApp,
}) => {
  const { page, errors } = await openCatchUp({ mock, openApp })
  await expect(spread(page)).toBeVisible()
  await expect(pages(page)).toHaveCount(2)
  const before = [await labelOf(pages(page).nth(0)), await labelOf(pages(page).nth(1))]
  // From the right page, which is the one that goes away.
  const [id] = await idsOf(pages(page).nth(1))

  await story(page, id).tap({ position: { x: 60, y: 60 } })
  await expect(page).toHaveURL(new RegExp(`/catch-up/entry/${id}$`))
  await expectSplit(page)
  await expect(spread(page)).toHaveCount(0)
  await expect(page.getByTestId("medium-navigation-rail")).toBeVisible()
  await expect(pages(page)).toHaveCount(1)
  await expect(link(page, id)).toHaveAttribute("aria-current", "true")
  expect(await inBand(page, ".entry-col, .article-container", BAND)).toEqual([])

  const beside = await labelOf(pages(page))
  await fullScreen(page).tap()
  await expectFullSize(page, LANDSCAPE)
  await splitView(page).tap()
  await expectSplit(page)
  expect(await labelOf(pages(page))).toBe(beside)

  await close(page)
  await expect(reader(page)).toHaveCount(0)
  await expect(spread(page)).toBeVisible()
  await expect(pages(page)).toHaveCount(2)
  expect([await labelOf(pages(page).nth(0)), await labelOf(pages(page).nth(1))]).toEqual(before)
  // Opening it read this story and no other.
  expect(await readIds(mock)).toEqual([id])
  expect(errors.filter((message) => message !== RESIZE_LOOP)).toEqual([])
})

test("DUO-CATCH-2: [touch] beside a story Catch up still turns, undoes and opens another", async ({
  mock,
  openApp,
}) => {
  const { page } = await openCatchUp({ mock, openApp })
  const [first] = await idsOf(pages(page).nth(0))
  await link(page, first).tap()
  await expectSplit(page)
  const left = await idsOf(pages(page))
  const firstLabel = await labelOf(pages(page))

  // Turning reads what is left behind; the story stays open.
  await turn(page, "Next page").tap()
  await expect(pages(page)).not.toHaveAttribute("aria-label", firstLabel)
  await expect(page).toHaveURL(new RegExp(`/catch-up/entry/${first}$`))
  await expectSplit(page)
  await expect
    .poll(async () => {
      const ids = await readIds(mock)
      return ids.toSorted((a, b) => a - b)
    })
    .toEqual(left.toSorted((a, b) => a - b))
  expect(await inBand(page, ".entry-col, .article-container", BAND)).toEqual([])
  await page.locator(".morning-edition").getByRole("button", { name: "Undo" }).tap()
  await expect(pages(page)).toHaveAttribute("aria-label", firstLabel)

  // Another story of the next page takes the right page.
  await turn(page, "Next page").tap()
  await expect(pages(page)).not.toHaveAttribute("aria-label", firstLabel)
  const secondLabel = await labelOf(pages(page))
  const second = await idsOf(pages(page))
  await link(page, second[1]).tap()
  await expect(page).toHaveURL(new RegExp(`/catch-up/entry/${second[1]}$`))
  await expectSplit(page)
  await expect(link(page, second[1])).toHaveAttribute("aria-current", "true")
  await expect(pages(page)).toHaveAttribute("aria-label", secondLabel)

  // Closed there, the spread starts at the page that was turned to.
  await close(page)
  await expect(reader(page)).toHaveCount(0)
  await expect(spread(page)).toBeVisible()
  await expect(link(page, second[0])).toBeVisible()
  await expect(link(page, second[1])).toBeVisible()
})

test("DUO-CATCH-3: [touch] the page follows the story when the reader moves to another", async ({
  mock,
  openApp,
}) => {
  const { page } = await openCatchUp({ mock, openApp })
  const [first] = await idsOf(pages(page).nth(0))
  await link(page, first).tap()
  await expectSplit(page)
  for (let step = 0; step < 6; step += 1) {
    const from = page.url()
    await page.keyboard.press("j")
    await expect(page).not.toHaveURL(from)
    const id = page.url().split("/").at(-1)
    await expect(link(page, id)).toHaveAttribute("aria-current", "true")
    await expect(link(page, id)).toBeVisible()
  }

  // Turned beside a story, left and come back to: the page follows it again.
  const id = page.url().split("/").at(-1)
  const label = await labelOf(pages(page))
  await turn(page, "Next page").tap()
  await expect(pages(page)).not.toHaveAttribute("aria-label", label)
  await page.keyboard.press("j")
  await expect(page).not.toHaveURL(new RegExp(`/entry/${id}$`))
  await page.keyboard.press("k")
  await expect(page).toHaveURL(new RegExp(`/entry/${id}$`))
  await expect(pages(page)).toHaveAttribute("aria-label", label)
  await expect(link(page, id)).toHaveAttribute("aria-current", "true")
})

test("DUO-CATCH-4: [touch] held upright a story opens full size, and turning the Duo splits it", async ({
  mock,
  openApp,
}) => {
  const { page } = await openCatchUp({ mock, openApp }, PORTRAIT)
  const [first] = await idsOf(pages(page))
  await link(page, first).tap()
  await expectFullSize(page, PORTRAIT)
  await expect(fullScreen(page)).toHaveCount(0)
  await page.setViewportSize(LANDSCAPE)
  await expectSplit(page)
  await expect(pages(page)).toHaveCount(1)
  await expect(link(page, first)).toHaveAttribute("aria-current", "true")
  await page.setViewportSize(PORTRAIT)
  await expectFullSize(page, PORTRAIT)
})

test("DUO-CATCH-5: [touch] a summary asked for beside a story opens on Catch up's page", async ({
  mock,
  openApp,
}) => {
  const { page } = await openCatchUp({ mock, openApp }, LANDSCAPE, { provisionedApiKey: true })
  const [first] = await idsOf(pages(page).nth(0))
  await link(page, first).tap()
  await expectSplit(page)
  const summarize = pages(page).getByRole("button", { name: /summarize/i })
  const sheet = page.locator(".summary-sheet-wrap .arco-modal:visible")
  // Of the story already open: "Read the article" uncovers Catch up, the story is beside it.
  await summarize.tap()
  await expect(sheet).toBeVisible()
  await sheet.getByRole("button", { name: "Read the article" }).tap()
  await expect(sheet).toHaveCount(0)
  await expect(page).toHaveURL(new RegExp(`/catch-up/entry/${first}$`))

  await turn(page, "Next page").tap()
  await summarize.tap()
  await expect(sheet).toBeVisible()
  await page.waitForTimeout(400)
  const { right } = await box(sheet)
  expect(right).toBeLessThanOrEqual(467)
})
