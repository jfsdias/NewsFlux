import { cards } from "./support/app.js"
import { IPHONE_UA } from "./support/duo.js"
import { expect, test } from "./support/fixtures.js"
import { openWithCopy } from "./support/offline.js"

/*
 * OPEN-AT-ONCE — the app does not stand behind a ring while it asks the server who it is. It opens
 * on the server that the last visit verified, and asks again meanwhile.
 *
 *  1. The next visit shows the frame and the news before the server has said its version, and says
 *     nothing about connecting when the news came.
 *  2. With a server that answers nothing, the frame is there at once, then a small notice, then the
 *     downloaded stories, in less time than the ring used to take. The answer brings the news.
 *  3. Without downloaded stories the frame and the notice wait, and the news comes when it can.
 *  4. A server that became too old since is still refused, with the reason on the sign-in page.
 *  5. Signing out forgets the server: the next sign-in asks it first.
 *  6. Home has its frame and the places of its stories at once too, and Catch up claims no number
 *     that nobody has counted.
 *  7. On the open Duo the notice is whole on the right page, clear of the crease and of the strip.
 *  8. The account is asked for again behind the frame, and a new name replaces the old one.
 *
 * What a question lost on the way must not do (keep the downloaded stories on the screen once the
 * server answers) is in src/utils/offline-reading.test.js.
 */

const MEMORY = "nf-session-memory-v1"
const PHONE = { width: 420, height: 912, touch: true, settings: { showStatus: "all" } }

const gate = (page) => page.locator(".compatibility-gate")
const tabs = (page) => page.getByTestId("compact-nav-sources")
const notice = (page) => page.locator(".offline-status")

// Nothing asked of `address` gets an answer until the returned function runs.
const hold = async (context, address) => {
  const { promise: held, resolve } = Promise.withResolvers()
  const wait = async (route) => {
    await held
    // The page may have closed, or given up on this request.
    await route.continue().catch(() => null)
  }
  await context.route(address, wait)
  return async () => {
    await context.unroute(address, wait)
    resolve()
  }
}

const openBefore = async (openApp, options) => {
  const { context, page } = await openApp({ ...PHONE, path: "/all", ...options })
  await expect(cards(page).first()).toBeVisible()
  await page.close()
  return context
}

test("OPEN-AT-ONCE-1-420: the news does not wait for the server's version", async ({
  mock,
  openApp,
}) => {
  const context = await openBefore(openApp)
  const release = await hold(context, `${mock.url}/v1/version`)
  const page = await context.newPage()
  await page.goto("/all")
  await expect(cards(page).first()).toBeVisible()
  await expect(gate(page)).toHaveCount(0)
  // Past the time a silent server would get the notice.
  await page.waitForTimeout(1200)
  await expect(notice(page)).toHaveCount(0)
  await release()
})

test("OPEN-AT-ONCE-2-420: a silent server leaves the frame, a notice and the downloaded stories", async ({
  mock,
  openApp,
}) => {
  const { context, page: visit } = await openWithCopy(openApp)
  await visit.close()
  const release = await hold(context, `${mock.url}/**`)
  const page = await context.newPage()
  // The first notice stands for a second and a half: written down in the page, so that a busy
  // machine cannot miss it.
  await page.addInitScript(() => {
    globalThis.noticesSeen = []
    const look = () => {
      const text = document.querySelector(".offline-status")?.textContent
      if (text && text !== globalThis.noticesSeen.at(-1)) {
        globalThis.noticesSeen.push(text)
      }
    }
    new MutationObserver(look).observe(document, {
      characterData: true,
      childList: true,
      subtree: true,
    })
  })
  await page.goto("/all")
  await expect(tabs(page)).toBeVisible()
  await expect(gate(page)).toHaveCount(0)
  await expect(cards(page).first()).toBeVisible({ timeout: 4500 })
  await expect(notice(page)).toHaveText("Offline · downloaded articles")
  expect(await page.evaluate(() => globalThis.noticesSeen)).toEqual([
    "Connecting to your server…",
    "Offline · downloaded articles",
  ])

  const title = "Invented story that came while the server was silent"
  await mock.inject(1, { title })
  await release()
  await expect(page.getByText(title).first()).toBeVisible({ timeout: 10_000 })
  await expect(notice(page)).toHaveCount(0)
})

test("OPEN-AT-ONCE-3-420: without downloaded stories the frame waits and says so", async ({
  mock,
  openApp,
}) => {
  const context = await openBefore(openApp)
  const release = await hold(context, `${mock.url}/**`)
  const page = await context.newPage()
  await page.goto("/all")
  await expect(tabs(page)).toBeVisible()
  await expect(notice(page)).toHaveText("Connecting to your server…")
  // Past the time the downloaded stories would come.
  await page.waitForTimeout(2500)
  await expect(notice(page)).toHaveText("Connecting to your server…")
  await expect(gate(page)).toHaveCount(0)
  await release()
  await expect(cards(page).first()).toBeVisible()
  await expect(notice(page)).toHaveCount(0)
})

test("OPEN-AT-ONCE-4-420: a server that became too old is refused, with the reason", async ({
  mock,
  openApp,
}) => {
  // With a key of its own, which the app deletes on the server before the session ends.
  const context = await openBefore(openApp, { provisionedApiKey: true })
  await context.route(`${mock.url}/v1/version`, (route) =>
    route.fulfill({
      json: { version: "2.0.0" },
      headers: { "access-control-allow-origin": "*" },
    }),
  )
  const page = await context.newPage()
  await page.goto("/all")
  await expect(page).toHaveURL(/\/login$/u)
  await expect(page.getByText(/2\.0\.0/u).first()).toBeVisible()
  expect(await page.evaluate((key) => localStorage.getItem(key), MEMORY)).toBe(null)
})

test("OPEN-AT-ONCE-5-420: signing out forgets the server", async ({ openApp }) => {
  const { page } = await openApp({ ...PHONE, path: "/all" })
  await expect(cards(page).first()).toBeVisible()
  const kept = () => page.evaluate((key) => localStorage.getItem(key), MEMORY)
  expect(JSON.parse(await kept()).version).toBe("2.3.2")
  await tabs(page).tap()
  await page.getByRole("button", { name: "User menu" }).tap()
  await page.getByRole("menuitem", { name: "Logout" }).tap()
  await page.getByRole("dialog", { name: "Confirm logout" }).getByRole("button").last().tap()
  await expect(page).toHaveURL(/\/login$/u)
  expect(await kept()).toBe(null)
})

test("OPEN-AT-ONCE-6-420: Home and Catch up show their places at once, and no number yet", async ({
  mock,
  openApp,
}) => {
  const context = await openBefore(openApp)
  const release = await hold(context, `${mock.url}/**`)
  const page = await context.newPage()
  await page.goto("/")
  await expect(page.locator(".home-state-loading")).toBeVisible()
  await expect(page.locator(".route-loading-state")).toHaveCount(0)

  await page.goto("/catch-up")
  await expect(page.getByText("Gathering new stories…")).toBeVisible()
  const all = page.locator(".morning-chip").first()
  await expect(all).toHaveText("All")
  await release()
  await expect(all).toHaveText(/^All\s*[1-9]/u)
})

test("OPEN-AT-ONCE-7-duo-open: the notice is whole on the right page", async ({
  mock,
  openApp,
}) => {
  const device = { width: 951, height: 669, touch: true, userAgent: IPHONE_UA }
  const { context, page: visit } = await openApp({ ...device, path: "/all" })
  await expect(cards(visit).first()).toBeVisible()
  await visit.close()
  const release = await hold(context, `${mock.url}/**`)
  const page = await context.newPage()
  const session = await context.newCDPSession(page)
  await session.send("Emulation.setSafeAreaInsetsOverride", {
    insets: {
      top: 0,
      topMax: 0,
      left: 0,
      leftMax: 0,
      bottom: 34,
      bottomMax: 34,
      right: 84,
      rightMax: 84,
    },
  })
  await page.goto("/all")
  await expect(notice(page)).toHaveText("Connecting to your server…")
  const { x, width } = await notice(page).boundingBox()
  expect(x).toBeGreaterThanOrEqual(483)
  expect(x + width).toBeLessThanOrEqual(867)
  await release()
})

test("OPEN-AT-ONCE-8-420: the account is asked for again behind the frame", async ({
  mock,
  openApp,
}) => {
  const context = await openBefore(openApp)
  await context.route(`${mock.url}/v1/me`, async (route) => {
    const response = await route.fetch()
    await route.fulfill({ response, json: { ...(await response.json()), username: "renamed" } })
  })
  const page = await context.newPage()
  await page.goto("/")
  const keptName = () =>
    page.evaluate((key) => JSON.parse(localStorage.getItem(key)).user.username, MEMORY)
  await expect.poll(keptName).toBe("renamed")
})
