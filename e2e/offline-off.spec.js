import { cards } from "./support/app.js"
import { expect, test } from "./support/fixtures.js"

/*
 * OFFLINE-OFF — "Downloaded articles: Off" leaves nothing on the device and loses nothing the reader
 * did without a connection: what waits to be sent goes first, even when that takes another visit.
 */

const PHONE = { width: 420, height: 912, touch: true }

// What the offline copy holds, or null before the app has created its database: opening it first
// would leave an empty one the app could not upgrade.
const offlineCopy = (page) =>
  page.evaluate(async () => {
    const databases = await indexedDB.databases()
    if (!databases.some(({ name }) => name === "newsflux-offline")) {
      return null
    }
    const database = await new Promise((resolve, reject) => {
      const open = indexedDB.open("newsflux-offline")
      open.addEventListener("success", () => resolve(open.result))
      open.addEventListener("error", () => reject(open.error))
    })
    const count = (name) =>
      new Promise((resolve) => {
        const request = database.transaction(name).objectStore(name).count()
        request.addEventListener("success", () => resolve(request.result))
      })
    const [meta, entries, actions] = await Promise.all(
      ["meta", "entries", "actions"].map((name) => count(name)),
    )
    database.close()
    return { meta, entries, actions }
  })

const heldIn = async (page, name) => {
  const copy = await offlineCopy(page)
  return copy?.[name] ?? 0
}

test("OFFLINE-OFF-1-420: turned off without the server, the waiting changes are sent before the copy goes", async ({
  mock,
  openApp,
}) => {
  const { context, page, errors } = await openApp({
    path: "/all",
    ...PHONE,
    // The offline copy is only kept under a controlling service worker.
    serviceWorkers: "allow",
  })
  await page.evaluate(() => navigator.serviceWorker.ready)
  await page.reload()
  await expect(cards(page).first()).toBeVisible()
  await expect.poll(() => heldIn(page, "entries")).toBeGreaterThan(0)

  // The phone still has a network, but the server does not answer (a VPN that dropped, say).
  const entryId = Number(await cards(page).nth(2).getAttribute("data-entry-id"))
  await context.route(`${mock.url}/**`, (route) => route.abort("connectionrefused"))
  await cards(page).nth(2).tap()
  await page.getByTestId("reader-rail").getByRole("button", { name: /^Save/u }).tap()
  await expect.poll(() => heldIn(page, "actions")).toBe(1)

  await page.goBack()
  await page.getByTestId("compact-nav-sources").tap()
  await page.getByRole("button", { name: "User menu" }).tap()
  await page.getByRole("menuitem", { name: "Settings", exact: true }).tap()
  await page.locator('[data-settings-tab-key="offline-data"]').tap()
  await page
    .locator(".setting-row")
    .filter({ hasText: "Downloaded articles" })
    .getByRole("combobox")
    .tap()
  await page.getByRole("option", { name: "Off", exact: true }).tap()

  // Nothing is thrown away while it cannot be sent, and the notice still counts it.
  await expect(page.locator(".offline-status")).toContainText("1 change to sync")
  await expect.poll(() => heldIn(page, "actions")).toBe(1)
  const before = await mock.state()
  expect(before.starred).not.toContain(entryId)

  // The next visit, with the server back.
  await context.unroute(`${mock.url}/**`)
  await page.goto("/all")
  await expect(cards(page).first()).toBeVisible()
  await expect.poll(() => offlineCopy(page)).toEqual({ meta: 0, entries: 0, actions: 0 })
  const after = await mock.state()
  expect(after.starred).toContain(entryId)
  expect(await page.evaluate(() => caches.has("newsflux-offline-images-v1"))).toBe(false)
  expect(errors).toEqual([])
})
