import process from "node:process"

import { cards, entryIds } from "./support/app.js"
import { box, expectSplit, IPHONE_UA } from "./support/duo.js"
import { expect, test } from "./support/fixtures.js"
import { EVERY_LIST_TOOL } from "./support/list-tools.js"

const photos = [504, 505, 506, 507, 510, 511]
const titles = [
  "A new library opens on the waterfront",
  "A river returns to the city map",
  "The last boat leaves the island",
  "At the edge of the old forest",
  "A city grows its own seeds",
  "New paths through the dunes",
]
const longName = "The Journal of Coastal Cities and Island Communities"
const pill = (page) => page.locator(".story-copies-button")
const sheet = (page) => page.locator(".list-sheet-wrap .arco-modal")
const links = (page) => page.locator(".story-copy")
const close = async (page) => {
  await sheet(page).locator(".accessible-modal-close-button").tap()
  await expect(sheet(page)).toBeHidden()
}
const shot = async (page, name) => {
  if (process.env.SAME_STORY_SHOTS) {
    await page.screenshot({
      path: `${process.env.SAME_STORY_SHOTS}/${name}.png`,
      animations: "disabled",
      scale: "css",
    })
  }
}
const settings = {
  markReadBy: "manually",
  markReadOnScroll: false,
  showStatus: "all",
  feedTriage: false,
  removeDuplicates: "url",
  showEstimatedReadingTime: true,
  themeMode: "dark",
}
const open = async ({ mock, openApp }, width, height, layout = "magazine", extra = {}) => {
  await mock.dataset("lists")
  await mock.renameFeed(25, longName)
  await mock.renameFeed(21, "City Lens")
  const { context, page, errors } = await openApp({
    path: null,
    width,
    height,
    touch: true,
    userAgent: width === 951 ? IPHONE_UA : undefined,
    settings: {
      ...settings,
      articleListLayout: layout === "magazine" ? "editorial" : layout,
      ...extra,
    },
  })
  const puts = []
  page.on("request", (request) => {
    if (request.method() === "PUT") {
      puts.push(request.url())
    }
  })
  const feeds = await mock.json("/v1/feeds")
  const byId = new Map(feeds.map((feed) => [feed.id, feed]))
  const copies = [
    [23, 25, 23, 21],
    [27],
    [22, 24, 26],
    [],
    Array.from({ length: 12 }, (_, i) => 30 + i),
    [25],
  ]
  await context.route(/\/v1\/(categories\/11\/)?entries\?/, async (route) => {
    const response = await route.fetch()
    const body = await response.json()
    const base = body.entries[0]
    if (!base) {
      return route.fulfill({ response, json: body })
    }
    const { origin } = new URL(route.request().url())
    const entries = []
    for (const [index, title] of titles.entries()) {
      const content = `${
        index === 4
          ? ""
          : `<figure><img src="${origin}/img/photo/${photos[index]}.png" width="1200" height="800" alt=""></figure>`
      }<p>Residents opened the gates after three years of work. The path is open to everyone.</p>`
      for (const [n, feedId] of [21, ...copies[index]].entries()) {
        const id = 8100 + entries.length
        const feed = byId.get(feedId) ?? {
          ...byId.get(21),
          id: feedId,
          title: `Dispatch ${feedId}`,
        }
        entries.push({
          ...base,
          feed,
          feed_id: feedId,
          id,
          hash: String(id),
          status: index === 0 && n === 2 ? "read" : "unread",
          title:
            index === 0 && n === 1
              ? "Library opens its doors by the river"
              : n === 2
                ? `${title.toUpperCase()}!`
                : title,
          published_at: new Date(Date.now() - (entries.length + 1) * 60_000).toISOString(),
          url: `https://example.invalid/park/${index}`,
          content,
          reading_time: 3,
          enclosures: [],
        })
      }
    }
    return route.fulfill({ response, json: { ...body, entries, total: entries.length } })
  })
  await page.goto(layout === "magazine" ? "/category/11" : "/all")
  await expect(pill(page).first()).toBeVisible()
  await page.evaluate(() => document.fonts.ready)
  await page.waitForFunction(() =>
    [...document.querySelectorAll(".entry-list img")].every(
      (img) =>
        img.complete || (img.loading === "lazy" && img.getBoundingClientRect().top > innerHeight),
    ),
  )
  return { page, context, errors, puts }
}

const geometry = (page) =>
  cards(page).evaluateAll((nodes) => nodes.map((node) => node.getBoundingClientRect().toJSON()))
test("SAME-STORY-1: every layout fits a single-line pill without changing card height", async ({
  openApp,
  mock,
}) => {
  test.setTimeout(180_000)
  for (const [width, height] of [
    [420, 912],
    [466, 678],
    [669, 951],
    [933, 704],
  ]) {
    for (const layout of width === 933
      ? ["magazine"]
      : ["magazine", "column", "card", "list", "editorial"]) {
      const { page, context, errors } = await open({ openApp, mock }, width, height, layout)
      await shot(page, `${width}-${layout}`)
      const checks = await pill(page).evaluateAll((buttons) =>
        buttons.map((button) => {
          const card = button.closest(".article-entry-card-shell,.list-entry-shell")
          const rect = card.getBoundingClientRect()
          const target = button.getBoundingClientRect()
          const shape = button.firstElementChild
          const paint = shape.getBoundingClientRect()
          const text = [...shape.children].findLast((child) => child.offsetWidth > 0)
          const line = button.parentElement
          const overlaps = [
            ...card.querySelectorAll("h3, .card-quick-actions, [class$='reading-time'], time"),
          ].some((other) => {
            const r = other.getBoundingClientRect()
            return (
              r.width > 0 &&
              r.left < paint.right &&
              r.right > paint.left &&
              r.top < paint.bottom &&
              r.bottom > paint.top
            )
          })
          const { fit } = line.dataset
          line.dataset.fit = "none"
          const without = card.getBoundingClientRect().height
          line.dataset.fit = fit
          return {
            title: button.getAttribute("aria-label"),
            inLink: Boolean(button.closest("a")),
            inside:
              paint.left >= rect.left &&
              paint.right <= rect.right &&
              paint.top >= rect.top &&
              paint.bottom <= rect.bottom,
            overlaps,
            clipped:
              text.scrollWidth > text.clientWidth + 1 ||
              shape.scrollWidth > shape.clientWidth + 1 ||
              getComputedStyle(text).textOverflow === "ellipsis",
            target: target.height,
            paint: paint.height,
            fit,
            taller: rect.height - without,
          }
        }),
      )
      expect(checks.length).toBeGreaterThan(1)
      for (const check of checks) {
        expect(check, `${width} ${layout} ${JSON.stringify(check)}`).toMatchObject({
          inLink: false,
          inside: true,
          overlaps: false,
          clipped: false,
          target: 44,
          paint: 24,
        })
        expect(check.taller, `${width} ${layout} ${check.title}`).toBeLessThanOrEqual(1)
      }
      if (layout === "magazine") {
        await expect(page.getByRole("button", { name: /Also in 12 sources/ })).toBeAttached()
        await expect(page.getByRole("button", { name: /Also in Field Lens/ })).toBeAttached()
        await expect(page.getByRole("button", { name: /Also in 1 source —/ })).toBeAttached()
      }
      expect(errors).toEqual([])
      await context.close()
    }
  }
})
test("SAME-STORY-2: the sheet keeps every version, opens its link and leaves the list still", async ({
  openApp,
  mock,
}) => {
  for (const [width, height] of [
    [420, 912],
    [669, 951],
  ]) {
    const { page, context, puts } = await open({ openApp, mock }, width, height)
    const button = page.getByRole("button", { name: `Also in 2 sources — ${titles[0]}` })
    await expect(button.locator(".source-mark")).toHaveCount(2)
    const before = await geometry(page)
    await button.tap()
    await expect(sheet(page)).toBeVisible()
    await expect(links(page)).toHaveCount(4)
    expect(await geometry(page)).toEqual(before)
    expect(
      await links(page).evaluateAll((nodes) => nodes.map((node) => node.dataset.copyId)),
    ).toEqual(["8101", "8103", "8102", "8104"])
    await expect(sheet(page).locator(".story-copy-headline")).toHaveText(
      "Library opens its doors by the river",
    )
    await expect(sheet(page).locator(".story-copy-dot")).toHaveCount(3)
    await expect(sheet(page).getByText(longName)).toBeVisible()
    await expect(sheet(page).getByText("Other versions")).toBeVisible()
    await shot(page, `${width}-sheet`)
    await close(page)
    expect(await geometry(page)).toEqual(before)
    await button.tap()
    await links(page).first().tap()
    await expect(page).toHaveURL(/\/entry\/8101$/)
    await expect(sheet(page)).toBeHidden()
    expect(puts).toEqual([])
    await context.close()
  }
})
test("SAME-STORY-3: the open Duo leaves the reader and crease clear", async ({ openApp, mock }) => {
  const { page } = await open({ openApp, mock }, 951, 669, "column")
  await cards(page)
    .first()
    .tap({ position: { x: 30, y: 30 } })
  await expectSplit(page)
  await pill(page).first().tap()
  await expect(sheet(page)).toBeVisible()
  const { right } = await box(sheet(page))
  expect(right).toBeLessThanOrEqual(467)
  await shot(page, "951-duo-sheet")
})
test("SAME-STORY-4: copies from this source are in the menu alone", async ({ openApp, mock }) => {
  await mock.inject(3, { title: titles[0], feed: 2, age: 1 })
  const { page } = await openApp({
    path: "/feed/2",
    width: 420,
    height: 912,
    touch: true,
    settings: { ...settings, removeDuplicates: "title" },
  })
  const first = cards(page).first()
  await expect(first).toHaveAttribute("data-story-copies", "2")
  await expect(pill(page)).toHaveCount(0)
  await first.dispatchEvent("contextmenu", { button: 2 })
  await page.getByText("Other versions", { exact: true }).tap()
  await expect(sheet(page)).toHaveAttribute("aria-label", "Other versions")
  await expect(links(page)).toHaveCount(2)
  await close(page)

  // With the menu turned off the button is the only way to them.
  const { page: noMenu } = await openApp({
    path: "/feed/2",
    width: 420,
    height: 912,
    touch: true,
    settings: { ...settings, removeDuplicates: "title", enableContextMenu: false },
  })
  await noMenu.getByRole("button", { name: `Other versions — ${titles[0]}` }).tap()
  await expect(links(noMenu)).toHaveCount(2)
  expect(await mock.mutations()).toEqual([])
})
test("SAME-STORY-5: selection keeps the list and sends no PUT", async ({ openApp, mock }) => {
  const { page, puts } = await open({ openApp, mock }, 669, 951, "column", {
    themeMode: "light",
    language: "pt-BR",
    listTools: EVERY_LIST_TOOL,
  })
  await expect(page.getByRole("button", { name: /Também em 2 fontes/ })).toBeVisible()
  await shot(page, "669-light")
  const ids = await entryIds(page)
  await page.getByRole("button", { name: "Selecionar", exact: true }).first().tap()
  await expect(pill(page)).toHaveCount(0)
  await cards(page).first().tap()
  await expect(page.locator("input[data-bulk-entry-checkbox]").first()).toBeChecked()
  expect(await entryIds(page)).toEqual(ids)
  expect(puts).toEqual([])
  expect(await mock.mutations()).toEqual([])
})
test("SAME-STORY-6: a copy that arrives later leaves the story's link in place", async ({
  openApp,
  mock,
}) => {
  await mock.inject(1, { title: titles[0], feed: 2, age: 1 })
  await mock.inject(1, { title: titles[1], feed: 2, age: 2 })
  await mock.inject(1, { title: titles[0], feed: 3, age: 3 })
  const { context, page } = await openApp({
    path: null,
    width: 420,
    height: 912,
    touch: true,
    settings: { ...settings, articleListLayout: "list", removeDuplicates: "title", pageSize: 2 },
  })
  let release
  const gate = new Promise((resolve) => {
    release = resolve
  })
  let pages = 0
  await context.route(
    (url) => url.pathname === "/v1/entries" && url.searchParams.get("limit") === "2",
    async (route) => {
      pages += 1
      if (pages === 2) {
        await gate
      }
      await route.continue()
    },
  )
  await page.goto("/all")
  const link = cards(page).first()
  await expect(link).toContainText(titles[0])
  await expect(pill(page)).toHaveCount(0)
  // A new element would lose what observes it: marking as read on scroll, the focus, a swipe under way.
  const element = await link.elementHandle()
  release()
  await expect(pill(page).first()).toBeVisible()
  expect(await link.evaluate((node, first) => node === first, element)).toBe(true)
})
