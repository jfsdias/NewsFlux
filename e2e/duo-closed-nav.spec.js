import { expect, test } from "./support/fixtures.js"

/*
 * DUO-NAV — the closed-Duo navigation defects, guarded at every target phone viewport
 * (Duo closed 466x678, iPhone Air 420x912, Z Fold 8 closed 416x657, 390x844), dark first then light:
 *
 *  1. Feed, category and attention titles in the Sources list never truncate with an ellipsis:
 *     they wrap (long-title fixture), so scrollWidth <= clientWidth and text-overflow != ellipsis.
 *  2. Bottom-navigation badges cap at "99+", sit compact on the icon's top-right, stay inside
 *     their own tab, and never cover the tab label (Home, All, Today, Starred, Sources all fit).
 *  4. Category header rows read [count][⋮] exactly like feed rows, with the ⋮ centred and >= 44px.
 *  3. Every scrollable view (Sources, All, Today, Starred, Home) keeps a bottom reserve of at
 *     least the floating bar height + safe area, so its last row scrolls fully above the bar.
 *
 * DUO-NAV-3 checks the Duo open landscape (951x669, fold at x~475.5) for regressions.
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
  "Câmara dos Deputados — Comisión de Constituição e Justiça e de Cidadania, secretaria executiva"

const openPhone = (openApp, { path, width, height, scheme }) =>
  openApp({
    path,
    width,
    height,
    touch: true,
    deviceScaleFactor: 3,
    settings: { themeMode: scheme, showStatus: "all" },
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
    const bar = document.querySelector(".compact-nav-bar")?.getBoundingClientRect()
    const items = [...document.querySelectorAll(".compact-nav-item")].map((item) => {
      const itemRect = item.getBoundingClientRect()
      const badge = item.querySelector(".compact-nav-badge")
      const badgeRect = badge?.getBoundingClientRect()
      const label = item.querySelector(".compact-nav-label")
      const labelRect = label?.getBoundingClientRect()
      const icon = item.querySelector(".compact-nav-icon-wrapper")?.getBoundingClientRect()
      return {
        key: item.dataset.navKey,
        item: { left: itemRect.left, right: itemRect.right },
        badge: badge
          ? {
              text: badge.textContent,
              left: badgeRect.left,
              right: badgeRect.right,
              top: badgeRect.top,
              bottom: badgeRect.bottom,
            }
          : null,
        label: label
          ? {
              text: label.textContent,
              left: labelRect.left,
              right: labelRect.right,
              top: labelRect.top,
              bottom: labelRect.bottom,
              scrollWidth: label.scrollWidth,
              clientWidth: label.clientWidth,
            }
          : null,
        icon: icon ? { right: icon.right, top: icon.top, bottom: icon.bottom } : null,
      }
    })
    return { bar: bar ? { left: bar.left, right: bar.right } : null, items }
  })

// The header row and a feed row side by side: which of [count][⋮] comes first, and how centred.
const orderReport = (page) =>
  page.evaluate(() => {
    const rows = [...document.querySelectorAll(".sources-category-header, li.sources-feed")]
    return rows
      .map((row) => {
        const badge = row.querySelector(".count-badge")?.getBoundingClientRect()
        const more = row.querySelector(".sources-more")?.getBoundingClientRect()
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
        }
      })
      .filter((row) => row.badge && row.more)
  })

// Scroll a view to its very bottom and measure the bottom-most visible row against the bar.
const bottomReport = async (page) => {
  const report = await page.evaluate(async () => {
    const bar = document.querySelector(".compact-nav-bar")?.getBoundingClientRect()
    const sourcesPage = document.querySelector(".sources-page")
    let scroller =
      sourcesPage && sourcesPage.scrollHeight > sourcesPage.clientHeight + 1 ? sourcesPage : null
    if (!scroller) {
      for (const node of document.querySelectorAll("*")) {
        const style = getComputedStyle(node)
        if (
          /(auto|scroll)/u.test(style.overflowY) &&
          node.scrollHeight > node.clientHeight + 1 &&
          node.querySelector("a.article-entry, .sources-category")
        ) {
          scroller = node
          break
        }
      }
    }
    if (!scroller) {
      scroller = document.scrollingElement
    }
    for (let index = 0; index < 12; index += 1) {
      scroller.scrollTop = scroller.scrollHeight
      await new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(resolve, 40))),
      )
    }
    const rows = [
      ...document.querySelectorAll(
        "a.article-entry, .sources-category, .sources-state, .sources-views, .saved-views-nav--page, .sources-attention",
      ),
    ]
    const visible = rows
      .map((row) => row.getBoundingClientRect())
      .filter((box) => box.height > 0 && box.bottom > 0 && box.top < innerHeight)
    const bottom = visible.length > 0 ? Math.max(...visible.map((box) => box.bottom)) : null
    return {
      path: location.pathname,
      scroller: String(scroller.className || scroller.tagName).slice(0, 48),
      barTop: bar ? bar.top : null,
      barHeight: bar ? bar.height : null,
      lastBottom: bottom,
      clearsBar: bottom !== null && bar ? bottom <= bar.top + 0.5 : null,
      viewportHeight: innerHeight,
    }
  })
  await settle(page)
  return report
}

for (const { id, width, height } of PHONES) {
  for (const scheme of SCHEMES) {
    test(`DUO-NAV-1-${id}-${scheme}: titles wrap (no ellipsis), badges cap at 99+ inside their tab, and header rows read [count][⋮] like feed rows`, async ({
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

      // 2. Badges: capped at 99+, compact on the icon's top-right, inside their own tab, label clear.
      const nav = await navReport(page)
      expect(nav.items.map(({ key }) => key)).toEqual([
        "home",
        "all",
        "today",
        "starred",
        "sources",
      ])
      const badged = nav.items.filter(({ badge }) => badge)
      expect(badged.length, `${id}-${scheme}: badges rendered`).toBeGreaterThanOrEqual(2)
      for (const item of badged) {
        expect(item.badge.text, `${id}-${scheme} ${item.key} badge text`).toMatch(
          /^(99\+|\d{1,2})$/u,
        )
        expect(item.badge.text).not.toBe("999+")
        expect(
          item.badge.left,
          `${id}-${scheme} ${item.key} badge left ${item.badge.left} inside tab ${item.item.left}`,
        ).toBeGreaterThanOrEqual(item.item.left - 0.5)
        expect(
          item.badge.right,
          `${id}-${scheme} ${item.key} badge right ${item.badge.right} inside tab ${item.item.right}`,
        ).toBeLessThanOrEqual(item.item.right + 0.5)
        expect(
          item.badge.right,
          `${id}-${scheme} ${item.key} badge stays near the icon's top-right (icon right ${item.icon.right})`,
        ).toBeLessThanOrEqual(item.icon.right + 12)
        // The label is not covered by the badge.
        const overlapsLabel =
          item.badge.bottom > item.label.top + 0.5 &&
          item.badge.top < item.label.bottom - 0.5 &&
          item.badge.right > item.label.left + 0.5 &&
          item.badge.left < item.label.right - 0.5
        expect(overlapsLabel, `${id}-${scheme} ${item.key} badge covers the label`).toBe(false)
      }
      for (const item of nav.items) {
        expect(
          item.label.scrollWidth,
          `${id}-${scheme} ${item.key} label "${item.label.text}" fully visible (scrollWidth ${item.label.scrollWidth} > clientWidth ${item.label.clientWidth})`,
        ).toBeLessThanOrEqual(item.label.clientWidth + 1)
        expect(
          item.label.left,
          `${id}-${scheme} ${item.key} label inside its tab`,
        ).toBeGreaterThanOrEqual(item.item.left - 0.5)
        expect(
          item.label.right,
          `${id}-${scheme} ${item.key} label inside its tab`,
        ).toBeLessThanOrEqual(item.item.right + 0.5)
      }

      // 4. Order: header rows and feed rows both read [count][⋮]; ⋮ centred and >= 44px.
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

      const overflow = await page.evaluate(() => document.documentElement.scrollWidth)
      expect(overflow, `${id}-${scheme}: no horizontal overflow`).toBeLessThanOrEqual(width + 1)
    })
  }
}

for (const { id, width, height } of PHONES) {
  test(`DUO-NAV-2-${id}: the last row of Sources, All, Today, Starred and Home scrolls fully above the floating bar`, async ({
    mock,
    openApp,
  }) => {
    await mock.inject(80, { feed: 1 })
    await mock.inject(40, { feed: 2, age: 3000 })

    for (const path of ["/sources", "/all", "/today", "/starred", "/"]) {
      const { page } = await openPhone(openApp, { path, width, height, scheme: "dark" })
      if (path === "/sources") {
        await expect(page.getByRole("heading", { name: "Sources", level: 1 })).toBeVisible()
        await expandAllCategories(page)
      } else {
        await expect(page.locator("a.article-entry").first()).toBeVisible({ timeout: 20_000 })
      }
      await settle(page)
      const report = await bottomReport(page)
      expect(report.barTop, `${id} ${path}: the floating bar is rendered`).not.toBeNull()
      expect(report.barHeight, `${id} ${path}: bar height`).toBeGreaterThanOrEqual(56)
      expect(
        report.clearsBar,
        `${id} ${path}: last row bottom ${report.lastBottom} vs bar top ${report.barTop} (scroller ${report.scroller})`,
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

  // Rail badges cap at 99+ and stay inside the 80px rail (no regression against main).
  const rail = await page.evaluate(() => {
    const railRect = document.querySelector(".medium-navigation-rail")?.getBoundingClientRect()
    const items = [...document.querySelectorAll(".medium-navigation-item")]
    return {
      rail: railRect ? { left: railRect.left, right: railRect.right } : null,
      items: items.map((item) => {
        const badge = item.querySelector(".medium-navigation-badge")
        const badgeRect = badge?.getBoundingClientRect()
        return {
          key: item.dataset.navKey ?? item.className,
          badge: badge
            ? { text: badge.textContent, left: badgeRect.left, right: badgeRect.right }
            : null,
        }
      }),
    }
  })
  expect(rail.rail, "951: the rail is rendered").not.toBeNull()
  const badged = rail.items.filter(({ badge }) => badge)
  expect(badged.length, "951: rail badges rendered").toBeGreaterThanOrEqual(1)
  for (const item of badged) {
    expect(item.badge.text, `951 ${item.key} rail badge`).toMatch(/^(99\+|\d{1,2})$/u)
    expect(item.badge.left, `951 ${item.key} badge inside the rail`).toBeGreaterThanOrEqual(
      rail.rail.left - 0.5,
    )
    expect(item.badge.right, `951 ${item.key} badge inside the rail`).toBeLessThanOrEqual(
      rail.rail.right + 0.5,
    )
  }

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth)
  expect(overflow, "951: no horizontal overflow across the fold").toBeLessThanOrEqual(951 + 1)
})
