import { expect, test } from "./support/fixtures.js"
import { savedHoldsAll } from "./support/saved-list.js"

/*
 * EDITORIAL — the mixed-module list layout (docs/design/EDITORIAL_LIST_LAYOUT.md). The synthetic
 * feed alternates strong photos, square/tall/strip images, small images and text-only entries, so
 * one page exercises every module. Assertions are about structure and geometry, never about the
 * exact module of a given entry, because day sections depend on the clock of the run.
 */

const PHONE = { width: 390, height: 844 }
const DUO_CLOSED = { width: 466, height: 678 }
const FOLD_OPEN = { width: 884, height: 1104 }
const DUO_OPEN = { width: 951, height: 669 }
const LIST_SCROLLER =
  ".entry-list.adaptive-scroll-area-native, .entry-list .simplebar-content-wrapper"
// A section's lead is its first unread entry with a strong image among its first four: every lead
// has an image frame and a text-only story is never promoted to one.
const IMAGE_LEAD = '[data-editorial-module="lead"]'

// The plain editorial list is Saved, here served the stories of All (All itself is a magazine).
const openEditorial = async (openApp, viewport, settings = {}) => {
  const app = await openApp({
    path: null,
    ...viewport,
    touch: true,
    settings: {
      articleListLayout: "editorial",
      markReadBy: "manually",
      markReadOnScroll: false,
      showStatus: "all",
      ...settings,
    },
  })
  await savedHoldsAll(app.context)
  await app.page.goto("/starred")
  return app
}

// The list is virtualized: scroll it half a screen at a time until a module is rendered.
const scrollUntilAttached = async (page, selector) => {
  const list = page.locator(LIST_SCROLLER).first()
  await expect
    .poll(
      async () => {
        if ((await page.locator(selector).count()) > 0) {
          return true
        }
        await list.evaluate((node) => node.scrollBy({ top: node.clientHeight / 2 }))
        return false
      },
      { timeout: 15_000 },
    )
    .toBe(true)
  await page.locator(selector).first().scrollIntoViewIfNeeded()
}

const moduleMap = (page) =>
  page.evaluate(() =>
    Object.fromEntries(
      [...document.querySelectorAll("[data-editorial-module] a.article-entry")].map((link) => [
        link.dataset.entryId,
        link.closest("[data-editorial-module]").dataset.editorialModule,
      ]),
    ),
  )

for (const scheme of ["light", "dark"]) {
  test(`EDITORIAL-1-${scheme}: phone shows a day section, a lead and rows with one link each`, async ({
    openApp,
  }) => {
    const { page } = await openEditorial(openApp, PHONE, { themeMode: scheme })
    await expect(page.locator(".editorial-section-title").first()).toBeVisible()
    const firstModule = await page.evaluate(() => {
      const first = document.querySelector("[data-editorial-module]")
      return {
        module: first.dataset.editorialModule,
        heading: first.querySelector("h2")?.textContent ?? "",
      }
    })
    // Where the first lead sits depends on the clock: a section's lead is among its first four entries,
    // and the list is virtualized, so a lead below the first screen is only rendered after scrolling.
    await scrollUntilAttached(page, IMAGE_LEAD)
    await expect(page.locator(IMAGE_LEAD).first()).toBeVisible()

    const metrics = await page.evaluate((imageLeadSelector) => {
      const modules = [...document.querySelectorAll("[data-editorial-module]")]
      const lead = document.querySelector(imageLeadSelector)
      const media = lead.querySelector(".grid-card-media").getBoundingClientRect()
      const rows = [...document.querySelectorAll('[data-editorial-module="row"]')]
      const linkCounts = modules
        .filter((module) => module.dataset.editorialModule !== "section")
        .map((module) => module.querySelectorAll("a").length)
      const actionSizes = [...document.querySelectorAll(".card-quick-actions")]
        .slice(0, 8)
        .map((button) => {
          const { height, width } = button.getBoundingClientRect()
          return Math.min(height, width)
        })
      return {
        leadTitleSize: Number.parseFloat(
          getComputedStyle(lead.querySelector(".grid-card-title")).fontSize,
        ),
        mediaRatio: media.width / media.height,
        textLeads: document.querySelectorAll(".editorial-item-lead-text, .editorial-lead-text")
          .length,
        leadsWithoutFrame: [...document.querySelectorAll('[data-editorial-module="lead"]')].filter(
          (lead) => !lead.querySelector(".grid-card-media"),
        ).length,
        emptyThumbs: [...document.querySelectorAll(".card-compact-thumb")].filter(
          (thumb) => !thumb.querySelector("img"),
        ).length,
        linkCounts,
        actionSizes,
        pairs: document.querySelectorAll('[data-editorial-module="pair"]').length,
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
      }
    }, IMAGE_LEAD)

    expect(firstModule.module).toBe("section")
    expect(firstModule.heading.length).toBeGreaterThan(0)
    expect(metrics.leadTitleSize).toBeGreaterThanOrEqual(22)
    expect(Math.abs(metrics.mediaRatio - 16 / 9)).toBeLessThan(0.05)
    // A text-only story is never the lead, so every lead has its image frame.
    expect(metrics.textLeads).toBe(0)
    expect(metrics.leadsWithoutFrame).toBe(0)
    expect(metrics.emptyThumbs).toBe(0)
    expect(metrics.linkCounts.every((count) => count === 1)).toBe(true)
    expect(metrics.actionSizes.length).toBeGreaterThan(0)
    expect(Math.min(...metrics.actionSizes)).toBeGreaterThanOrEqual(44)
    // Pairs need a wide pane.
    expect(metrics.pairs).toBe(0)
    expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.innerWidth)
    // The list is virtualized, so which rows are rendered depends on the scroll position: look for
    // a row with a thumbnail and one without, scrolling as needed.
    const list = page.locator(LIST_SCROLLER).first()
    for (const row of [
      '[data-editorial-module="row"]:has(.card-compact-thumb)',
      '[data-editorial-module="row"]:not(:has(.card-compact-thumb))',
    ]) {
      await expect
        .poll(
          async () => {
            if ((await page.locator(row).count()) > 0) {
              return true
            }
            await list.evaluate((node) => node.scrollBy({ top: node.clientHeight / 2 }))
            return false
          },
          { timeout: 15_000 },
        )
        .toBe(true)
    }
  })
}

test("EDITORIAL-2: on the closed Duo the lead's ⋯ menu marks it read without changing its module", async ({
  openApp,
  mock,
}) => {
  // The synthetic feed's first four stories have square, tall, strip and small images, and a lead
  // must be one of a section's first four with a strong image: give the first story a photo.
  const { page } = await openApp({
    path: "",
    ...DUO_CLOSED,
    touch: true,
    settings: {
      articleListLayout: "editorial",
      markReadBy: "manually",
      markReadOnScroll: false,
      showStatus: "all",
    },
  })
  await page.route("**/v1/entries?*", async (route) => {
    if (route.request().method() !== "GET") {
      await route.continue()
      return
    }
    const response = await route.fetch()
    const body = await response.json()
    const entries = body.entries.map((entry) =>
      entry.id === 1
        ? {
            ...entry,
            content: `<figure><img src="${mock.url}/img/1.svg?w=1200&h=675" width="1200" height="675" alt=""></figure><p>Story with a photo.</p>`,
          }
        : entry,
    )
    await route.fulfill({ response, json: { ...body, entries } })
  })
  await page.goto("/all")
  const lead = page.locator('[data-editorial-module="lead"]').first()
  await expect(lead).toBeVisible()
  const entryId = await lead.locator("a.article-entry").getAttribute("data-entry-id")
  const before = await moduleMap(page)

  await lead.locator(".card-quick-actions").click()
  const menu = page.locator(".mobile-action-menu").filter({ visible: true })
  await menu.getByRole("menuitem", { name: "Mark as read" }).click()

  await expect.poll(() => mock.readIds()).toContain(Number(entryId))
  const shell = page.locator(`[data-editorial-module="lead"]:has(a[data-entry-id="${entryId}"])`)
  await expect(shell.locator(".article-entry-card-shell")).toHaveClass(/\bread\b/)
  // The virtualizer may render a different window of rows; every entry seen both times keeps its
  // module, the lead included.
  const after = await moduleMap(page)
  expect(after[entryId]).toBe("lead")
  for (const [id, module] of Object.entries(before)) {
    if (after[id] !== undefined) {
      expect(after[id], `entry ${id}`).toBe(module)
    }
  }
})

test("EDITORIAL-3: the open Fold shows a centered column, a split lead and side-by-side tiles", async ({
  openApp,
}) => {
  const { page } = await openEditorial(openApp, FOLD_OPEN)
  await scrollUntilAttached(
    page,
    ".editorial-pair:has(> .editorial-pair-cell + .editorial-pair-cell)",
  )

  /* eslint-disable unicorn/consistent-function-scoping -- helpers must live inside page.evaluate */
  const metrics = await page.evaluate((imageLeadSelector) => {
    const rect = (element) => element.getBoundingClientRect()
    const pair = document.querySelector(
      ".editorial-pair:has(> .editorial-pair-cell + .editorial-pair-cell)",
    )
    const cells = pair
      ? [...pair.querySelectorAll(":scope > .editorial-pair-cell")].map((cell) => rect(cell))
      : []
    const lead = document.querySelector(imageLeadSelector)
    const leadMedia = lead ? rect(lead.querySelector(".grid-card-media")) : null
    const leadCopy = lead ? rect(lead.querySelector(".grid-card-copy")) : null
    const widths = [...document.querySelectorAll("[data-editorial-module]")].map(
      (module) => rect(module).width,
    )
    return {
      cells: cells.map(({ left, top, width }) => ({ left, top, width })),
      leadSplit: leadMedia && leadCopy ? leadCopy.left >= leadMedia.right - 1 : null,
      maxModuleWidth: Math.max(...widths),
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }
  }, IMAGE_LEAD)
  /* eslint-enable unicorn/consistent-function-scoping */

  expect(metrics.cells).toHaveLength(2)
  expect(Math.abs(metrics.cells[0].top - metrics.cells[1].top)).toBeLessThanOrEqual(2)
  expect(metrics.cells[1].left).toBeGreaterThan(metrics.cells[0].left + metrics.cells[0].width - 1)
  if (metrics.leadSplit !== null) {
    expect(metrics.leadSplit).toBe(true)
  }
  expect(metrics.maxModuleWidth).toBeLessThanOrEqual(760)
  expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.innerWidth)
})

test("EDITORIAL-4: on the open Duo loading the next page keeps every earlier module", async ({
  openApp,
}) => {
  const { page } = await openEditorial(openApp, DUO_OPEN, { pageSize: 20 })
  await expect(page.locator("[data-editorial-module] a.article-entry").first()).toBeVisible()
  const firstPage = await moduleMap(page)
  expect(Object.keys(firstPage).length).toBeGreaterThan(0)

  const list = page.locator(LIST_SCROLLER).first()
  await expect
    .poll(
      async () => {
        await list.evaluate((node) => node.scrollTo({ top: node.scrollHeight }))
        return page.evaluate(() =>
          Math.max(
            ...[...document.querySelectorAll("a.article-entry")].map((link) =>
              Number(link.dataset.entryId),
            ),
          ),
        )
      },
      { timeout: 15_000 },
    )
    .toBeGreaterThan(20)

  await list.evaluate((node) => node.scrollTo({ top: 0 }))
  await expect(page.locator(".editorial-section-title").first()).toBeVisible()
  // The virtualizer renders the top rows on the frame after the scroll event; until then only the
  // deep rows (page 2, which has section titles of its own) are in the DOM.
  let afterPaging = {}
  await expect
    .poll(
      async () => {
        afterPaging = await moduleMap(page)
        return Object.keys(firstPage).filter((id) => afterPaging[id] !== undefined).length
      },
      { timeout: 10_000 },
    )
    .toBeGreaterThan(0)
  for (const [id, module] of Object.entries(firstPage)) {
    if (afterPaging[id] !== undefined) {
      expect(afterPaging[id], `entry ${id}`).toBe(module)
    }
  }
  const stillRendered = Object.keys(firstPage).filter((id) => afterPaging[id] !== undefined)
  expect(stillRendered.length).toBeGreaterThan(0)
})
