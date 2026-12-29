import { expect, test } from "./support/fixtures.js"

test.use({ essentials: true })

/*
 * NF-0402/NF-0403 — Home coverage metadata on grouped stories.
 *
 * A grouped story shows honest counts ("{s} sources · {a} articles", or "{a} copies" when every
 * member is from one source) instead of "N more", and its disclosure explains why the articles are
 * grouped (by evidence), lists every member with source, full title, relative time and read state,
 * and offers "Show separately" on each non-representative member. Splitting adds the entry to a
 * session-only set, reprojects every Home section at once (the article becomes its own story) and
 * shows the app's Undo toast; Undo restores the group. Nothing here writes to Miniflux, and with
 * "Group stories" off there is no coverage UI at all.
 *
 * Devices (existing profiles): iPhone Air 420x912, iPhone Duo closed 466x678 and Z Fold 8 closed
 * 475x751 get the inline, full-width stacked disclosure; the iPhone Duo open (951x669, fold at
 * x~475) and the Z Fold 8 open (704x933) keep the disclosure inside its pane, and on the Duo open
 * no control intersects x 455-495.
 */

const STORY = "Harbor authority closes main port after storm damage"
const LONG_STORY = `${STORY}: a detailed waterfront report on the closure, the repair works and the reopening timetable ${"with figures and quotes ".repeat(6)}`
// A second invented story, older than Home's first page: three outlets, still inside the last 24 h.
const BAND_STORY = "Ferry fleet adds a third night crossing after the terminal reopens"
const SETTINGS = { markReadBy: "manually" }

// The newest entries of the account: the story lands in Essentials.
const seedNewestStory = async (mock, title = STORY) => {
  for (const [index, feed] of [2, 3, 4].entries()) {
    await mock.inject(1, { title, feed, age: 0 })
  }
}

// Three outlets report one story 30-32 minutes ago; 120 newer single-source entries then push it
// below Home's first page, so the list does not hold it but the panorama band does.
const seedBandStory = async (mock, title = BAND_STORY) => {
  for (const [index, feed] of [2, 3, 4].entries()) {
    await mock.inject(1, { title, feed, age: 30 + index })
  }
  await mock.inject(120)
  await seedNewestStory(mock)
}

// The panorama band of one Home page.
const band = (page) => page.locator("section.home-panorama")
const bandItem = (page, title = BAND_STORY) =>
  band(page).locator(".home-panorama-item").filter({ hasText: title })
const bandTrigger = (page, title = BAND_STORY) =>
  bandItem(page, title).locator("button.home-essentials-sources")

// The panorama requests of a Home load: id-ordered entry pages (no status) and the unread ids of
// the window (published_after on /v1/entries/ids).
const panoramaHits = (hits) =>
  hits.filter(
    (hit) =>
      (hit.startsWith("GET /v1/entries?") &&
        hit.includes("order=id") &&
        hit.includes("published_after") &&
        !hit.includes("status=")) ||
      (hit.startsWith("GET /v1/entries/ids?") && hit.includes("published_after")),
  )

// The panorama hits since a baseline (the mock keeps only the last 60 hits, so this is a multiset
// difference over the panorama hits, not an index slice).
const freshPanoramaHits = async (baseline, requests) => {
  const remaining = new Map()
  for (const hit of baseline) {
    remaining.set(hit, (remaining.get(hit) ?? 0) + 1)
  }
  const fresh = []
  for (const hit of panoramaHits(await requests())) {
    const left = remaining.get(hit) ?? 0
    if (left > 0) {
      remaining.set(hit, left - 1)
    } else {
      fresh.push(hit)
    }
  }
  return fresh
}

const CLOSED_PHONES = [
  { id: "iphone-air", width: 420, height: 912 },
  { id: "duo-closed", width: 466, height: 678 },
  { id: "zfold8-closed", width: 475, height: 751 },
]

// One story reported by three synthetic sources (feeds 2, 3, 4), published minutes apart.
const seedStory = async (mock, title = STORY) => {
  for (const [index, feed] of [2, 3, 4].entries()) {
    await mock.inject(1, { title, feed, age: index + 1 })
  }
}

const storyItem = (page, title = STORY) =>
  page.locator("li.home-essentials-item").filter({ hasText: title })

const storyTrigger = (page, title = STORY) =>
  storyItem(page, title).locator("button.home-essentials-sources")

// Rows below Essentials where a story can reappear as its own row.
const sectionStoryRows = (page, title = STORY) =>
  page.locator("section.home-highlights, .home-article-section").getByText(title, { exact: true })

const CONTROL_SELECTOR = [
  "a[href]",
  "button",
  "input",
  "select",
  "textarea",
  "label",
  "[role=button]",
  "[role=link]",
  "[role=switch]",
  "[role=tab]",
  "[role=checkbox]",
  "[role=radio]",
  "[role=option]",
].join(", ")

// Controls whose box intersects the vertical band [left, right].
const controlsInBand = (page, left, right) =>
  page.locator(CONTROL_SELECTOR).evaluateAll(
    (nodes, band) =>
      nodes
        .map((node) => ({ node, box: node.getBoundingClientRect() }))
        .filter(
          ({ box }) =>
            box.width > 0 &&
            box.height > 0 &&
            box.bottom > 0 &&
            box.top < innerHeight &&
            box.left < band.right - 0.5 &&
            box.right > band.left + 0.5,
        )
        .map(
          ({ node, box }) =>
            `${node.tagName.toLowerCase()} "${(node.getAttribute("aria-label") ?? node.textContent ?? "").trim().slice(0, 40)}" ${Math.round(box.left)}-${Math.round(box.right)}`,
        ),
    { left, right },
  )

test("NF-0402-COVERAGE-DUO-CLOSED: on the closed phones the label counts distinct sources and member titles are fully visible", async ({
  mock,
  openApp,
}) => {
  await seedStory(mock, LONG_STORY)
  for (const device of CLOSED_PHONES) {
    const { page, errors } = await openApp({
      path: "/",
      width: device.width,
      height: device.height,
      touch: true,
      deviceScaleFactor: 3,
      settings: SETTINGS,
    })
    const item = storyItem(page, LONG_STORY)
    await expect(item).toHaveCount(1)
    const trigger = storyTrigger(page, LONG_STORY)
    await expect(trigger).toHaveAttribute("aria-expanded", "false")
    // Honest counts: three distinct sources, three articles — not "+2 more".
    await expect(trigger).toContainText("3 sources · 3 articles")
    // The accessible name carries the same facts as the visible label, plus the action.
    await expect(trigger).toHaveAttribute("aria-label", /3 sources · 3 articles\. Show coverage/u)
    const triggerBox = await trigger.boundingBox()
    expect(triggerBox.height).toBeGreaterThanOrEqual(44)

    await trigger.click()
    await expect(trigger).toHaveAttribute("aria-expanded", "true")
    await expect(trigger).toHaveAttribute("aria-label", /3 sources · 3 articles\. Hide coverage/u)
    await expect(item.locator(".home-coverage-panel")).toBeVisible()
    await expect(item.getByText("Similar headlines published within 24 hours")).toBeVisible()

    // Every member row: source, full title, relative time, read state; the split action on the
    // non-representative ones with a >= 44x44 target.
    const members = item.locator(".home-coverage-member")
    await expect(members).toHaveCount(3)
    await expect(item.locator(".home-coverage-member-time").first()).toBeVisible()
    const splitButtons = item.locator(".home-coverage-split")
    await expect(splitButtons).toHaveCount(2)
    for (const button of await splitButtons.all()) {
      const box = await button.boundingBox()
      expect(box.width, `${device.id}: split target width`).toBeGreaterThanOrEqual(44)
      expect(box.height, `${device.id}: split target height`).toBeGreaterThanOrEqual(44)
    }

    // Full-width stacked rows, titles wrapped whole: never ellipsized, never clamped.
    const layout = await item.locator(".home-coverage-panel").evaluate((panel) => {
      const panelBox = panel.getBoundingClientRect()
      return {
        panel: { left: panelBox.left, right: panelBox.right },
        rows: [...panel.querySelectorAll(".home-coverage-member")].map((node) => {
          const box = node.getBoundingClientRect()
          const title = node.querySelector(".home-essentials-other-title")
          const style = title ? getComputedStyle(title) : null
          return {
            left: box.left,
            right: box.right,
            top: box.top,
            titleFits: title ? title.scrollWidth <= title.clientWidth + 1 : false,
            noEllipsis: style ? style.textOverflow !== "ellipsis" : false,
            noClamp: style ? style.webkitLineClamp === "none" : false,
          }
        }),
      }
    })
    const { rows } = layout
    const tops = rows.map((row) => row.top)
    for (const row of rows) {
      expect(row.titleFits, `${device.id}: member title fits its box`).toBe(true)
      expect(row.noEllipsis, `${device.id}: no ellipsis`).toBe(true)
      expect(row.noClamp, `${device.id}: no line clamp`).toBe(true)
      expect(row.left, `${device.id}: row starts at the pane`).toBeLessThanOrEqual(
        layout.panel.left + 1,
      )
      expect(row.right, `${device.id}: row is full width`).toBeGreaterThanOrEqual(
        layout.panel.right - 1,
      )
    }
    expect([...tops].toSorted((a, b) => a - b)).toEqual(tops) // stacked, in order
    expect(new Set(tops).size, `${device.id}: rows are stacked, not side by side`).toBe(rows.length)
    expect(await mock.mutations()).toEqual([])
    expect(errors).toEqual([])
  }

  // The panorama band: a story of three outlets that Home's list does not hold (120 newer
  // single-source entries pushed it below the first page), while the newest three-outlet story is
  // in Essentials and is not repeated there.
  await mock.reset()
  await seedBandStory(mock)
  {
    const { page, errors } = await openApp({
      path: "/",
      width: 420,
      height: 912,
      touch: true,
      deviceScaleFactor: 3,
      settings: SETTINGS,
    })
    // The Essentials story of the list, once — not in the band.
    await expect(storyItem(page)).toHaveCount(1)
    await expect(bandItem(page, STORY)).toHaveCount(0)

    const section = band(page)
    await expect(section).toBeVisible()
    await expect(section.locator(".home-section-heading")).toHaveText("Panorama")
    await expect(section.locator(".home-section-sub")).toHaveText(
      "Covered by three or more outlets in the last 24 hours",
    )
    const item = bandItem(page)
    await expect(item).toHaveCount(1)
    // Home's list does not hold the story: it appears in no section below the band.
    await expect(sectionStoryRows(page, BAND_STORY)).toHaveCount(0)

    // The full headline, never ellipsized or clamped, with a 44 px target.
    const title = item.locator("a.home-essentials-title")
    const titleLayout = await title.evaluate((node) => {
      const style = getComputedStyle(node)
      const box = node.getBoundingClientRect()
      return {
        fits: node.scrollWidth <= node.clientWidth + 1,
        ellipsis: style.textOverflow,
        clamp: style.webkitLineClamp,
        height: box.height,
      }
    })
    expect(titleLayout.fits).toBe(true)
    expect(titleLayout.ellipsis).not.toBe("ellipsis")
    expect(titleLayout.clamp).toBe("none")
    expect(titleLayout.height).toBeGreaterThanOrEqual(44)

    // The disclosure lists every article of the story.
    const trigger = bandTrigger(page)
    await expect(trigger).toContainText("3 sources · 3 articles")
    await trigger.click()
    await expect(item.locator(".home-coverage-member")).toHaveCount(3)
    const hrefs = await item
      .locator(".home-coverage-member-link")
      .evaluateAll((links) => links.map((link) => link.getAttribute("href")))
    expect(new Set(hrefs).size).toBe(3)
    for (const href of hrefs) {
      expect(href).toMatch(/\/entry\/\d+$/)
    }

    // The first load asked for the whole window (no id cursor).
    const firstHits = await mock.requests()
    expect(panoramaHits(firstHits).length).toBeGreaterThanOrEqual(2) // entries page + ids
    expect(panoramaHits(firstHits).some((hit) => hit.includes("after_entry_id"))).toBe(false)

    // The second Home load (after a reload, so the in-memory throttle is fresh) asks only for the
    // ids after the last one the cache recorded.
    const newest = await mock.json("/v1/entries?order=id&direction=desc&limit=1")
    const maxId = newest.entries[0].id
    await page.reload()
    // The band is there at once, from the cache; the second load follows when the browser is idle.
    await expect(band(page)).toBeVisible()
    await expect
      .poll(async () =>
        panoramaHits(await mock.requests()).some(
          (hit) => hit.startsWith("GET /v1/entries?") && hit.includes(`after_entry_id=${maxId}`),
        ),
      )
      .toBe(true)

    expect(await mock.mutations()).toEqual([])
    expect(errors).toEqual([])

    // Read in the source's own list, then back to Home: the band shows the story as read at once. The server's
    // unread ids are held back, so this can only come from the device.
    await expect(bandItem(page)).toHaveClass(/\bunread\b/)
    await page.route(/\/v1\/entries\/ids\?.*published_after/, () => {})
    // Essentials ranks what was read in its window too, and would take the story from the band.
    await page.route(/\/v1\/entries\?.*status=read/, (route) =>
      route.fulfill({ json: { total: 0, entries: [] } }),
    )
    // One source only, so that Home still has unread stories to show.
    await page.evaluate(() => {
      history.pushState(null, "", "/feed/2")
      dispatchEvent(new PopStateEvent("popstate"))
    })
    await expect(page).toHaveURL(/\/feed\/2$/)
    await page.getByRole("button", { name: "More list options" }).click()
    await page.getByRole("menuitem", { name: "Mark all as read" }).click()
    await expect(
      page.getByRole("button", { name: "Undo", exact: true, disabled: false }),
    ).toBeVisible()
    await page.locator('.compact-nav-items [data-nav-key="home"]').click()
    await expect(bandItem(page)).toHaveClass(/\bread\b/)
  }

  // The five-minute throttle per account, on a fresh Home (new context, empty cache): the first
  // load is cold (no id cursor); a refresh within five minutes asks only for the unread ids of the
  // window, and past five minutes it asks again only for the ids after the cached maxId — a story
  // published since then shows up in the band.
  await mock.reset()
  {
    const {
      page,
      context,
      errors: refreshErrors,
    } = await openApp({
      path: null,
      width: 420,
      height: 912,
      touch: true,
      deviceScaleFactor: 3,
      settings: SETTINGS,
    })
    // A movable clock for the throttle: Date.now() plus an offset the test sets.
    await context.addInitScript(() => {
      globalThis.__nfClockOffset = 0
      const realNow = Date.now.bind(Date)
      Date.now = () => realNow() + (globalThis.__nfClockOffset ?? 0)
    })
    await page.goto("/")
    await expect(page.locator("li.home-essentials-item").first()).toBeVisible()
    // Wait for the cold load to finish: a complete run writes the cache.
    await expect
      .poll(() => page.evaluate(() => localStorage.getItem("nf-home-panorama-v1") !== null))
      .toBe(true)
    const coldCache = await page.evaluate(() =>
      JSON.parse(localStorage.getItem("nf-home-panorama-v1")),
    )
    const coldMaxId = coldCache.maxId

    // Within five minutes: a Home refresh asks only for the unread ids (no entries page).
    const withinBaseline = panoramaHits(await mock.requests())
    await page.evaluate(() => {
      if (document.activeElement instanceof HTMLElement) {
        document.activeElement.blur()
      }
    })
    await page.keyboard.press("r")
    const countFreshHits = async () => {
      const fresh = await freshPanoramaHits(withinBaseline, () => mock.requests())
      return fresh.length
    }
    await expect.poll(countFreshHits).toBeGreaterThanOrEqual(1)
    const withinHits = await freshPanoramaHits(withinBaseline, () => mock.requests())
    expect(withinHits.some((hit) => hit.startsWith("GET /v1/entries?"))).toBe(false)
    expect(
      withinHits.some(
        (hit) => hit.startsWith("GET /v1/entries/ids?") && hit.includes("published_after"),
      ),
    ).toBe(true)

    // Past five minutes: the refresh asks again, only for the ids after the cached maxId, and the
    // story published since then shows up in the band. The story is injected before the 120 newer
    // filler entries (as seedBandStory does) so the mock's positional ids do not collide; all of them
    // sit above the cached maxId, and the filler pushes the story below Home's first page.
    const LATE_STORY =
      "City council approves the riverside cycle plan after a marathon night session"
    for (const [index, feed] of [2, 3, 4].entries()) {
      await mock.inject(1, { title: LATE_STORY, feed, age: 30 + index })
    }
    await mock.inject(120)
    await page.evaluate(() => {
      globalThis.__nfClockOffset = 6 * 60_000
    })
    const lateBaseline = panoramaHits(await mock.requests())
    await page.keyboard.press("r")
    await expect(bandItem(page, LATE_STORY)).toHaveCount(1)
    const lateHits = await freshPanoramaHits(lateBaseline, () => mock.requests())
    expect(
      lateHits.some(
        (hit) => hit.startsWith("GET /v1/entries?") && hit.includes(`after_entry_id=${coldMaxId}`),
      ),
    ).toBe(true)

    expect(await mock.mutations()).toEqual([])
    expect(refreshErrors).toEqual([])
  }
})

test("NF-0403-PROVENANCE: the explanation line matches the evidence the matcher decided", async ({
  mock,
  openApp,
}) => {
  // Headline evidence: the same event under each source's own headline.
  await seedStory(mock)
  {
    const { page, errors } = await openApp({ path: "/", settings: SETTINGS })
    const item = storyItem(page)
    await storyTrigger(page).click()
    await expect(item.locator(".home-coverage-panel")).toContainText(
      "Similar headlines published within 24 hours",
    )
    expect(errors).toEqual([])
  }

  // Duplicate evidence: one link syndicated to two sources; the duplicate setting note appears.
  await mock.reset()
  const wire = "https://wire.example.invalid/harbor-closure"
  await mock.inject(1, { title: STORY, feed: 2, age: 1, url: wire })
  await mock.inject(1, { title: STORY, feed: 5, age: 2, url: wire })
  {
    const { page, errors } = await openApp({ path: "/", settings: SETTINGS })
    const item = storyItem(page)
    await expect(item).toHaveCount(1)
    const trigger = storyTrigger(page)
    await expect(trigger).toContainText("2 sources · 2 articles")
    await trigger.click()
    const panel = item.locator(".home-coverage-panel")
    await expect(panel).toContainText("Copies of the same article")
    await expect(panel).toContainText("Your duplicate setting combines copies")
    expect(errors).toEqual([])
  }

  // Mixed evidence: a syndicated copy plus another source's own report of the same event.
  await mock.reset()
  await mock.inject(1, { title: STORY, feed: 2, age: 1, url: wire })
  await mock.inject(1, { title: STORY, feed: 5, age: 2, url: wire })
  await mock.inject(1, { title: `${STORY} tonight`, feed: 3, age: 3 })
  {
    const { page, errors } = await openApp({ path: "/", settings: SETTINGS })
    const item = storyItem(page)
    await storyTrigger(page).click()
    await expect(item.locator(".home-coverage-panel")).toContainText("Copies and similar headlines")
    expect(errors).toEqual([])
  }
  expect(await mock.mutations()).toEqual([])
})

const overlaps = (a, b) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height

test("NF-0403-SPLIT-UNDO: split shows the article as its own story, Undo restores the group, every original stays reachable", async ({
  mock,
  openApp,
}) => {
  await seedStory(mock)
  const { page, errors } = await openApp({ path: "/", settings: SETTINGS })
  const item = storyItem(page)
  await expect(item).toHaveCount(1)
  const trigger = storyTrigger(page)
  await expect(trigger).toContainText("3 sources · 3 articles")
  await expect(sectionStoryRows(page)).toHaveCount(0)

  await trigger.click()
  // Every original is reachable in the disclosure: the representative plus the two others.
  const hrefs = await item
    .locator(".home-coverage-member-link")
    .evaluateAll((links) => links.map((link) => link.getAttribute("href")))
  expect(new Set(hrefs).size).toBe(3)
  for (const href of hrefs) {
    expect(href).toMatch(/\/entry\/\d+$/)
  }

  // Split one member out for the session.
  const splitButtons = item.locator(".home-coverage-split")
  await expect(splitButtons).toHaveCount(2)
  // Home's header buttons before the offer appears: Search and the buttons after it must not move.
  const header = page.locator(".home-header")
  const headerBoxesBefore = await header.locator("button").evaluateAll((els) =>
    els.map((el) => {
      const box = el.getBoundingClientRect()
      return { height: box.height, width: box.width, x: box.x, y: box.y }
    }),
  )
  await splitButtons.first().click()

  // The app's Undo offer appears in Home's own header, immediately before Search, over no story.
  await expect(page.getByText("Shown separately")).toBeVisible()
  const undo = page.getByRole("button", { name: "Undo", exact: true })
  await expect(undo).toBeVisible()
  const search = header.getByRole("button", { name: "Search", exact: true })
  await expect(search).toBeVisible()
  const undoBox = await undo.boundingBox()
  const searchBox = await search.boundingBox()
  expect(undoBox.x + undoBox.width).toBeLessThanOrEqual(searchBox.x + 1)
  expect(undoBox.y).toBeGreaterThanOrEqual(searchBox.y - 1)
  expect(undoBox.y + undoBox.height).toBeLessThanOrEqual(searchBox.y + searchBox.height + 1)
  const headerBoxesAfter = await header.locator("button:not(.nf-undo-slot)").evaluateAll((els) =>
    els.map((el) => {
      const box = el.getBoundingClientRect()
      return { height: box.height, width: box.width, x: box.x, y: box.y }
    }),
  )
  // The header's own buttons are pixel-identical; the offer only adds itself before Search.
  expect(headerBoxesAfter).toEqual(headerBoxesBefore)
  const storyBoxes = await page.locator("[data-entry-id]").evaluateAll((els) =>
    els.map((el) => {
      const box = el.getBoundingClientRect()
      return { height: box.height, width: box.width, x: box.x, y: box.y }
    }),
  )
  for (const story of storyBoxes) {
    expect(overlaps(undoBox, story), JSON.stringify({ story, undoBox })).toBe(false)
  }

  // The split article is its own story now: one row below Essentials, the group keeps two.
  await expect(sectionStoryRows(page)).toHaveCount(1)
  await expect(item.locator(".home-coverage-member")).toHaveCount(2)
  await expect(trigger).toContainText("2 sources · 2 articles")
  await expect(trigger).toHaveAttribute("aria-label", /2 sources · 2 articles/u)

  // Undo restores the group; every original is still reachable.
  await undo.click()
  await expect(page.getByText("Shown separately")).toHaveCount(0)
  await expect(trigger).toContainText("3 sources · 3 articles")
  await expect(trigger).toHaveAttribute("aria-label", /3 sources · 3 articles/u)
  await expect(item.locator(".home-coverage-member")).toHaveCount(3)
  await expect(sectionStoryRows(page)).toHaveCount(0)
  const restoredHrefs = await item
    .locator(".home-coverage-member-link")
    .evaluateAll((links) => links.map((link) => link.getAttribute("href")))
  expect(new Set(restoredHrefs).size).toBe(3)
  expect(new Set([...restoredHrefs].toSorted())).toEqual(new Set([...hrefs].toSorted()))

  expect(await mock.mutations()).toEqual([])
  expect(errors).toEqual([])

  // The band's "Show separately": the member leaves its story for the session, Undo restores it.
  await mock.reset()
  await seedBandStory(mock)
  {
    const { page, errors: bandErrors } = await openApp({ path: "/", settings: SETTINGS })
    const bandStoryItem = bandItem(page)
    await expect(bandStoryItem).toHaveCount(1)
    const trigger = bandTrigger(page)
    await expect(trigger).toContainText("3 sources · 3 articles")
    await trigger.click()
    await expect(bandStoryItem.locator(".home-coverage-member")).toHaveCount(3)

    await bandStoryItem.locator(".home-coverage-split").first().click()
    await expect(page.getByText("Shown separately")).toBeVisible()
    await expect(trigger).toContainText("2 sources · 2 articles")
    await expect(bandStoryItem.locator(".home-coverage-member")).toHaveCount(2)
    // The story keeps its place; the split member is not loaded, so no section below holds it.
    await expect(sectionStoryRows(page, BAND_STORY)).toHaveCount(0)

    await page.getByRole("button", { name: "Undo", exact: true }).click()
    await expect(trigger).toContainText("3 sources · 3 articles")
    await expect(bandStoryItem.locator(".home-coverage-member")).toHaveCount(3)

    expect(await mock.mutations()).toEqual([])
    expect(bandErrors).toEqual([])
  }
})

test("NF-0403-NO-WRITES: expand, split and undo make zero calls to Miniflux mutation endpoints", async ({
  mock,
  openApp,
}) => {
  await seedStory(mock)
  const { page, errors } = await openApp({ path: "/", settings: SETTINGS })
  const minifluxWrites = []
  page.on("request", (request) => {
    const url = new URL(request.url())
    if (url.pathname.startsWith("/v1/") && !["GET", "HEAD", "OPTIONS"].includes(request.method())) {
      minifluxWrites.push(`${request.method()} ${url.pathname}`)
    }
  })

  const item = storyItem(page)
  const trigger = storyTrigger(page)
  await trigger.click()
  await expect(item.locator(".home-coverage-panel")).toBeVisible()
  await item.locator(".home-coverage-split").first().click()
  await expect(page.getByText("Shown separately")).toBeVisible()
  await expect(sectionStoryRows(page)).toHaveCount(1)
  await page.getByRole("button", { name: "Undo", exact: true }).click()
  await expect(trigger).toContainText("3 sources · 3 articles")
  await trigger.click() // collapse again: focus returns to the trigger
  await expect(trigger).toHaveAttribute("aria-expanded", "false")
  await expect
    .poll(() =>
      page.evaluate(() => document.activeElement?.classList.contains("home-essentials-sources")),
    )
    .toBe(true)

  expect(minifluxWrites).toEqual([])
  expect(await mock.mutations()).toEqual([])
  expect(errors).toEqual([])

  // Opening a band article that is not loaded: it is fetched whole and the reader shows its text.
  await mock.reset()
  await seedBandStory(mock)
  {
    const { page, errors: bandErrors } = await openApp({ path: "/", settings: SETTINGS })
    const bandStoryItem = bandItem(page)
    await expect(bandStoryItem).toHaveCount(1)
    await bandTrigger(page).click()
    await expect(bandStoryItem.locator(".home-coverage-member")).toHaveCount(3)
    await bandStoryItem.locator(".home-coverage-member-link").first().click()
    await expect(page.locator(".article-content")).toContainText("nova")
    expect(await mock.mutations()).toEqual([])
    expect(bandErrors).toEqual([])
  }

  // A failed fetch of an unloaded band article: the app goes to the article's own address, where
  // the reader shows its own error state.
  await mock.reset()
  await seedBandStory(mock)
  await mock.fault("entry", "500")
  {
    const { page, errors: fetchErrors } = await openApp({ path: "/", settings: SETTINGS })
    const bandStoryItem = bandItem(page)
    await expect(bandStoryItem).toHaveCount(1)
    await bandTrigger(page).click()
    await expect(bandStoryItem.locator(".home-coverage-member")).toHaveCount(3)
    const link = bandStoryItem.locator(".home-coverage-member-link").first()
    const href = await link.getAttribute("href")
    await link.click()
    await expect(page).toHaveURL(new RegExp(`${href}$`))
    await expect(page.getByRole("alert")).toContainText(
      "The server could not load this article. Please try again.",
    )
    expect(await mock.mutations()).toEqual([])
    expect(fetchErrors).toEqual([])
  }
  await mock.fault("entry", "ok")
})

test("NF-0403-GROUPING-OFF: with Group stories off there is no coverage UI", async ({
  mock,
  openApp,
}) => {
  await seedStory(mock)
  const { page, errors } = await openApp({
    path: "/",
    settings: { ...SETTINGS, groupHomeStories: false },
  })
  await expect(page.locator("li.home-essentials-item").first()).toBeVisible()
  await expect.poll(() => storyItem(page).count()).toBeGreaterThanOrEqual(2)
  await expect(page.locator("button.home-essentials-sources")).toHaveCount(0)
  await expect(page.locator(".home-other-sources-toggle")).toHaveCount(0)
  await expect(page.locator(".home-coverage-panel")).toHaveCount(0)
  await expect(page.locator(".home-coverage-split")).toHaveCount(0)
  // Grouping off also switches the band off: no panorama request of any kind.
  await expect(band(page)).toHaveCount(0)
  expect(panoramaHits(await mock.requests())).toEqual([])
  expect(await mock.mutations()).toEqual([])
  expect(errors).toEqual([])

  // The "Home panorama" setting off (grouping on): same — no request, no band.
  await mock.reset()
  await seedStory(mock)
  {
    const { page, errors: offErrors } = await openApp({
      path: "/",
      settings: { ...SETTINGS, homePanorama: false },
    })
    await expect(page.locator("li.home-essentials-item").first()).toBeVisible()
    await expect(band(page)).toHaveCount(0)
    expect(panoramaHits(await mock.requests())).toEqual([])
    expect(await mock.mutations()).toEqual([])
    expect(offErrors).toEqual([])
  }
})

test("NF-0403-DUO-OPEN-FOLD: on the Duo open and the Z Fold 8 open the disclosure stays inside its pane and no control intersects x 455-495", async ({
  mock,
  openApp,
}) => {
  await seedBandStory(mock)

  // iPhone Duo open flat in landscape, 951x669, a real hinge band 460-491 (fold x~475).
  {
    const { page, context, errors } = await openApp({
      path: null,
      width: 951,
      height: 669,
      touch: true,
      deviceScaleFactor: 3,
      settings: { ...SETTINGS, themeMode: "dark" },
    })
    await context.addInitScript(() => {
      Object.defineProperty(globalThis, "viewport", {
        configurable: true,
        value: {
          segments: [new DOMRect(0, 0, 460, innerHeight), new DOMRect(491, 0, 460, innerHeight)],
        },
      })
    })
    await page.goto("/")
    await expect(page.locator(".app")).toHaveAttribute("data-book-fold", "segments")
    await expect(page.locator(".app")).toHaveAttribute("data-window-class", "MEDIUM")

    const item = storyItem(page)
    await expect(item).toHaveCount(1)
    const trigger = storyTrigger(page)
    await trigger.click()
    const panel = item.locator(".home-coverage-panel")
    await expect(panel).toBeVisible()
    await expect(item.locator(".home-coverage-member")).toHaveCount(3)

    // The panorama band is there too, with its story expanded: still no control across the fold.
    const bandStoryItem = bandItem(page)
    await expect(bandStoryItem).toHaveCount(1)
    const bandStoryTrigger = bandTrigger(page)
    await expect(bandStoryTrigger).toContainText("3 sources · 3 articles")
    await bandStoryTrigger.click()
    await expect(bandStoryItem.locator(".home-coverage-member")).toHaveCount(3)
    const bandBoxes = await bandStoryItem.evaluate((pane) => {
      const list = pane.closest(".home-panorama-card")
      const paneBox = list.getBoundingClientRect()
      const itemBox = pane.getBoundingClientRect()
      return { list: paneBox.toJSON(), item: itemBox.toJSON() }
    })
    expect(bandBoxes.item.left).toBeGreaterThanOrEqual(bandBoxes.list.left - 0.5)
    expect(bandBoxes.item.right).toBeLessThanOrEqual(bandBoxes.list.right + 0.5)

    // The disclosure stays inside its own pane (the Essentials tile it belongs to).
    const boxes = await item.evaluate((pane) => {
      const panel = pane.querySelector(".home-coverage-panel")
      const paneBox = pane.getBoundingClientRect()
      const panelBox = panel.getBoundingClientRect()
      return { pane: paneBox.toJSON(), panel: panelBox.toJSON() }
    })
    expect(boxes.panel.left).toBeGreaterThanOrEqual(boxes.pane.left - 0.5)
    expect(boxes.panel.right).toBeLessThanOrEqual(boxes.pane.right + 0.5)

    // No control anywhere on the page intersects the fold band x 455-495.
    expect(await controlsInBand(page, 455, 495)).toEqual([])
    expect(errors).toEqual([])
  }

  // Galaxy Z Fold 8 open, 704x933: the disclosure stays inside its pane.
  {
    const { page, errors } = await openApp({
      path: "/",
      width: 704,
      height: 933,
      touch: true,
      deviceScaleFactor: 2,
      settings: { ...SETTINGS, themeMode: "dark" },
    })
    const item = storyItem(page)
    await expect(item).toHaveCount(1)
    const trigger = storyTrigger(page)
    await trigger.click()
    const panel = item.locator(".home-coverage-panel")
    await expect(panel).toBeVisible()
    const boxes = await item.evaluate((pane) => {
      const panel = pane.querySelector(".home-coverage-panel")
      const paneBox = pane.getBoundingClientRect()
      const panelBox = panel.getBoundingClientRect()
      return { pane: paneBox.toJSON(), panel: panelBox.toJSON() }
    })
    expect(boxes.panel.left).toBeGreaterThanOrEqual(boxes.pane.left - 0.5)
    expect(boxes.panel.right).toBeLessThanOrEqual(boxes.pane.right + 0.5)
    for (const button of await item.locator(".home-coverage-split").all()) {
      const box = await button.boundingBox()
      expect(box.width).toBeGreaterThanOrEqual(44)
      expect(box.height).toBeGreaterThanOrEqual(44)
    }
    expect(await mock.mutations()).toEqual([])
    expect(errors).toEqual([])
  }
})
