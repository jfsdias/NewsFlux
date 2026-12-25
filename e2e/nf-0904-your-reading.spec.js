import { readFile } from "node:fs/promises"

import { cards } from "./support/app.js"
import { expect, test } from "./support/fixtures.js"

/*
 * NF-0904 "Your reading" — synthetic E2E contract (ADR 0002, NF-E08)
 *
 * The page reads GET /v1/affinity only while learning is on, shows per-source totals, state and
 * reason in a compact list that fits phone and foldable widths, and exports the aggregates as
 * JSON. The reading-signals service is mocked with page.route; Miniflux is the synthetic mock.
 */

const SIGNALS = "**/api/reading-signals/**"
const PHONE = { width: 390, height: 844, touch: true }
const FOLDABLE = { width: 884, height: 1104 }
const ON = { provisionedApiKey: true, settings: { learnFromReading: true } }
const EXPORT_ROW_KEYS = ["day", "feed_id", "impressions", "opens", "read_to_end", "stars"]

const source = (feedId, state, affinity, impressions, opens, readToEnd) => ({
  feed_id: feedId,
  decayed_impressions: impressions,
  decayed_opens: opens,
  decayed_read_to_end: readToEnd,
  decayed_stars: 0,
  affinity,
  read_to_end_rate: opens ? readToEnd / opens : null,
  state,
  weight: 1,
  reason: "service text",
})

const AFFINITY = {
  half_life_days: 30,
  account_open_rate: 0.3,
  sources: [
    source(1, "preferred", 0.62, 40, 25, 11),
    source(2, "neutral", 0.3, 40, 12, 5),
    source(3, "rarely_opened", 0.1, 60, 3, 1),
    source(4, "learning", 0.28, 8, 2, 0),
    source(9999, "neutral", 0.29, 33, 10, 4),
  ],
}
const EXPORT = {
  schema: 1,
  rows: [
    { feed_id: 1, day: "2026-11-28", impressions: 12, opens: 5, read_to_end: 2, stars: 1 },
    { feed_id: 2, day: "2026-11-29", impressions: 7, opens: 1, read_to_end: 0, stars: 0 },
  ],
}

const json = (route, body, status = 200) =>
  route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) })

const mockService = async (page, { affinity = AFFINITY, affinityStatus = 200 } = {}) => {
  const paths = []
  await page.route(SIGNALS, async (route) => {
    const { pathname } = new URL(route.request().url())
    paths.push(pathname)
    if (pathname.endsWith("/healthz")) {
      await json(route, { status: "ok" })
    } else if (pathname.endsWith("/v1/affinity")) {
      await json(route, affinity, affinityStatus)
    } else if (pathname.endsWith("/v1/export")) {
      await json(route, EXPORT)
    } else {
      await json(route, {}, 404)
    }
  })
  return paths
}

const watchSignalRequests = (page) => {
  const paths = []
  page.on("request", (request) => {
    const { pathname } = new URL(request.url())
    if (pathname.startsWith("/api/reading-signals")) {
      paths.push(pathname)
    }
  })
  return paths
}

const openOfflineDataSettings = async (page) => {
  const userMenu = page.getByRole("button", { name: "User menu" })
  const compact = page.viewportSize().width < 600
  if (compact) {
    // Phones keep the account menu on the Sources page of the bottom navigation.
    await page.getByTestId("compact-nav-sources").click()
  } else if (!(await userMenu.isVisible())) {
    // Medium layouts keep it on the Sources page of the rail.
    await page.getByTestId("medium-nav-sources").click()
  }
  await userMenu.click()
  await page.getByRole("menuitem", { name: "Settings", exact: true }).click()
  // Compact Settings is a list of categories; from 820px up the list stays beside the page, as tabs.
  await (
    compact
      ? page.locator('[data-settings-tab-key="offline-data"]')
      : page.getByRole("tab", { name: "Offline & data", exact: true })
  ).click()
}

const hasHorizontalOverflow = (page) =>
  page.evaluate(() => {
    const root = document.documentElement
    const modal = document.querySelector(".arco-modal-content, .arco-drawer-content")
    return (
      root.scrollWidth > root.clientWidth + 1 ||
      (modal ? modal.scrollWidth > modal.clientWidth + 1 : false)
    )
  })

test.describe("NF-0904 your reading", () => {
  test("NF-0904-1: with learning off nothing is requested and the page explains why", async ({
    openApp,
    mock,
  }) => {
    for (const viewport of [PHONE, FOLDABLE]) {
      const { page } = await openApp({ path: null, ...viewport })
      const requests = watchSignalRequests(page)
      await page.goto("/all")
      await openOfflineDataSettings(page)
      await expect(
        page.getByText("Learning is off, so nothing is collected or requested."),
      ).toBeVisible()
      await expect(page.getByRole("button", { name: "Show your reading" })).toBeDisabled()
      await expect(page.getByRole("button", { name: "Export my totals" })).toBeDisabled()
      await page.waitForTimeout(500)
      expect(await hasHorizontalOverflow(page)).toBe(false)
      expect(requests).toEqual([])
      expect(await mock.mutations()).toEqual([])
    }
  })

  for (const viewport of [
    { id: "NF-0904-2", name: "phone 390x844", ...PHONE, onOpen: 1 },
    // Its page is tall enough to show the Data group at once, which reads the affinity when seen.
    { id: "NF-0904-3", name: "foldable 884x1104", ...FOLDABLE, onOpen: 2 },
  ]) {
    test(`${viewport.id}: with learning on, ${viewport.name} lists each source without horizontal overflow`, async ({
      openApp,
      mock,
    }) => {
      const { page } = await openApp({ path: null, ...viewport, ...ON })
      const signalMethods = []
      page.on("request", (request) => {
        if (new URL(request.url()).pathname.startsWith("/api/reading-signals")) {
          signalMethods.push(request.method())
        }
      })
      const paths = await mockService(page)
      // Rows the service skipped in earlier batches (kept as counts on this device).
      await page.addInitScript(() =>
        localStorage.setItem(
          "reading-signals-rejected-v1",
          JSON.stringify({ total: 3, reasons: { out_of_range: 2, invalid: 1 } }),
        ),
      )
      await page.goto("/all")
      const feeds = await mock.json("/v1/feeds")
      const names = new Map(feeds.map((feed) => [feed.id, feed.title]))
      await expect(cards(page).first()).toBeVisible()
      await openOfflineDataSettings(page)
      // The Sources page on the way here reads the affinity once (NF-0907); "Your reading"
      // itself reads nothing before "Show your reading" is clicked, even with time to do it.
      await page.waitForTimeout(500)
      expect(paths.filter((path) => path.endsWith("/v1/affinity"))).toHaveLength(viewport.onOpen)

      await page.getByRole("button", { name: "Show your reading" }).click()
      const list = page.getByRole("list", { name: "Sources, most opened first" })
      await expect(list).toBeVisible()
      const rows = list.getByRole("listitem")
      await expect(rows).toHaveCount(5)
      // The Sources page read it once on open and the panel once more; the Data group below it
      // reads it once more for its "Reset learning" count when it scrolls into view, never before.
      const affinityRequests = paths.filter((path) => path.endsWith("/v1/affinity")).length
      expect(affinityRequests).toBeGreaterThanOrEqual(2)
      expect(affinityRequests).toBeLessThanOrEqual(3)

      // Sorted by state (boosted, neutral, rarely opened, learning last), then affinity.
      await expect(rows.nth(0)).toContainText(names.get(1))
      await expect(rows.nth(0)).toContainText("Boosted")
      await expect(rows.nth(0)).toContainText("25 of 40 recent")
      await expect(rows.nth(0)).toContainText("2.1× your average")
      await expect(rows.nth(0)).toContainText(
        "You open more of the stories you see from this source than from your other sources.",
      )
      await expect(rows.nth(1)).toContainText(names.get(2))
      await expect(rows.nth(1)).toContainText("About your average")
      await expect(rows.nth(2)).toContainText("Removed source")
      await expect(rows.nth(3)).toContainText(names.get(3))
      await expect(rows.nth(3)).toContainText("Rarely opened")
      await expect(rows.nth(3)).toContainText("0.3× your average")
      await expect(rows.nth(4)).toContainText(names.get(4))
      await expect(rows.nth(4)).toContainText("Learning")
      await expect(rows.nth(4)).toContainText("Still learning")
      await expect(rows.nth(4)).toContainText("8 of 20 stories seen so far")
      await expect(rows.nth(4)).toContainText("Not enough reading yet to learn about this source.")
      await expect(
        page.getByText(
          "Recent reading counts more: what you read counts half as much after 30 days.",
        ),
      ).toContainText("at least 20 stories seen")
      await expect(
        page.getByText(
          "Some recent readings were not counted (2 outside the accepted dates, 1 not valid). No action is needed.",
        ),
      ).toBeVisible()

      expect(await hasHorizontalOverflow(page)).toBe(false)
      for (const name of ["Hide your reading", "Export my totals"]) {
        const box = await page.getByRole("button", { name }).boundingBox()
        expect(box.height).toBeGreaterThanOrEqual(44)
        expect(box.width).toBeGreaterThanOrEqual(44)
      }
      const rowBoxes = await rows.evaluateAll((items) =>
        items.map((item) => {
          const rect = item.getBoundingClientRect()
          return { left: rect.left, right: rect.right }
        }),
      )
      for (const box of rowBoxes) {
        expect(box.left).toBeGreaterThanOrEqual(0)
        expect(box.right).toBeLessThanOrEqual(viewport.width)
      }
      expect(signalMethods.length).toBeGreaterThan(0)
      expect(signalMethods.every((method) => method === "GET")).toBe(true)
      expect(await mock.mutations()).toEqual([])
    })
  }

  test("NF-0904-4: an empty response shows the first-run message", async ({ openApp, mock }) => {
    for (const viewport of [PHONE, FOLDABLE]) {
      const { page } = await openApp({ path: "/all", ...viewport, ...ON })
      await mockService(page, {
        affinity: { half_life_days: 30, account_open_rate: 0, sources: [] },
      })
      await openOfflineDataSettings(page)
      await page.getByRole("button", { name: "Show your reading" }).click()
      await expect(
        page.getByText("No data yet — learning starts after you browse with learning on."),
      ).toBeVisible()
      expect(await hasHorizontalOverflow(page)).toBe(false)
      expect(await mock.mutations()).toEqual([])
    }
  })

  test("NF-0904-5: a service error is shown without breaking Settings", async ({ openApp }) => {
    const { page } = await openApp({ path: "/all", ...PHONE, ...ON })
    await mockService(page, { affinity: { error: "boom" }, affinityStatus: 500 })
    await openOfflineDataSettings(page)
    await page.getByRole("button", { name: "Show your reading" }).click()
    await expect(page.getByRole("alert")).toContainText(
      "Your reading could not be loaded right now.",
    )
    const toggle = page.getByRole("switch", { name: "Learn from my reading" })
    await expect(toggle).toBeChecked()
    await expect(page.getByRole("button", { name: "Reset learning" }).first()).toBeVisible()
    // Back to the category list, then open another page.
    await page.getByRole("button", { name: "Back to Settings" }).click()
    await page.locator('[data-settings-tab-key="appearance"]').click()
    await expect(page.getByRole("heading", { name: "Appearance", level: 1 })).toBeFocused()
  })

  test("NF-0904-6: export downloads only aggregate fields and never writes to Miniflux", async ({
    openApp,
    mock,
  }) => {
    const { page } = await openApp({ path: "/all", ...FOLDABLE, ...ON })
    await mockService(page)
    await openOfflineDataSettings(page)
    const downloadPromise = page.waitForEvent("download")
    await page.getByRole("button", { name: "Export my totals" }).click()
    const download = await downloadPromise
    expect(download.suggestedFilename()).toMatch(
      /^newsflux-reading-signals-\d{4}-\d{2}-\d{2}\.json$/,
    )
    const body = JSON.parse(await readFile(await download.path(), "utf8"))
    expect(Object.keys(body).toSorted()).toEqual(["rows", "schema"])
    expect(body.rows).toHaveLength(2)
    for (const row of body.rows) {
      expect(Object.keys(row).toSorted()).toEqual(EXPORT_ROW_KEYS)
    }
    expect(await mock.mutations()).toEqual([])
  })

  for (const scheme of ["light", "dark"]) {
    test(`NF-0904-7-${scheme}: the meter shows the open rate relative to your average with soft state pills`, async ({
      openApp,
      mock,
    }) => {
      const { page } = await openApp({
        path: "/all",
        ...PHONE,
        ...ON,
        settings: { learnFromReading: true, themeMode: scheme },
      })
      await mockService(page)
      const feeds = await mock.json("/v1/feeds")
      const names = new Map(feeds.map((feed) => [feed.id, feed.title]))
      await openOfflineDataSettings(page)
      await page.getByRole("button", { name: "Show your reading" }).click()
      const rows = page
        .getByRole("list", { name: "Sources, most opened first" })
        .getByRole("listitem")
      await expect(rows).toHaveCount(5)

      // Relative meter: 0x to 3x with the average marked, numbers labelled "recent".
      const boosted = rows.nth(0).getByRole("meter")
      await expect(boosted).toHaveAttribute("aria-valuemax", "3")
      await expect(boosted).toHaveAttribute("aria-valuenow", "2.1")
      await expect(boosted).toHaveAccessibleName(`${names.get(1)}: 2.1× your average`)
      const fill = await rows
        .nth(0)
        .locator(".your-reading-meter__fill")
        .evaluate((element) => ({
          fill: element.getBoundingClientRect().width,
          track: element.parentElement.getBoundingClientRect().width,
        }))
      expect(Math.abs(fill.fill / fill.track - 2.07 / 3)).toBeLessThan(0.02)
      await expect(rows.nth(3).getByRole("meter")).toHaveAttribute("aria-valuenow", "0.3")
      await expect(page.locator(".your-reading-scale")).toContainText("0×")
      await expect(page.locator(".your-reading-scale")).toContainText("3×")
      await expect(rows.nth(0)).not.toContainText("%")

      // Soft pills with text: green, grey, amber and a grey outline for Learning.
      /* eslint-disable unicorn/consistent-function-scoping -- helpers must live inside page.evaluate */
      const pills = await page.evaluate(() => {
        const token = (name) => {
          const probe = document.createElement("span")
          probe.style.color = `var(${name})`
          document.body.append(probe)
          const { color } = getComputedStyle(probe)
          probe.remove()
          return color
        }
        const read = (selector) => {
          const style = getComputedStyle(document.querySelector(selector))
          return { background: style.backgroundColor, color: style.color }
        }
        return {
          boosted: read(".your-reading-pill--boosted"),
          neutral: read(".your-reading-pill--neutral"),
          rarely: read(".your-reading-pill--rarely_opened"),
          learning: read(".your-reading-pill--learning"),
          okBg: token("--nf-ok-bg"),
          okText: token("--nf-ok-text"),
          warnBg: token("--nf-warn-bg"),
          warnText: token("--nf-warn-text"),
          raised: token("--nf-surface-raised"),
        }
      })
      /* eslint-enable unicorn/consistent-function-scoping */
      expect(pills.boosted).toEqual({ background: pills.okBg, color: pills.okText })
      expect(pills.rarely).toEqual({ background: pills.warnBg, color: pills.warnText })
      expect(pills.neutral.background).toBe(pills.raised)
      expect(pills.learning.background).toBe("rgba(0, 0, 0, 0)")
      expect(await hasHorizontalOverflow(page)).toBe(false)
    })
  }
})
