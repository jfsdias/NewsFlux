import { cards } from "./support/app.js"
import { expect, test } from "./support/fixtures.js"
import { heldIn, openWithCopy } from "./support/offline.js"

/*
 * OFFLINE-WEAK — the phone says it has a network, but nothing answers (a weak signal, a Wi-Fi
 * without internet, a VPN that dropped). The browser waits for minutes; the app does not.
 *
 *  1. It opens on its copy in seconds, and what is read and saved there is on the device at once.
 *  2. An answer that comes late brings the screen back from the copy by itself.
 *  3. A server that is only slow is waited for: the copy never takes the place of its answer.
 *  4. While what waited is on its way, what is done next is on the device at once too.
 */

const notice = (page) => page.locator(".offline-status")
const card = (page, entryId) => page.locator(`a.article-entry[data-entry-id="${entryId}"]`)

// From here on nothing that is asked of the server gets an answer, until `release`.
const loseSignal = async (context, mock, address = `${mock.url}/**`) => {
  const { promise: held, resolve } = Promise.withResolvers()
  const hold = async (route) => {
    await held
    // The page may have closed, or given up on this request.
    await route.continue().catch(() => null)
  }
  await context.route(address, hold)
  return {
    release: async () => {
      await context.unroute(address, hold)
      resolve()
    },
  }
}

test("OFFLINE-WEAK-1-420: with a network that does not answer, the app opens and keeps what is done", async ({
  mock,
  openApp,
}) => {
  const { context, page: visit } = await openWithCopy(openApp)
  await visit.close()
  const signal = await loseSignal(context, mock)

  const page = await context.newPage()
  await page.goto("/all")
  await expect(cards(page).first()).toBeVisible({ timeout: 15_000 })
  await expect(notice(page)).toHaveText("Offline · downloaded stories")
  // After 5s on the list, the offline notice shrinks onto the phone tab bar without covering text.
  await expect(page.locator(".offline-status--mark")).toBeVisible({ timeout: 7000 })
  const barBox = await page.getByTestId("compact-nav-items").boundingBox()
  const markBox = await notice(page).boundingBox()
  expect(markBox.x).toBeGreaterThanOrEqual(barBox.x - 1)
  expect(markBox.x + markBox.width).toBeLessThanOrEqual(barBox.x + barBox.width + 1)
  expect(markBox.y).toBeGreaterThanOrEqual(barBox.y - 1)
  expect(markBox.y + markBox.height).toBeLessThanOrEqual(barBox.y + barBox.height + 1)

  // When the first change starts to wait, the notice expands back to full for 5 seconds.
  const entryId = Number(await cards(page).nth(2).getAttribute("data-entry-id"))
  await cards(page).nth(2).tap()
  await page.getByTestId("reader-rail").getByRole("button", { name: /^Save/u }).tap()
  await expect(page.locator(".offline-status--mark")).toHaveCount(0)
  await expect(notice(page)).toContainText("1 change to sync")
  await expect.poll(() => heldIn(page, "actions")).toBe(1)
  await page.close()
  await signal.release()

  const reopened = await context.newPage()
  await reopened.goto("/all")
  await expect(cards(reopened).first()).toBeVisible()
  await expect(card(reopened, entryId)).toHaveClass(/\bread\b/u)
  await expect.poll(() => heldIn(reopened, "actions")).toBe(0)
  await expect(notice(reopened)).toHaveCount(0)
  const { read, starred } = await mock.state()
  expect(read).toContain(entryId)
  expect(starred).toContain(entryId)
})

test("OFFLINE-WEAK-2-420: a late answer brings the screen back from the copy", async ({
  mock,
  openApp,
}) => {
  const { context, page } = await openWithCopy(openApp)
  const signal = await loseSignal(context, mock)
  await page.reload()
  await expect(cards(page).first()).toBeVisible({ timeout: 15_000 })
  await expect(notice(page)).toHaveText("Offline · downloaded stories")

  // The server has news that the copy does not.
  const title = "Invented story that came while the signal was weak"
  await mock.inject(1, { title })
  await expect(page.getByText(title)).toHaveCount(0)
  await signal.release()
  await expect(page.getByText(title).first()).toBeVisible({ timeout: 10_000 })
  await expect(notice(page)).toHaveCount(0)
})

test("OFFLINE-WEAK-3-420: a slow list is waited for while the server gives signs of life", async ({
  mock,
  openApp,
}) => {
  const { context, page } = await openWithCopy(openApp)
  const signal = await loseSignal(context, mock, `${mock.url}/v1/entries?**`)
  let signs = 0
  await page.reload()
  page.on("request", (request) => {
    if (request.url() === `${mock.url}/v1/version`) {
      signs += 1
    }
  })
  await expect.poll(() => signs, { timeout: 15_000 }).toBeGreaterThan(1)
  await expect(cards(page)).toHaveCount(0)
  await expect(notice(page)).toHaveCount(0)
  await signal.release()
  await expect(cards(page).first()).toBeVisible()
  await expect(notice(page)).toHaveCount(0)
})

test("OFFLINE-WEAK-4-420: a change does not wait for an earlier one that is still being sent", async ({
  mock,
  openApp,
}) => {
  const { context, page: visit } = await openWithCopy(openApp)
  await context.setOffline(true)
  const firstId = Number(await cards(visit).nth(1).getAttribute("data-entry-id"))
  await cards(visit).nth(1).tap()
  await expect.poll(() => heldIn(visit, "actions")).toBe(1)
  await visit.close()

  // The server answers everything but the changes.
  const signal = await loseSignal(context, mock, `${mock.url}/v1/entries`)
  await context.setOffline(false)
  const sending = context.waitForEvent(
    "request",
    (request) => request.method() === "PUT" && request.url() === `${mock.url}/v1/entries`,
  )
  const page = await context.newPage()
  await page.goto("/all")
  await sending
  await expect(cards(page).first()).toBeVisible()
  const secondId = Number(await cards(page).nth(2).getAttribute("data-entry-id"))
  await cards(page).nth(2).tap()
  await expect.poll(() => heldIn(page, "actions"), { timeout: 2000 }).toBe(2)
  await page.close()
  await signal.release()

  const reopened = await context.newPage()
  await reopened.goto("/all")
  await expect(card(reopened, firstId)).toHaveClass(/\bread\b/u)
  await expect(card(reopened, secondId)).toHaveClass(/\bread\b/u)
  await expect.poll(() => heldIn(reopened, "actions")).toBe(0)
  const { read } = await mock.state()
  expect(read).toEqual(expect.arrayContaining([firstId, secondId]))
})
