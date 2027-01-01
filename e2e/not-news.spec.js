import { entryIds } from "./support/app.js"
import { inBand } from "./support/duo.js"
import { expect, test } from "./support/fixtures.js"
import { AIR, aside, asideRow, badge, DUO_OPEN, toggle, undo } from "./support/not-news.js"

/*
 * NOT-NEWS — offers, lottery draws, tutorials, paid pieces and bait leave the way of the reading:
 * one row at the end of the list holds them, says why each is there and gives it back in one tap
 * (docs/design/not-news.md). Nothing here is ever marked read by itself.
 */

const CREASE = [467, 483]
const SETTINGS = { markReadBy: "manually", themeMode: "dark", articleListLayout: "editorial" }

// The "Daily Bulletin" (e2e/support/not-news-dataset.js), newest first. 705 (a lottery fraud) and 707
// (food prices) are news.
const NEWS = [701, 703, 705, 707, 709, 711, 713, 714, 715]
const ASIDE = { 702: "Lottery", 704: "Shop offer", 706: "Tip or how-to", 708: "Shop offer" }
const PAID = 710
const BAIT = 712
const ALL_ASIDE = [702, 704, 706, 708, PAID, BAIT]

const inList = (page, id) =>
  page.locator(`a.article-entry[data-entry-id="${id}"]:not(.aside-story a)`)
// Out of sight while the list scrolls down.
const count = (page) => page.locator(".list-header-count")
const kindChoice = (page, kind) => page.getByTestId(`story-kind-${kind}`)
const storedMarks = (page) =>
  page.evaluate(() => JSON.parse(localStorage.getItem("owner-marks:v1") ?? "null")?.marks ?? {})

const scrollToEnd = async (page) => {
  await expect
    .poll(() =>
      page
        .locator(".entry-list.adaptive-scroll-area-native, .entry-list .simplebar-content-wrapper")
        .first()
        .evaluate((element) => {
          element.scrollTop = element.scrollHeight
          return Math.abs(element.scrollHeight - element.clientHeight - element.scrollTop) < 2
        }),
    )
    .toBe(true)
}

const openList = async ({ mock, openApp }, { path = "/feed/41", settings, ...device } = AIR) => {
  await mock.dataset("not-news")
  const app = await openApp({ path, ...device, settings: { ...SETTINGS, ...settings } })
  await expect(app.page.locator("a.article-entry").first()).toBeVisible()
  return app
}

const openRow = async (page) => {
  await scrollToEnd(page)
  await toggle(page).tap()
  await expect(toggle(page)).toHaveAttribute("aria-expanded", "true")
}

test("NOT-NEWS-1-420: a list shows its news, and one closed row at the end holds the rest and says why", async ({
  mock,
  openApp,
}) => {
  // A window as tall as the list: every row is on screen.
  const { errors, page } = await openList(
    { mock, openApp },
    { ...AIR, height: 6000, settings: { markReadOnScroll: true } },
  )
  await expect(aside(page)).toBeVisible()
  expect(await entryIds(page)).toEqual(NEWS)
  await expect(toggle(page)).toHaveAttribute("aria-expanded", "false")
  await expect(toggle(page)).toContainText("Outside the news · 6")
  await expect(toggle(page)).toContainText(/2\sshop\soffers/)
  // The unread total still counts them: they are in the list, not gone.
  await expect(count(page)).toHaveText("15 unread")

  await toggle(page).tap()
  expect(await entryIds(page)).toEqual([...NEWS, ...ALL_ASIDE])
  for (const [id, label] of Object.entries(ASIDE)) {
    await expect(badge(page, id)).toHaveText(label)
  }
  await expect(asideRow(page, 702)).toContainText("“Mega Millions” in the title")
  await expect(asideRow(page, 704)).toContainText("“45% off” in the title")
  await expect(asideRow(page, PAID)).toContainText("In the site’s /brand-studio/ section")

  await toggle(page).tap()
  expect(await entryIds(page)).toEqual(NEWS)
  const read = await mock.readIds()
  expect(read.filter((id) => ALL_ASIDE.includes(id))).toEqual([])
  expect(errors).toEqual([])
})

test("NOT-NEWS-2-420: This is news gives a story back to the list at once, and Undo takes it out again", async ({
  mock,
  openApp,
}) => {
  const { page } = await openList({ mock, openApp }, { ...AIR, height: 6000 })
  await toggle(page).tap()
  await asideRow(page, 706).getByTestId("this-is-news").tap()

  // Back between the stories of its hour, with no label.
  await expect(inList(page, 706)).toBeVisible()
  expect(await entryIds(page)).toEqual([
    ...[...NEWS, 706].toSorted((a, b) => a - b),
    ...ALL_ASIDE.filter((id) => id !== 706),
  ])
  await expect(badge(page, 706)).toHaveCount(0)
  await expect(toggle(page)).toContainText("Outside the news · 5")
  await expect(page.getByText("Marked as news", { exact: true })).toBeVisible()

  await undo(page).tap()
  await expect(asideRow(page, 706)).toBeVisible()
  expect(await storedMarks(page)).toEqual({})

  // The word of the reader outlives the page.
  await asideRow(page, 706).getByTestId("this-is-news").tap()
  await expect(inList(page, 706)).toBeVisible()
  await page.reload()
  await expect(inList(page, 706)).toBeVisible()
  await expect(toggle(page)).toContainText("Outside the news · 5")
  expect(await mock.mutations()).toEqual([])
})

test("NOT-NEWS-3-420: a story the rules missed gets its type from the reader, stays in place until the next visit and is then in the row", async ({
  mock,
  openApp,
}) => {
  const { page } = await openList({ mock, openApp }, { ...AIR, height: 6000 })
  await expect(inList(page, 701)).toBeVisible()

  const menu = page
    .locator(`.article-entry-card-shell:has(> a[data-entry-id="701"])`)
    .getByRole("button", { name: /^More actions for/ })
  await menu.tap()
  const kindAction = page.getByTestId("story-kind-action")
  // The menu opens and animates in; a tap before it is settled can land beside the item.
  await expect(kindAction).toBeVisible()
  await expect(page.locator(".card-quick-actions-popup")).toHaveClass(/appear-done/)
  await expect
    .poll(async () => {
      const box = await kindAction.boundingBox()
      if (!box) {
        return false
      }
      const hit = await page.evaluate(
        ([x, y]) =>
          document.elementFromPoint(x, y)?.closest('[data-testid="story-kind-action"]') != null,
        [box.x + box.width / 2, box.y + box.height / 2],
      )
      return hit
    })
    .toBe(true)
  await kindAction.tap()
  await expect(page.getByRole("dialog", { name: "What is this story?" })).toBeVisible()
  await expect(kindChoice(page, "news")).toHaveAttribute("aria-current", "true")
  await kindChoice(page, "deal").tap()

  // Labelled where it is: the page does not move under the finger.
  await expect(badge(page, 701)).toHaveText("Shop offer")
  await expect(inList(page, 701)).toBeVisible()
  await expect(page.getByText("Marked: Shop offer")).toBeVisible()
  // Whoever listens to the page is back where the sheet was opened from.
  await expect(menu).toBeFocused()
  await expect(toggle(page)).toContainText("Outside the news · 6")
  const { 701: mark } = await storedMarks(page)
  expect(mark).toMatchObject({ mark: "clickbait", kind: "deal", feedId: "41" })

  await page.reload()
  await expect(toggle(page)).toContainText("Outside the news · 7")
  await expect(inList(page, 701)).toHaveCount(0)
  await toggle(page).tap()
  await expect(asideRow(page, 701)).toContainText("You marked it")
  expect(await mock.mutations()).toEqual([])
})

test("NOT-NEWS-4-951: on the open Duo the row and its two columns keep off the crease, and every control has 44px", async ({
  mock,
  openApp,
}) => {
  await mock.dataset("not-news")
  const { context, page } = await openApp({ path: null, ...DUO_OPEN, settings: SETTINGS })
  await context.addInitScript(() => {
    // eslint-disable-next-line unicorn/consistent-function-scoping -- Runs inside the page.
    const segment = (x, width) => new DOMRect(x, 0, width, 669)
    Object.defineProperty(globalThis, "viewport", {
      configurable: true,
      value: { segments: [segment(0, 475), segment(475, 476)] },
    })
  })
  for (const layout of ["/feed/41", "/category/31"]) {
    await page.goto(layout)
    await expect(page.locator("a.article-entry").first()).toBeVisible()
    await scrollToEnd(page)
    expect(await inBand(page, ".aside-stories", CREASE)).toEqual([])
    await openRow(page)
    await scrollToEnd(page)
    expect(await inBand(page, ".aside-stories", CREASE)).toEqual([])
    const sizes = await aside(page)
      .getByRole("button")
      .filter({ hasNot: page.locator(".not-news-badge") })
      .evaluateAll((buttons) =>
        buttons
          .filter((button) =>
            button.matches(".aside-stories-toggle, .arco-btn:not([class*=quick])"),
          )
          .map((button) => Math.min(button.offsetWidth, button.offsetHeight)),
      )
    expect(sizes.length).toBeGreaterThan(4)
    expect(Math.min(...sizes)).toBeGreaterThanOrEqual(44)
  }
})

test("NOT-NEWS-5-420: a kind may stay in its place with a label, or not show at all and leave the count", async ({
  mock,
  openApp,
}) => {
  const modes = {
    sponsored: "hide",
    lottery: "label",
    deal: "label",
    guide: "hide",
    clickbait: "hide",
  }
  const { page } = await openList(
    { mock, openApp },
    { ...AIR, height: 6000, settings: { notNewsModes: modes } },
  )
  await expect(inList(page, 702)).toBeVisible()
  const shown = [...NEWS, 702, 704, 708].toSorted((a, b) => a - b)
  expect(await entryIds(page)).toEqual(shown)
  await expect(badge(page, 702)).toHaveText("Lottery")
  await expect(badge(page, 704)).toHaveText("Shop offer")
  await expect(aside(page)).toHaveCount(0)
  await expect(count(page)).toHaveText("12 unread")
  // A labelled story is in the list, and never the one that opens it.
  await expect(page.locator(".feedmag-cover").first()).toBeVisible()
  await expect(page.locator(".feedmag-cover .not-news-badge")).toHaveCount(0)

  // In the List layout the whole row is the story's link, and a link holds no button.
  const list = await openApp({
    path: "/feed/41",
    ...AIR,
    settings: { ...SETTINGS, articleListLayout: "list", notNewsModes: modes },
  })
  await expect(badge(list.page, 702)).toHaveText("Lottery")
  await expect(list.page.locator("a.article-entry button")).toHaveCount(0)
  expect(await mock.mutations()).toEqual([])
})

test("NOT-NEWS-6-420: the stories of the row are marked read together, and Undo brings them back unread", async ({
  mock,
  openApp,
}) => {
  const { page } = await openList({ mock, openApp }, { ...AIR, height: 6000 })
  await toggle(page).tap()
  const markRead = page.getByTestId("aside-mark-read")
  await expect(markRead).toHaveText("Mark these 6 as read")
  await markRead.tap()
  await expect
    .poll(async () => {
      const ids = await mock.readIds()
      return ids.toSorted((a, b) => a - b)
    })
    .toEqual(ALL_ASIDE)
  await expect(markRead).toHaveCount(0)

  // The Undo of the header now takes these back.
  await undo(page).tap()
  await expect.poll(() => mock.readIds()).toEqual([])
  await expect(count(page)).toHaveText("15 unread")
})

test("NOT-NEWS-7-420: a source with nothing but offers shows them, and what is hidden is one tap away", async ({
  mock,
  openApp,
}) => {
  const { page } = await openList({ mock, openApp }, { ...AIR, path: "/feed/43" })
  await expect(toggle(page)).toHaveAttribute("aria-expanded", "true")
  expect(await entryIds(page)).toEqual([731, 732, 733])
  await expect(asideRow(page, 732)).toContainText("In the site’s /deals/ section")

  const hidden = await openApp({
    path: "/feed/43",
    ...AIR,
    settings: { ...SETTINGS, notNewsModes: { deal: "hide" } },
  })
  await expect(toggle(hidden.page)).toHaveAttribute("aria-expanded", "false")
  expect(await entryIds(hidden.page)).toEqual([])
  await toggle(hidden.page).tap()
  expect(await entryIds(hidden.page)).toEqual([731, 732, 733])
  expect(await mock.mutations()).toEqual([])
})

test("NOT-NEWS-8-420: several stories get their type at once, in Portuguese", async ({
  mock,
  openApp,
}) => {
  const { page } = await openList(
    { mock, openApp },
    { ...AIR, height: 6000, path: "/feed/42", settings: { language: "pt-BR" } },
  )
  await page.getByRole("button", { name: "Mais opções da lista" }).tap()
  await page.getByRole("menuitem", { name: "Selecionar", exact: true }).tap()
  await inList(page, 721).tap()
  await inList(page, 725).tap()
  await page.getByTestId("selection-set-kind").tap()
  await expect(page.getByRole("dialog", { name: "O que são estas 2 notícias?" })).toBeVisible()
  await kindChoice(page, "sponsored").tap()
  await expect(badge(page, 721)).toBeVisible()
  await expect(badge(page, 725)).toBeVisible()
  await expect(page.locator(".article-selection-controls")).toHaveCount(0)
  // The bar that opened the sheet is gone with the selection.
  await expect(inList(page, 721)).toBeFocused()

  await page.getByRole("button", { name: "Desfazer", exact: true, disabled: false }).tap()
  await expect(badge(page, 721)).toHaveCount(0)
  expect(await storedMarks(page)).toEqual({})
  expect(await mock.mutations()).toEqual([])
})

test("NOT-NEWS-9-420: the label opens the reason and the types; a story read from the row comes back to it", async ({
  mock,
  openApp,
}) => {
  const { page } = await openList({ mock, openApp }, AIR)
  await openRow(page)
  await badge(page, PAID).tap()
  const reasons = page.getByTestId("story-kind-reasons")
  await expect(reasons).toContainText("In the site’s /brand-studio/ section")
  await expect(reasons).toContainText("The site files it under “Sponsored”")
  await expect(kindChoice(page, "sponsored")).toHaveAttribute("aria-current", "true")
  await kindChoice(page, "deal").tap()
  await expect(badge(page, PAID)).toHaveText("Shop offer")
  await expect(asideRow(page, PAID)).toContainText("You marked it")

  await asideRow(page, BAIT).locator("a.article-entry").tap()
  await expect(page).toHaveURL(new RegExp(`/entry/${BAIT}$`))
  await page.goBack()
  await expect(asideRow(page, BAIT)).toBeVisible()
  await expect(asideRow(page, BAIT)).toBeInViewport()
})

test("NOT-NEWS-10-420: Settings chooses where each kind goes, and the list follows at once", async ({
  mock,
  openApp,
}) => {
  const { page } = await openList({ mock, openApp }, { ...AIR, path: "/feed/43" })
  await page.getByTestId("compact-nav-sources").tap()
  await page.getByRole("button", { name: "User menu" }).tap()
  await page.getByRole("menuitem", { name: "Settings", exact: true }).tap()
  await page.locator('[data-settings-tab-key="reading"]').tap()
  const deals = page.getByTestId("setting-not-news-deal")
  await deals.scrollIntoViewIfNeeded()
  await expect(deals).toContainText("Gather at the end")
  await deals.tap()
  await page.getByRole("option", { name: "Keep in place, with a label" }).tap()
  await expect(deals).toContainText("Keep in place, with a label")
  const stored = await page.evaluate(
    () => JSON.parse(localStorage.getItem("settings")).notNewsModes,
  )
  expect(stored).toEqual({
    sponsored: "aside",
    lottery: "aside",
    deal: "label",
    guide: "aside",
    clickbait: "aside",
  })
})

// Six corrections of the past in one section of the paper, and the news of the paper left alone.
const seedLesson = () => {
  // eslint-disable-next-line unicorn/consistent-function-scoping -- Runs inside the page.
  const sample = (title, section, id) => ({
    title,
    url: `https://feed41.example.invalid/${section}/story-${id}`,
    tags: [],
    author: "Desk",
  })
  const corrected = [
    "Ten carved chairs we would like at home",
    "The museum shop has a lamp for every shelf",
    "A weekend among the oldest doors of the coast",
    "Three small theatres with very good soup",
    "What to wear to an opening night",
    "Postcards worth framing",
  ]
  const left = [
    "Senate delays the vote on ferry fares",
    "Two bridges close for repairs until spring",
    "Court frees the port of a ten-year fine",
    "Snow keeps schools shut for a second day",
    "Central bank holds rates for the third time",
    "Bus drivers accept the new contract",
    "Fishermen report the best season in a decade",
    "Town hall sells its oldest building",
  ]
  const marks = Object.fromEntries(
    corrected.map((title, index) => [
      601 + index,
      {
        mark: "clickbait",
        feedId: "41",
        at: 1000 + index,
        kind: "guide",
        sample: sample(title, "culture", 601 + index),
      },
    ]),
  )
  const stories = left.map((title, index) => ({
    id: String(651 + index),
    source: "41",
    kind: null,
    sample: sample(title, "world", 651 + index),
  }))
  localStorage.setItem(
    "owner-marks:v1",
    JSON.stringify({
      version: 1,
      migration: "complete",
      revision: 1,
      legacyDismissals: {},
      marks,
    }),
  )
  localStorage.setItem("not-news-left:v1", JSON.stringify({ version: 1, stories }))
}

test("NOT-NEWS-11-420: the reader's corrections recognize a similar story, say so, and can be forgotten or switched off", async ({
  mock,
  openApp,
}) => {
  await mock.dataset("not-news")
  const { context, page } = await openApp({ path: null, ...AIR, height: 6000, settings: SETTINGS })
  await context.addInitScript(seedLesson)
  await page.goto("/feed/41")

  // 711 is news to the rules; its section is what this reader keeps correcting.
  await expect(toggle(page)).toContainText("Outside the news · 7")
  await expect(inList(page, 711)).toHaveCount(0)
  await toggle(page).tap()
  const learned = "Like 6 you corrected in this source: “/culture/”"
  await expect(asideRow(page, 711)).toContainText(learned)
  await badge(page, 711).tap()
  await expect(page.getByTestId("story-kind-reasons")).toContainText(learned)
  await page.keyboard.press("Escape")

  // One tap gives it back, and that word is kept even though the rules had said the same.
  await asideRow(page, 711).getByTestId("this-is-news").tap()
  await expect(inList(page, 711)).toBeVisible()
  const { 711: mark } = await storedMarks(page)
  expect(mark).toMatchObject({ mark: "not-clickbait", feedId: "41" })
  await undo(page).tap()
  await expect(asideRow(page, 711)).toBeVisible()

  await page.getByTestId("compact-nav-sources").tap()
  await page.getByRole("button", { name: "User menu" }).tap()
  await page.getByRole("menuitem", { name: "Settings", exact: true }).tap()
  await page.locator('[data-settings-tab-key="reading"]').tap()
  const forget = page.getByTestId("forget-not-news")
  await expect(page.getByText("6 corrections to learn from")).toBeVisible()
  await forget.tap()
  await expect(forget).toHaveCount(0)
  expect(Object.values(await storedMarks(page)).filter(({ sample }) => sample)).toEqual([])
  await undo(page).tap()
  await expect(forget).toBeVisible()

  const learning = page.getByRole("switch", { name: "Learn from my corrections" })
  await expect(learning).toHaveAttribute("aria-checked", "true")
  await learning.tap()
  await expect(learning).toHaveAttribute("aria-checked", "false")
  // Back: out of the page of Settings, out of Settings, and from Sources to the list.
  const settings = page.locator(".settings-modal")
  await page.goBack()
  await expect(settings.getByRole("heading", { level: 1 })).toHaveText("Settings")
  await page.goBack()
  await expect(settings).toBeHidden()
  await page.goBack()
  await expect(page).toHaveURL(/\/feed\/41$/)
  await expect(toggle(page)).toContainText("Outside the news · 6")
  await expect(inList(page, 711)).toBeVisible()
  expect(await mock.mutations()).toEqual([])
})
