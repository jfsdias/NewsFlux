// eslint-disable-next-line import/no-relative-parent-imports -- exercise every layout offered by the product.
import { ARTICLE_LIST_LAYOUT_OPTIONS } from "../src/utils/settings-options.js"

import { expect, test } from "./support/fixtures.js"

const title = `Harbor authority announces a new timetable for the reopening of the main port after extensive repairs to the breakwater and the completion of safety inspections ${"waterfront".repeat(
  6,
)}`

const compactTitle = `Railway officials publish a revised schedule for commuter trains during bridge construction ${"railway".repeat(16)}`

const headlines =
  ".article-entry-title, a.home-essentials-title, .home-essentials-other-title, .mag-headline"

// Measure one snapshot so virtualized rows cannot change between counting and checking them.
const checkHeadlines = async (page) => {
  await page.evaluate(() => document.fonts.ready)
  const clippedSources = await page
    .locator(
      ".mag-eyebrow, .grid-card-source > span, .card-source-title, .list-entry-source-title, .row-card-source, .tile-card-source, .editorial-brief-source",
    )
    .filter({ visible: true })
    .evaluateAll((sources) =>
      sources
        .filter(
          (source) =>
            getComputedStyle(source).textOverflow === "ellipsis" ||
            source.scrollWidth > source.clientWidth + 1 ||
            source.scrollHeight > source.clientHeight + 1,
        )
        .map((source) => source.textContent),
    )
  expect(clippedSources).toEqual([])
  const failures = await page
    .locator(headlines)
    .filter({ visible: true })
    .evaluateAll((nodes) => {
      const problems = []
      for (const node of nodes) {
        const report = (reason) =>
          problems.push(`${node.className} (${node.textContent.slice(0, 30)}): ${reason}`)
        const style = getComputedStyle(node)
        if (style.webkitLineClamp !== "none") {
          report(`line clamp ${style.webkitLineClamp}`)
        }
        if (style.textOverflow === "ellipsis") {
          report("ellipsis")
        }
        const vertical = node.scrollHeight - node.clientHeight
        const horizontal = node.scrollWidth - node.clientWidth
        if (vertical > 1 || horizontal > 1) {
          report(`overflow: ${vertical}px vertical, ${horizontal}px horizontal`)
        }

        const card = node.closest(
          ".article-entry-card-shell, .article-entry, li.home-essentials-item, .home-other-sources, .mag-story",
        )
        if (!card) {
          throw new Error(`Missing card for ${node.className}`)
        }
        const rect = node.getBoundingClientRect()
        for (let parent = node.parentElement; parent; parent = parent.parentElement) {
          // Catch up also promises containment when the story itself allows overflow.
          if (getComputedStyle(parent).overflow !== "visible" || parent.matches(".mag-story")) {
            const bounds = parent.getBoundingClientRect()
            if (
              rect.top < bounds.top - 1 ||
              rect.bottom > bounds.bottom + 1 ||
              rect.left < bounds.left - 1 ||
              rect.right > bounds.right + 1
            ) {
              report(`clipped by ${parent.className}`)
            }
          }
          if (parent === card) {
            break
          }
        }

        // Essentials pads the link beyond the text to give it a 44px tap target.
        let content = rect
        if (node.matches("a.home-essentials-title")) {
          const text = document.createRange()
          text.selectNodeContents(node)
          content = text.getBoundingClientRect()
        }
        const neighbors = card.querySelectorAll(
          [
            ".mag-eyebrow, .mag-star, .mag-lead-meta",
            ".media-label, .row-card-meta, .tile-card-meta, .row-card-star",
            ".list-entry-source, .list-entry-meta, .list-entry-star",
            ".card-meta, .card-compact-meta, .icon-starred, .editorial-brief-meta",
            ".grid-card-meta, .grid-card-footer, .grid-card-star",
            ".home-essentials-chip, .home-essentials-plus",
          ].join(", "),
        )
        for (const neighbor of neighbors) {
          const box = neighbor.getBoundingClientRect()
          if (
            Math.min(content.right, box.right) > Math.max(content.left, box.left) &&
            Math.min(content.bottom, box.bottom) > Math.max(content.top, box.top)
          ) {
            report(`overlaps ${neighbor.getAttribute("class")}`)
          }
        }
      }
      return nodes.length > 0 ? problems : ["No visible headlines"]
    })
  expect(failures).toEqual([])
}

const checkLargeText = async (openApp, width, height) => {
  const { page } = await openApp({
    path: "",
    width,
    height,
    touch: true,
    ...(width === 951 && {
      userAgent:
        "Mozilla/5.0 (iPhone; CPU iPhone OS 26_2 like Mac OS X) AppleWebKit/605.1.15 Version/26.2 Mobile/15E148 Safari/604.1",
    }),
    settings: { themeMode: "dark", markReadBy: "manually" },
  })
  for (const [path, selector] of [
    ["/", ".home-header-title h1, .grid-card-source-title, .card-source-title"],
    ["/catch-up", ".mag-eyebrow"],
    ["/all", ".grid-card-source-title"],
    ["/all/entry/501", ".article-title a"],
  ]) {
    await page.goto(path)
    await page.evaluate(() => {
      document.documentElement.style.fontSize = "32px"
    })
    await expect(page.locator("html")).toHaveCSS("font-size", "32px")
    const labels = page.locator(selector).filter({ visible: true })
    await expect(labels.first()).toBeVisible()
    await expect(page.getByText("Reload NewsFlux", { exact: true })).toHaveCount(0)
    await page.evaluate(() => document.fonts.ready)
    if (path === "/" && width === 616) {
      // The open Fold gives each small highlight the full width, not half of it.
      await expect(page.locator(".home-highlight-secondaries")).toHaveCSS(
        "grid-template-columns",
        /^[\d.]+px$/,
      )
    }
    expect(
      await labels.evaluateAll((nodes) =>
        nodes
          .filter(
            (node) =>
              node.scrollWidth > node.clientWidth + 1 ||
              node.scrollHeight > node.clientHeight + 1 ||
              getComputedStyle(node).textOverflow === "ellipsis",
          )
          .map((node) => node.textContent),
      ),
    ).toEqual([])
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
    ).toBeLessThanOrEqual(1)
  }
}

// The pages are cut again when the photos and the serif font arrive, so a card that was listed may
// be on another page a moment later: the walk starts over until a whole page holds.
const checkCatchUpPage = async (page) => {
  await expect(async () => {
    for (const headline of await page.locator(".mag-headline").all()) {
      await headline.scrollIntoViewIfNeeded({ timeout: 3000 })
      expect(
        await headline.evaluate(
          (node) => {
            const rect = node.getBoundingClientRect()
            const story = node.closest(".mag-story").getBoundingClientRect()
            return [
              rect.top >= story.top - 1,
              rect.bottom <= story.bottom + 1,
              node.scrollHeight <= node.clientHeight + 1,
              node.scrollWidth <= node.clientWidth + 1,
            ]
          },
          undefined,
          { timeout: 3000 },
        ),
      ).toEqual([true, true, true, true])
    }
  }).toPass({ timeout: 20_000 })
  await checkHeadlines(page)
}

// A headline with an unbroken word, short enough for two cards on one page: a wide page's columns
// are narrow, so its word is shorter there (still wider than a column).
const shortTitle = (width) => `Harbor authority ${"waterfront".repeat(width < 600 ? 6 : 3)}`

// Catch up with every headline replaced by `headline`.
const openCatchUp = async ({ mock, openApp, width, height, touch }, headline) => {
  await mock.dataset("morning")
  const { page } = await openApp({ path: "", width, height, touch })
  await page.route("**/v1/entries?*", async (route) => {
    const response = await route.fetch()
    const data = await response.json()
    for (const entry of data.entries) {
      entry.title = `${entry.id} ${headline}`
    }
    await route.fulfill({ response, json: data })
  })
  await page.goto("/catch-up")
  // No page-turn animation: a page is measured where it rests.
  await page.addStyleTag({ content: ".mag-turn { animation: none !important }" })
  await expect(page.locator(".mag-lead-headline").first()).toContainText(headline)
  await page.evaluate(() => document.fonts.ready)
  return page
}

const checkCatchUp = async ({ mock, openApp, width, height, touch = false }) => {
  const options = { mock, openApp, width, height, touch }
  // The longest headline, on the lead: two of these cards need not fit on one page.
  const long = await openCatchUp(options, title)
  await checkCatchUpPage(long)
  await long.unrouteAll({ behavior: "wait" })

  // A page holds only whole cards, so a second story is checked with the shorter headline; pages
  // are turned up to the first that has one.
  const headline = shortTitle(width)
  const page = await openCatchUp(options, headline)
  const secondary = page.locator(".mag-secondary-headline").first()
  for (let index = 0; ; index += 1) {
    await expect(page.locator(".mag-page").first()).toHaveAttribute(
      "data-page-index",
      String(index),
    )
    await checkCatchUpPage(page)
    if ((await secondary.count()) > 0) {
      break
    }
    await page.getByRole("button", { name: "Next page", exact: true }).first().click()
  }
  await expect(secondary).toContainText(headline)
  await page.unrouteAll({ behavior: "wait" })
}

for (const [width, height] of [
  [390, 844],
  [467, 669],
  [1280, 800],
]) {
  for (const layout of [...ARTICLE_LIST_LAYOUT_OPTIONS.map(({ value }) => value), "home"]) {
    test(`FULL-HEADLINES-${width}-${layout}: Full headline in ${layout} at ${width}x${height}`, async ({
      mock,
      openApp,
    }) => {
      await mock.inject(1, { title, feed: 2, age: 1, starred: true })
      if (layout === "home") {
        await mock.inject(1, {
          title: compactTitle,
          feed: 3,
          age: 2,
        })
      }
      if (layout === "editorial") {
        await mock.inject(1, {
          title: `Brief: ${title}`,
          feed: 3,
          age: 0,
          status: "read",
          starred: true,
        })
      }
      const { page } = await openApp({
        path: layout === "home" ? "/" : "/all",
        width,
        height,
        settings: {
          articleListLayout: layout === "home" ? "column" : layout,
          themeMode: "dark",
          ...(layout === "editorial" && { showStatus: "all" }),
          markReadBy: "manually",
        },
      })
      await expect(
        page.locator(".article-entry-title:not(.editorial-brief-title)").filter({ hasText: title }),
      ).toBeVisible()
      if (layout === "home") {
        await expect(page.locator(".home-highlight-card .grid-card-title")).toContainText(title)
        await expect(
          page
            .locator(".home-row .card-content-compact .card-title")
            .filter({ hasText: compactTitle }),
        ).toBeVisible()
      }
      if (layout === "editorial") {
        await expect(
          page.locator(".editorial-brief-title").filter({ hasText: title }),
        ).toBeVisible()
      }
      await checkHeadlines(page)
    })
  }

  test.describe("Home Essentials", () => {
    test.use({ essentials: true })
    test(`FULL-HEADLINES-${width}-essentials: Full grouped headlines at ${width}x${height}`, async ({
      mock,
      openApp,
    }) => {
      for (const feed of [2, 3, 4]) {
        await mock.inject(1, { title, feed, age: feed - 1 })
      }
      const { page } = await openApp({
        path: "/",
        width,
        height,
        settings: { markReadBy: "manually" },
      })
      const item = page.locator("li.home-essentials-item").filter({ hasText: title })
      await expect(item.locator("a.home-essentials-title:visible")).toHaveText(title)
      await item.locator("button.home-essentials-sources").click()
      await expect(item.locator(".home-essentials-other-title:visible")).toHaveText([
        title,
        title,
        title,
      ])
      await checkHeadlines(page)
    })
  })

  test(`FULL-HEADLINES-${width}-catch-up: Catch up keeps long leads and secondary headlines inside their stories at ${width}x${height}`, async ({
    mock,
    openApp,
  }) => {
    await checkCatchUp({ mock, openApp, width, height })
  })
}

for (const [width, height] of [
  [390, 844],
  [951, 669],
  [467, 669],
  [1280, 800],
]) {
  test(
    `FULL-HEADLINES-${width}-catch-up-webkit: Full Catch up headlines in WebKit at ${width}x${height}`,
    { tag: "@webkit" },
    async ({ mock, openApp }) => {
      await checkCatchUp({ mock, openApp, width, height, touch: width < 1000 })
      switch (width) {
        case 390: {
          await checkLargeText(openApp, 420, 912)

          break
        }
        case 467: {
          await checkLargeText(openApp, 616, 816)

          break
        }
        case 951: {
          await checkLargeText(openApp, width, height)

          break
        }
        // No default
      }
    },
  )
}
