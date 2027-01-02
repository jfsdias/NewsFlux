import { cards, hitExtent, horizontalOverflow } from "./support/app.js"
import { inBand } from "./support/duo.js"
import { expect, test } from "./support/fixtures.js"

/*
 * NEXT-SOURCE — at the end of a source or folder, a button names the next one with unread stories
 * and how many it has. Only a tap goes there. While something here is unread, a second button marks
 * it all as read and goes (docs/design/list-views.md).
 */

const AIR = { width: 420, height: 912, touch: true }
const DUO_OPEN = { width: 951, height: 669, touch: true }
const CREASE = [467, 483]
const SETTINGS = { markReadBy: "manually", showStatus: "unread", themeMode: "dark" }

const button = (page) => page.getByRole("button", { name: /^Next: / })
const markAndGo = (page) => page.getByRole("button", { name: "Mark all read and go" })
// The count line of the phone header, while a bulk mark or its Undo speaks in it.
const said = (page) => page.locator(".list-header-said")
const undo = (page) => page.getByRole("button", { name: "Undo", exact: true, disabled: false })
const unreadOf = async (mock, feed) => {
  const { unreads } = await mock.json("/v1/feeds/counters")
  return unreads[feed]
}
const confirmation = (page) => page.getByRole("dialog").filter({ hasText: "Mark all as read?" })
const empty = (page) => page.locator(".article-list-state[role='status']")

const scrollToEnd = (page) =>
  expect
    .poll(() =>
      scroller(page).evaluate((element) => {
        element.scrollTop = element.scrollHeight
        return Math.abs(element.scrollHeight - element.clientHeight - element.scrollTop) < 2
      }),
    )
    .toBe(true)

const scroller = (page) =>
  page
    .locator(".entry-list.adaptive-scroll-area-native, .entry-list .simplebar-content-wrapper")
    .first()

const open = async ({ mock, openApp }, { path = "/feed/21", before, settings, ...device } = {}) => {
  await mock.dataset("lists")
  await before?.()
  return openApp({ path, ...AIR, ...device, settings: { ...SETTINGS, ...settings } })
}

test("NEXT-SOURCE-1: after the last story, a button names the next source, and a tap opens it at its top", async ({
  mock,
  openApp,
}) => {
  // A small phone: the loading rows are taller than its screen, so a scroll left over would show.
  const { page } = await open({ mock, openApp }, { width: 420, height: 640 })
  await expect(cards(page).first()).toBeVisible()
  await scrollToEnd(page)
  await expect(button(page)).toBeVisible()
  // The button comes once the last page is in, and makes the list longer.
  await scrollToEnd(page)
  await expect(page.locator(".next-source")).toHaveCount(1)
  await expect(page).toHaveURL(/\/feed\/21$/)
  const { hit } = await hitExtent(button(page))
  expect(Math.min(hit.width, hit.height)).toBeGreaterThanOrEqual(44)

  // The order of Sources is by name. Morning Lantern is the last of Cities, so Kitchen comes next.
  const { unreads } = await mock.json("/v1/feeds/counters")
  await expect(button(page)).toHaveText(`Next: Pantry Dispatch · ${unreads[22]} unread`)

  // Under it, as wide: mark all and go. "Next" itself marks nothing.
  const readBefore = await mock.readIds()
  await scrollToEnd(page)
  const first = await button(page).boundingBox()
  const second = await markAndGo(page).boundingBox()
  expect(second.y).toBeGreaterThanOrEqual(first.y + first.height)
  expect([second.x, second.width]).toEqual([first.x, first.width])
  expect(second.height).toBeGreaterThanOrEqual(44)
  await button(page).tap()
  await expect(page).toHaveURL(/\/feed\/22$/)
  expect(await mock.readIds()).toEqual(readBefore)
  await expect(cards(page).first()).toBeInViewport()
  expect(await scroller(page).evaluate((element) => element.scrollTop)).toBe(0)
})

test("NEXT-SOURCE-2: an empty source offers the next one first and never says all is read", async ({
  mock,
  openApp,
}) => {
  const { page } = await open(
    { mock, openApp },
    { before: () => mock.markRead(({ feed }) => feed.id !== 21) },
  )
  await expect(empty(page)).toBeVisible()
  await expect(empty(page)).toContainText("No unread stories")
  await expect(empty(page)).not.toContainText("caught up")
  await expect(empty(page).getByRole("button")).toHaveText([/^Next: .+ unread$/, "Show all"])
  await button(page).tap()
  await expect(page).not.toHaveURL(/\/feed\/21$/)
  await expect(cards(page).first()).toBeVisible()
})

test("NEXT-SOURCE-3: with nothing else unread, the calm message stays and there is no button", async ({
  mock,
  openApp,
}) => {
  const { page } = await open({ mock, openApp }, { before: () => mock.markRead() })
  await expect(empty(page)).toContainText("You're all caught up.")
  await expect(empty(page).getByRole("button")).toHaveText(["Show all"])
  await expect(button(page)).toHaveCount(0)

  // Unread stories here and nowhere else: neither button.
  await mock.reset()
  const last = await open(
    { mock, openApp },
    { before: () => mock.markRead(({ feed }) => feed.id === 21) },
  )
  await expect(cards(last.page).first()).toBeVisible()
  await scrollToEnd(last.page)
  await expect(last.page.locator(".load-more-container")).toHaveCount(0)
  await expect(button(last.page)).toHaveCount(0)
  await expect(markAndGo(last.page)).toHaveCount(0)
})

test("NEXT-SOURCE-4: a folder goes to the next folder; other lists and a search have no button", async ({
  mock,
  openApp,
}) => {
  const { page } = await open({ mock, openApp }, { path: "/category/11" })
  await expect(cards(page).first()).toBeVisible()
  await scrollToEnd(page)
  await button(page).tap()
  await expect(page).toHaveURL(/\/category\/(?!11$)\d+$/)

  for (const path of ["/all", "/today"]) {
    await page.goto(path)
    await expect(cards(page).first()).toBeVisible()
    await scrollToEnd(page)
    await expect(page.locator(".load-more-container")).toHaveCount(0)
    await expect(button(page), path).toHaveCount(0)
  }

  const search = await open({ mock, openApp })
  await search.page.getByRole("button", { name: "Search", exact: true }).first().tap()
  const field = search.page.locator("input[aria-label*='Search story']").first()
  await field.fill("the")
  await field.press("Enter")
  // The button leaves with the whole list, and does not come back under the results.
  await expect(button(search.page)).toHaveCount(0)
  await expect(cards(search.page).first()).toBeVisible()
  await scrollToEnd(search.page)
  await expect(button(search.page)).toHaveCount(0)
})

test("NEXT-SOURCE-5: with unread numbers hidden, the button only says the name", async ({
  mock,
  openApp,
}) => {
  const { page } = await open({ mock, openApp }, { settings: { hideCounts: true } })
  await expect(cards(page).first()).toBeVisible()
  await scrollToEnd(page)
  await expect(button(page)).toHaveText(/^Next: [^·\d]+$/)
})

test("NEXT-SOURCE-6: a long name is never cut, and on the open Duo the button keeps off the fold", async ({
  mock,
  openApp,
}) => {
  const title = "The Quarterly Review of Lighthouses, Harbours, Canals and Other Slow Machinery"
  const rename = async () => {
    const feeds = await mock.json("/v1/feeds")
    await Promise.all(feeds.map(({ id }) => mock.renameFeed(id, title)))
  }
  const check = async (page) => {
    await expect(cards(page).first()).toBeVisible()
    await scrollToEnd(page)
    await expect(button(page)).toContainText(title)
    const cut = await button(page).evaluate(
      (node) =>
        node.scrollWidth > node.clientWidth + 1 || node.scrollHeight > node.clientHeight + 1,
    )
    expect(cut).toBe(false)
    expect(await horizontalOverflow(page)).toBe(false)
  }
  const phone = await open({ mock, openApp }, { width: 320, height: 693, before: rename })
  await check(phone.page)

  const duo = await open({ mock, openApp }, { ...DUO_OPEN, path: null, before: rename })
  await duo.context.addInitScript(() => {
    // eslint-disable-next-line unicorn/consistent-function-scoping -- Runs inside the page.
    const segment = (x, width) => new DOMRect(x, 0, width, 669)
    Object.defineProperty(globalThis, "viewport", {
      configurable: true,
      value: { segments: [segment(0, 475), segment(475, 476)] },
    })
  })
  await duo.page.goto("/feed/21")
  await check(duo.page)
  expect(await inBand(duo.page, ".next-source", CREASE)).toEqual([])
  // The same button in an empty source, on the left page too.
  await mock.markRead(({ feed }) => feed.id !== 21)
  await duo.page.goto("/feed/21")
  await expect(empty(duo.page).getByRole("button", { name: /^Next: / })).toBeVisible()
  expect(await inBand(duo.page, ".article-list-state", CREASE)).toEqual([])
})

test("NEXT-SOURCE-7: one tap marks the source and opens the next; Mark all leaves the way on", async ({
  mock,
  openApp,
}) => {
  const { page } = await open(
    { mock, openApp },
    { settings: { skipMarkAllReadConfirmation: false } },
  )
  await expect(cards(page).first()).toBeVisible()
  const count = await unreadOf(mock, 21)
  const readBefore = await mock.readIds()
  await scrollToEnd(page)

  // With the question on, it is asked first, and Cancel stays.
  await markAndGo(page).tap()
  await confirmation(page).getByRole("button", { name: "Cancel" }).tap()
  await expect(confirmation(page)).toHaveCount(0)
  await expect(page).toHaveURL(/\/feed\/21$/)
  expect(await mock.readIds()).toEqual(readBefore)

  // A server that refuses keeps the reader here, says so, and the stories stay unread.
  await mock.fault("status-mutation", "500")
  await markAndGo(page).tap()
  await confirmation(page).getByRole("button", { name: "Mark all as read" }).tap()
  await expect(
    page.getByText("Could not mark stories as read in Morning Lantern (Source)"),
  ).toBeVisible()
  await expect(page).toHaveURL(/\/feed\/21$/)
  await expect(cards(page).first()).toBeVisible()
  expect(await mock.readIds()).toEqual(readBefore)

  await mock.fault("status-mutation", "ok")
  await scrollToEnd(page)
  await expect(markAndGo(page)).not.toHaveClass(/arco-btn-loading/)
  await markAndGo(page).tap()
  await confirmation(page).getByRole("button", { name: "Mark all as read" }).tap()
  await expect(page).toHaveURL(/\/feed\/22$/)
  await expect.poll(() => mock.readIds()).toHaveLength(readBefore.length + count)
  await expect(said(page)).toHaveText(`${count} read in Morning Lantern`)

  // Undone from another source, the line says what came back, once.
  await undo(page).tap()
  await expect.poll(() => mock.readIds()).toEqual(readBefore)
  await expect(said(page)).toHaveText(`${count} unread again in Morning Lantern`)
  await expect(page.getByText(/^Undone: /)).toHaveCount(0)
  await expect(page).toHaveURL(/\/feed\/22$/)

  // "Jump to next unread" on: the tap goes to the place it named, and no further.
  const jumping = await open(
    { mock, openApp },
    {
      path: "/feed/22",
      settings: { markAllReadJumpToNext: true, skipMarkAllReadConfirmation: true },
    },
  )
  await expect(cards(jumping.page).first()).toBeVisible()
  await scrollToEnd(jumping.page)
  const words = await button(jumping.page).textContent()
  const [, name] = words.match(/^Next: (.+) · /)
  const feeds = await mock.json("/v1/feeds")
  const { id } = feeds.find(({ title }) => title === name)
  await markAndGo(jumping.page).tap()
  await expect(jumping.page).toHaveURL(new RegExp(`/feed/${id}$`))
  // Past the settling time of a jump, still there.
  await expect(cards(jumping.page).first()).toBeVisible()
  await expect(
    jumping.page.getByRole("button", { name: /^Mark all as read/ }).first(),
  ).not.toHaveAttribute("aria-disabled", "true")
  await expect(jumping.page).toHaveURL(new RegExp(`/feed/${id}$`))

  // Mark all from the list's own button stays, and with nothing unread only "Next" is left.
  const here = await open({ mock, openApp }, { settings: { skipMarkAllReadConfirmation: true } })
  await expect(cards(here.page).first()).toBeVisible()
  await here.page
    .getByRole("button", { name: /^Mark all as read/ })
    .first()
    .tap()
  await expect(empty(here.page).getByRole("button")).toHaveText([/^Next: .+ unread$/, "Show all"])
  await expect(markAndGo(here.page)).toHaveCount(0)
  await expect(said(here.page)).toHaveText(`${count} read in Morning Lantern`)
  await expect(here.page).toHaveURL(/\/feed\/21$/)
})

test("NEXT-SOURCE-8: a source with only stories set aside has a way on too", async ({
  mock,
  openApp,
}) => {
  await mock.dataset("not-news")
  // 702 is a lottery draw: "Outside the news" holds it.
  await mock.markRead(({ feed, id }) => feed.id !== 41 || id === 702)
  const { page } = await openApp({ path: "/feed/41", ...AIR, settings: SETTINGS })
  const aside = page.getByTestId("aside-stories")
  await expect(aside).toBeVisible()
  // The only story on the page is the one inside that group, open because it is all there is.
  await expect(cards(page)).toHaveCount(1)
  await expect(cards(aside)).toHaveCount(1)
  await expect(button(page)).toHaveText(/^Next: Jornal da Orla · \d+ unread$/)
})

test("NEXT-SOURCE-9: while the unread counts are not known, nothing says that all is read", async ({
  mock,
  openApp,
}) => {
  const { page } = await open(
    { mock, openApp },
    {
      before: async () => {
        await mock.markRead(({ feed }) => feed.id !== 21)
        await mock.fault("counters", "500")
      },
    },
  )
  await expect(empty(page)).toContainText("No unread stories")
  await expect(empty(page)).not.toContainText("caught up")
})
