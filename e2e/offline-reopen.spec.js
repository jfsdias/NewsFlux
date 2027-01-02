import { cards } from "./support/app.js"
import { expect, test } from "./support/fixtures.js"
import { heldIn, openWithCopy } from "./support/offline.js"

/*
 * OFFLINE-REOPEN — a story read and saved without the server, in an app that was closed before it
 * could send that, is still read and saved when the app opens again.
 *
 *  1. What waits is sent before the first list is asked for: list and counts open right.
 *  2. A slow replay does not hold the opening, and the screen shows any refused choice afterwards.
 *  3. So does one that nothing said was waiting (a copy made by an earlier version).
 *  4. With nothing waiting, opening the app asks the server nothing more.
 *  5. A connection that goes while the copy is being refreshed does not hold a change back: it is
 *     on the device at once, and the app can be closed.
 *  6. A story read with the server there and saved without it is saved: the app does not take its
 *     own change for one made on another device.
 */

const card = (page, entryId) => page.locator(`a.article-entry[data-entry-id="${entryId}"]`)
const unreadCount = (page) => page.getByText(/^\d[\d,]* unread$/u).first()

// The star of a saved story: on a brief row, or in the footer of a magazine card, where it is there
// for every story and drawn only for a saved one.
const STAR = '.icon-starred, .grid-card-star[style*="opacity: 1"]'

// The list says how many are unread only while it shows those; the choice lasts until a reload.
const showUnread = async (page) => {
  // A magazine's stories are tall: back from one, the list can be past its status pills.
  await page
    .locator(".entry-list.adaptive-scroll-area-native, .entry-list .simplebar-content-wrapper")
    .evaluate((list) => list.scrollTo({ top: 0 }))
  await page
    .getByRole("radiogroup", { name: "Filter stories by status" })
    .locator("label", { has: page.getByRole("radio", { name: "Unread" }) })
    .tap({ timeout: 5000 })
}

const expectReadAndSaved = async (page, entryId, options) => {
  // The card's link covers it; the star is drawn beside the link.
  const shell = page.locator(".article-entry-card-shell", { has: card(page, entryId) })
  await expect(shell.locator(STAR)).toBeVisible(options)
  await expect(card(page, entryId)).toHaveClass(/\bread\b/u, options)
}

// Reads and saves a story while the server does not answer, and closes the app.
const closeWithChangesWaiting = async ({
  mock,
  openApp,
  secondSave = false,
  checkOtherTab = false,
}) => {
  const { context, page } = await openWithCopy(openApp)
  await showUnread(page)
  await expect(unreadCount(page)).toBeVisible()
  const unread = Number.parseInt(await unreadCount(page).textContent(), 10)
  await page.reload()
  await expect(cards(page).first()).toBeVisible()
  const entryId = Number(await cards(page).nth(2).getAttribute("data-entry-id"))
  const secondId = secondSave
    ? Number(await cards(page).nth(3).getAttribute("data-entry-id"))
    : null
  await context.route(`${mock.url}/**`, (route) => route.abort("connectionrefused"))
  const other = checkOtherTab ? await context.newPage() : null
  if (other) {
    await other.goto("/all")
    await expect(card(other, entryId)).toHaveClass(/\bunread\b/u)
    await page.bringToFront()
  }
  await cards(page).nth(2).tap()
  await page.getByTestId("reader-rail").getByRole("button", { name: /^Save/u }).tap()
  await expect(page.locator(".offline-status")).toContainText("1 change to sync")
  await expect.poll(() => heldIn(page, "actions")).toBe(1)
  if (other) {
    await expectReadAndSaved(other, entryId)
    await other.close()
  }
  if (secondSave) {
    await page.getByRole("button", { name: "Back to list", exact: true }).tap()
    await card(page, secondId).tap()
    await page.getByTestId("reader-rail").getByRole("button", { name: /^Save/u }).tap()
    await expect.poll(() => heldIn(page, "actions")).toBe(2)
  }
  await page.close()
  await context.unroute(`${mock.url}/**`)
  return { context, entryId, secondId, unread }
}

// The order in which a page asks the server for things.
const recordRequests = (page, mock) => {
  const asked = []
  page.on("request", (request) => {
    if (request.url().startsWith(`${mock.url}/v1/`) && request.method() !== "OPTIONS") {
      asked.push(
        `${request.method()} ${new URL(request.url()).pathname}${new URL(request.url()).search}`,
      )
    }
  })
  return asked
}

test("OFFLINE-REOPEN-1-420: what waited is sent before the first list, which opens right", async ({
  mock,
  openApp,
}) => {
  const { context, entryId, unread } = await closeWithChangesWaiting({
    mock,
    openApp,
    checkOtherTab: true,
  })
  const page = await context.newPage()
  const asked = recordRequests(page, mock)
  await page.goto("/all")
  await expect(cards(page).first()).toBeVisible()
  // No waiting here: the first list on the screen is the right one.
  await expectReadAndSaved(page, entryId, { timeout: 1 })
  await showUnread(page)
  await expect(unreadCount(page)).toHaveText(`${unread - 1} unread`)

  const lastSent = asked.lastIndexOf("PUT /v1/entries")
  const firstCounts = asked.indexOf("GET /v1/feeds/counters")
  const firstList = asked.findIndex(
    (request) =>
      /^GET \/v1\/entries\?.*limit=/u.test(request) && !request.includes("changed_after"),
  )
  expect(lastSent).toBeGreaterThan(-1)
  expect(firstCounts).toBeGreaterThan(lastSent)
  expect(firstList).toBeGreaterThan(lastSent)
  await expect.poll(() => heldIn(page, "actions")).toBe(0)
  const { read, starred } = await mock.state()
  expect(read).toContain(entryId)
  expect(starred).toContain(entryId)

  await page.goto("/starred")
  await expect(card(page, entryId)).toBeVisible()
})

test("OFFLINE-REOPEN-2-420: a server slow to take what waited does not hold the opening", async ({
  mock,
  openApp,
}) => {
  const { context, entryId, secondId, unread } = await closeWithChangesWaiting({
    mock,
    openApp,
    secondSave: true,
  })
  const { promise: held, resolve: release } = Promise.withResolvers()
  await context.route(`${mock.url}/v1/entries`, async (route) => {
    if (route.request().method() === "PUT") {
      await held
      const { entry_ids: ids, starred } = route.request().postDataJSON()
      if (starred && ids.includes(secondId)) {
        await route.fulfill({
          status: 400,
          headers: { "access-control-allow-origin": "*" },
          json: { error_message: "Save refused" },
        })
        return
      }
    }
    await route.continue()
  })
  const page = await context.newPage()
  await page.goto("/all")
  await expect(cards(page).first()).toBeVisible({ timeout: 10_000 })
  await expectReadAndSaved(page, entryId, { timeout: 1 })
  const secondShell = page.locator(".article-entry-card-shell", { has: card(page, secondId) })
  await expect(secondShell.locator(STAR)).toBeVisible()
  await expect(page.locator(".offline-status")).toContainText("2 changes to sync")
  await card(page, secondId).tap()
  const rail = page.getByTestId("reader-rail")
  await expect(rail.getByRole("button", { name: "Remove from Saved", exact: true })).toBeVisible()
  release()
  await expect(page.locator(".offline-status")).toHaveCount(0)
  await expect(rail.getByRole("button", { name: "Save", exact: true })).toBeVisible()
  await page.getByRole("button", { name: "Back to list", exact: true }).tap()
  await expectReadAndSaved(page, entryId)
  await expect(card(page, secondId)).toHaveClass(/\bread\b/u)
  await expect(secondShell.locator(STAR)).toHaveCount(0)
  await expect.poll(() => heldIn(page, "actions")).toBe(0)
  await showUnread(page)
  await expect(unreadCount(page)).toHaveText(`${unread - 2} unread`)
})

test("OFFLINE-REOPEN-3-420: a change nothing announced shows once it is sent", async ({
  mock,
  openApp,
}) => {
  const { context, entryId, unread } = await closeWithChangesWaiting({ mock, openApp })
  await context.addInitScript(() => localStorage.removeItem("nf-offline-waiting-v1"))
  const page = await context.newPage()
  await page.goto("/all")
  await expect(cards(page).first()).toBeVisible()
  await expectReadAndSaved(page, entryId)
  await showUnread(page)
  await expect(unreadCount(page)).toHaveText(`${unread - 1} unread`)
  await expect.poll(() => heldIn(page, "actions")).toBe(0)
})

test("OFFLINE-REOPEN-4-420: with nothing waiting, the app opens without asking for more", async ({
  mock,
  openApp,
}) => {
  const { context } = await openWithCopy(openApp)
  const page = await context.newPage()
  const asked = recordRequests(page, mock)
  await page.goto("/all")
  await expect(cards(page).first()).toBeVisible()
  await page.waitForTimeout(1500)
  expect(
    asked.filter((request) => request.includes("changed_after") || request.startsWith("PUT")),
  ).toEqual([])
  // One list for the screen: the opening never loads it a second time.
  const lists = asked.filter((request) => request.startsWith("GET /v1/entries?"))
  expect(lists.length).toBe(new Set(lists).size)
  expect(await page.evaluate(() => localStorage.getItem("nf-offline-waiting-v1"))).toBe(null)
})

test("OFFLINE-REOPEN-5-420: a refresh that never answers does not hold a change back", async ({
  mock,
  openApp,
}) => {
  const { context, page } = await openWithCopy(openApp)
  // The refresh of the copy asks for these; the lists on the screen come in another order.
  const refreshLists = `${mock.url}/v1/entries?status=unread&order=published_at**`
  const { promise: asked, resolve: markAsked } = Promise.withResolvers()
  const { promise: held, resolve: release } = Promise.withResolvers()
  await context.route(refreshLists, async (route) => {
    markAsked()
    await held
    await route.abort("connectionrefused").catch(() => null)
  })
  await page.reload()
  await expect(cards(page).first()).toBeVisible()
  await asked

  const entryId = Number(await cards(page).nth(2).getAttribute("data-entry-id"))
  await context.route(`${mock.url}/v1/entries`, (route) =>
    route.request().method() === "PUT" ? route.abort("connectionrefused") : route.fallback(),
  )
  // The refresh ends with the change, so the next one does not wait for it either.
  const dropped = page.waitForEvent("requestfailed", (request) =>
    request.url().startsWith(refreshLists.replace("**", "")),
  )
  await cards(page).nth(2).tap()
  await page.getByTestId("reader-rail").getByRole("button", { name: /^Save/u }).tap()
  await dropped
  await expect(page.locator(".offline-status")).toContainText("1 change to sync")
  await expect.poll(() => heldIn(page, "actions")).toBe(1)
  await page.close()
  release()
  await context.unroute(refreshLists)
  await context.unroute(`${mock.url}/v1/entries`)

  const reopened = await context.newPage()
  await reopened.goto("/all")
  await expect(cards(reopened).first()).toBeVisible()
  await expectReadAndSaved(reopened, entryId, { timeout: 1 })
  await expect.poll(() => heldIn(reopened, "actions")).toBe(0)
  const { read, starred } = await mock.state()
  expect(read).toContain(entryId)
  expect(starred).toContain(entryId)
})

test("OFFLINE-REOPEN-6-420: a story read with the server and saved without it is saved", async ({
  mock,
  openApp,
}) => {
  const { context, page } = await openWithCopy(openApp)
  const entryId = Number(await cards(page).nth(2).getAttribute("data-entry-id"))
  await cards(page).nth(2).tap()
  await expect.poll(() => mock.readIds()).toContain(entryId)

  await context.route(`${mock.url}/**`, (route) => route.abort("connectionrefused"))
  await page.getByTestId("reader-rail").getByRole("button", { name: /^Save/u }).tap()
  await expect(page.locator(".offline-status")).toContainText("1 change to sync")
  // The copy knows that it was read, too.
  await page.goBack()
  await expectReadAndSaved(page, entryId)
  await expect.poll(() => heldIn(page, "actions")).toBe(1)

  await context.unroute(`${mock.url}/**`)
  await page.evaluate(() => globalThis.dispatchEvent(new Event("online")))
  await expect.poll(() => heldIn(page, "actions")).toBe(0)
  const { read, starred } = await mock.state()
  expect(starred).toContain(entryId)
  expect(read).toContain(entryId)
  await expect(page.locator(".offline-status")).toHaveCount(0)
  await expectReadAndSaved(page, entryId)
})
