import { expect, test } from "./support/fixtures.js"
import { EVERY_LIST_TOOL } from "./support/list-tools.js"

/*
 * LISTS-FINAL — the last list defects of the design audit, one scenario each, asserted as
 * geometry and state rather than as screenshots:
 *  1. Error and empty-state copy in the list wraps at word boundaries on a phone.
 *  2. Mark all as read is hidden (phone) or disabled (wide) while the list failed or has not loaded.
 *  3. A disabled round button in the footer rail keeps its box, shape and glass fill.
 *  4. The feed hero takes at most 30% of a short wide window and is unchanged in a tall one.
 *  5. Editorial blocks promote text and keep the tinted frame after image failure.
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

const openMarkAll = async (page) => {
  await page.getByRole("button", { name: "More list options" }).click()
  return page.getByRole("menuitem", { name: "Mark all as read" })
}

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
  const lines = await alert.locator(".state-notice-title").evaluate((node) => {
    const range = document.createRange()
    range.selectNodeContents(node)
    return new Set([...range.getClientRects()].map((rect) => Math.round(rect.top))).size
  })
  // The copy really wraps on this width, so the check below has something to cut.
  expect(lines).toBeGreaterThan(1)
  expect(await brokenWords(failed.page, ".article-list-state")).toEqual([])
  await failed.page.screenshot({ path: "test-results/audit-lists-final/f1-error-phone.png" })

  await mock.fault("entries", "ok")
  await mock.markRead()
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
  await expect(await openMarkAll(phone.page)).toHaveClass(/disabled/)
  await phone.page.keyboard.press("Escape")

  const wide = await openList(openApp, { viewport: DUO_OPEN })
  await expect(wide.page.locator(".article-list-state[role='alert']")).toBeVisible()
  await expect(markAll(wide.page)).toBeDisabled()
  await wide.page.screenshot({ path: "test-results/audit-lists-final/f2-error-wide.png" })

  // It returns once the entries are shown.
  await mock.fault("entries", "none")
  await phone.page.getByRole("button", { name: "Retry", exact: true }).click()
  await expect(phone.page.locator(".article-entry-card-shell").first()).toBeVisible()
  await expect(await openMarkAll(phone.page)).not.toHaveClass(/disabled/)
  await wide.page.getByRole("button", { name: "Retry", exact: true }).click()
  await expect(markAll(wide.page)).toBeEnabled()

  // A first load that has not answered yet counts too.
  await mock.fault("entries", "slow")
  const loading = await openList(openApp, { viewport: PHONE, path: "/all" })
  await expect(loading.page.locator(".app")).toBeVisible()
  const loadingItem = await openMarkAll(loading.page)
  await expect(loadingItem).toHaveClass(/disabled/)
  await loadingItem.click({ force: true })
  await expect(loading.page.locator(".app-confirm-modal")).toHaveCount(0)
  await loading.page.screenshot({ path: "test-results/audit-integration/phone-loading.png" })
  const loadingWide = await openList(openApp, { viewport: DUO_OPEN })
  await expect(markAll(loadingWide.page)).toBeDisabled()
})

test("LISTS-FINAL-3: a disabled rail button keeps the size and round shape of its neighbours", async ({
  mock,
  openApp,
}) => {
  const enabled = await openList(openApp, {
    viewport: DUO_OPEN,
    settings: { listTools: EVERY_LIST_TOOL },
  })
  const olderEnabled = enabled.page.locator(".mark-older-read-trigger")
  await expect(olderEnabled).toBeEnabled()
  const reference = await buttonBox(olderEnabled)
  const refresh = await buttonBox(
    enabled.page.getByRole("button", { name: "Refresh", exact: true }),
  )
  expect(reference.opacity).toBe(1)
  expect(reference.width).toBe(refresh.width)

  await mock.fault("entries", "slow")
  const loading = await openList(openApp, {
    viewport: DUO_OPEN,
    settings: { listTools: EVERY_LIST_TOOL },
  })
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
// lead) inside the crafted stories. Half past the hour is never midnight in the app's whole-hour zone.
// On Saved too, the plain editorial list: it is served the stories of All.
const craftStories = async (page, mock, kinds) => {
  await page.route("**/v1/entries?*", async (route) => {
    if (route.request().method() !== "GET") {
      await route.continue()
      return
    }
    const url = new URL(route.request().url())
    url.searchParams.delete("starred")
    const response = await route.fetch({ url: url.href })
    const body = await response.json()
    const entries = body.entries.slice(0, kinds.length).map((entry, index) => {
      const kind = kinds[index]
      const image =
        kind === "text"
          ? ""
          : `<figure><img src="${mock.url}/img/${entry.id}.svg?w=1200&h=800${kind === "broken" ? "&broken=1" : ""}" width="1200" height="800" alt=""></figure>`
      const date = new Date(Date.UTC(2026, 0, 5, 12, 30, 0, 0 - index)).toISOString()
      return {
        ...entry,
        status: "unread",
        content: `${image}<p>${"Plain paragraph of the story. ".repeat(12)}</p>`,
        created_at: date,
        published_at: date,
        title: `Story ${index + 1} (${kind})`,
      }
    })
    await route.fulfill({ response, json: { total: entries.length, entries } })
  })
}

test("LISTS-FINAL-5: editorial blocks allow text leads and preserve failed media geometry", async ({
  mock,
  openApp,
}) => {
  // Render both blocks at once so virtualization cannot hide a second lead.
  const { page } = await openList(openApp, {
    viewport: { ...PHONE, height: 5000 },
    layout: "editorial",
    path: "",
  })
  await craftStories(page, mock, [
    "text",
    "text",
    "text",
    "text",
    "photo",
    "text",
    "text",
    "text",
    "text",
    "text",
    "text",
  ])
  await page.goto("/starred")
  const items = page.locator(".editorial-item")
  await expect(items).toHaveCount(11)
  const modules = await items.evaluateAll((nodes) => nodes.map((n) => n.dataset.editorialModule))
  for (const block of [modules.slice(0, 8), modules.slice(8)]) {
    expect(block.filter((m) => m === "lead")).toHaveLength(1)
    expect(block.filter((m) => m === "medium")).toHaveLength(2)
  }
  expect(modules[4]).toBe("lead")
  await expect(items.nth(4).locator(".grid-card-media img")).toBeVisible()
  const text = page.locator(".editorial-item-lead").nth(1)
  await expect(text.locator(".grid-card-media")).toHaveCount(0)
  await expect(text.locator(".grid-card-title")).toHaveCSS("font-size", "22px")
  await expect(text.locator(".grid-card-summary")).toHaveCSS("-webkit-line-clamp", "3")
  await page.screenshot({ path: "test-results/audit-lists-final/f5-text-first.png" })

  const broken = await openList(openApp, { viewport: PHONE, layout: "editorial", path: "" })
  await craftStories(broken.page, mock, ["broken", "text"])
  const gate = Promise.withResolvers()
  await broken.page.route("**/img/**broken=1", async (route) => {
    await gate.promise
    await route.abort()
  })
  await broken.page.goto("/starred", { waitUntil: "domcontentloaded" })
  const frame = broken.page.locator(".editorial-item-lead .grid-card-media")
  await expect(frame.locator("img")).toHaveCount(1)
  await broken.page.evaluate(() => document.fonts.ready)
  const before = await frame.boundingBox()
  expect(before.height).toBeGreaterThan(0)
  gate.resolve()
  await expect(frame.locator("img")).toHaveCount(0)
  await expect(frame).toBeVisible()
  expect(await frame.boundingBox()).toEqual(before)
  await expect(frame).toHaveCSS("background-image", /radial-gradient/)
  expect(
    await frame.evaluate((node) => getComputedStyle(node).getPropertyValue("--imm-glow").trim()),
  ).toMatch(/^#[a-f0-9]{6}$/iu)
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
  await mock.markRead()

  await allLink.click()
  await expect(page.locator(".article-list-state[role='status']")).toBeVisible()
  await expect(page.locator(".list-title-count")).toHaveText(/^0\b/)
  await page.screenshot({ path: "test-results/audit-lists-final/f6-all-empty.png" })

  // The folder views settle on their own (they refresh the counters on entry).
  await page.locator('a[href="/category/2"]').first().click()
  await expect(page.locator(".article-list-state[role='status']")).toBeVisible()
  await expect(page.locator(".list-hero-count")).toContainText("0 unread")
})
