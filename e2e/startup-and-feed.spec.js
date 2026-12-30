import { cards, center, entriesRequests, entryIds } from "./support/app.js"
import { expect, test } from "./support/fixtures.js"
import { EVERY_LIST_TOOL } from "./support/list-tools.js"

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

test.describe("F01 Startup", () => {
  test("F01-1: an authenticated cold start opens Home without page errors", async ({
    openApp,
    mock,
  }) => {
    const { page, errors } = await openApp({ path: "/" })

    await expect(page.getByText("Highlights").first()).toBeVisible()
    expect(errors).toEqual([])

    // While the server's version check is still running, the gate says what it is doing in plain
    // words, with no product name in the loading copy.
    const slow = await openApp({ path: "", width: 420, height: 912, touch: true })
    let delayed = 0
    await slow.context.route(`${mock.url}/v1/version`, async (route) => {
      if (delayed >= 1) {
        await route.continue()
        return
      }
      delayed += 1
      const response = await route.fetch()
      await wait(1500)
      await route.fulfill({ response })
    })
    await slow.page.goto("/")
    await expect(slow.page.locator(".compatibility-gate .route-loading-status")).toBeVisible()
    await expect(slow.page.locator(".route-loading-status p")).toHaveText(
      "Connecting to your news server…",
    )
    await slow.context.unroute(`${mock.url}/v1/version`)
    expect(slow.errors).toEqual([])
  })

  test("F01-2: without credentials the app redirects to the login form", async ({ openApp }) => {
    const { page } = await openApp({ path: "/all", authenticated: false })

    await expect(page).toHaveURL(/\/login$/)
    await expect(page.locator("input")).toHaveCount(2)
  })

  test("F01-3: login with an invalid server URL shows an error and starts no session", async ({
    openApp,
  }) => {
    const { page } = await openApp({ path: "/login", authenticated: false })
    const inputs = page.locator("input")

    await inputs.nth(0).fill("localhost:8081")
    await inputs.nth(1).fill("token")
    await page.getByRole("button", { name: "Login", exact: true }).first().click()

    await expect(page).toHaveURL(/\/login$/)
    await expect(page.getByText("Please check your server address and credentials")).toBeVisible()
    const auth = await page.evaluate(() => localStorage.getItem("auth"))
    expect(auth === null || JSON.parse(auth).token === "").toBe(true)
  })
})

test.describe("F02 Feed loading and refresh", () => {
  test("F02-1: the list loads and Refresh requests entries again keeping the list", async ({
    openApp,
    mock,
  }) => {
    const { page } = await openApp({
      path: "/all",
      settings: { listTools: EVERY_LIST_TOOL },
    })
    await expect(cards(page).first()).toBeVisible()
    const before = await entriesRequests(mock)

    await page.getByRole("button", { name: "Refresh" }).first().click()

    await expect.poll(() => entriesRequests(mock)).toBeGreaterThan(before)
    await expect(cards(page).first()).toBeVisible()
    expect(await cards(page).count()).toBeGreaterThanOrEqual(3)
  })

  test("F02-2: [touch] Back to list is tappable while new entries arrive", async ({
    openApp,
    mock,
  }) => {
    const { page } = await openApp({ path: "/all/entry/10", touch: true })
    await expect(page.getByRole("button", { name: "Back to list" }).first()).toBeVisible()
    await mock.inject(3)

    const closeCenter = await center(page.getByRole("button", { name: "Back to list" }).first())
    await page.touchscreen.tap(closeCenter.x, closeCenter.y)
    await expect(page).toHaveURL(/\/all$/)
  })

  test("F02-3: [mouse] new entries while reading keep the article and appear after Refresh", async ({
    openApp,
    mock,
  }) => {
    const { page } = await openApp({
      path: "/all/entry/10",
      settings: { listTools: EVERY_LIST_TOOL },
    })
    await expect(page.getByRole("button", { name: "Back to list" }).first()).toBeVisible()
    await mock.inject(3)

    await expect(page).toHaveURL(/\/all\/entry\/10$/)
    await expect(page.getByText("Notícia 10").first()).toBeVisible()
    await page.getByRole("button", { name: "Back to list" }).first().click()
    await expect(page).toHaveURL(/\/all$/)
    await page.getByRole("button", { name: "Refresh" }).first().click()
    await expect(page.getByText("NOVA").first()).toBeVisible()
  })
})

test.describe("F03 Categories and feeds", () => {
  test("F03-1: /category/1 lists only entries of that category", async ({ openApp, mock }) => {
    const { page } = await openApp({ path: "/category/1" })
    await expect(cards(page).first()).toBeVisible()

    const shown = await entryIds(page)
    const category = await mock.json("/v1/categories/1/entries?limit=500")
    const expected = new Set(category.entries.map(({ id }) => id))

    expect(shown.length).toBeGreaterThan(0)
    expect(shown.filter((id) => !expected.has(id))).toEqual([])
  })

  test("F03-2: /feed/2 lists only entries of that feed", async ({ openApp }) => {
    const { page } = await openApp({ path: "/feed/2" })
    await expect(cards(page).first()).toBeVisible()

    const labels = await cards(page).evaluateAll((links) =>
      links.map((link) => link.getAttribute("aria-label")),
    )

    expect(labels.length).toBeGreaterThan(0)
    expect(labels.filter((label) => !label.includes("Beta Mundo"))).toEqual([])
  })
})
