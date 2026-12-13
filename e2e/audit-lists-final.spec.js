import { expect, test } from "./support/fixtures.js"

/*
 * LISTS-FINAL — the last list defects of the design audit, one scenario each, asserted as
 * geometry and state rather than as screenshots:
 *  1. Error and empty-state copy in the list wraps at word boundaries on a phone.
 *  2. Mark all as read is hidden (phone) or disabled (wide) while the list failed or has not loaded.
 *  3. A disabled round button in the footer rail keeps its box, shape and glass fill.
 *  4. The feed hero takes at most 30% of a short wide window and is unchanged in a tall one.
 *  5. An Editorial section's lead always has an image and is one of the section's first 4 stories.
 *  6. The unread count in the header agrees with an empty Unread list once it has loaded.
 */

const PHONE = { width: 390, height: 844 }
const DUO_OPEN = { width: 951, height: 669 }
const TALL_WIDE = { width: 951, height: 900 }

const openList = (openApp, { viewport, layout = "column", path = "/all", settings = {} }) =>
  openApp({
    path,
    ...viewport,
    touch: true,
    settings: {
      articleListLayout: layout,
      markReadBy: "manually",
      markReadOnScroll: false,
      showStatus: "all",
      ...settings,
    },
  })

const buttonBox = (locator) =>
  locator.evaluate((node) => {
    const { height, width } = node.getBoundingClientRect()
    const style = getComputedStyle(node)
    return {
      height: Math.round(height),
      width: Math.round(width),
      radius: style.borderTopLeftRadius,
      opacity: Number(style.opacity),
    }
  })

const markAll = (page) => page.locator(".mark-all-read-action")

const intersects = (a, b) =>
  a.x < b.x + b.width - 0.5 &&
  a.x + a.width > b.x + 0.5 &&
  a.y < b.y + b.height - 0.5 &&
  a.y + a.height > b.y + 0.5

// Words of the copy that a line break cuts in two: a word whose characters sit on more than one line.
const brokenWords = (page, selector) =>
  page.evaluate((rootSelector) => {
    const broken = []
    for (const root of document.querySelectorAll(rootSelector)) {
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        for (const match of node.data.matchAll(/\S+/g)) {
          const range = document.createRange()
          range.setStart(node, match.index)
          range.setEnd(node, match.index + match[0].length)
          const lines = new Set([...range.getClientRects()].map((rect) => Math.round(rect.top)))
          if (lines.size > 1) {
            broken.push(match[0])
          }
        }
      }
    }
    return broken
  }, selector)

test("LISTS-FINAL-1: error and empty-state copy wraps at word boundaries on a phone", async ({
  mock,
  openApp,
}) => {
  await mock.fault("entries", "500")
  const failed = await openList(openApp, { viewport: PHONE, layout: "editorial" })
  const alert = failed.page.locator(".article-list-state[role='alert']")
  await expect(alert).toBeVisible()
  await expect(alert).toContainText("Please try again.")
  const lines = await alert.locator(".arco-typography").evaluate((node) => {
    const range = document.createRange()
    range.selectNodeContents(node)
    return new Set([...range.getClientRects()].map((rect) => Math.round(rect.top))).size
  })
  // The copy really wraps on this width, so the check below has something to cut.
  expect(lines).toBeGreaterThan(1)
  expect(await brokenWords(failed.page, ".article-list-state")).toEqual([])
  await failed.page.screenshot({ path: "test-results/audit-lists-final/f1-error-phone.png" })

  await mock.fault("entries", "empty")
  const empty = await openList(openApp, {
    viewport: PHONE,
    layout: "editorial",
    settings: { showStatus: "unread" },
  })
  const state = empty.page.locator(".article-list-state[role='status']")
  await expect(state).toBeVisible()
  await expect(state).toContainText("caught up")
  expect(await brokenWords(empty.page, ".article-list-state")).toEqual([])
  await empty.page.screenshot({ path: "test-results/audit-lists-final/f1-empty-phone.png" })
})

test("LISTS-FINAL-2: Mark all as read is unavailable while the list failed or is loading", async ({
  mock,
  openApp,
}) => {
  await mock.fault("entries", "500")
  const phone = await openList(openApp, { viewport: PHONE })
  await expect(phone.page.locator(".article-list-state[role='alert']")).toBeVisible()
  await expect(markAll(phone.page)).toBeHidden()

  const wide = await openList(openApp, { viewport: DUO_OPEN })
  await expect(wide.page.locator(".article-list-state[role='alert']")).toBeVisible()
  await expect(markAll(wide.page)).toBeDisabled()
  await wide.page.screenshot({ path: "test-results/audit-lists-final/f2-error-wide.png" })

  // It returns once the entries are shown.
  await mock.fault("entries", "none")
  await phone.page.getByRole("button", { name: "Retry", exact: true }).click()
  await expect(phone.page.locator(".article-entry-card-shell").first()).toBeVisible()
  await expect(markAll(phone.page)).toBeVisible()
  await expect(markAll(phone.page)).toBeEnabled()
  await wide.page.getByRole("button", { name: "Retry", exact: true }).click()
  await expect(markAll(wide.page)).toBeEnabled()

  // A first load that has not answered yet counts too.
  await mock.fault("entries", "slow")
  const loading = await openList(openApp, { viewport: PHONE, path: "/all" })
  await expect(loading.page.locator(".app")).toBeVisible()
  // The compact button stays in place while the list loads, disabled, so it does not blink out on
  // every navigation; a click does not open the confirmation.
  await expect(markAll(loading.page)).toBeVisible()
  await expect(markAll(loading.page)).toBeDisabled()
  await markAll(loading.page).click({ force: true })
  await expect(loading.page.locator(".mark-all-read-popconfirm")).toHaveCount(0)
  await loading.page.screenshot({ path: "test-results/audit-integration/phone-loading.png" })
  const loadingWide = await openList(openApp, { viewport: DUO_OPEN })
  await expect(markAll(loadingWide.page)).toBeDisabled()
})

test("LISTS-FINAL-3: a disabled rail button keeps the size and round shape of its neighbours", async ({
  mock,
  openApp,
}) => {
  const enabled = await openList(openApp, { viewport: DUO_OPEN })
  const olderEnabled = enabled.page.locator(".mark-older-read-trigger")
  await expect(olderEnabled).toBeEnabled()
  const reference = await buttonBox(olderEnabled)
  const refresh = await buttonBox(
    enabled.page.getByRole("button", { name: "Refresh", exact: true }),
  )
  expect(reference.opacity).toBe(1)
  expect(reference.width).toBe(refresh.width)

  await mock.fault("entries", "slow")
  const loading = await openList(openApp, { viewport: DUO_OPEN })
  const older = loading.page.locator(".mark-older-read-trigger")
  await expect(older).toBeDisabled()
  const disabledOlder = await buttonBox(older)
  const disabledAll = await buttonBox(markAll(loading.page))
  await loading.page.screenshot({ path: "test-results/audit-lists-final/f3-disabled-rail.png" })

  for (const disabled of [disabledOlder, disabledAll]) {
    expect(disabled.width).toBe(reference.width)
    expect(disabled.height).toBe(reference.height)
    expect(disabled.radius).toBe("50%")
    expect(disabled.opacity).toBeLessThan(1)
  }
  // The pointer passes through a disabled button: the older-than menu cannot open from it.
  await older.click({ force: true })
  await expect(loading.page.locator(".arco-dropdown-menu")).toHaveCount(0)
})

test("LISTS-FINAL-4: the feed hero takes at most 30% of a short wide window", async ({
  openApp,
}) => {
  const measure = async (viewport, path) => {
    const { page } = await openList(openApp, { viewport, path })
    await expect(page.locator(".list-hero")).toBeVisible()
    await expect(page.locator(".list-pill-bar")).toBeVisible()
    await page.waitForTimeout(500)
    const metrics = await page.evaluate(() => {
      const rect = (selector) => {
        const box = document.querySelector(selector).getBoundingClientRect()
        return { x: box.x, y: box.y, width: box.width, height: box.height }
      }
      const hero = document.querySelector(".list-hero")
      const style = getComputedStyle(hero)
      return {
        viewport: window.innerHeight,
        hero: rect(".list-hero"),
        icon: rect(".list-hero-icon"),
        title: rect(".list-title-line"),
        count: rect(".list-hero-count"),
        pills: rect(".list-pill-bar"),
        paddingTop: style.paddingTop,
        minHeight: style.minHeight,
      }
    })
    return { page, metrics }
  }

  for (const path of ["/feed/1", "/category/2"]) {
    const short = await measure(DUO_OPEN, path)
    const m = short.metrics
    const used = m.pills.y + m.pills.height - m.hero.y
    expect(used).toBeLessThanOrEqual(m.viewport * 0.3)
    // Title, count and pills are all inside the screen and none sits on the icon.
    for (const part of [m.title, m.count, m.pills]) {
      expect(part.y).toBeGreaterThanOrEqual(0)
      expect(part.y + part.height).toBeLessThanOrEqual(m.viewport)
      expect(part.width).toBeGreaterThan(0)
    }
    expect(intersects(m.icon, m.title)).toBe(false)
    expect(intersects(m.icon, m.count)).toBe(false)
    expect(m.count.y).toBeGreaterThanOrEqual(m.title.y + m.title.height - 1)
    expect(m.pills.y).toBeGreaterThanOrEqual(m.count.y + m.count.height - 1)
    await short.page.screenshot({
      path: `test-results/audit-lists-final/f4-${path.replaceAll("/", "-")}-669.png`,
    })

    const tall = await measure(TALL_WIDE, path)
    expect(tall.metrics.paddingTop).toBe("56px")
    expect(Number.parseFloat(tall.metrics.minHeight)).toBeGreaterThanOrEqual(150)
    expect(tall.metrics.hero.height).toBeGreaterThanOrEqual(150)
    expect(intersects(tall.metrics.icon, tall.metrics.title)).toBe(false)
    await tall.page.screenshot({
      path: `test-results/audit-lists-final/f4-${path.replaceAll("/", "-")}-900.png`,
    })
  }
})

// The first entries of the list are replaced by stories of one day: "text" has no image, "photo" a
// large one, "broken" a large one that fails to load. Editorial sections follow the sort field (the
// list sorts by created_at), so both dates are set: the mock's own created_at spreads its entries
// over hours, and a section boundary at local midnight would open a second section (with its own
// lead) inside the crafted stories.
const craftStories = async (page, mock, kinds) => {
  await page.route("**/v1/entries?*", async (route) => {
    if (route.request().method() !== "GET") {
      await route.continue()
      return
    }
    const response = await route.fetch()
    const body = await response.json()
    const entries = body.entries.slice(0, kinds.length).map((entry, index) => {
      const kind = kinds[index]
      const image =
        kind === "text"
          ? ""
          : `<figure><img src="${mock.url}/img/${entry.id}.svg?w=1200&h=800${kind === "broken" ? "&broken=1" : ""}" width="1200" height="800" alt=""></figure>`
      const date = new Date(2026, 0, 5, 12, 0, 0, 0 - index).toISOString()
      return {
        ...entry,
        content: `${image}<p>Plain paragraph of the story.</p>`,
        created_at: date,
        published_at: date,
        title: `Story ${index + 1} (${kind})`,
      }
    })
    await route.fulfill({ response, json: { total: entries.length, entries } })
  })
}

const editorialModules = (page) =>
  page.evaluate(() =>
    [...document.querySelectorAll("[data-editorial-module]")]
      .filter((node) => node.dataset.editorialModule !== "section")
      .map((node) => ({
        module: node.dataset.editorialModule,
        title: node.querySelector(".article-entry-title")?.textContent ?? "",
        titleSize: Number.parseFloat(
          getComputedStyle(node.querySelector(".article-entry-title")).fontSize,
        ),
        emptyFrames: [...node.querySelectorAll(".grid-card-media")].filter(
          (frame) => !frame.querySelector("img"),
        ).length,
      })),
  )

test("LISTS-FINAL-5: an Editorial lead always has an image", async ({ mock, openApp }) => {
  // A text-only story first, then a story with an image: the imaged one leads.
  const first = await openList(openApp, { viewport: PHONE, layout: "editorial", path: "" })
  await craftStories(first.page, mock, ["text", "photo", "text"])
  await first.page.goto("/all")
  await expect(first.page.getByText("Story 2 (photo)")).toBeVisible()
  let modules = await editorialModules(first.page)
  expect(modules.map(({ module }) => module)).toEqual(["row", "lead", "row"])
  expect(modules[1].title).toBe("Story 2 (photo)")
  expect(modules[1].titleSize).toBeGreaterThanOrEqual(22)
  await expect(first.page.locator(".editorial-item-lead-text, .editorial-lead-text")).toHaveCount(0)
  await first.page.screenshot({ path: "test-results/audit-lists-final/f5-text-first.png" })

  // The lead is one of the section's first 4 stories: the 4th may lead, a photo deeper does not.
  const fourth = await openList(openApp, { viewport: PHONE, layout: "editorial", path: "" })
  await craftStories(fourth.page, mock, ["text", "text", "text", "photo", "text"])
  await fourth.page.goto("/all")
  await expect(fourth.page.getByText("Story 4 (photo)")).toBeVisible()
  modules = await editorialModules(fourth.page)
  expect(modules.map(({ module }) => module)).toEqual(["row", "row", "row", "lead", "row"])

  const deep = await openList(openApp, { viewport: PHONE, layout: "editorial", path: "" })
  await craftStories(deep.page, mock, ["text", "text", "text", "text", "photo", "text"])
  await deep.page.goto("/all")
  await expect(deep.page.getByText("Story 5 (photo)")).toBeVisible()
  modules = await editorialModules(deep.page)
  expect(modules.map(({ module }) => module)).toEqual(["row", "row", "row", "row", "row", "row"])
  await deep.page.screenshot({ path: "test-results/audit-integration/editorial-capped-lead.png" })

  // No story has an image: the section starts with normal rows.
  const none = await openList(openApp, { viewport: PHONE, layout: "editorial", path: "" })
  await craftStories(none.page, mock, ["text", "text", "text"])
  await none.page.goto("/all")
  await expect(none.page.getByText("Story 1 (text)")).toBeVisible()
  modules = await editorialModules(none.page)
  expect(modules.map(({ module }) => module)).toEqual(["row", "row", "row"])
  expect(modules.every(({ titleSize }) => titleSize < 22)).toBe(true)
  await expect(none.page.locator(".editorial-item-lead-text, .editorial-lead-text")).toHaveCount(0)
  await none.page.screenshot({ path: "test-results/audit-lists-final/f5-no-images.png" })

  // An image that fails to load leaves no empty lead: the story becomes a normal row.
  const broken = await openList(openApp, { viewport: PHONE, layout: "editorial", path: "" })
  await craftStories(broken.page, mock, ["broken", "text"])
  await broken.page.goto("/all")
  await expect(broken.page.getByText("Story 1 (broken)")).toBeVisible()
  await expect
    .poll(async () => {
      modules = await editorialModules(broken.page)
      return modules.map(({ module }) => module)
    })
    .toEqual(["row", "row"])
  expect(modules.every(({ emptyFrames }) => emptyFrames === 0)).toBe(true)
  await broken.page.screenshot({ path: "test-results/audit-lists-final/f5-broken-lead.png" })
})

test("LISTS-FINAL-6: an empty Unread list does not sit next to an unread count", async ({
  mock,
  openApp,
}) => {
  // Another client reads everything after this one loaded its counters; this one then moves to
  // "All" inside the app (no reload), so only the list fetch tells it what is unread.
  const { page } = await openList(openApp, {
    viewport: { width: 1280, height: 800 },
    path: "/category/2",
    settings: { showStatus: "unread" },
  })
  const allLink = page.locator('a[href="/all"]').first()
  await expect(allLink).toBeVisible()
  await expect(page.locator(".list-hero-count")).toContainText(/^\d+ unread/)
  const everything = await mock.json("/v1/entries?limit=500")
  expect(everything.entries.length).toBeGreaterThan(0)
  await fetch(`${mock.url}/v1/entries`, {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ entry_ids: everything.entries.map(({ id }) => id), status: "read" }),
  })

  await allLink.click()
  await expect(page.locator(".article-list-state[role='status']")).toBeVisible()
  await expect(page.locator(".list-title-count")).toHaveText(/^0\b/)
  await page.screenshot({ path: "test-results/audit-lists-final/f6-all-empty.png" })

  // The folder views settle on their own (they refresh the counters on entry).
  await page.locator('a[href="/category/2"]').first().click()
  await expect(page.locator(".article-list-state[role='status']")).toBeVisible()
  await expect(page.locator(".list-hero-count")).toContainText("0 unread")
})
