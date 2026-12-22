import { expect, test } from "./support/fixtures.js"

/*
 * NF-0907 "Rarely opened" filter on the Sources page (NF-E08)
 *
 * While "Learn from my reading" is on, the Sources page does one GET of the affinity and shows a
 * neutral "Rarely opened" chip after "Error" when the service flags sources as rarely_opened.
 * Pressed, the list shows only those sources grouped by category, each row's meta line reads
 * "Opened X of Y recent stories", and one short note sits above the groups. Suggest-only: nothing
 * is written to Miniflux and nothing new is stored. The reading-signals service is mocked with
 * page.route; Miniflux is the synthetic mock.
 */

const SIGNALS = "**/api/reading-signals/**"
const IPHONE_AIR = { width: 420, height: 912, touch: true }
const DUO_OPEN = { width: 951, height: 669, touch: true }
const ON = { provisionedApiKey: true, settings: { learnFromReading: true } }
const CREASE_X = 475.5

const source = (feedId, state, affinity, impressions, opens) => ({
  feed_id: feedId,
  decayed_impressions: impressions,
  decayed_opens: opens,
  decayed_read_to_end: 0,
  decayed_stars: 0,
  affinity,
  read_to_end_rate: null,
  state,
  weight: 1,
  reason: "service text",
})

// Two rarely-opened sources in different categories (feed 3 -> Economia, feed 8 -> Ciencia).
const AFFINITY_TWO = {
  half_life_days: 30,
  account_open_rate: 0.3,
  sources: [
    source(1, "preferred", 0.62, 40, 25),
    source(2, "neutral", 0.3, 40, 12),
    source(3, "rarely_opened", 0.1, 60, 3),
    source(8, "rarely_opened", 0.08, 45, 5),
    source(4, "learning", 0.28, 8, 2),
  ],
}

// A single rarely-opened source, for the delete-the-last-one scenario.
const AFFINITY_ONE = {
  half_life_days: 30,
  account_open_rate: 0.3,
  sources: [source(3, "rarely_opened", 0.1, 60, 3), source(1, "preferred", 0.62, 40, 25)],
}

const json = (route, body, status = 200) =>
  route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) })

const mockService = async (page, { affinity = AFFINITY_TWO, affinityStatus = 200 } = {}) => {
  const paths = []
  await page.route(SIGNALS, async (route) => {
    const { pathname } = new URL(route.request().url())
    paths.push(pathname)
    if (pathname.endsWith("/healthz")) {
      await json(route, { status: "ok" })
    } else if (pathname.endsWith("/v1/affinity")) {
      await json(route, affinity, affinityStatus)
    } else {
      await json(route, {}, 404)
    }
  })
  return paths
}

const watchSignalRequests = (page) => {
  const requests = []
  page.on("request", (request) => {
    const { pathname } = new URL(request.url())
    if (pathname.startsWith("/api/reading-signals")) {
      requests.push(`${request.method()} ${pathname}`)
    }
  })
  return requests
}

const hasHorizontalOverflow = (page) =>
  page.evaluate(() => {
    const root = document.documentElement
    const scroller = document.querySelector(".sources-page")
    return (
      root.scrollWidth > root.clientWidth + 1 ||
      (scroller ? scroller.scrollWidth > scroller.clientWidth + 1 : false)
    )
  })

const chip = (page) => page.getByTestId("filter-rarely-opened")
const rows = (page) => page.locator("section.sources-category .sources-feed")
const categories = (page) => page.locator("section.sources-category")
const sourcesCategory = (page, name) =>
  page.locator("section.sources-category").filter({ has: page.getByRole("heading", { name }) })

test.describe("NF-0907 rarely opened sources", () => {
  test("NF-0907-1: with learning off no affinity request is made and no chip is shown", async ({
    openApp,
    mock,
  }) => {
    const { page } = await openApp({ ...IPHONE_AIR, path: null })
    const requests = watchSignalRequests(page)
    await page.goto("/sources")
    await expect(page.getByRole("heading", { name: "Sources", level: 1 })).toBeVisible()
    await expect(page.getByTestId("mode-all")).toBeVisible()
    await expect(chip(page)).toHaveCount(0)
    await expect(page.getByTestId("rarely-opened-note")).toHaveCount(0)
    await page.waitForTimeout(500)
    expect(requests).toEqual([])
    expect(await mock.mutations()).toEqual([])
  })

  test("NF-0907-2-420: iPhone Air 420x912 shows the chip, the filter, the meta line and the note, with no Miniflux writes", async ({
    openApp,
    mock,
  }) => {
    const { page } = await openApp({ ...IPHONE_AIR, ...ON, path: null })
    const paths = await mockService(page)
    const requests = watchSignalRequests(page)
    await page.goto("/sources")
    await expect(page.getByRole("heading", { name: "Sources", level: 1 })).toBeVisible()

    // One GET of the affinity while the page is open; nothing else.
    await expect(chip(page)).toBeVisible()
    await expect(chip(page)).toContainText("Rarely opened")
    await expect(chip(page)).toContainText("2")
    expect(paths).toEqual(["/api/reading-signals/v1/affinity"])
    expect(requests).toEqual(["GET /api/reading-signals/v1/affinity"])

    // Pressed: only the two rarely-opened sources, still grouped by category.
    await chip(page).click()
    await expect(chip(page)).toHaveAttribute("aria-pressed", "true")
    await expect(page.getByTestId("mode-all")).toHaveAttribute("aria-pressed", "false")
    await expect(page.getByTestId("rarely-opened-note")).toBeVisible()
    await expect(page.getByTestId("rarely-opened-note")).toHaveText(
      "You see stories from these sources but rarely open them. Nothing changes unless you change it.",
    )
    await expect(rows(page)).toHaveCount(2)
    await expect(categories(page)).toHaveCount(2)
    await expect(sourcesCategory(page, "Economia")).toHaveCount(1)
    await expect(sourcesCategory(page, "Ciência")).toHaveCount(1)

    const gama = rows(page).filter({ hasText: "Gama Econ" })
    const theta = rows(page).filter({ hasText: "Theta Lab" })
    await expect(gama).toHaveCount(1)
    await expect(theta).toHaveCount(1)
    // The meta line is the opened-of-seen counts, not the update age; the row menu stays.
    await expect(gama.locator(".sources-feed-meta")).toHaveText("Opened 3 of 60 recent stories")
    await expect(theta.locator(".sources-feed-meta")).toHaveText("Opened 5 of 45 recent stories")
    await expect(gama.getByRole("button", { name: "Actions for Gama Econ" })).toBeVisible()

    // Combined with search: a query matching only one of them leaves one row.
    await page.getByTestId("source-search").fill("theta")
    await expect(rows(page)).toHaveCount(1)
    await expect(rows(page).first()).toContainText("Theta Lab")
    await page.getByTestId("source-search").fill("")
    await expect(rows(page)).toHaveCount(2)

    // Coming back with a slow service: the chip is there before the new answer, so it never appears
    // late and pushes the list down under the finger.
    await page.getByTestId("mode-all").click()
    await page.getByTestId("compact-nav-home").click()
    await expect(page.getByTestId("sources-page")).toHaveCount(0)
    let release
    const held = new Promise((resolve) => {
      release = resolve
    })
    await page.route("**/api/reading-signals/v1/affinity", async (route) => {
      await held
      await route.fallback()
    })
    await page.getByTestId("compact-nav-sources").click()
    await expect(categories(page).first()).toBeVisible()
    await expect(chip(page)).toContainText("2")
    const before = await categories(page).first().boundingBox()
    const answered = page.waitForResponse("**/api/reading-signals/v1/affinity")
    release()
    await answered
    await expect(chip(page)).toContainText("2")
    const after = await categories(page).first().boundingBox()
    expect(after.y).toBe(before.y)

    expect(await hasHorizontalOverflow(page)).toBe(false)
    expect(await mock.mutations()).toEqual([])
  })

  test("NF-0907-3: a service error leaves the page working with no chip", async ({
    openApp,
    mock,
  }) => {
    const { page } = await openApp({ ...IPHONE_AIR, ...ON, path: null })
    await mockService(page, { affinity: { error: "boom" }, affinityStatus: 500 })
    await page.goto("/sources")
    await expect(page.getByRole("heading", { name: "Sources", level: 1 })).toBeVisible()
    await expect(categories(page)).toHaveCount(4)
    await expect(page.getByTestId("mode-all")).toHaveAttribute("aria-pressed", "true")
    await expect(chip(page)).toHaveCount(0)
    await expect(page.getByTestId("rarely-opened-note")).toHaveCount(0)
    await expect(rows(page)).toHaveCount(8)
    expect(await hasHorizontalOverflow(page)).toBe(false)
    expect(await mock.mutations()).toEqual([])
  })

  test("NF-0907-4-951: Duo open 951x669 keeps the chip target at least 44px and nothing crosses the crease beyond the other chips", async ({
    openApp,
    mock,
  }) => {
    const { page } = await openApp({ ...DUO_OPEN, ...ON, path: null })
    // The Duo open's two segments, so the page lays out around the crease at x=475.5 (the same
    // stand-in NF-0503-DUO-OPEN-FOLD uses).
    await page.addInitScript(() => {
      Object.defineProperty(globalThis, "viewport", {
        configurable: true,
        value: {
          segments: [
            new DOMRect(0, 0, 460, globalThis.innerHeight),
            new DOMRect(491, 0, 460, globalThis.innerHeight),
          ],
        },
      })
    })
    await mockService(page)
    await page.goto("/sources")
    await expect(page.getByRole("heading", { name: "Sources", level: 1 })).toBeVisible()
    await expect(page.locator(".app")).toHaveAttribute("data-book-fold", "segments")
    await chip(page).click()
    await expect(chip(page)).toHaveAttribute("aria-pressed", "true")
    await expect(rows(page)).toHaveCount(2)
    await expect(page.getByTestId("rarely-opened-note")).toBeVisible()

    expect(await hasHorizontalOverflow(page)).toBe(false)
    const chipBox = await chip(page).boundingBox()
    expect(chipBox.height).toBeGreaterThanOrEqual(44)

    // How far past x=475.5 each element reaches when it straddles the crease. The rarely chip,
    // the note and the rows' text may cross no further than the page already lets the other
    // chips cross.
    const crossings = await page.evaluate((creaseX) => {
      const reach = (element) => {
        const rect = element.getBoundingClientRect()
        return rect.left < creaseX && rect.right > creaseX ? rect.right - creaseX : 0
      }
      const others = [...document.querySelectorAll(".sources-chip")]
        .filter((element) => element.dataset.testid !== "filter-rarely-opened")
        .map((element) => reach(element))
      return {
        others: others.length > 0 ? Math.max(...others) : 0,
        rarelyChip: reach(document.querySelector('[data-testid="filter-rarely-opened"]')),
        note: reach(document.querySelector(".sources-rarely-note")),
        rowText: Math.max(
          0,
          ...[...document.querySelectorAll(".sources-feed-title, .sources-feed-meta")].map(
            (element) => reach(element),
          ),
        ),
      }
    }, CREASE_X)
    expect(crossings.rarelyChip).toBeLessThanOrEqual(crossings.others + 1)
    expect(crossings.note).toBeLessThanOrEqual(crossings.others + 1)
    expect(crossings.rowText).toBeLessThanOrEqual(crossings.others + 1)
    expect(await mock.mutations()).toEqual([])
  })

  test("NF-0907-5: deleting the last source in the filter through the row menu returns the page to All", async ({
    openApp,
    mock,
  }) => {
    const { page } = await openApp({ ...IPHONE_AIR, ...ON, path: null })
    await mockService(page, { affinity: AFFINITY_ONE })
    // The synthetic Miniflux has no DELETE route; answer it here like the other delete scenarios.
    await page.route("**/v1/feeds/*", (route) =>
      route.request().method() === "DELETE"
        ? route.fulfill({ status: 204, headers: { "Access-Control-Allow-Origin": "*" } })
        : route.fallback(),
    )
    await page.goto("/sources")
    await expect(page.getByRole("heading", { name: "Sources", level: 1 })).toBeVisible()
    await expect(chip(page)).toBeVisible()
    await expect(chip(page)).toContainText("1")

    await chip(page).click()
    await expect(rows(page)).toHaveCount(1)
    await expect(rows(page).first()).toContainText("Gama Econ")

    await rows(page).getByRole("button", { name: "Actions for Gama Econ" }).click()
    await page.getByRole("menuitem", { name: /Delete source/i }).click()
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "Delete source", exact: true })
      .click()

    // The count fell to zero: the chip is gone and the page falls back to All.
    await expect(chip(page)).toHaveCount(0)
    await expect(page.getByTestId("rarely-opened-note")).toHaveCount(0)
    await expect(page.getByTestId("mode-all")).toHaveAttribute("aria-pressed", "true")
    await expect(rows(page)).toHaveCount(7)
    await expect(rows(page).filter({ hasText: "Gama Econ" })).toHaveCount(0)
    expect(await hasHorizontalOverflow(page)).toBe(false)
  })
})
