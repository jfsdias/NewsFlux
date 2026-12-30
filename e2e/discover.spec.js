import { expect, test } from "./support/fixtures.js"

/*
 * DISCOVER — the latest headlines by topic for Brazil and the World (docs/adr/0004). The app reaches
 * the headlines sidecar through the app server's exact-path proxy (the Caddy route), answered by the
 * mock server's stand-in with INVENTED outlets and headlines whose links point at an .invalid host:
 * nothing here can reach Google News, and no scenario opens a headline link. Sources the user
 * follows (feed1/feed2 of the synthetic account, plus one wrapped by an RSS-Bridge URL) are hidden.
 * Follow talks to the mock's Miniflux discovery and subscribe endpoints; no scenario opens a headline
 * or a publisher site.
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
  await expect(failure).toContainText("Your lists are not affected.")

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
  test(`DISCOVER-7-${viewport.width}: phones reach Discover from the Home header; the tab bar keeps its four default tabs`, async ({
    openApp,
  }) => {
    const { page } = await openApp({ path: "/", ...viewport, touch: true })

    const tabs = page.getByTestId("compact-nav-bar").getByRole("button")
    await expect(tabs).toHaveCount(4)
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
    await expect(tabs).toHaveCount(4)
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

    // A headline is never cut: the longest one wraps inside its card, clear of the card's actions.
    const longTitle = `Harbor authority announces a new timetable for the reopening of the main port after extensive repairs to the breakwater, the completion of safety inspections and a public hearing ${"waterfront".repeat(6)}`
    await page.route("**/api/discover/v1/headlines**", async (route) => {
      const response = await route.fetch()
      const data = await response.json()
      for (const item of data.items) {
        item.title = longTitle
      }
      await route.fulfill({ response, json: data })
    })
    await topicChip(page, "Sports").click()
    await expect(rows(page).first().getByRole("link")).toContainText(longTitle)
    await page.evaluate(() => document.fonts.ready)
    const cut = await rows(page).evaluateAll((items) =>
      items.flatMap((row) => {
        const link = row.querySelector(".discover-row-link")
        const text = document.createRange()
        text.selectNodeContents(link.firstChild)
        const title = text.getBoundingClientRect()
        const card = row.getBoundingClientRect()
        const actions = row.querySelector(".discover-row-actions")?.getBoundingClientRect()
        const problems = []
        if (link.scrollHeight > link.clientHeight + 1 || link.scrollWidth > link.clientWidth + 1) {
          problems.push(`cut: ${link.clientHeight}px of ${link.scrollHeight}px`)
        }
        if (title.bottom > card.bottom + 1 || title.right > card.right + 1) {
          problems.push("leaves the card")
        }
        // The actions sit beside the headline, or below it on a narrow screen.
        if (actions && title.right > actions.left + 1 && title.bottom > actions.top + 1) {
          problems.push("runs under the actions")
        }
        return problems
      }),
    )
    expect(cut).toEqual([])
    expect(await noHorizontalOverflow(page)).toBe(true)
    await page.screenshot({ path: `${SHOTS}/long-title-${viewport.width}.png` })
    await page.unrouteAll({ behavior: "wait" })
  })
}

const followPosts = async (mock) => {
  const { posts } = await mock.followState()
  return posts
}
const followButton = (page, source) =>
  page.getByRole("button", { name: `Follow ${source}`, exact: true }).first()
const navBar = (page) => page.getByTestId("compact-nav-bar")

test("DISCOVER-10: Follow discovers the feed, subscribes into the chosen folder and hides the source", async ({
  mock,
  openApp,
}) => {
  const { page } = await openApp({
    path: "/discover?region=WORLD",
    width: 466,
    height: 678,
    touch: true,
  })
  await expect(rows(page).first()).toBeVisible()
  const inboxBefore = await navBar(page).textContent()

  // Targets are at least 44px and the card keeps its width on a narrow phone.
  const button = followButton(page, "Example News")
  const box = await button.boundingBox()
  expect(box.height).toBeGreaterThanOrEqual(44)
  expect(box.width).toBeGreaterThanOrEqual(44)
  const more = page.getByRole("button", { name: "More actions for Example News" }).first()
  const moreBox = await more.boundingBox()
  expect(moreBox.height).toBeGreaterThanOrEqual(44)
  expect(moreBox.width).toBeGreaterThanOrEqual(44)
  expect(await noHorizontalOverflow(page)).toBe(true)
  await page.screenshot({ path: `${SHOTS}/follow-row-466.png` })

  await button.click()
  const dialog = page.getByRole("dialog", { name: "Subscribe to this source?" })
  await expect(dialog).toContainText("Main feed")
  const folder = dialog.getByRole("combobox", { name: "Folder" })
  await expect(folder).toContainText("Ciência")
  // The dialog fades in; the picture is of the settled dialog.
  await page.waitForTimeout(500)
  await page.screenshot({ path: `${SHOTS}/follow-dialog-466.png` })
  // Nothing is written until the user confirms.
  expect(await followPosts(mock)).toEqual([])
  await folder.click()
  await page.getByRole("option", { name: "Economia" }).click()
  await dialog.getByRole("button", { name: "Follow", exact: true }).click()

  await expect(page.getByText("Following Example News.")).toBeVisible()
  await expect(page.locator('.discover-row[data-source-host="example-news.test"]')).toHaveCount(0)
  expect(await mock.followState()).toEqual({
    discoveries: ["https://www.example-news.test"],
    posts: [{ feed_url: "https://www.example-news.test/rss.xml", category_id: 3, crawler: false }],
  })
  // Discover never touches the Inbox: no entry was changed and the counts are the same.
  expect(await mock.mutations()).toEqual([])
  expect(await navBar(page).textContent()).toBe(inboxBefore)
  await page.screenshot({ path: `${SHOTS}/follow-done-466.png` })

  // The folder is remembered for the next source.
  await followButton(page, "Daily Lantern").click()
  await expect(
    page.getByRole("dialog", { name: "Subscribe to this source?" }).getByRole("combobox", {
      name: "Folder",
    }),
  ).toContainText("Economia")
  await page.getByRole("dialog").getByRole("button", { name: "Cancel" }).click()
  await expect(page.getByRole("dialog")).toHaveCount(0)
  expect(await followPosts(mock)).toHaveLength(1)

  // "Go to source" opens the new feed.
  await page.getByRole("button", { name: "Go to source" }).click()
  await expect(page).toHaveURL(/\/feed\/1000$/)
})

test("DISCOVER-11: several feeds are offered, none preselected, and the chosen one is subscribed", async ({
  mock,
  openApp,
}) => {
  await mock.follow("many")
  const { page } = await openApp({ path: "/discover?region=WORLD", ...DESKTOP })
  await expect(rows(page).first()).toBeVisible()

  await followButton(page, "Daily Lantern").click()
  const dialog = page.getByRole("dialog", { name: "Choose a source" })
  const confirm = dialog.getByRole("button", { name: "Follow", exact: true })
  await expect(confirm).toBeDisabled()
  await dialog.getByText("Everything", { exact: true }).click()
  await expect(confirm).toBeEnabled()
  await confirm.click()

  await expect(page.getByText("Following Daily Lantern.")).toBeVisible()
  expect(await followPosts(mock)).toEqual([
    { feed_url: "https://www.daily-lantern.test/atom.xml", category_id: 4, crawler: false },
  ])
})

test("DISCOVER-12: when no feed is found nothing is added and Open site is offered", async ({
  mock,
  openApp,
}) => {
  await mock.follow("none")
  const { page } = await openApp({ path: "/discover?region=WORLD", ...DESKTOP })
  await expect(rows(page).first()).toBeVisible()

  await followButton(page, "Harbour Courier").click()
  const dialog = page.getByRole("dialog", { name: "No feed address found for this source" })
  await expect(dialog).toContainText("Nothing was added.")
  const site = dialog.getByRole("link", { name: "Open site" })
  await expect(site).toHaveAttribute("href", "https://www.harbour-courier.test")
  await expect(site).toHaveAttribute("target", "_blank")
  await expect(site).toHaveAttribute("rel", "noopener noreferrer")
  await dialog.getByRole("button", { name: "Close", exact: true }).click()
  await expect(dialog).toHaveCount(0)

  expect(await followPosts(mock)).toEqual([])
  expect(await hostsShown(page)).toContain("harbour-courier.test")

  // A discovery failure says so and adds nothing either.
  await mock.follow("error")
  await followButton(page, "Harbour Courier").click()
  await expect(page.getByText("Could not find sources on this site")).toBeVisible()
  expect(await followPosts(mock)).toEqual([])
})

test("DISCOVER-13: Block source hides a source and Settings unblocks it", async ({
  mock,
  openApp,
}) => {
  const { page } = await openApp({ path: "/discover?region=WORLD", ...DESKTOP })
  await expect(rows(page).first()).toBeVisible()
  expect(await hostsShown(page)).toContain("daily-lantern.test")

  await page.getByRole("button", { name: "More actions for Daily Lantern" }).first().click()
  await page.getByRole("menuitem", { name: "Block source" }).click()
  await expect(page.locator('.discover-row[data-source-host="daily-lantern.test"]')).toHaveCount(0)
  expect(
    await page.evaluate(() => JSON.parse(localStorage.getItem("settings")).discoverBlockedSources),
  ).toEqual([{ host: "daily-lantern.test", name: "Daily Lantern" }])

  // Blocking is local: nothing is written to Miniflux, and it survives a reload.
  expect(await mock.mutations()).toEqual([])
  expect(await followPosts(mock)).toEqual([])
  await page.reload()
  await expect(rows(page).first()).toBeVisible()
  expect(await hostsShown(page)).not.toContain("daily-lantern.test")

  await page.getByRole("button", { name: "More actions for Harbour Courier" }).first().click()
  await page.getByRole("menuitem", { name: "Block source" }).click()

  await page.getByTestId("medium-navigation-rail").getByRole("button", { name: "Settings" }).click()
  const dialog = page.getByRole("dialog")
  await dialog.getByRole("tab", { name: "Discover", exact: true }).click()
  const blocked = dialog.getByRole("list", { name: "Blocked sources" })
  await expect(blocked).toContainText("Daily Lantern")
  await blocked.getByRole("button", { name: "Unblock Daily Lantern" }).click()
  // The pressed button leaves with its row; focus goes to the one that takes its place.
  await expect(blocked.getByRole("button", { name: "Unblock Harbour Courier" })).toBeFocused()
  await page.keyboard.press("Enter")
  await expect(dialog.getByText("No blocked sources.")).toBeVisible()
  // The last row is gone: focus is on the message, not on <body>, so Escape still closes Settings.
  await expect(dialog.getByText("No blocked sources.")).toBeFocused()
  await page.keyboard.press("Escape")
  await expect(dialog).toHaveCount(0)
  await expect.poll(() => hostsShown(page)).toContain("daily-lantern.test")
})

test("DISCOVER-14: auto refresh reloads on its interval only while the page is visible", async ({
  mock,
  openApp,
}) => {
  const { page } = await openApp({
    path: null,
    ...DESKTOP,
    settings: { discoverAutoRefresh: true, discoverRefreshMinutes: 30 },
  })
  await page.addInitScript(() => {
    Object.defineProperty(document, "visibilityState", {
      configurable: true,
      get: () => (globalThis.__discoverHidden ? "hidden" : "visible"),
    })
  })
  await page.clock.install()
  await page.goto("/discover")
  await expect(rows(page).first()).toBeVisible()
  const requests = async () => {
    const { length } = await mock.discoverRequests()
    return length
  }
  expect(await requests()).toBe(1)
  const setHidden = (hidden) =>
    page.evaluate((value) => {
      globalThis.__discoverHidden = value
      document.dispatchEvent(new Event("visibilitychange"))
    }, hidden)

  // Visible: one interval later the headlines reload.
  await page.clock.fastForward(29 * 60_000)
  expect(await requests()).toBe(1)
  await page.clock.fastForward(2 * 60_000)
  await expect.poll(requests).toBe(2)

  // Hidden: time passes and nothing is requested.
  await setHidden(true)
  await page.clock.fastForward(95 * 60_000)
  await page.waitForTimeout(300)
  expect(await requests()).toBe(2)

  // Shown again after more than an interval: it refreshes at once, then keeps its interval.
  await setHidden(false)
  await expect.poll(requests).toBe(3)
  // The next interval is armed only once this load settles, and it counts from that moment. Jumping
  // the fake clock while the response is still in flight skips past the timer that was never armed,
  // so wait for the refresh button to leave its loading state first.
  await expect(page.getByRole("button", { name: "Refresh headlines" })).not.toHaveClass(
    /arco-btn-loading/,
  )
  await page.clock.fastForward(31 * 60_000)
  await expect.poll(requests).toBe(4)
})

test("DISCOVER-15: with auto refresh off nothing reloads on a timer", async ({ mock, openApp }) => {
  const { page } = await openApp({ path: null, ...DESKTOP })
  await page.clock.install()
  await page.goto("/discover")
  await expect(rows(page).first()).toBeVisible()
  await page.clock.fastForward(3 * 60 * 60_000)
  await page.waitForTimeout(300)
  expect(await mock.discoverRequests()).toHaveLength(1)
})
