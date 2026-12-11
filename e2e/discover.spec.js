import { expect, test } from "./support/fixtures.js"

/*
 * DISCOVER — the latest headlines by topic for Brazil and the World (docs/adr/0004). The app reaches
 * the headlines sidecar through the app server's exact-path proxy (the Caddy route), answered by the
 * mock server's stand-in with INVENTED outlets and headlines whose links point at an .invalid host:
 * nothing here can reach Google News, and no scenario opens a headline link. Sources the user
 * follows (feed1/feed2 of the synthetic account, plus one wrapped by an RSS-Bridge URL) are hidden.
 * The suite builds with VITE_DISCOVER=1 (VITE_DISCOVER=1 vite build ...). The same build also covers the
 * device setting being off; a build without the flag is covered by the unit tests of the build gate and
 * the discover-headlines workflow, which reads READER_DISCOVER back from real production bundles.
 */

const SHOTS = "test-results/discover"
const DESKTOP = { width: 951, height: 669 }

const rows = (page) => page.locator(".discover-row:not(.discover-row--skeleton)")
const hostsShown = (page) =>
  rows(page).evaluateAll((items) => items.map((item) => item.dataset.sourceHost))
const regionButton = (page, name) =>
  page.getByRole("group", { name: "Region" }).getByRole("button", { name, exact: true })
const topicChip = (page, name) =>
  page.getByRole("group", { name: "Topics" }).getByRole("button", { name, exact: true })
const lastRequest = async (mock) => {
  const requests = await mock.discoverRequests()
  return requests.at(-1)
}

// Points synthetic feed 8 at an RSS-Bridge URL wrapping bridged-weekly.test, as a user who follows
// that site through a bridge would have it. The reset after each scenario restores the feed.
const followThroughBridge = (mock) =>
  fetch(`${mock.url}/v1/feeds/8`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      site_url: "https://bridge.example.invalid",
      feed_url:
        "https://bridge.example.invalid/?action=display&bridge=CssSelectorBridge&home_page=https%3A%2F%2Fwww.bridged-weekly.test%2Fnews&format=Atom",
    }),
  })

const noHorizontalOverflow = (page) =>
  page.evaluate(() => {
    const scroller = document.querySelector(".discover-page")
    return scroller.scrollWidth <= scroller.clientWidth
  })

test("DISCOVER-1: Brazil and World switch with their own topics; requests carry the key and enums only", async ({
  mock,
  openApp,
}) => {
  const { page, errors } = await openApp({ path: "/discover", ...DESKTOP })

  await expect(page.getByRole("heading", { level: 1, name: "Discover" })).toBeVisible()
  await expect(regionButton(page, "Brazil")).toHaveAttribute("aria-pressed", "true")
  await expect(topicChip(page, "Top stories")).toHaveAttribute("aria-pressed", "true")
  await expect(rows(page).first()).toBeVisible()
  expect(await lastRequest(mock)).toEqual({
    region: "BR",
    topic: "TOP",
    editions: null,
    apiKey: "e2e-token",
  })
  // Brazil has a National section and no World section; World the other way round.
  await expect(topicChip(page, "National")).toBeVisible()
  await expect(topicChip(page, "World")).toHaveCount(0)

  await regionButton(page, "World").click()
  await expect(regionButton(page, "World")).toHaveAttribute("aria-pressed", "true")
  await expect(topicChip(page, "National")).toHaveCount(0)
  await expect(topicChip(page, "World")).toBeVisible()
  await expect(rows(page).first()).toHaveAttribute("data-source-host", "example-news.test")
  expect(await lastRequest(mock)).toMatchObject({ region: "WORLD", topic: "TOP", editions: "US" })

  await topicChip(page, "Sports").click()
  await expect(topicChip(page, "Sports")).toHaveAttribute("aria-pressed", "true")
  await expect(rows(page).first()).toContainText("SPORTS ·")
  expect(await lastRequest(mock)).toMatchObject({ region: "WORLD", topic: "SPORTS" })
  await expect(page).toHaveURL(/\/discover\?region=WORLD&topic=SPORTS$/)

  // Back to Brazil: Sports exists there too, so the topic is kept.
  await regionButton(page, "Brazil").click()
  await expect(
    page.locator('.discover-row[data-source-host="jornal-exemplo.test"]').first(),
  ).toContainText("SPORTS ·")
  expect(await lastRequest(mock)).toMatchObject({ region: "BR", topic: "SPORTS", editions: null })

  // Discover never writes to Miniflux.
  expect(await mock.mutations()).toEqual([])
  const hits = await mock.requests()
  expect(hits.filter((hit) => !hit.startsWith("GET "))).toEqual([])
  expect(errors).toEqual([])
})

test("DISCOVER-2: followed sources are hidden, including one followed through RSS-Bridge", async ({
  mock,
  openApp,
}) => {
  await followThroughBridge(mock)
  const { page } = await openApp({ path: "/discover?region=WORLD", ...DESKTOP })

  await expect(rows(page).first()).toBeVisible()
  const hosts = await hostsShown(page)
  expect(new Set(hosts)).toEqual(
    new Set(["example-news.test", "daily-lantern.test", "harbour-courier.test"]),
  )
  // feed2.example.invalid is a followed site; bridged-weekly.test is the site an RSS-Bridge feed wraps.
  expect(hosts).not.toContain("feed2.example.invalid")
  expect(hosts).not.toContain("bridged-weekly.test")

  // Each card shows its source and opens the headline in a new tab without an opener or referrer.
  const first = rows(page).first()
  await expect(first.locator(".discover-row-source")).toHaveText("Example News")
  await expect(first.locator(".discover-avatar")).toHaveText("EN")
  const link = first.getByRole("link")
  await expect(link).toHaveAttribute("target", "_blank")
  await expect(link).toHaveAttribute("rel", "noopener noreferrer")
  await expect(link).toHaveAttribute("href", /^https:\/\/news\.example\.invalid\/articles\//)
  await expect(page.getByText("Links open through Google News.")).toBeVisible()
})

test("DISCOVER-3: stale headlines say when they were fetched", async ({ mock, openApp }) => {
  await mock.discover("stale")
  const { page } = await openApp({ path: "/discover", ...DESKTOP })

  await expect(rows(page).first()).toBeVisible()
  await expect(page.getByTestId("discover-stale")).toHaveText(/^Showing headlines from \S/)
})

test("DISCOVER-4: an empty topic says so and points to another one", async ({ mock, openApp }) => {
  await mock.discover("empty")
  const { page } = await openApp({ path: "/discover", ...DESKTOP })

  const empty = page.getByTestId("discover-empty")
  await expect(empty).toContainText("No headlines to show")
  await expect(empty).toContainText("Try another topic.")
  await expect(rows(page)).toHaveCount(0)
})

test("DISCOVER-5: when the headline service fails, the page says so and Try again recovers", async ({
  mock,
  openApp,
}) => {
  await mock.discover("error")
  const { page } = await openApp({ path: "/discover", ...DESKTOP })

  const failure = page.getByTestId("discover-error")
  await expect(failure).toContainText("Headlines are unavailable")
  await expect(failure).toContainText("Your Inbox is not affected.")

  await mock.discover("ok")
  await failure.getByRole("button", { name: "Try again" }).click()
  await expect(rows(page).first()).toBeVisible()
  await expect(failure).toHaveCount(0)
})

test("DISCOVER-6: with Discover off every entry point disappears and /discover goes Home", async ({
  mock,
  openApp,
}) => {
  const off = { discoverEnabled: false }
  const rail = await openApp({ path: "/", ...DESKTOP, settings: off })
  await expect(rail.page.getByTestId("medium-navigation-rail")).toBeVisible()
  await expect(rail.page.getByRole("link", { name: "Discover" })).toHaveCount(0)

  const wide = await openApp({ path: "/", width: 1280, height: 800, settings: off })
  await expect(wide.page.locator("#desktop-sidebar-navigation")).toBeVisible()
  await expect(wide.page.getByRole("link", { name: "Discover" })).toHaveCount(0)

  const phone = await openApp({ path: "/", width: 375, height: 812, touch: true, settings: off })
  await expect(phone.page.getByTestId("compact-nav-bar")).toBeVisible()
  await expect(phone.page.getByTestId("home-header-discover")).toHaveCount(0)

  await phone.page.goto("/discover")
  await expect(phone.page).toHaveURL(/\/$/)
  expect(await mock.discoverRequests()).toEqual([])

  // On, the same three places offer it.
  const on = await openApp({ path: "/", width: 1280, height: 800 })
  await expect(
    on.page.locator("#desktop-sidebar-navigation").getByRole("link", { name: "Discover" }),
  ).toBeVisible()
})

test("DISCOVER-9: Settings > Discover chooses regions, World editions and the master switch", async ({
  mock,
  openApp,
}) => {
  const { page } = await openApp({ path: "/", ...DESKTOP })
  await page.getByTestId("medium-navigation-rail").getByRole("button", { name: "Settings" }).click()
  const dialog = page.getByRole("dialog")
  await dialog.getByRole("tab", { name: "Discover", exact: true }).click()

  const editions = dialog.getByRole("group", { name: "World editions" })
  await editions.getByRole("button", { name: "United Kingdom" }).click()
  await expect(editions.getByRole("button", { name: "United Kingdom" })).toHaveAttribute(
    "aria-pressed",
    "true",
  )
  // The last edition cannot be removed: World always has one.
  await editions.getByRole("button", { name: "United States" }).click()
  await editions.getByRole("button", { name: "United Kingdom" }).click({ force: true })
  await expect(editions.getByRole("button", { name: "United Kingdom" })).toHaveAttribute(
    "aria-pressed",
    "true",
  )
  await editions.getByRole("button", { name: "United States" }).click()
  await expect(editions.getByRole("button", { name: "United States" })).toHaveAttribute(
    "aria-pressed",
    "true",
  )
  await page.keyboard.press("Escape")
  await expect(dialog).toHaveCount(0)

  await page.goto("/discover?region=WORLD")
  await expect(rows(page).first()).toBeVisible()
  expect(await lastRequest(mock)).toMatchObject({ region: "WORLD", editions: "US,GB" })

  // One region left: no region control, and the chips are that region's.
  await page.getByTestId("medium-navigation-rail").getByRole("button", { name: "Settings" }).click()
  await dialog.getByRole("tab", { name: "Discover", exact: true }).click()
  await dialog
    .getByRole("group", { name: "Regions" })
    .getByRole("button", { name: "Brazil" })
    .click()
  await page.keyboard.press("Escape")
  await expect(page.getByRole("group", { name: "Region" })).toHaveCount(0)
  await expect(topicChip(page, "World")).toBeVisible()

  // The master switch removes the entry points; the tab stays so it can be turned back on.
  await page.getByTestId("medium-navigation-rail").getByRole("button", { name: "Settings" }).click()
  await dialog.getByRole("tab", { name: "Discover", exact: true }).click()
  await dialog.getByRole("switch", { name: "Show Discover" }).click()
  await expect(dialog.getByRole("group", { name: "Regions" })).toHaveCount(0)
  await page.keyboard.press("Escape")
  await expect(page.getByRole("link", { name: "Discover" })).toHaveCount(0)
})

for (const viewport of [
  { width: 375, height: 812 },
  { width: 466, height: 678 },
]) {
  test(`DISCOVER-7-${viewport.width}: phones reach Discover from the Home header; the tab bar keeps five tabs`, async ({
    openApp,
  }) => {
    const { page } = await openApp({ path: "/", ...viewport, touch: true })

    const tabs = page.getByTestId("compact-nav-bar").getByRole("button")
    await expect(tabs).toHaveCount(5)
    const entry = page.getByTestId("home-header-discover")
    await expect(entry).toBeVisible()
    await expect(entry).toHaveAccessibleName("Discover")
    const box = await entry.boundingBox()
    expect(box.width).toBeGreaterThanOrEqual(44)
    expect(box.height).toBeGreaterThanOrEqual(44)
    await page.screenshot({ path: `${SHOTS}/compact-home-entry-${viewport.width}.png` })

    await entry.click()
    await expect(page).toHaveURL(/\/discover$/)
    await expect(rows(page).first()).toBeVisible()
    await expect(tabs).toHaveCount(5)
    expect(await noHorizontalOverflow(page)).toBe(true)
    await page.screenshot({ path: `${SHOTS}/compact-discover-${viewport.width}.png` })
  })
}

for (const viewport of [
  { width: 951, height: 669 },
  { width: 678, height: 466 },
  { width: 466, height: 678 },
]) {
  test(`DISCOVER-8-${viewport.width}: dark rows are raised cards on the canvas, text first`, async ({
    openApp,
  }) => {
    const { page } = await openApp({
      path: "/discover?region=WORLD",
      ...viewport,
      touch: viewport.width < 900,
      settings: { themeMode: "dark" },
    })

    await expect(rows(page).first()).toBeVisible()
    await expect(page.getByRole("group", { name: "Topics" })).toBeVisible()
    const look = await rows(page)
      .first()
      .evaluate((row) => {
        const style = getComputedStyle(row)
        const canvas = getComputedStyle(document.querySelector(".discover-page"))
        const title = row.querySelector(".discover-row-link").getBoundingClientRect()
        const avatar = row.querySelector(".discover-avatar").getBoundingClientRect()
        return {
          radius: Number.parseFloat(style.borderTopLeftRadius),
          card: style.backgroundColor,
          canvas: canvas.backgroundColor,
          titleRightOfAvatar: title.left >= avatar.right,
          images: row.querySelectorAll("img").length,
        }
      })
    expect(look.radius).toBe(20)
    expect(look.card).not.toBe(look.canvas)
    expect(look.titleRightOfAvatar).toBe(true)
    expect(look.images).toBe(0)
    expect(await noHorizontalOverflow(page)).toBe(true)
    await page.screenshot({
      path: `${SHOTS}/dark-${viewport.width}x${viewport.height}.png`,
    })
  })
}
