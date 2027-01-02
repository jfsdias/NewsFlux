import { cards, entryIds, hitExtent } from "./support/app.js"
import { expect, test } from "./support/fixtures.js"
import { EVERY_LIST_TOOL } from "./support/list-tools.js"
import { heldIn, waitForCopy } from "./support/offline.js"

// Refresh is in More unless the owner chose it for the rail.
const REFRESH_ON_RAIL = { listTools: EVERY_LIST_TOOL }

const authToken = (page) =>
  page.evaluate(() => {
    const raw = localStorage.getItem("auth")
    return raw ? (JSON.parse(raw).token ?? "") : ""
  })

// The list's own notice: the Undo place keeps a status region of its own, empty, on every list.
const staleNotice = (page) => page.locator(".article-list-stale-state[role=status]")

const isArticleEntriesRequest = (url) =>
  url.pathname === "/v1/entries" && url.searchParams.has("limit")

const serverFailures = [
  [
    "F12-1",
    "500",
    "an HTTP 500 from /v1/entries",
    "The server could not load these stories. Please try again.",
  ],
  [
    "F12-2",
    "badjson",
    "malformed JSON from /v1/entries",
    "The server returned an unexpected response.",
  ],
  [
    "F12-3",
    "html200",
    "an HTML page with status 200 (proxy or captive portal)",
    "The server returned an unexpected response.",
  ],
  [
    "F12-4",
    "missing",
    "a JSON body without the entries field",
    "The server returned an unexpected response.",
  ],
]

test.describe("F12 Miniflux failures", () => {
  for (const [id, kind, description, safeMessage] of serverFailures) {
    test(`${id}: ${description} shows feedback, stays usable and recovers`, async ({
      openApp,
      mock,
    }) => {
      const { page, errors } = await openApp({ path: "/" })
      await expect(page.getByText("Highlights").first()).toBeVisible()
      await mock.fault("entries", kind)

      await page.goto("/all")

      await expect(page.getByText(safeMessage).first()).toBeVisible()
      expect(errors).toEqual([])
      // The same failure on a touch screen: Retry's real hit area (box plus any pseudo-element,
      // measured with elementFromPoint) is at least 44px tall.
      const phone = await openApp({ path: "/all", width: 420, height: 912, touch: true })
      await expect(phone.page.getByText(safeMessage).first()).toBeVisible()
      const retryArea = await hitExtent(phone.page.getByRole("button", { name: "Retry" }))
      expect(retryArea.hit.height).toBeGreaterThanOrEqual(44)
      expect(phone.errors).toEqual([])
      await mock.reset()
      await page.getByRole("button", { name: "Retry" }).click()
      await expect(cards(page).first()).toBeVisible()
    })
  }

  test("F12-5: an empty list shows an explicit empty state", async ({ openApp, mock }) => {
    const { page } = await openApp({ path: "/" })
    await expect(page.getByText("Highlights").first()).toBeVisible()
    await mock.fault("entries", "empty")

    await page.goto("/all")

    await expect(page.getByText("No unread stories")).toBeVisible()
  })

  test("F12-6: a 401 clears the session and returns to the login form", async ({
    openApp,
    mock,
  }) => {
    const { context, page } = await openApp({
      path: "/all",
      settings: { ...REFRESH_ON_RAIL, showStatus: "all" },
      // The offline copy, where a change can wait, is only kept under a service worker.
      serviceWorkers: "allow",
    })
    await page.evaluate(() => navigator.serviceWorker.ready)
    await page.reload()
    await expect(cards(page).first()).toBeVisible()
    await waitForCopy(page)
    // A story is opened, and so read, while changes do not get through.
    const changes = `${mock.url}/v1/entries`
    await context.route(changes, (route) =>
      route.request().method() === "PUT" ? route.abort("connectionrefused") : route.fallback(),
    )
    const entryId = Number(await cards(page).nth(2).getAttribute("data-entry-id"))
    await cards(page).nth(2).click()
    await expect.poll(() => heldIn(page, "actions")).toBe(1)
    await page.goBack()
    await mock.fault("entries", "401")

    await page.getByRole("button", { name: "Refresh" }).first().click()

    await expect(page).toHaveURL(/\/login$/)
    await expect(cards(page)).toHaveCount(0)
    expect(await authToken(page)).toBe("")
    // The articles are gone; the change that never got through is not.
    await expect.poll(() => heldIn(page, "entries")).toBe(0)
    expect(await heldIn(page, "actions")).toBe(1)
    expect(await mock.readIds()).not.toContain(entryId)

    await context.unroute(changes)
    await mock.fault("entries", "ok")
    await page.getByLabel("Server address").fill(mock.url)
    await page.getByLabel("API token").fill("e2e-token")
    await page.getByRole("button", { name: "Login", exact: true }).click()

    await expect(cards(page).first()).toBeVisible()
    await expect.poll(() => mock.readIds()).toContain(entryId)
    await expect.poll(() => heldIn(page, "actions")).toBe(0)
  })

  test("F12-7: duplicated entries in a response do not produce duplicated cards", async ({
    openApp,
    mock,
  }) => {
    const { page } = await openApp({ path: "/" })
    await expect(page.getByText("Highlights").first()).toBeVisible()
    await mock.fault("entries", "dup")

    await page.goto("/all")
    await expect(cards(page).first()).toBeVisible()

    const ids = await entryIds(page)
    expect(new Set(ids).size).toBe(ids.length)
  })

  test("F12-8: null titles and contents do not break the list", async ({ openApp, mock }) => {
    const { page, errors } = await openApp({ path: "/" })
    await expect(page.getByText("Highlights").first()).toBeVisible()
    await mock.fault("entries", "nullcontent")

    await page.goto("/all")

    await expect(cards(page).first()).toBeVisible()
    expect(await cards(page).count()).toBeGreaterThanOrEqual(3)
    expect(errors).toEqual([])
  })

  test("F12-9: a slow backend shows a loading state and then the content", async ({
    openApp,
    mock,
  }) => {
    const { page } = await openApp({ path: "/" })
    await expect(page.getByText("Highlights").first()).toBeVisible()
    await mock.fault("entries", "slow")

    await page.goto("/all", { waitUntil: "commit" })

    await expect(
      page.locator("[class*=loading], [class*=skeleton], [aria-busy=true]").first(),
    ).toBeAttached()
    expect(await cards(page).count()).toBe(0)
    await expect(cards(page).first()).toBeVisible({ timeout: 20_000 })
  })

  test("F12-10: losing the connection to Miniflux while refreshing signals the error and recovers", async ({
    openApp,
    mock,
  }) => {
    const { context, page } = await openApp({ path: "/all", settings: REFRESH_ON_RAIL })
    await expect(cards(page).first()).toBeVisible()
    const loadedIds = await entryIds(page)

    // Only the Miniflux origin becomes unreachable; the application's own files keep loading, so
    // the scenario does not depend on which lazy chunks were fetched before the outage.
    await context.route(`${mock.url}/**`, (route) => route.abort("connectionfailed"))
    await page.getByRole("button", { name: "Refresh" }).first().click()
    await expect(staleNotice(page)).toContainText(
      "Could not refresh. Showing the stories already loaded.",
    )
    // The notice moves the magazine's cover, and more of the same list is then drawn under it: the
    // stories already loaded are all there, first and in the same order.
    const keptIds = await entryIds(page)
    expect(keptIds.slice(0, loadedIds.length)).toEqual(loadedIds)
    expect(await page.getByRole("alert").count()).toBe(0)

    await context.unroute(`${mock.url}/**`)
    await page.getByRole("button", { name: "Retry" }).click()
    await expect(cards(page).first()).toBeVisible()
  })

  test("F12-10b: a failed Refresh keeps the already loaded list and offers accessible Retry", async ({
    openApp,
    mock,
  }) => {
    const { context, page } = await openApp({ path: "/all", settings: REFRESH_ON_RAIL })
    await expect(cards(page).first()).toBeVisible()
    const loadedIds = await entryIds(page)
    const loadedCount = await cards(page).count()
    const mutationsBefore = await mock.mutations()
    const mutationCount = mutationsBefore.length
    const refreshButton = page.getByRole("button", { name: "Refresh" }).first()
    let releaseRefresh
    let markRefreshStarted
    const refreshStarted = new Promise((resolve) => {
      markRefreshStarted = resolve
    })
    const refreshGate = new Promise((resolve) => {
      releaseRefresh = resolve
    })
    let refreshResponseCount = 0

    await context.route(isArticleEntriesRequest, async (route) => {
      refreshResponseCount += 1
      if (refreshResponseCount > 1) {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            total: 151,
            entries: [{ id: 0, title: "Malformed refresh entry", content: null }],
          }),
        })
        return
      }
      markRefreshStarted()
      await refreshGate
      await route.fulfill({
        status: 500,
        contentType: "application/json",
        body: JSON.stringify({ error_message: "synthetic refresh failure" }),
      })
    })

    await refreshButton.focus()
    await refreshButton.press("Enter")
    await refreshStarted

    expect(await entryIds(page), "the committed list remains visible while refreshing").toEqual(
      loadedIds,
    )
    await expect(page.getByRole("button", { name: "Refresh" }).first()).toBeFocused()

    releaseRefresh()
    await expect(staleNotice(page)).toContainText(
      "Could not refresh. Showing the stories already loaded.",
    )
    // As above: more of the loaded list may be drawn, never less of it, and nothing of the answer
    // that failed.
    expect(await cards(page).count()).toBeGreaterThanOrEqual(loadedCount)
    const keptIds = await entryIds(page)
    expect(keptIds.slice(0, loadedIds.length)).toEqual(loadedIds)
    expect(keptIds).not.toContain(0)
    const mutationsAfterRefresh = await mock.mutations()
    expect(mutationsAfterRefresh.length).toBe(mutationCount)
    await expect(page.getByRole("alert")).toHaveCount(0)

    await refreshButton.click()
    await expect(staleNotice(page)).toContainText(
      "Could not refresh. Showing the stories already loaded.",
    )
    const idsAfterMalformed = await entryIds(page)
    expect(
      idsAfterMalformed.slice(0, loadedIds.length),
      "malformed HTTP 200 keeps the committed list",
    ).toEqual(loadedIds)
    expect(idsAfterMalformed).not.toContain(0)
    expect(await mock.mutations()).toHaveLength(mutationCount)

    await context.unroute(isArticleEntriesRequest)
    const staleCard = cards(page).first()
    const staleEntryId = Number(await staleCard.getAttribute("data-entry-id"))
    await mock.fault("status-mutation", "500")
    await staleCard.click({ button: "right" })
    await page.getByText("Mark as read", { exact: true }).click()
    await expect
      .poll(() => mock.mutations())
      .toContainEqual({
        entryIds: [staleEntryId],
        status: "read",
        outcome: "rejected",
      })
    await expect(page.locator(`a.article-entry[data-entry-id="${staleEntryId}"]`)).toHaveClass(
      /unread/,
    )
    await mock.fault("status-mutation", "ok")

    await context.unrouteAll()
    await mock.inject(1)
    const retryButton = staleNotice(page).getByRole("button", { name: "Retry" })
    await retryButton.focus()
    await retryButton.press("Enter")
    await expect(cards(page).first()).toHaveAttribute("data-entry-id", /1\d{3}/)
    await expect(staleNotice(page)).toHaveCount(0)
    const mutationsAfterRetry = await mock.mutations()
    expect(mutationsAfterRetry.length).toBe(mutationCount + 1)
  })

  test("F12-11: a 503 at startup shows a gate with Retry that recovers", async ({
    openApp,
    mock,
  }) => {
    await mock.mode("down")
    const { page } = await openApp({ path: "/" })
    await expect(page.getByRole("button", { name: "Retry" })).toBeVisible()

    // On a touch screen the gate's buttons are 44px targets too, and the two enlarged boxes
    // stay in flow, so they cannot overlap each other.
    const phone = await openApp({ path: "/", width: 420, height: 912, touch: true })
    const retryArea = await hitExtent(phone.page.getByRole("button", { name: "Retry" }))
    const logoutArea = await hitExtent(phone.page.getByRole("button", { name: "Logout" }))
    expect(retryArea.hit.height).toBeGreaterThanOrEqual(44)
    expect(logoutArea.hit.height).toBeGreaterThanOrEqual(44)
    expect(retryArea.hit.width).toBeGreaterThanOrEqual(44)
    const retryBox = await phone.page.getByRole("button", { name: "Retry" }).boundingBox()
    const logoutBox = await phone.page.getByRole("button", { name: "Logout" }).boundingBox()
    // The enlarged boxes stay in flow, so they cannot overlap either way.
    const overlap =
      retryBox.x < logoutBox.x + logoutBox.width &&
      logoutBox.x < retryBox.x + retryBox.width &&
      retryBox.y < logoutBox.y + logoutBox.height &&
      logoutBox.y < retryBox.y + retryBox.height
    expect(overlap).toBe(false)
    expect(phone.errors).toEqual([])

    await mock.mode("ok")
    await page.getByRole("button", { name: "Retry" }).click()

    await expect(page.getByText("Highlights").first()).toBeVisible()
  })
})
