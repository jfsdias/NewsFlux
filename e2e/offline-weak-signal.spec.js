import { cards } from "./support/app.js"
import { expect, test } from "./support/fixtures.js"
import { heldIn, openWithCopy, waitForCopy } from "./support/offline.js"
import { tapAtRest } from "./support/touch.js"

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
const mark = (page) => page.locator(".offline-status--mark")
const card = (page, entryId) => page.locator(`a.article-entry[data-entry-id="${entryId}"]`)

const assertMarkInBar = async (host, markLocator, where) => {
  await expect(markLocator, `${where}: exactly one mark`).toHaveCount(1)
  await expect(markLocator, `${where}: mark visible`).toBeVisible()
  await expect(host, `${where}: host visible`).toBeVisible()
  const [hostBox, markBox] = await Promise.all([host.boundingBox(), markLocator.boundingBox()])
  expect(
    markBox.x,
    `${where}: mark=${JSON.stringify(markBox)} host=${JSON.stringify(hostBox)}`,
  ).toBeGreaterThanOrEqual(hostBox.x - 1)
  expect(markBox.x + markBox.width, `${where}: mark.right <= host.right`).toBeLessThanOrEqual(
    hostBox.x + hostBox.width + 1,
  )
  expect(markBox.y, `${where}: mark.y >= host.y`).toBeGreaterThanOrEqual(hostBox.y - 1)
  expect(markBox.y + markBox.height, `${where}: mark.bottom <= host.bottom`).toBeLessThanOrEqual(
    hostBox.y + hostBox.height + 1,
  )
  const viewportHeight = await host.evaluate(() => globalThis.innerHeight)
  expect(markBox.y + markBox.height, `${where}: mark inside viewport`).toBeLessThanOrEqual(
    viewportHeight + 1,
  )
  const layout = await host.evaluate((container, m) => {
    const items = [...container.querySelectorAll("button, a")]
    return {
      minSide: Math.min(
        ...items.map((el) => {
          const r = el.getBoundingClientRect()
          return Math.min(r.width, r.height)
        }),
      ),
      overlaps: items.some((el) => {
        const r = el.getBoundingClientRect()
        return (
          Math.min(m.x + m.width, r.right) - Math.max(m.x, r.left) > 1 &&
          Math.min(m.y + m.height, r.bottom) - Math.max(m.y, r.top) > 1
        )
      }),
    }
  }, markBox)
  expect(layout.overlaps, `${where}: no bar button under mark`).toBe(false)
  expect(layout.minSide, `${where}: every button >= 44px`).toBeGreaterThanOrEqual(43.5)
}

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
  await expect(mark(page)).toBeVisible({ timeout: 7000 })
  await assertMarkInBar(page.getByTestId("compact-nav-items"), mark(page), "compact tab bar")

  // When the first change starts to wait, the notice expands back to full for 5 seconds.
  const entryId = Number(await cards(page).nth(2).getAttribute("data-entry-id"))
  await cards(page).nth(2).tap()
  await page.getByTestId("reader-rail").getByRole("button", { name: /^Save/u }).tap()
  await expect(mark(page)).toHaveCount(0)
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

const assertMarkInsideRail = (page, where) =>
  assertMarkInBar(page.getByTestId("medium-navigation-rail"), mark(page), where)

test("OFFLINE-WEAK-5-933: the offline mark is on the navigation rail, and on the bar of an open story", async ({
  openApp,
}) => {
  const { context, page } = await openApp({
    path: "/all",
    width: 933,
    height: 704,
    touch: true,
    settings: { immersiveReader: false, showStatus: "all" },
    serviceWorkers: "allow",
  })
  await page.evaluate(() => navigator.serviceWorker.ready)
  await page.reload()
  await expect(cards(page).first()).toBeVisible()
  await waitForCopy(page)

  await context.setOffline(true)
  await page.reload()
  await expect(cards(page).first()).toBeVisible()
  await expect(page.locator(".offline-status--mark")).toBeVisible({ timeout: 7000 })

  await assertMarkInsideRail(page, "on list")

  await page.getByTestId("medium-nav-home").click()
  await expect(page).toHaveURL(/\/$/)
  await assertMarkInsideRail(page, "on Home")

  await page.getByTestId("medium-nav-all").click()
  await expect(page).toHaveURL(/\/all$/)
  await assertMarkInsideRail(page, "back on list")

  // With a story open, without the immersive reader, it is on the bar above the story.
  await tapAtRest(page, cards(page).first())
  const bar = page.locator(".action-buttons")
  await expect(bar).toBeVisible()
  await assertMarkInBar(bar, mark(page), "story bar")
})
