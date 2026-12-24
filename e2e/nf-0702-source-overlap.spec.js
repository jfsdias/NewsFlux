import { expect, test } from "./support/fixtures.js"

/*
 * NF-0702 relevance review of the sources: usage and repeated coverage side by side.
 *
 * With "Rarely opened" pressed on the Sources page, each source also says how many of its stories of
 * the last day another source ran. The number comes from the headlines Home already keeps on the
 * device for the panorama: no request, nothing stored, nothing written to Miniflux. Without those
 * headlines the line is not there.
 */

const ON = {
  provisionedApiKey: true,
  settings: { learnFromReading: true, markReadBy: "manually", themeMode: "dark" },
}
const HARBOR = "Harbor authority closes main port after storm damage"
const FERRY = "Ferry fleet adds a third night crossing after the terminal reopens"
const AURORA = "Mountain observatory records the longest aurora in forty winters"
const LIBRARY = "Village library lends garden tools beside the poetry shelves"
const BAKERS = "Bakers revive a forgotten rye recipe from an attic notebook"
const OVERLAP = /^Last 24 h: (\d+) of (\d+) also in others$/u

const rarely = (feedId, impressions, opens) => ({
  feed_id: feedId,
  decayed_impressions: impressions,
  decayed_opens: opens,
  decayed_read_to_end: 0,
  decayed_stars: 0,
  affinity: 0.1,
  read_to_end_rate: null,
  state: "rarely_opened",
  weight: 1,
  reason: "service text",
})
const mockAffinity = (page) =>
  page.route("**/api/reading-signals/**", (route) =>
    route.fulfill({
      json: new URL(route.request().url()).pathname.endsWith("/v1/affinity")
        ? {
            half_life_days: 30,
            account_open_rate: 0.3,
            sources: [rarely(3, 60, 3), rarely(8, 45, 5)],
          }
        : {},
    }),
  )

// Gama Econ (3) repeats two stories of others; Theta Lab (8) has three of its own.
const seed = async (mock) => {
  for (const [title, feed, age] of [
    [HARBOR, 3, 1],
    [HARBOR, 1, 2],
    [FERRY, 3, 3],
    [FERRY, 2, 4],
    [AURORA, 8, 5],
    [LIBRARY, 8, 6],
    [BAKERS, 8, 7],
  ]) {
    await mock.inject(1, { title, feed, age })
  }
}

const chip = (page) => page.getByTestId("filter-rarely-opened")
const row = (page, name) => page.locator(".sources-feed").filter({ hasText: name })
const overlapOf = (page, name) => row(page, name).getByTestId("source-overlap")
const storedHeadlines = (page) =>
  page.evaluate(() => JSON.parse(localStorage.getItem("nf-home-panorama-v1"))?.rows.length ?? 0)

// One line, as the one above it, and with room for numbers of three digits.
const expectOneLine = async (overlap) => {
  const [lineHeight, metaHeight, spare] = await overlap.evaluate((line) => {
    const range = document.createRange()
    range.selectNodeContents(line)
    return [
      line.offsetHeight,
      line.previousElementSibling.offsetHeight,
      line.parentElement.clientWidth - range.getBoundingClientRect().width,
    ]
  })
  expect(lineHeight).toBe(metaHeight)
  expect(spare).toBeGreaterThan(32)
}

for (const [id, width, height] of [
  ["NF-0702-1-420", 420, 912],
  ["NF-0702-1-466", 466, 678],
  ["NF-0702-1-951", 951, 669],
]) {
  test(`${id}: a rarely opened source says how much of its last day other sources also ran`, async ({
    openApp,
    mock,
  }) => {
    await seed(mock)
    const { page, errors } = await openApp({ ...ON, path: null, width, height, touch: true })
    await mockAffinity(page)
    // The browser is "busy" while the test says so: the count waits for an idle moment.
    await page.addInitScript(() => {
      const waiting = []
      const real = globalThis.requestIdleCallback.bind(globalThis)
      globalThis.requestIdleCallback = (callback, options) =>
        globalThis.nfBusy ? waiting.push(callback) : real(callback, options)
      globalThis.nfRest = () => {
        globalThis.nfBusy = false
        for (const callback of waiting.splice(0)) {
          callback({ didTimeout: false, timeRemaining: () => 50 })
        }
      }
    })
    await page.goto("/")
    await expect.poll(() => storedHeadlines(page)).toBeGreaterThan(0)
    await page
      .locator('[data-testid="compact-nav-sources"]:visible, a[href="/sources"]:visible')
      .first()
      .click()
    await expect(chip(page)).toContainText("2")
    await expect(page.getByTestId("source-overlap")).toHaveCount(0)

    const entryRequests = []
    page.on("request", (request) => {
      if (/\/v1\/entries/u.test(request.url())) {
        entryRequests.push(request.url())
      }
    })
    await page.evaluate(() => {
      globalThis.nfBusy = true
    })
    await chip(page).tap()
    // The place of the line is there before the number, so nothing moves when it arrives.
    const gama = overlapOf(page, "Gama Econ")
    await expect(gama).toHaveClass(/is-pending/u)
    await expect(gama).toBeHidden()
    const before = await row(page, "Theta Lab").boundingBox()
    await page.evaluate(() => globalThis.nfRest())
    await expect(gama).toBeVisible()
    expect(await row(page, "Theta Lab").boundingBox()).toEqual(before)

    await expect(gama).toHaveText(OVERLAP)
    const [, repeated, total] = OVERLAP.exec(await gama.textContent())
    expect(Number(repeated)).toBe(2)
    expect(Number(total)).toBeGreaterThanOrEqual(2)
    await expect(overlapOf(page, "Theta Lab")).toHaveText(/^Last 24 h: 0 of /u)
    await expectOneLine(gama)
    await expect(row(page, "Gama Econ").locator(".sources-feed-meta")).toHaveText(
      "Opened 3 of 60 recent stories",
    )
    expect(
      await page.evaluate(() => {
        const scroller = document.querySelector(".sources-page")
        return scroller.scrollWidth > scroller.clientWidth + 1
      }),
    ).toBe(false)

    // Only the filter shows it, and it asked for nothing.
    await page.getByTestId("mode-all").tap()
    await expect(page.getByTestId("source-overlap")).toHaveCount(0)
    expect(entryRequests).toEqual([])
    expect(await mock.mutations()).toEqual([])
    expect(errors).toEqual([])
  })
}

test("NF-0702-2: when the headlines cannot speak for the last day the line is not there", async ({
  openApp,
  mock,
}) => {
  await seed(mock)
  const { page, errors } = await openApp({
    ...ON,
    path: null,
    width: 420,
    height: 912,
    touch: true,
  })
  await mockAffinity(page)
  await page.goto("/")
  await expect.poll(() => storedHeadlines(page)).toBeGreaterThan(0)
  await page.getByTestId("compact-nav-sources").click()
  await chip(page).tap()
  await expect(overlapOf(page, "Gama Econ")).toHaveText(OVERLAP)

  // Presses the filter again with the stored value changed: every press reads it again.
  const stored = await page.evaluate(() => localStorage.getItem("nf-home-panorama-v1"))
  const pressWith = async (value) => {
    await page.getByTestId("mode-all").tap()
    await expect(page.getByTestId("source-overlap")).toHaveCount(0)
    await page.evaluate((text) => localStorage.setItem("nf-home-panorama-v1", text), value)
    await chip(page).tap()
    await expect(row(page, "Gama Econ").locator(".sources-feed-meta")).toHaveText(
      "Opened 3 of 60 recent stories",
    )
  }
  const { account, maxId, rows } = JSON.parse(stored)
  const hoursLater = (hours) =>
    rows.map((entry) => ({
      ...entry,
      published_at: new Date(Date.parse(entry.published_at) - hours * 3_600_000).toISOString(),
    }))
  for (const value of [
    { account: "another-account", maxId, rows },
    { account, maxId, rows: hoursLater(4) },
    { account, maxId, rows, cutAt: Date.now() - 3_600_000 },
  ]) {
    await pressWith(JSON.stringify(value))
    await page.waitForTimeout(700)
    await expect(page.getByTestId("source-overlap")).toHaveCount(0)
  }
  // The same headlines as before bring it back.
  await pressWith(stored)
  await expect(overlapOf(page, "Gama Econ")).toHaveText(OVERLAP)

  // "Home panorama" off, the headlines still on the device: no line, at once and on the next press.
  await page.getByRole("button", { name: "User menu" }).click()
  await page.getByRole("menuitem", { name: "Settings", exact: true }).click()
  const settings = page.getByRole("dialog", { name: "Settings" })
  await settings.locator('[data-settings-tab-key="reading"]').click()
  await settings.getByRole("switch", { name: "Home panorama" }).click()
  // On a phone Settings goes back one page at a time: to its list, then to Sources.
  await page.goBack()
  await expect(settings.getByRole("switch", { name: "Home panorama" })).toBeHidden()
  await page.goBack()
  await expect(settings).toBeHidden()
  await expect(page.getByTestId("source-overlap")).toHaveCount(0)
  await pressWith(stored)
  await page.waitForTimeout(700)
  await expect(page.getByTestId("source-overlap")).toHaveCount(0)

  expect(await mock.mutations()).toEqual([])
  expect(errors).toEqual([])
})

test("NF-0702-3-416: in Portuguese the line is one line on the closed Fold", async ({
  openApp,
  mock,
}) => {
  await seed(mock)
  const { page, errors } = await openApp({
    ...ON,
    settings: { ...ON.settings, language: "pt-BR" },
    path: null,
    width: 416,
    height: 657,
    touch: true,
  })
  await mockAffinity(page)
  await page.goto("/")
  await expect.poll(() => storedHeadlines(page)).toBeGreaterThan(0)
  await page.getByTestId("compact-nav-sources").click()
  await chip(page).tap()
  const gama = overlapOf(page, "Gama Econ")
  await expect(gama).toHaveText(/^24 h: 2 de \d+ também em outras$/u)
  await expectOneLine(gama)
  expect(errors).toEqual([])
})
