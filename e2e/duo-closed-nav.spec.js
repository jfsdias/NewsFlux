import { expect, test } from "./support/fixtures.js"

/*
 * DUO-NAV — the closed-Duo navigation defects, guarded at every target phone viewport
 * (Duo closed 466x678, iPhone Air 420x912, Z Fold 8 closed 416x657, 390x844), dark first then light:
 *
 *  1. Feed, category and attention titles in the Sources list never truncate with an ellipsis:
 *     they wrap (long-title fixture), so scrollWidth <= clientWidth and text-overflow != ellipsis.
 *  2. Bottom-navigation badges cap at "99+", overlap at most 25% of their icon's box, stay
 *     inside their own tab, and never cover the tab label (Home, All, Today, Starred, Sources all fit).
 *  4. Category header rows read [count][⋮][chevron] exactly like feed rows, with the ⋮ centred
 *     and >= 44px; the chevron is its own >= 44px toggle (same handler, its own aria-expanded),
 *     and the ⋮ opens the menu without toggling.
 *  3. Every scrollable view (Sources, All, Today, Starred, Home) scrolls its real last data item
 *     (identified by a known fixture) fully above the floating bar.
 *
 * DUO-NAV-3 checks the Duo open landscape (951x669, fold at x~475.5) for regressions, including
 * the medium rail. DUO-NAV-5 re-checks the badge geometry at 390/416/420/466/475.
 * DUO-NAV-6-475 covers the Duo-open Split View pane (~475x669, app in half the screen, touch).
 * DUO-NAV-7-1280 covers the desktop Sidebar's Virtualizer with an enlarged fixture (the mock's
 * "sidebar" dataset: 8 categories, 53 feeds, several long titles spread through the first
 * category): the category's own scroll container overflows for real and is scrolled in steps to
 * its end, so rows really recycle; at the top, the middle and the end, wrapped titles keep their
 * real height and no two rows overlap.
 */

const PHONES = [
  { id: "466", width: 466, height: 678 }, // Surface Duo closed
  { id: "420", width: 420, height: 912 }, // iPhone Air
  { id: "416", width: 416, height: 657 }, // Galaxy Z Fold 8 closed
  { id: "390", width: 390, height: 844 },
]
const SCHEMES = ["dark", "light"]
const CATEGORY_NAMES = ["Tecnologia", "Mundo", "Economia", "Ciência"]

const LONG_FEED_TITLE =
  "STJ — Informativo de Jurisprudência do Superior Tribunal de Justiça, edição extraordinária com súmulas vinculantes"
const LONG_ATTENTION_TITLE =
  "Câmara dos Deputados — Comisión de Constitución e Justicia e de Cidadania, secretaria executiva"
// Known last-item fixtures: injected so they sort last in their view (oldest, or oldest within
// the last 24 hours for Today), and the last feed of the last category on Sources.
const LAST_ALL_TITLE = "DUO-NAV-LAST-ALL — the oldest entry, so the real last row of All and Home"
const LAST_TODAY_TITLE = "DUO-NAV-LAST-TODAY — the oldest entry still inside the last 24 hours"
const LAST_STARRED_TITLE = "DUO-NAV-LAST-STARRED — the oldest starred entry"
const LAST_SOURCE_TITLE =
  "ZZZ DUO-NAV-LAST-SOURCE — feed 5 renamed, the last feed of the last category on Sources"
// DUO-NAV-7-1280's enlarged sidebar fixture (the mock's "sidebar" dataset): the first category has
// 32 feeds, several of them long-titled, and its last feed sorts last — the true last row of the
// Virtualizer, identified by this known title.
const LAST_SIDEBAR_ROW_TITLE = "ZZZ DUO-NAV-7-LAST"
const SIDEBAR_FIRST_CATEGORY_FEED_COUNT = 32
// A long-titled feed of the first category that sorts near the top, so it is mounted at the start
// and again after scrolling back up (its row gets recycled in between).
const FIRST_LONG_SIDEBAR_FEED_ID = "3"

const openPhone = (openApp, { path, width, height, scheme }) =>
  openApp({
    path,
    width,
    height,
    touch: true,
    deviceScaleFactor: 3,
    settings: {
      themeMode: scheme,
      showStatus: "all",
      compactNavDestinations: ["home", "all", "today", "starred"],
    },
  })

const expandAllCategories = async (page) => {
  for (const name of CATEGORY_NAMES) {
    const toggle = page.locator("button.sources-category-toggle", { hasText: name })
    if ((await toggle.getAttribute("aria-expanded")) !== "true") {
      await toggle.click()
    }
  }
}

const settle = (page) =>
  page.evaluate(
    () =>
      new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(resolve, 60))),
      ),
  )

// Titles in navigation wrap: no ellipsis, no nowrap, and the laid-out text fits its box.
const titleReport = (page) =>
  page.evaluate(() =>
    [
      ...document.querySelectorAll(
        ".sources-feed-title, .sources-category-name, .sources-attention-name",
      ),
    ].map((element) => {
      const style = getComputedStyle(element)
      return {
        cls: element.className,
        text: element.textContent,
        textOverflow: style.textOverflow,
        whiteSpace: style.whiteSpace,
        scrollWidth: element.scrollWidth,
        clientWidth: element.clientWidth,
      }
    }),
  )

const navReport = (page) =>
  page.evaluate(() => {
    const items = [...document.querySelectorAll(".compact-nav-item")].map((item) => {
      const badge = item.querySelector(".compact-nav-badge")
      const label = item.querySelector(".compact-nav-label")
      const icon = item.querySelector(".compact-nav-icon-wrapper")
      const itemRect = item.getBoundingClientRect()
      const badgeRect = badge?.getBoundingClientRect()
      const labelRect = label?.getBoundingClientRect()
      const iconRect = icon?.getBoundingClientRect()
      return {
        key: item.dataset.navKey,
        item: itemRect
          ? {
              left: itemRect.left,
              top: itemRect.top,
              right: itemRect.right,
              bottom: itemRect.bottom,
            }
          : null,
        badge: badgeRect
          ? {
              text: badge.textContent,
              fontSize: Number.parseFloat(getComputedStyle(badge).fontSize),
              overflow: badge.scrollWidth - badge.clientWidth,
              left: badgeRect.left,
              top: badgeRect.top,
              right: badgeRect.right,
              bottom: badgeRect.bottom,
              width: badgeRect.width,
              height: badgeRect.height,
            }
          : null,
        label: label
          ? {
              text: label.textContent,
              left: labelRect.left,
              top: labelRect.top,
              right: labelRect.right,
              bottom: labelRect.bottom,
              scrollWidth: label.scrollWidth,
              clientWidth: label.clientWidth,
            }
          : null,
        icon: iconRect
          ? {
              left: iconRect.left,
              top: iconRect.top,
              right: iconRect.right,
              bottom: iconRect.bottom,
              width: iconRect.width,
              height: iconRect.height,
            }
          : null,
      }
    })
    return { items }
  })

// The badge geometry contract: capped text, at most 25% of the icon box covered, inside its own
// tab on every edge, and never intersecting the tab label, which stays fully visible.
const expectBadgeGeometry = (nav, context) => {
  const badged = nav.items.filter(({ badge }) => badge)
  for (const item of badged) {
    const { badge, icon, label, key } = item
    expect(badge.text, `${context} ${key} badge text`).toMatch(/^(99\+|\d{1,2})$/u)
    expect(badge.text).not.toBe("999+")
    expect(badge.fontSize).toBeGreaterThanOrEqual(12)
    expect(badge.overflow).toBeLessThanOrEqual(1)
    const overlapX = Math.max(
      0,
      Math.min(badge.right, icon.right) - Math.max(badge.left, icon.left),
    )
    const overlapY = Math.max(
      0,
      Math.min(badge.bottom, icon.bottom) - Math.max(badge.top, icon.top),
    )
    const iconArea = icon.width * icon.height
    expect(
      overlapX * overlapY,
      `${context} ${key}: badge ∩ icon ${overlapX}x${overlapY} = ${overlapX * overlapY}px² > 25% of ${iconArea}px²`,
    ).toBeLessThanOrEqual(0.25 * iconArea + 0.5)
    expect(
      overlapY,
      `${context} ${key}: badge overlaps ${overlapY}px of the ${icon.height}px icon (> 25% of its height)`,
    ).toBeLessThanOrEqual(0.25 * icon.height + 0.5)
    expect(
      badge.left,
      `${context} ${key}: badge left ${badge.left} inside tab ${item.item.left}`,
    ).toBeGreaterThanOrEqual(item.item.left - 0.5)
    expect(
      badge.right,
      `${context} ${key}: badge right ${badge.right} inside tab ${item.item.right}`,
    ).toBeLessThanOrEqual(item.item.right + 0.5)
    expect(
      badge.top,
      `${context} ${key}: badge top ${badge.top} inside tab top ${item.item.top}`,
    ).toBeGreaterThanOrEqual(item.item.top - 0.5)
    expect(
      badge.bottom,
      `${context} ${key}: badge bottom ${badge.bottom} inside tab bottom ${item.item.bottom}`,
    ).toBeLessThanOrEqual(item.item.bottom + 0.5)
    expect(
      badge.right,
      `${context} ${key}: badge stays near the icon's top-right (icon right ${icon.right})`,
    ).toBeLessThanOrEqual(icon.right + 12)
    const labelOverlapX = Math.max(
      0,
      Math.min(badge.right, label.right) - Math.max(badge.left, label.left),
    )
    const labelOverlapY = Math.max(
      0,
      Math.min(badge.bottom, label.bottom) - Math.max(badge.top, label.top),
    )
    expect(
      labelOverlapX * labelOverlapY,
      `${context} ${key}: badge ∩ label = ${labelOverlapX}x${labelOverlapY}`,
    ).toBe(0)
  }
  for (const item of nav.items) {
    expect(
      item.label.scrollWidth,
      `${context} ${item.key} label "${item.label.text}" fully visible (scrollWidth ${item.label.scrollWidth} > clientWidth ${item.label.clientWidth})`,
    ).toBeLessThanOrEqual(item.label.clientWidth + 1)
    expect(item.label.left, `${context} ${item.key} label inside its tab`).toBeGreaterThanOrEqual(
      item.item.left - 0.5,
    )
    expect(item.label.right, `${context} ${item.key} label inside its tab`).toBeLessThanOrEqual(
      item.item.right + 0.5,
    )
  }
  return badged
}

// The header row and a feed row side by side: which of [count][⋮][chevron] comes in which order,
// and how centred.
const orderReport = (page) =>
  page.evaluate(() => {
    const rows = [...document.querySelectorAll(".sources-category-header, li.sources-feed")]
    return rows
      .map((row) => {
        const badge = row.querySelector(".count-badge")?.getBoundingClientRect()
        const more = row.querySelector(".sources-more")?.getBoundingClientRect()
        const chevron = row.querySelector(".sources-category-chevron")?.getBoundingClientRect()
        const rowRect = row.getBoundingClientRect()
        return {
          row: row.className,
          rowMidY: rowRect.top + rowRect.height / 2,
          badge: badge
            ? { left: badge.left, right: badge.right, midY: badge.top + badge.height / 2 }
            : null,
          more: more
            ? {
                left: more.left,
                right: more.right,
                height: more.height,
                midY: more.top + more.height / 2,
              }
            : null,
          chevron: chevron
            ? { left: chevron.left, right: chevron.right, height: chevron.height }
            : null,
        }
      })
      .filter((row) => row.badge && row.more)
  })

// Scroll the view's scroller to its very end until the known last data item is mounted, then
// measure that item against the floating bar: its bottom must be <= the bar's top.
const lastItemReport = async (page, { rowSelector, markerText }) => {
  const report = await page.evaluate(
    async ({ rowSelector, markerText, pauseMs }) => {
      const sleep = () =>
        new Promise((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(resolve, pauseMs))),
        )
      const findScroller = () => {
        const sourcesPage = document.querySelector(".sources-page")
        if (
          sourcesPage &&
          sourcesPage.scrollHeight > sourcesPage.clientHeight + 1 &&
          sourcesPage.querySelector(rowSelector)
        ) {
          return sourcesPage
        }
        for (const node of document.querySelectorAll("*")) {
          const style = getComputedStyle(node)
          if (
            /(auto|scroll)/u.test(style.overflowY) &&
            node.scrollHeight > node.clientHeight + 1 &&
            node.querySelector(rowSelector)
          ) {
            return node
          }
        }
        return document.scrollingElement
      }
      const scroller = findScroller()
      const rows = () => [...document.querySelectorAll(rowSelector)]
      const hasMarker = (row) =>
        row.textContent.includes(markerText) ||
        (row.getAttribute("aria-label") ?? "").includes(markerText)
      // Scroll to the very end and keep going until the scroller stays at its end with an
      // unchanged scrollHeight and the marker mounted: row heights are measured as they mount
      // (wrapped titles grow rows), so the end can move while we scroll.
      let stableEnds = 0
      let lastHeight = -1
      for (let index = 0; index < 40 && stableEnds < 6; index += 1) {
        scroller.scrollTop = scroller.scrollHeight
        await sleep()
        const atEnd = scroller.scrollTop >= scroller.scrollHeight - scroller.clientHeight - 1
        const found = rows().some((row) => hasMarker(row))
        const heightStable = Math.abs(scroller.scrollHeight - lastHeight) <= 1
        lastHeight = scroller.scrollHeight
        stableEnds = atEnd && found && heightStable ? stableEnds + 1 : 0
      }
      const bar = document.querySelector(".compact-nav-bar")?.getBoundingClientRect()
      const allRows = rows()
      const marker = allRows.find((row) => hasMarker(row)) ?? null
      const last = allRows.at(-1) ?? null
      return {
        path: location.pathname,
        scroller: String(scroller.className || scroller.tagName).slice(0, 48),
        rowCount: allRows.length,
        barTop: bar ? bar.top : null,
        barHeight: bar ? bar.height : null,
        markerFound: Boolean(marker),
        markerIsLast: Boolean(marker && last === marker),
        markerBottom: marker ? marker.getBoundingClientRect().bottom : null,
        clearsBar: Boolean(marker && bar && marker.getBoundingClientRect().bottom <= bar.top),
        viewportHeight: innerHeight,
      }
    },
    { rowSelector, markerText, pauseMs: 100 },
  )
  await settle(page)
  return report
}

for (const { id, width, height } of PHONES) {
  for (const scheme of SCHEMES) {
    test(`DUO-NAV-1-${id}-${scheme}: titles wrap (no ellipsis), badges cap at 99+ and cover at most 25% of their icon inside their tab, and header rows read [count][⋮][chevron] like feed rows`, async ({
      mock,
      openApp,
    }) => {
      // Long-title fixtures: one feed, one failing source in Needs attention, and a huge unread
      // count so the navigation badges have to cap.
      await mock.renameFeed(1, LONG_FEED_TITLE)
      await mock.renameFeed(2, LONG_ATTENTION_TITLE)
      await mock.seedFeed(2, { state: "error", message: "unreachable", count: 4 })
      await mock.inject(1200, { feed: 1 })

      const { page } = await openPhone(openApp, { path: "/sources", width, height, scheme })
      await expect(page.getByRole("heading", { name: "Sources", level: 1 })).toBeVisible()
      await expandAllCategories(page)
      await expect(page.locator(".sources-feed-title", { hasText: "STJ" }).first()).toBeVisible()
      await page.evaluate(() => document.fonts.ready)
      await settle(page)

      // 1. Titles wrap: never an ellipsis, never nowrap, and the text fits its box.
      const titles = await titleReport(page)
      expect(titles.length, `${id}-${scheme}: title elements found`).toBeGreaterThan(5)
      const longTitle = titles.find((title) => title.text.startsWith("STJ"))
      expect(longTitle, `${id}-${scheme}: the long-title feed fixture is rendered`).toBeTruthy()
      for (const title of titles) {
        expect(title.textOverflow, `${id}-${scheme} ${title.cls} text-overflow`).not.toBe(
          "ellipsis",
        )
        expect(title.whiteSpace, `${id}-${scheme} ${title.cls} white-space may wrap`).not.toBe(
          "nowrap",
        )
        expect(
          title.scrollWidth,
          `${id}-${scheme} ${title.cls} "${title.text.slice(0, 24)}" scrollWidth ${title.scrollWidth} > clientWidth ${title.clientWidth}`,
        ).toBeLessThanOrEqual(title.clientWidth + 1)
      }

      // 2. Badges: capped, at most 25% of the icon covered, inside their tab, label clear.
      // The bottom bar shrinks to a pill while the page is scrolled (BAR-PILL); this geometry is
      // about the full bar, so measure back at the top of the page.
      await page.evaluate(() => {
        const scroller = document.querySelector(".sources-page")
        if (scroller) {
          scroller.scrollTop = 0
        }
      })
      await settle(page)
      const nav = await navReport(page)
      // BAR-PICK: openPhone seeds a 4-pick (home, all, today, starred), so the bar shows
      // exactly those four keys in canonical order.
      expect(nav.items.map(({ key }) => key)).toEqual(["home", "all", "today", "starred"])
      const badged = expectBadgeGeometry(nav, `${id}-${scheme}`)
      expect(badged.length, `${id}-${scheme}: badges rendered`).toBeGreaterThanOrEqual(2)

      // 4. Order: header rows and feed rows both read [count][⋮], chevron last; ⋮ centred, >= 44px.
      const order = await orderReport(page)
      const headers = order.filter(({ row }) => row === "sources-category-header")
      const feeds = order.filter(({ row }) => row === "sources-feed")
      expect(headers.length, `${id}-${scheme}: category headers measured`).toBeGreaterThanOrEqual(4)
      expect(feeds.length, `${id}-${scheme}: feed rows measured`).toBeGreaterThanOrEqual(6)
      for (const row of [...headers, ...feeds]) {
        expect(
          row.badge.right,
          `${id}-${scheme} ${row.row}: count (right ${row.badge.right}) stays left of ⋮ (left ${row.more.left})`,
        ).toBeLessThanOrEqual(row.more.left + 0.5)
        expect(
          row.more.height,
          `${id}-${scheme} ${row.row}: ⋮ touch target`,
        ).toBeGreaterThanOrEqual(44)
        expect(
          Math.abs(row.more.midY - row.rowMidY),
          `${id}-${scheme} ${row.row}: ⋮ vertically centred`,
        ).toBeLessThanOrEqual(2)
        expect(
          Math.abs(row.badge.midY - row.rowMidY),
          `${id}-${scheme} ${row.row}: count vertically centred`,
        ).toBeLessThanOrEqual(2)
      }
      for (const row of headers) {
        expect(
          row.chevron,
          `${id}-${scheme}: the chevron is rendered in the header row`,
        ).toBeTruthy()
        expect(
          row.chevron.height,
          `${id}-${scheme}: the chevron is its own >= 44px toggle`,
        ).toBeGreaterThanOrEqual(44)
        expect(
          row.chevron.left,
          `${id}-${scheme}: the chevron is the last item, right of ⋮ (⋮ right ${row.more.right})`,
        ).toBeGreaterThanOrEqual(row.more.right - 0.5)
      }

      const overflow = await page.evaluate(() => document.documentElement.scrollWidth)
      expect(overflow, `${id}-${scheme}: no horizontal overflow`).toBeLessThanOrEqual(width + 1)
    })
  }
}

for (const { id, width, height } of PHONES) {
  test(`DUO-NAV-2-${id}: the real last item of Sources, All, Today, Starred and Home scrolls fully above the floating bar`, async ({
    mock,
    openApp,
  }) => {
    // Known last-item fixtures: renamed last feed on Sources; injected markers that sort last
    // in All/Home (oldest overall), Today (oldest within the last 24h) and Starred (oldest starred).
    await mock.renameFeed(5, LAST_SOURCE_TITLE)
    // Strictly the oldest entry overall (a unique age), so it is the last row of All and Home.
    await mock.inject(1, { feed: 1, age: 999_999, title: LAST_ALL_TITLE })
    await mock.inject(1, { feed: 2, age: 1430, title: LAST_TODAY_TITLE })
    await mock.inject(1, { feed: 3, age: 99_999, starred: true, title: LAST_STARRED_TITLE })

    const cases = [
      {
        path: "/sources",
        rowSelector: "li.sources-feed",
        marker: LAST_SOURCE_TITLE,
        sources: true,
      },
      { path: "/all", rowSelector: "a.article-entry", marker: LAST_ALL_TITLE },
      { path: "/today", rowSelector: "a.article-entry", marker: LAST_TODAY_TITLE },
      { path: "/starred", rowSelector: "a.article-entry", marker: LAST_STARRED_TITLE },
      { path: "/", rowSelector: "a.article-entry", marker: LAST_ALL_TITLE },
    ]
    for (const { path, rowSelector, marker, sources } of cases) {
      const { page } = await openPhone(openApp, { path, width, height, scheme: "dark" })
      if (sources) {
        await expect(page.getByRole("heading", { name: "Sources", level: 1 })).toBeVisible()
        await expandAllCategories(page)
      } else {
        await expect(page.locator("a.article-entry").first()).toBeVisible({ timeout: 20_000 })
      }
      await settle(page)
      const report = await lastItemReport(page, { rowSelector, markerText: marker })
      expect(report.barTop, `${id} ${path}: the floating bar is rendered`).not.toBeNull()
      expect(report.barHeight, `${id} ${path}: bar height`).toBeGreaterThanOrEqual(56)
      expect(
        report.markerFound,
        `${id} ${path}: the known last item was reached by scrolling the scroller to its end (scroller ${report.scroller}, ${report.rowCount} rows mounted)`,
      ).toBe(true)
      expect(
        report.markerIsLast,
        `${id} ${path}: the known last item is the last data row of the view`,
      ).toBe(true)
      expect(
        report.clearsBar,
        `${id} ${path}: last item bottom ${report.markerBottom} vs bar top ${report.barTop} (scroller ${report.scroller})`,
      ).toBe(true)
    }

    // The Sources reserve is in flow (not scroll-container padding, which WebKit drops), and at
    // least the bar height + safe area.
    const { page } = await openPhone(openApp, { path: "/sources", width, height, scheme: "dark" })
    await expect(page.getByRole("heading", { name: "Sources", level: 1 })).toBeVisible()
    const reserve = await page.evaluate(() => {
      const body = document.querySelector(".sources-body")
      const scroller = document.querySelector(".sources-page")
      const bar = document.querySelector(".compact-nav-bar").getBoundingClientRect()
      return {
        bodyPaddingBottom: Number.parseFloat(getComputedStyle(body).paddingBottom),
        scrollerPaddingBottom: Number.parseFloat(getComputedStyle(scroller).paddingBottom),
        barHeight: bar.height,
      }
    })
    expect(
      reserve.bodyPaddingBottom,
      `${id}: in-flow reserve ${reserve.bodyPaddingBottom} >= bar ${reserve.barHeight}`,
    ).toBeGreaterThanOrEqual(reserve.barHeight)
    expect(
      reserve.scrollerPaddingBottom,
      `${id}: the scroller itself carries no bottom padding (WebKit drops it)`,
    ).toBe(0)
  })
}

test("DUO-NAV-3-951: the Duo open landscape (951x669, fold at x~475.5) keeps the rail intact and the Sources titles wrapping", async ({
  mock,
  openApp,
}) => {
  await mock.renameFeed(1, LONG_FEED_TITLE)
  await mock.inject(1200, { feed: 1 })

  const { page } = await openApp({
    path: "/sources",
    width: 951,
    height: 669,
    touch: true,
    deviceScaleFactor: 3,
    settings: { themeMode: "dark", showStatus: "all" },
  })
  await expect(page.getByTestId("sources-page")).toBeVisible()
  // MEDIUM window class: the rail, not the floating compact bar.
  await expect(page.getByTestId("compact-nav-bar")).toHaveCount(0)
  await expect(page.getByTestId("medium-navigation-rail")).toBeVisible()

  await expandAllCategories(page)
  await page.evaluate(() => document.fonts.ready)
  await settle(page)

  const titles = await titleReport(page)
  expect(titles.length, "951: title elements found").toBeGreaterThan(5)
  for (const title of titles) {
    expect(title.textOverflow, `951 ${title.cls}`).not.toBe("ellipsis")
    expect(title.scrollWidth, `951 ${title.cls} fits its box`).toBeLessThanOrEqual(
      title.clientWidth + 1,
    )
  }

  // The rail itself: labels fully visible, items not overlapping, badges inside the 80px rail
  // and clear of the labels (no regression against main).
  const rail = await page.evaluate(() => {
    const railEl = document.querySelector(".medium-navigation-rail")
    const railRect = railEl?.getBoundingClientRect()
    const items = [...document.querySelectorAll(".medium-navigation-item")].map((item) => {
      const rect = item.getBoundingClientRect()
      const label = item.querySelector(".medium-navigation-label")
      const labelRect = label?.getBoundingClientRect()
      const badge = item.querySelector(".medium-navigation-badge")
      const badgeRect = badge?.getBoundingClientRect()
      return {
        key: item.dataset.navKey ?? item.className,
        rect: { top: rect.top, bottom: rect.bottom, left: rect.left, right: rect.right },
        label: label
          ? {
              text: label.textContent,
              scrollWidth: label.scrollWidth,
              clientWidth: label.clientWidth,
              left: labelRect.left,
              top: labelRect.top,
              right: labelRect.right,
              bottom: labelRect.bottom,
            }
          : null,
        badge: badgeRect
          ? {
              text: badge.textContent,
              fontSize: Number.parseFloat(getComputedStyle(badge).fontSize),
              overflow: badge.scrollWidth - badge.clientWidth,
              left: badgeRect.left,
              top: badgeRect.top,
              right: badgeRect.right,
              bottom: badgeRect.bottom,
            }
          : null,
      }
    })
    return {
      rail: railRect ? { left: railRect.left, right: railRect.right } : null,
      items,
    }
  })
  expect(rail.rail, "951: the rail is rendered").not.toBeNull()
  expect(rail.items.length, "951: rail items rendered").toBeGreaterThanOrEqual(5)
  const sortedItems = [...rail.items].toSorted((a, b) => a.rect.top - b.rect.top)
  for (let index = 1; index < sortedItems.length; index += 1) {
    expect(
      sortedItems[index - 1].rect.bottom,
      `951: rail items ${sortedItems[index - 1].key} and ${sortedItems[index].key} do not overlap`,
    ).toBeLessThanOrEqual(sortedItems[index].rect.top + 0.5)
  }
  for (const item of rail.items) {
    if (item.label) {
      expect(
        item.label.scrollWidth,
        `951 ${item.key}: rail label "${item.label.text}" fully visible (scrollWidth ${item.label.scrollWidth} > clientWidth ${item.label.clientWidth})`,
      ).toBeLessThanOrEqual(item.label.clientWidth + 1)
    }
    if (item.badge) {
      expect(item.badge.text, `951 ${item.key} rail badge`).toMatch(/^(99\+|\d{1,2})$/u)
      expect(item.badge.left, `951 ${item.key} badge inside the rail`).toBeGreaterThanOrEqual(
        rail.rail.left - 0.5,
      )
      expect(item.badge.right, `951 ${item.key} badge inside the rail`).toBeLessThanOrEqual(
        rail.rail.right + 0.5,
      )
      if (item.label) {
        const overlapX = Math.max(
          0,
          Math.min(item.badge.right, item.label.right) - Math.max(item.badge.left, item.label.left),
        )
        const overlapY = Math.max(
          0,
          Math.min(item.badge.bottom, item.label.bottom) - Math.max(item.badge.top, item.label.top),
        )
        expect(overlapX * overlapY, `951 ${item.key}: rail badge covers the label`).toBe(0)
      }
    }
  }

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth)
  expect(overflow, "951: no horizontal overflow across the fold").toBeLessThanOrEqual(951 + 1)
})

for (const { id, width, height } of [
  { id: "466", width: 466, height: 678 },
  { id: "390", width: 390, height: 844 },
]) {
  test(`DUO-NAV-4-${id}: tapping the chevron toggles the category; tapping ⋮ opens the menu without toggling`, async ({
    mock,
    openApp,
  }) => {
    await mock.inject(5, { feed: 1 })
    const { page } = await openPhone(openApp, { path: "/sources", width, height, scheme: "dark" })
    await expect(page.getByRole("heading", { name: "Sources", level: 1 })).toBeVisible()

    const chevron = page.locator('button.sources-category-chevron[data-category-chevron="1"]')
    const toggle = page.locator('button.sources-category-toggle[data-category-disclosure="1"]')
    const more = page.locator('button[data-category-edit-id="1"]')
    const list = page.locator("#sources-category-1")
    await expect(chevron).toBeVisible()
    await expect(toggle).toHaveAttribute("aria-expanded", "false")
    await expect(list).toBeHidden()

    const chevronBox = await chevron.boundingBox()
    expect(chevronBox.width, `${id}: chevron hit area width >= 44`).toBeGreaterThanOrEqual(44)
    expect(chevronBox.height, `${id}: chevron hit area height >= 44`).toBeGreaterThanOrEqual(44)
    expect(await chevron.getAttribute("aria-expanded"), `${id}: chevron aria-expanded`).toBe(
      "false",
    )
    const moreBox = await more.boundingBox()
    expect(
      chevronBox.x,
      `${id}: the chevron is the last header item, right of ⋮ (⋮ right ${moreBox.x + moreBox.width})`,
    ).toBeGreaterThanOrEqual(moreBox.x + moreBox.width - 0.5)

    // Tapping the chevron toggles the category.
    await chevron.tap()
    await expect(chevron).toHaveAttribute("aria-expanded", "true")
    await expect(toggle).toHaveAttribute("aria-expanded", "true")
    await expect(list).toBeVisible()
    await chevron.tap()
    await expect(chevron).toHaveAttribute("aria-expanded", "false")
    await expect(toggle).toHaveAttribute("aria-expanded", "false")
    await expect(list).toBeHidden()

    // Tapping ⋮ opens the actions menu without toggling the category.
    await more.tap()
    const menu = page.locator(".arco-dropdown-menu").first()
    await expect(menu).toBeVisible()
    await expect(page.locator(".arco-dropdown-menu-item").first()).toBeVisible()
    expect(
      await chevron.getAttribute("aria-expanded"),
      `${id}: ⋮ must not toggle the category (chevron aria-expanded)`,
    ).toBe("false")
    await expect(toggle).toHaveAttribute("aria-expanded", "false")
    await expect(list).toBeHidden()
  })
}

test("DUO-NAV-5: at 390, 416, 420, 466 and 475 widths the compact badge overlaps at most 25% of its icon, stays inside its tab and off the label", async ({
  mock,
  openApp,
}) => {
  // Huge unread and starred counts so All, Today and Starred all badge "99+".
  await mock.inject(1200, { feed: 1 })
  await mock.inject(1200, { feed: 2, starred: true })

  const widths = [
    { width: 390, height: 844 },
    { width: 416, height: 657 },
    { width: 420, height: 912 },
    { width: 466, height: 678 },
    { width: 475, height: 669 },
  ]
  for (const { width, height } of widths) {
    // /starred: the starred badge comes from the starred list's own total, All from the feed
    // counters and Today from the counts request — wait for all three.
    const { page } = await openPhone(openApp, { path: "/starred", width, height, scheme: "dark" })
    await expect(page.locator("a.article-entry").first()).toBeVisible({ timeout: 20_000 })
    await expect(page.locator(".compact-nav-item .compact-nav-badge")).toHaveCount(3)
    await settle(page)
    const nav = await navReport(page)
    const badged = expectBadgeGeometry(nav, `${width}`)
    expect(badged.length, `${width}: All, Today and Starred badged`).toBeGreaterThanOrEqual(3)
    for (const key of ["all", "today", "starred"]) {
      const item = nav.items.find((entry) => entry.key === key)
      expect(item?.badge?.text, `${width}: ${key} badge is capped at 99+`).toBe("99+")
    }
  }
})

test("DUO-NAV-6-475: the Duo-open Split View pane (~475x669, app in half of the 951x669 screen, touch) keeps the closed-nav guarantees", async ({
  mock,
  openApp,
}) => {
  await mock.renameFeed(1, LONG_FEED_TITLE)
  await mock.renameFeed(5, LAST_SOURCE_TITLE)
  await mock.inject(1200, { feed: 1 })

  const { page } = await openApp({
    path: "/sources",
    width: 475,
    height: 669,
    touch: true,
    deviceScaleFactor: 3,
    screen: { width: 951, height: 669 },
    settings: {
      themeMode: "dark",
      showStatus: "all",
      // BAR-PICK: keep "all" on the bar so its badge is among the rendered ones.
      compactNavDestinations: ["home", "all", "today", "starred"],
    },
  })
  await expect(page.getByTestId("compact-nav-bar")).toBeVisible()
  await expect(page.getByRole("heading", { name: "Sources", level: 1 })).toBeVisible()
  await expandAllCategories(page)
  await page.evaluate(() => document.fonts.ready)
  await settle(page)

  const titles = await titleReport(page)
  expect(titles.length, "475: title elements found").toBeGreaterThan(5)
  const longTitle = titles.find((title) => title.text.startsWith("STJ"))
  expect(longTitle, "475: the long-title feed fixture is rendered").toBeTruthy()
  for (const title of titles) {
    expect(title.textOverflow, `475 ${title.cls}`).not.toBe("ellipsis")
    expect(title.whiteSpace, `475 ${title.cls} may wrap`).not.toBe("nowrap")
    expect(title.scrollWidth, `475 ${title.cls} fits its box`).toBeLessThanOrEqual(
      title.clientWidth + 1,
    )
  }

  const nav = await navReport(page)
  const badged = expectBadgeGeometry(nav, "475")
  expect(badged.length, "475: badges rendered").toBeGreaterThanOrEqual(2)

  const report = await lastItemReport(page, {
    rowSelector: "li.sources-feed",
    markerText: LAST_SOURCE_TITLE,
  })
  expect(report.markerFound, "475: the known last feed was reached at the scroller's end").toBe(
    true,
  )
  expect(report.markerIsLast, "475: the known last feed is the last row").toBe(true)
  expect(
    report.clearsBar,
    `475: last feed bottom ${report.markerBottom} vs bar top ${report.barTop}`,
  ).toBe(true)

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth)
  expect(overflow, "475: no horizontal overflow").toBeLessThanOrEqual(475 + 1)
})

test("DUO-NAV-7-1280: the desktop Sidebar Virtualizer really overflows and recycles its rows — the category's own container is scrolled in steps to its end, and at the top, the middle and the end wrapped titles keep their real height with no overlapping rows", async ({
  mock,
  openApp,
}, testInfo) => {
  // Enlarged fixture: 8 categories and 53 feeds; the first category alone has 32 feeds (several
  // with long wrapping titles, the last one "ZZZ DUO-NAV-7-LAST"), so its Virtualizer container
  // (the group's SimpleBar, capped at 400px) overflows and must recycle rows while scrolling.
  await mock.dataset("sidebar")
  await mock.renameFeed(1, LONG_FEED_TITLE)

  const { page } = await openApp({
    path: "/all",
    width: 1280,
    height: 800,
    touch: false,
    deviceScaleFactor: 2,
    settings: { themeMode: "dark", showStatus: "all" },
  })
  await expect(page.locator(".app")).toHaveAttribute("data-window-class", "DESKTOP")
  const sidebar = page.locator(".sidebar-container")
  await expect(sidebar).toBeVisible()

  // Expand the first category (32 feeds, including the long-title ones).
  const disclosure = page.locator('button.category-disclosure-button[data-category-disclosure="1"]')
  await expect(disclosure).toBeVisible()
  if ((await disclosure.getAttribute("aria-expanded")) !== "true") {
    await disclosure.click()
  }
  await expect(disclosure).toHaveAttribute("aria-expanded", "true")
  await expect(page.locator(".feed-menu-item-row").first()).toBeVisible()
  await page.evaluate(() => document.fonts.ready)

  // Page-side helpers. The Virtualizer's own scroll container is the closest scrollable ancestor
  // of the feed rows — the SimpleBar content wrapper handed to the Virtualizer as its scrollRef —
  // not the outer sidebar scroller.
  await page.evaluate(() => {
    // eslint-disable-next-line unicorn/consistent-function-scoping -- runs inside page.evaluate
    const container = () => {
      const row = document.querySelector(".feed-menu-item-row")
      if (!row) {
        return null
      }
      for (
        let node = row.parentElement;
        node && node !== document.documentElement;
        node = node.parentElement
      ) {
        if (/(auto|scroll)/u.test(getComputedStyle(node).overflowY)) {
          return node
        }
      }
      return null
    }
    globalThis.__duoNav7 = {
      scrollTop: () => container()?.scrollTop ?? null,
      setScrollTop: (value) => {
        const node = container()
        if (node) {
          node.scrollTop = value
        }
        return node?.scrollTop ?? null
      },
      layout: () => {
        const node = container()
        const rows = [...document.querySelectorAll(".feed-menu-item-row")].map((row) => {
          const rect = row.getBoundingClientRect()
          const link = row.querySelector(".feed-menu-item")
          const title = link?.querySelector(".custom-menu-item > span")
          const style = title ? getComputedStyle(title) : null
          return {
            feedId: link?.dataset.feedEditId ?? null,
            text: (link?.textContent ?? "").replaceAll(/\s+/gu, " ").trim(),
            top: rect.top,
            bottom: rect.bottom,
            height: rect.height,
            title: title
              ? {
                  textOverflow: style.textOverflow,
                  whiteSpace: style.whiteSpace,
                  scrollWidth: title.scrollWidth,
                  clientWidth: title.clientWidth,
                }
              : null,
          }
        })
        const rect = node?.getBoundingClientRect()
        return {
          container: node
            ? {
                cls: String(node.className).slice(0, 64),
                scrollTop: node.scrollTop,
                clientHeight: node.clientHeight,
                scrollHeight: node.scrollHeight,
                rectBottom: rect ? rect.bottom : null,
              }
            : null,
          // The mounted row set with its measured heights, as one comparable signature.
          signature: rows.map((row) => `${row.feedId}:${Math.round(row.height)}`).join("|"),
          rows,
        }
      },
    }
  })
  const readLayout = () => page.evaluate(() => globalThis.__duoNav7.layout())
  const readScrollTop = () => page.evaluate(() => globalThis.__duoNav7.scrollTop())
  const setScrollTop = (value) => page.evaluate((v) => globalThis.__duoNav7.setScrollTop(v), value)

  // Observable stabilization instead of fixed wait cycles: poll until two reads 120 ms apart
  // agree on the container's scrollTop/scrollHeight and on the mounted row set with its
  // measured heights.
  const stableLayout = async (label) => {
    let layout = null
    await expect
      .poll(
        async () => {
          const first = await readLayout()
          await page.waitForTimeout(120)
          const second = await readLayout()
          layout = JSON.stringify(first) === JSON.stringify(second) ? first : null
          return layout !== null
        },
        {
          timeout: 10_000,
          message: `${label}: container metrics and mounted rows stable across two reads`,
        },
      )
      .toBe(true)
    return layout
  }

  // The wrap + no-overlap contract for the currently mounted rows of the Virtualizer.
  const expectWrappedRowsNoOverlap = (layout, label) => {
    const { rows } = layout
    expect(rows.length, `${label}: virtualized rows are mounted`).toBeGreaterThan(0)
    for (const row of rows) {
      if (!row.title) {
        continue
      }
      expect(row.title.textOverflow, `${label} feed ${row.feedId}: no ellipsis`).not.toBe(
        "ellipsis",
      )
      expect(row.title.whiteSpace, `${label} feed ${row.feedId}: the title may wrap`).not.toBe(
        "nowrap",
      )
      expect(
        row.title.scrollWidth,
        `${label} feed ${row.feedId} "${row.text.slice(0, 32)}": the wrapped title fits its box (scrollWidth ${row.title.scrollWidth} > clientWidth ${row.title.clientWidth})`,
      ).toBeLessThanOrEqual(row.title.clientWidth + 1)
    }
    const shortRowHeight = Math.min(...rows.map((row) => row.height))
    const wrappedRows = rows.filter((row) => row.height > shortRowHeight + 8)
    expect(
      wrappedRows.length,
      `${label}: at least one wrapped (multi-line) row is mounted (shortest row ${shortRowHeight}px)`,
    ).toBeGreaterThan(0)
    const sorted = [...rows].toSorted((a, b) => a.top - b.top)
    const overlapping = []
    for (let index = 1; index < sorted.length; index += 1) {
      if (sorted[index - 1].bottom > sorted[index].top + 0.5) {
        overlapping.push(`${sorted[index - 1].feedId}/${sorted[index].feedId}`)
      }
    }
    expect(overlapping.length, `${label}: rows overlap (${overlapping.join(", ")})`).toBe(0)
    return { shortRowHeight, wrappedRows }
  }

  const metrics = { scenario: "DUO-NAV-7-1280" }

  // Start: the Virtualizer's own container must overflow for real before anything is scrolled.
  const start = await stableLayout("start")
  expect(start.container, "1280: the Virtualizer's own scroll container is found").not.toBeNull()
  const startOverflow = start.container.scrollHeight - start.container.clientHeight
  expect(
    startOverflow,
    `1280: the Virtualizer container overflows for real (scrollHeight ${start.container.scrollHeight} - clientHeight ${start.container.clientHeight} = ${startOverflow}px, expected > 200)`,
  ).toBeGreaterThan(200)
  expect(start.container.scrollTop, "1280: the inner container starts at the top").toBe(0)
  expect(
    start.rows.length,
    "1280: the Virtualizer mounts only part of the 32 feeds, so row recycling is active",
  ).toBeLessThan(SIDEBAR_FIRST_CATEGORY_FEED_COUNT)
  const startChecks = expectWrappedRowsNoOverlap(start, "start")
  const longRowAtStart = start.rows.find((row) => row.feedId === FIRST_LONG_SIDEBAR_FEED_ID)
  expect(longRowAtStart, "start: a known long-titled feed row is mounted near the top").toBeTruthy()
  expect(
    longRowAtStart.height,
    `start: the wrapped row is measured at its real height (long ${longRowAtStart.height}px vs short ${startChecks.shortRowHeight}px)`,
  ).toBeGreaterThan(startChecks.shortRowHeight + 8)
  metrics.start = {
    ...start.container,
    overflowPx: startOverflow,
    mountedRows: start.rows.length,
    signature: start.signature,
  }

  // Scroll that inner container toward its end in viewport-sized steps, asserting scrollTop
  // actually moves on every step. Rows are measured as they mount, so scrollHeight — and with it
  // the reachable scrollTop — shifts while scrolling and the Virtualizer re-anchors scrollTop on
  // resize; each step therefore waits for the layout to settle before asserting the movement.
  const stepSize = start.container.clientHeight
  let previousScrollTop = 0
  let middle = null
  for (let step = 1; step <= 12; step += 1) {
    await setScrollTop(previousScrollTop + stepSize)
    const settled = await stableLayout(`step ${step}`)
    const { scrollTop, scrollHeight, clientHeight } = settled.container
    const max = scrollHeight - clientHeight
    expect(
      Math.abs(scrollTop - previousScrollTop) > 0.5 || scrollTop >= max - 1,
      `step ${step}: the inner container's scrollTop actually moved (${previousScrollTop} -> ${scrollTop}, max ${max})`,
    ).toBe(true)
    previousScrollTop = scrollTop
    if (!middle && scrollTop >= max / 2) {
      middle = settled
      expectWrappedRowsNoOverlap(middle, "middle")
      metrics.middle = {
        ...middle.container,
        mountedRows: middle.rows.length,
        signature: middle.signature,
      }
    }
    if (scrollTop >= max - 1) {
      break
    }
  }
  expect(middle, "the middle of the scroll range was reached").not.toBeNull()

  // Pump to the very end: rows are measured as they mount (wrapped titles grow them), so
  // scrollHeight can move while scrolling; keep jumping to the end until the container rests
  // at its end with stable metrics.
  let end = null
  for (let pump = 0; pump < 12 && !end; pump += 1) {
    await setScrollTop(Number.MAX_SAFE_INTEGER) // clamps to the current end
    const settled = await stableLayout(`end pump ${pump}`)
    const { scrollTop, scrollHeight, clientHeight } = settled.container
    if (scrollTop >= scrollHeight - clientHeight - 1) {
      end = settled
    }
  }
  expect(end, "end: the inner container reached its very end and stabilized").not.toBeNull()
  expect(
    end.container.scrollTop,
    "end: the inner container's scrollTop moved off the top",
  ).toBeGreaterThan(0)
  expect(
    end.container.scrollTop,
    `end: scrolled to the very end (scrollTop ${end.container.scrollTop} vs max ${end.container.scrollHeight - end.container.clientHeight})`,
  ).toBeGreaterThanOrEqual(end.container.scrollHeight - end.container.clientHeight - 1)
  // The true last row, identified by its known fixture title, is the bottom-most mounted row.
  const bottomRow = [...end.rows].toSorted((a, b) => b.bottom - a.bottom)[0]
  expect(
    bottomRow.text.includes(LAST_SIDEBAR_ROW_TITLE),
    `end: the bottom-most row is the known last fixture "${LAST_SIDEBAR_ROW_TITLE}" (got "${bottomRow.text.slice(0, 48)}")`,
  ).toBe(true)
  expect(
    bottomRow.bottom,
    "end: the last row is fully visible inside the container",
  ).toBeLessThanOrEqual(end.container.rectBottom + 2)
  expect(
    end.rows.some((row) => row.feedId === FIRST_LONG_SIDEBAR_FEED_ID),
    "end: the top long row was recycled out of the mounted window",
  ).toBe(false)
  expect(end.rows.length, "end: still only part of the 32 feeds are mounted").toBeLessThan(
    SIDEBAR_FIRST_CATEGORY_FEED_COUNT,
  )
  expectWrappedRowsNoOverlap(end, "end")
  metrics.end = {
    ...end.container,
    mountedRows: end.rows.length,
    lastRow: bottomRow.text.slice(0, 64),
    signature: end.signature,
  }

  // Back to the top in viewport-sized steps; the recycled rows must keep their correct heights.
  previousScrollTop = end.container.scrollTop
  for (let step = 1; step <= 12; step += 1) {
    await setScrollTop(Math.max(0, previousScrollTop - stepSize))
    const settled = await stableLayout(`back step ${step}`)
    const { scrollTop } = settled.container
    expect(
      Math.abs(scrollTop - previousScrollTop) > 0.5 || scrollTop === 0,
      `back step ${step}: the inner container's scrollTop moved back (${previousScrollTop} -> ${scrollTop})`,
    ).toBe(true)
    previousScrollTop = scrollTop
    if (scrollTop === 0) {
      break
    }
  }
  await setScrollTop(0)
  await expect
    .poll(readScrollTop, { timeout: 5000, message: "back at top: scrollTop is 0" })
    .toBe(0)
  const top = await stableLayout("back at top")
  const topChecks = expectWrappedRowsNoOverlap(top, "back at top")
  const recycledLongRow = top.rows.find((row) => row.feedId === FIRST_LONG_SIDEBAR_FEED_ID)
  expect(
    recycledLongRow,
    "back at top: the long-titled row is mounted again after being recycled",
  ).toBeTruthy()
  expect(
    recycledLongRow.height,
    `back at top: the recycled wrapped row keeps its real height (${recycledLongRow.height}px vs short ${topChecks.shortRowHeight}px, at start it was ${longRowAtStart.height}px)`,
  ).toBeGreaterThan(topChecks.shortRowHeight + 8)
  expect(
    Math.abs(recycledLongRow.height - longRowAtStart.height),
    "back at top: the recycled row's height matches its height before scrolling",
  ).toBeLessThanOrEqual(1)
  metrics.backAtTop = {
    ...top.container,
    mountedRows: top.rows.length,
    longRowHeight: recycledLongRow.height,
    shortRowHeight: topChecks.shortRowHeight,
    signature: top.signature,
  }

  testInfo.annotations.push({
    type: "DUO-NAV-7-1280 metrics",
    description: JSON.stringify(metrics),
  })
  console.log(`DUO-NAV-7-1280 metrics: ${JSON.stringify(metrics)}`)

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth)
  expect(overflow, "1280: no horizontal overflow").toBeLessThanOrEqual(1280 + 1)
})
