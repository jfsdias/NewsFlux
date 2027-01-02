import { cards } from "./support/app.js"
import { expect, test } from "./support/fixtures.js"
import { EVERY_LIST_TOOL } from "./support/list-tools.js"

/*
 * LIST-DATE — the list's date filter by period (Today, 3, 7 or 30 days) beside a single day, the
 * chip that names it in the list, and a saved view that keeps the period instead of a fixed date.
 */

const AIR = { width: 420, height: 912, touch: true }
const DUO_OPEN = { width: 951, height: 669, touch: true }
const DAY_MINUTES = 24 * 60
const ENTRY_PATH = /\/v1\/(?:entries|feeds\/\d+\/entries|categories\/\d+\/entries)$/

const chip = (page) => page.getByRole("button", { name: /^Remove date filter: / })
const rowOf = (page, title) => page.locator(".article-entry-card-shell").filter({ hasText: title })

const readCount = async (mock) => {
  const ids = await mock.readIds()
  return ids.length
}

const openPicker = async (page) => {
  await page.getByRole("button", { name: "More list options" }).click()
  await page.getByRole("menuitem", { name: /^Date/ }).click()
  await expect(page.getByRole("group", { name: "Period" })).toBeVisible()
}

/** The query of the next list request that is cut by date. */
const listQuery = async (page) => {
  const request = await page.waitForRequest((candidate) => {
    const url = new URL(candidate.url())
    return ENTRY_PATH.test(url.pathname) && url.searchParams.has("published_after")
  })
  return new URL(request.url()).searchParams
}

/** Seconds of a local midnight, `days` back, in the page's own time zone. */
const midnight = (page, days = 0) =>
  page.evaluate((back) => {
    const day = new Date()
    day.setHours(0, 0, 0, 0)
    day.setDate(day.getDate() - back)
    return day.getTime() / 1000
  }, days)

const seedOldAndRecent = async (mock) => {
  await mock.inject(1, { title: "Lighthouse repainted", age: 3 * DAY_MINUTES })
  await mock.inject(1, { title: "Orchard map redrawn", age: 12 * DAY_MINUTES })
}

test("LIST-DATE-1-420: a period keeps its days only, says so in the list and goes away with one tap", async ({
  openApp,
  mock,
}) => {
  await seedOldAndRecent(mock)
  const { page } = await openApp({ path: "/feed/1", ...AIR, settings: { showStatus: "all" } })
  await expect(cards(page).first()).toBeVisible()
  await expect(chip(page)).toHaveCount(0)

  await openPicker(page)
  const query = listQuery(page)
  await page.getByRole("button", { name: "Last 7 days" }).click()
  const searchParams = await query
  // Whole days, and the first midnight itself is inside: Miniflux leaves the limit out.
  const firstDay = await midnight(page, 6)
  expect(Number(searchParams.get("published_after"))).toBe(firstDay - 1)
  expect(searchParams.has("published_before")).toBe(false)

  await expect(chip(page)).toHaveText("Last 7 days")
  const box = await chip(page).boundingBox()
  expect(box.height).toBeGreaterThanOrEqual(44)
  await page.getByRole("button", { name: "More list options" }).click()
  await expect(page.getByRole("menuitem", { name: /^Date/ })).toContainText("Last 7 days")
  await page.keyboard.press("Escape")

  await chip(page).click()
  await expect(chip(page)).toHaveCount(0)
  await expect(cards(page).first()).toBeVisible()
  expect(await mock.mutations()).toEqual([])
})

test("LIST-DATE-2-420: Mark all as read inside a period leaves the older stories unread", async ({
  openApp,
  mock,
}) => {
  await seedOldAndRecent(mock)
  const { page } = await openApp({
    path: "/feed/1",
    ...AIR,
    settings: { showStatus: "unread", skipMarkAllReadConfirmation: true },
  })
  await expect(cards(page).first()).toBeVisible()
  await openPicker(page)
  const asked = listQuery(page)
  await page.getByRole("button", { name: "Last 7 days" }).click()
  const listParams = await asked
  await expect(chip(page)).toBeVisible()
  await expect(cards(page).first()).toBeVisible()

  // Midnight passes with the list open: it still shows, and marks, the days it was asked for.
  await page.clock.setFixedTime(Date.now() + 24 * 3600 * 1000)
  const marked = listQuery(page)
  await page.getByRole("button", { name: "More list options" }).click()
  await page.getByRole("menuitem", { name: "Mark all as read", exact: true }).click()
  const markParams = await marked
  expect(markParams.get("published_after")).toBe(listParams.get("published_after"))
  await expect.poll(() => readCount(mock)).toBeGreaterThan(1)

  await chip(page).click()
  await expect(rowOf(page, "Orchard map redrawn")).toHaveCount(1)
  await expect(rowOf(page, "Lighthouse repainted")).toHaveCount(0)
})

test("LIST-DATE-3-951: on the open Duo the periods fit two by two, Yesterday beside Today, and the chip joins the pills", async ({
  openApp,
}) => {
  const { page } = await openApp({
    path: "/feed/1",
    ...DUO_OPEN,
    settings: { listTools: EVERY_LIST_TOOL, showStatus: "all" },
  })
  await expect(cards(page).first()).toBeVisible()
  await page.getByRole("button", { name: "Select date" }).click()
  const group = page.getByRole("group", { name: "Period" })
  await expect(group).toBeVisible()
  const buttons = await group.getByRole("button").evaluateAll((nodes) =>
    nodes.map((node) => {
      const box = node.getBoundingClientRect()
      const range = document.createRange()
      range.selectNodeContents(node)
      return {
        // The popup is still growing into place: its box is scaled, its layout is not.
        height: node.offsetHeight,
        spare: box.width - range.getBoundingClientRect().width,
        top: Math.round(box.top),
      }
    }),
  )
  expect(buttons).toHaveLength(5)
  // Two per row: Today and Yesterday share the first row, the rest follow.
  expect(new Set(buttons.map(({ top }) => top)).size).toBe(3)
  for (const { height, spare } of buttons) {
    expect(height).toBeGreaterThanOrEqual(44)
    expect(spare).toBeGreaterThan(0)
  }

  // Text at 200% on the phone: the seven day names still stand apart, inside the calendar.
  const enlarged = await page.addStyleTag({ content: "html { font-size: 200% !important }" })
  const names = await page.locator(".arco-picker-week-list-item").evaluateAll((nodes) =>
    nodes.map((node) => {
      const range = document.createRange()
      range.selectNodeContents(node)
      const { left, right } = range.getBoundingClientRect()
      return {
        left,
        right,
        edge: node.closest(".arco-picker-container").getBoundingClientRect().right,
      }
    }),
  )
  expect(names).toHaveLength(7)
  for (const [index, { left, right, edge }] of names.entries()) {
    expect(right).toBeLessThan(names[index + 1]?.left ?? edge)
    expect(left).toBeLessThan(right)
  }
  await enlarged.evaluate((node) => node.remove())

  await page.getByRole("button", { name: "Last 3 days" }).click()
  await expect(chip(page)).toHaveText("Last 3 days")
  const pills = await page
    .getByRole("radiogroup", { name: "Filter stories by status" })
    .boundingBox()
  const chipBox = await chip(page).boundingBox()
  expect(chipBox.y).toBe(pills.y)
  expect(chipBox.x).toBeGreaterThan(pills.x + pills.width)
})

test("LIST-DATE-4-420: a view saved from a period needs no search and still means the period", async ({
  openApp,
  mock,
}) => {
  await seedOldAndRecent(mock)
  const { page } = await openApp({ path: "/feed/1", ...AIR, settings: { showStatus: "all" } })
  await expect(cards(page).first()).toBeVisible()

  const openViews = async () => {
    await page.getByRole("button", { name: /^Search(?::|$)/ }).click()
    await page.getByRole("button", { name: "My views", exact: true }).click()
  }
  await openViews()
  await expect(page.getByRole("button", { name: "Save this view" })).toBeDisabled()
  await page.getByRole("button", { name: "Cancel", exact: true }).click()

  await openPicker(page)
  await page.getByRole("button", { name: "Last 7 days" }).click()
  await expect(chip(page)).toBeVisible()
  await openViews()
  await page.getByLabel("View name").fill("This week")
  await page.getByRole("button", { name: "Save this view" }).click()
  await expect(page.getByText("View saved.")).toBeVisible()
  const stored = await page.evaluate(() => localStorage.getItem("smart-views-v1"))
  expect(JSON.parse(stored).accounts[0].views[0]).toMatchObject({ filterDate: "7d", query: "" })

  await page.goto("/all")
  await expect(cards(page).first()).toBeVisible()
  await openViews()
  const query = listQuery(page)
  await page.getByRole("button", { name: "Open This week" }).click()
  const searchParams = await query
  const firstDay = await midnight(page, 6)
  expect(Number(searchParams.get("published_after"))).toBe(firstDay - 1)
  expect(searchParams.has("search")).toBe(false)
  const view = page.getByRole("region", { name: "Active smart view: This week" })
  await expect(view.getByText("Last 7 days", { exact: true })).toBeVisible()
  await expect(chip(page)).toHaveCount(0)
  await expect(cards(page).first()).toBeVisible()
  expect(await mock.mutations()).toEqual([])
})

test("LIST-DATE-5-420: Today holds the whole day, both midnights included", async ({ openApp }) => {
  const { context, page } = await openApp({ path: null, ...AIR, settings: { showStatus: "all" } })
  await context.addInitScript(() => {
    globalThis.requestIdleCallback = () => 0
  })
  const { promise: releaseCalendar, resolve: release } = Promise.withResolvers()
  let downloads = 0
  await page.route(/\/assets\/arco-date-picker-[^/]+\.js$/, async (route) => {
    downloads += 1
    await releaseCalendar
    await route.continue()
  })
  await page.goto("/all")
  await expect(cards(page).first()).toBeVisible()
  const today = await midnight(page)
  try {
    expect(downloads).toBe(0)
    await page.getByRole("button", { name: "More list options" }).click()
    await page.getByRole("menuitem", { name: /^Date/ }).click()
    await expect(page.getByRole("status").filter({ hasText: "Loading calendar" })).toBeVisible()
    await expect.poll(() => downloads).toBe(1)
  } finally {
    release()
  }
  await expect(page.getByRole("group", { name: "Period" })).toBeVisible()
  // One day picked on the calendar: Miniflux leaves both limits out, so each is a second outside.
  let query = listQuery(page)
  await page.locator(".arco-picker-cell-today").click()
  let searchParams = await query
  expect(Number(searchParams.get("published_after"))).toBe(today - 1)
  expect(Number(searchParams.get("published_before"))).toBe(await midnight(page, -1))
  await expect(chip(page)).toBeVisible()

  // The period has no upper limit, and is remembered as "today" and not as this date.
  await openPicker(page)
  query = listQuery(page)
  await page.getByRole("group", { name: "Period" }).getByRole("button", { name: "Today" }).click()
  searchParams = await query
  expect(Number(searchParams.get("published_after"))).toBe(today - 1)
  expect(searchParams.has("published_before")).toBe(false)
  await expect(chip(page)).toHaveText("Today")
})

test("LIST-DATE-6-884: a hint whose mouse left before it was drawn does not stay open", async ({
  openApp,
}) => {
  const { page } = await openApp({ path: "/all", settings: { listTools: EVERY_LIST_TOOL } })
  const button = page.getByRole("button", { name: "Select date" })
  const hint = page.getByRole("tooltip").filter({ hasText: "Select date" })
  await expect(cards(page).first()).toBeVisible()
  // Let the idle calendar warm-up finish before checking the closed button's hint.
  await page.waitForLoadState("networkidle")
  await button.hover()
  await expect(hint).toBeVisible()
  await page.mouse.move(300, 20)
  await expect(hint).toBeHidden()

  // The mouse leaves after the hint's 200 ms and before React draws it.
  await button.evaluate((element) => {
    const move = (type) =>
      element.dispatchEvent(new MouseEvent(type, { bubbles: true, relatedTarget: document.body }))
    return new Promise((resolve) => {
      const { setTimeout: schedule } = globalThis
      globalThis.setTimeout = (callback, ms, ...args) =>
        schedule(() => {
          callback(...args)
          if (ms === 200) {
            move("mouseout")
            resolve()
          }
        }, ms)
      move("mouseover")
      globalThis.setTimeout = schedule
    })
  })
  // Longer than an ordinary hint takes to leave.
  await page.waitForTimeout(700)
  await expect(hint).toBeHidden({ timeout: 1 })

  // The calendar opens and closes around the button, which stays the same one and keeps the focus.
  const periods = page.getByRole("group", { name: "Period" })
  await button.evaluate((element) => {
    element.dataset.kept = "yes"
  })
  await button.click()
  await expect(periods).toBeVisible()
  await expect(button).toBeFocused()
  await periods.getByRole("button", { name: "Today" }).click()
  await expect(periods).toBeHidden()
  await expect(button).toHaveAttribute("data-kept", "yes")
})

test("LIST-DATE-7-884: a hint never holds the button it covers", async ({ openApp }) => {
  const { page } = await openApp({ path: "/all", settings: { listTools: EVERY_LIST_TOOL } })
  const button = page.getByRole("button", { name: "Select date" })
  const search = page.getByRole("button", { name: "Search", exact: true }).first()
  const hint = page.getByRole("tooltip").filter({ hasText: "Select date" })
  await expect(cards(page).first()).toBeVisible()
  await page.waitForLoadState("networkidle")
  const covered = await search.boundingBox()
  await button.hover()
  // Drawn and settled over the end of the next button, or the test proves nothing. The buttons have
  // their names under them, so the hint reaches the button's foot and not its middle.
  const target = { x: covered.x + covered.width / 2, y: 0 }
  await expect
    .poll(async () => {
      const box = await hint.boundingBox()
      if (!box) {
        return 0
      }
      const top = Math.max(box.y, covered.y)
      const bottom = Math.min(box.y + box.height, covered.y + covered.height)
      target.y = (top + bottom) / 2
      return target.x > box.x && target.x < box.x + box.width ? bottom - top : 0
    })
    .toBeGreaterThan(2)
  await page.waitForTimeout(300)
  await expect(hint).toBeVisible()

  // From one button straight to the other: the mouse is on the hint before the hint can leave.
  await page.mouse.move(target.x, target.y)
  await page.mouse.click(target.x, target.y)
  await expect(page.getByRole("dialog")).toBeVisible()
  await expect(hint).toBeHidden()
})
