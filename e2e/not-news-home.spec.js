import { inBand } from "./support/duo.js"
import { expect, test } from "./support/fixtures.js"
import { AIR, aside, asideRow, badge, DUO_OPEN, toggle, undo } from "./support/not-news.js"

test.use({ essentials: true })

/*
 * NOT-NEWS on Home and in Catch up (docs/design/not-news.md): what is not news opens no page, is no
 * Essential and no Highlight; it waits, unread, in one row after the last story of Home and under
 * "You're all caught up". The stories are those of e2e/support/not-news-dataset.js.
 */

const CREASE = [467, 483]
const SETTINGS = { markReadBy: "manually", themeMode: "dark" }
// Lottery draws, offers, tutorials, a paid piece and bait, of the three papers.
const NOT_NEWS = [702, 704, 706, 708, 710, 712, 722, 724, 726, 731, 732, 733]
const NEWS = [701, 703, 705, 707, 709, 711, 713, 714, 715, 721, 723, 725]
// As tall as Home: every story of it is on screen.
const TALL = { ...AIR, height: 9000 }

const idsIn = async (page, selector) => {
  const ids = await page
    .locator(`${selector} a[data-entry-id]`)
    .evaluateAll((links) => links.map((link) => Number(link.dataset.entryId)))
  return [...new Set(ids)]
}
const homeIds = async (page) => {
  const inRow = new Set(await idsIn(page, ".aside-stories"))
  const all = await idsIn(page, ".home-editorial")
  return all.filter((id) => !inRow.has(id))
}
const sorted = (ids) => ids.toSorted((a, b) => a - b)
const splitWindow = (page) =>
  page.context().addInitScript(() => {
    // eslint-disable-next-line unicorn/consistent-function-scoping -- Runs inside the page.
    const segment = (x, width) => new DOMRect(x, 0, width, 669)
    Object.defineProperty(globalThis, "viewport", {
      configurable: true,
      value: { segments: [segment(0, 475), segment(475, 476)] },
    })
  })

const openHome = async ({ mock, openApp }, { settings, ...device } = TALL) => {
  await mock.dataset("not-news")
  const app = await openApp({ path: "/", ...device, settings: { ...SETTINGS, ...settings } })
  await expect(aside(app.page)).toBeVisible()
  return app
}
const openCatchUp = async ({ mock, openApp }, { settings, ...device } = AIR) => {
  await mock.dataset("not-news")
  const app = await openApp({ path: null, ...device, settings: { ...SETTINGS, ...settings } })
  if (device.width === DUO_OPEN.width) {
    await splitWindow(app.page)
  }
  await app.page.goto("/catch-up")
  await expect(app.page.getByTestId("magazine-page").first()).toBeVisible()
  return app
}
const pageIds = (page) =>
  page
    .locator(".mag-story")
    .evaluateAll((stories) => stories.map((story) => Number(story.dataset.entryId)))
/** Leafs through Catch up to its end, and gives the stories of its pages. */
const readThrough = async (page) => {
  const seen = []
  const end = page.getByTestId("morning-end")
  for (let turns = 0; turns < 20; turns += 1) {
    const before = await pageIds(page)
    if (before.length === 0) {
      break
    }
    seen.push(...before)
    await page.locator(".morning-edition").getByRole("button", { name: "Next page" }).first().tap()
    await expect.poll(() => pageIds(page)).not.toEqual(before)
  }
  await expect(end).toBeVisible()
  return seen
}

test("NOT-NEWS-12-420: Home opens with news only, and what is not news waits in a row at its end", async ({
  mock,
  openApp,
}) => {
  const { errors, page } = await openHome({ mock, openApp })
  const shown = await homeIds(page)
  expect(shown.length).toBeGreaterThan(6)
  expect(shown.filter((id) => NOT_NEWS.includes(id))).toEqual([])
  await expect(toggle(page)).toContainText(`Outside the news · ${NOT_NEWS.length}`)
  await expect(toggle(page)).toHaveAttribute("aria-expanded", "false")

  await toggle(page).tap()
  expect(await idsIn(page, ".aside-stories")).toEqual(NOT_NEWS)
  await asideRow(page, 706).getByTestId("this-is-news").tap()
  await expect(asideRow(page, 706)).toHaveCount(0)
  await expect(page.locator('.home-recent a[data-entry-id="706"]').first()).toBeVisible()
  await expect(toggle(page)).toContainText(`Outside the news · ${NOT_NEWS.length - 1}`)
  await undo(page).tap()
  await expect(asideRow(page, 706)).toBeVisible()
  await expect(page.locator('.home-recent a[data-entry-id="706"]')).toHaveCount(0)

  expect(await mock.readIds()).toEqual([])
  expect(errors).toEqual([])
})

test("NOT-NEWS-13-420: from a story of Home's row the reader goes to the next one of the row, and back to the row", async ({
  mock,
  openApp,
}) => {
  const { page } = await openHome({ mock, openApp }, AIR)
  await toggle(page).tap()
  await asideRow(page, 706).locator("a.article-entry").tap()
  await expect(page).toHaveURL(/\/entry\/706$/)
  await page.getByRole("button", { name: "Next article" }).first().tap()
  await expect(page).toHaveURL(/\/entry\/708$/)
  await page.goBack()
  await expect(asideRow(page, 706)).toBeVisible()
  await expect(asideRow(page, 706)).toBeInViewport()
})

test("NOT-NEWS-14-420: with nothing but offers and the like, Home says there is no news and shows them", async ({
  mock,
  openApp,
}) => {
  await mock.dataset("not-news")
  await fetch(`${mock.url}/v1/entries`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ entry_ids: NEWS, status: "read" }),
  })
  const { page } = await openApp({ path: "/", ...TALL, settings: SETTINGS })
  await expect(page.locator(".home-state-zero-unread")).toContainText("No unread stories")
  await expect(toggle(page)).toHaveAttribute("aria-expanded", "true")
  expect(await idsIn(page, ".aside-stories")).toEqual(NOT_NEWS)
  // Marked read, the row leaves, and Home still says so; Undo brings the row back.
  await aside(page).getByTestId("aside-mark-read").tap()
  await expect(aside(page)).toHaveCount(0)
  await expect(page.locator(".home-state-zero-unread")).toBeVisible()
  await undo(page).tap()
  await expect(asideRow(page, 704)).toBeVisible()
  // A story given back brings Home back, and the row stays as it was.
  await asideRow(page, 704).getByTestId("this-is-news").tap()
  await expect(page.locator(".home-state-zero-unread")).toHaveCount(0)
  await expect(page.locator('.home-recent a[data-entry-id="704"]').first()).toBeVisible()
  await expect(toggle(page)).toHaveAttribute("aria-expanded", "true")
})

test("NOT-NEWS-15-420: a shop offer the reader keeps in place is among the stories with its label, and never stands out", async ({
  mock,
  openApp,
}) => {
  const { page } = await openHome(
    { mock, openApp },
    { ...TALL, settings: { notNewsModes: { deal: "label" } } },
  )
  const offers = [704, 708, 724, 731, 732, 733]
  const shown = await homeIds(page)
  expect(shown).toEqual(expect.arrayContaining(offers))
  for (const id of offers) {
    await expect(badge(page, id).first()).toHaveText("Shop offer")
  }
  const prominent = [
    ...(await idsIn(page, ".home-highlights")),
    ...(await idsIn(page, ".home-essentials")),
  ]
  expect(prominent.length).toBeGreaterThan(2)
  expect(prominent.filter((id) => NOT_NEWS.includes(id))).toEqual([])
  await expect(toggle(page)).toContainText("Outside the news · 6")
})

test("NOT-NEWS-16-420: no page of Catch up has them; its end does, still unread, and marks them read with Undo", async ({
  mock,
  openApp,
}) => {
  const { errors, page } = await openCatchUp({ mock, openApp })
  await expect(aside(page)).toHaveCount(0)
  expect(sorted(await readThrough(page))).toEqual(NEWS)
  await expect(page.getByTestId("morning-caught-up")).toContainText("12 stories marked read")
  await expect.poll(async () => sorted(await mock.readIds())).toEqual(NEWS)

  await expect(toggle(page)).toContainText(`Outside the news · ${NOT_NEWS.length}`)
  await expect(undo(page)).toHaveCount(1)
  await toggle(page).tap()
  // The Undo of the last turn leaves at once (by itself it takes 5 s): the next one is the row's.
  await expect(undo(page)).toHaveCount(0, { timeout: 1500 })
  // The oldest first, as its pages.
  expect(await idsIn(page, ".aside-stories")).toEqual(NOT_NEWS.toReversed())
  await aside(page).getByTestId("aside-mark-read").tap()
  await expect
    .poll(async () => sorted(await mock.readIds()))
    .toEqual(sorted([...NEWS, ...NOT_NEWS]))
  await expect(aside(page)).toHaveCount(0)
  await undo(page).tap()
  await expect.poll(async () => sorted(await mock.readIds())).toEqual(NEWS)
  await expect(toggle(page)).toContainText(`Outside the news · ${NOT_NEWS.length}`)
  expect(errors).toEqual([])
})

test("NOT-NEWS-17-951: on the open Duo Catch up ends on the left page, clear of the crease, and its sheet opens above", async ({
  mock,
  openApp,
}) => {
  const { page } = await openCatchUp({ mock, openApp }, DUO_OPEN)
  await expect(page.locator(".morning-edition--spread")).toBeVisible()
  await readThrough(page)
  await toggle(page).tap()
  await expect(asideRow(page, 702)).toBeVisible()
  expect(await inBand(page, ".morning-edition", CREASE)).toEqual([])
  const { right } = await page
    .getByTestId("morning-end")
    .evaluate((node) => node.getBoundingClientRect().toJSON())
  expect(right).toBeLessThanOrEqual(CREASE[0])

  await badge(page, 704).tap()
  const reasons = page.getByTestId("story-kind-reasons")
  await expect(reasons).toBeVisible()
  // Nothing of Catch up covers it.
  const isOnTop = await reasons.evaluate((node) => {
    const { left, top, width, height } = node.getBoundingClientRect()
    return node.contains(document.elementFromPoint(left + width / 2, top + height / 2))
  })
  expect(isOnTop).toBe(true)
  await page.getByTestId("story-kind-news").tap()
  await expect(asideRow(page, 704)).toHaveCount(0)
  await expect(toggle(page)).toContainText(`Outside the news · ${NOT_NEWS.length - 1}`)
})

test.describe("the day's band", () => {
  test.use({ essentials: false })

  test("NOT-NEWS-18-420: an offer that three papers run is no story of the day", async ({
    mock,
    openApp,
  }) => {
    const port = "Harbor authority closes main port after storm damage"
    const offer = "Wireless earbuds are 45% off today only"
    for (const [title, age] of [
      [port, 10],
      [offer, 1],
    ]) {
      for (const [index, feed] of [1, 5, 2].entries()) {
        await mock.inject(1, { title, feed, age: age + index })
      }
    }
    const { page } = await openApp({
      path: "/",
      ...TALL,
      settings: { ...SETTINGS, notNewsModes: { deal: "label" } },
    })
    const headlines = page.locator(".home-panorama a.home-essentials-title")
    await expect(headlines).toHaveText([port])
    await expect(
      page.locator(".home-recent, .home-article-section").getByText(offer).first(),
    ).toBeVisible()
  })
})
