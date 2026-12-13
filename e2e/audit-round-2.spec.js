import { expect, test } from "./support/fixtures.js"

/*
 * AUDIT-R2 — the second blind design re-audit, one scenario per finding, asserted on rendered output:
 *  1. The lifted-hero credit line is fully visible (never half covered by the hero media).
 *  2. An empty Unread "All" list never sits next to a stale unread count (real flow, phone).
 *  3. The row "more actions" menu stays inside the screen, aligns its icons and dims a disabled item
 *     the same way in every theme.
 *  4. The compact mark-all button never covers the last row at the end of the list.
 *  5. The empty state is one component on a phone and on a wide window.
 *  6. The wide "list" layout has no dead band between the source and the headline.
 *  7. The reader rail's star and close glyphs keep 3:1 against their own button in every
 *     reader theme and app theme.
 */

const PHONE = { width: 390, height: 844 }
const DUO_OPEN = { width: 951, height: 669 }
const WIDE = { width: 1280, height: 800 }

const channels = (colour) => colour.match(/[\d.]+/g).map(Number)

const luminance = ([r, g, b]) => {
  const [lr, lg, lb] = [r, g, b].map((channel) => {
    const value = channel / 255
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * lr + 0.7152 * lg + 0.0722 * lb
}

const contrast = (first, second) => {
  const [lighter, darker] = [luminance(first), luminance(second)].toSorted((a, b) => b - a)
  return (lighter + 0.05) / (darker + 0.05)
}

// Flattens an rgba() colour onto an opaque backdrop.
const over = (colour, backdrop) => {
  const [r, g, b, a = 1] = channels(colour)
  return [r, g, b].map((channel, index) => channel * a + backdrop[index] * (1 - a))
}

// Rows of the Column/Card layouts and of the dense List layout.
const ROW_SELECTOR = ".article-entry-card-shell, .list-entry-wrapper"

const open = (openApp, { viewport, path = "/all", settings = {}, touch = true }) =>
  openApp({
    path,
    ...viewport,
    touch,
    settings: { markReadBy: "manually", markReadOnScroll: false, ...settings },
  })

const intersects = (a, b) =>
  a.left < b.right - 0.5 &&
  a.right > b.left + 0.5 &&
  a.top < b.bottom - 0.5 &&
  a.bottom > b.top + 0.5

for (const alignment of ["left", "center"]) {
  test(`AUDIT-R2-1-${alignment}: the hero credit line is fully visible in every reader theme`, async ({
    openApp,
  }) => {
    // Entry 8 has a short title, so the title block is shorter than the hero media is tall: the
    // media used to reach below the hero box and paint over the first line of the column.
    const { page, errors } = await open(openApp, {
      viewport: PHONE,
      path: "/all/entry/8",
      settings: { immersiveReader: true, titleAlignment: alignment },
    })
    const caption = page.locator(".article-body figure.article-hero-credit > figcaption").first()
    await expect(caption).toHaveText("Legenda 8")
    for (const readerTheme of ["light", "sepia", "dark", "black", "warm-night"]) {
      await page.locator(".article-container").evaluate((node, theme) => {
        node.dataset.readerTheme = theme
      }, readerTheme)
      const state = await caption.evaluate((element) => {
        const box = element.getBoundingClientRect()
        // Every ancestor that clips must contain the caption.
        const clippedBy = []
        for (let node = element.parentElement; node; node = node.parentElement) {
          const style = getComputedStyle(node)
          if (style.overflowX !== "visible" || style.overflowY !== "visible") {
            const clip = node.getBoundingClientRect()
            if (box.top < clip.top - 0.5 || box.bottom > clip.bottom + 0.5) {
              clippedBy.push(node.className)
            }
          }
        }
        // And nothing may paint over it: sample the top and bottom edges of the text box.
        const covered = []
        for (const y of [box.top + 2, box.top + box.height / 2, box.bottom - 2]) {
          const hit = document.elementFromPoint(box.left + 4, y)
          if (hit && hit !== element && !element.contains(hit)) {
            covered.push(`${y}:${hit.className}`)
          }
        }
        const meta = document.querySelector(".imm-hero .article-meta").getBoundingClientRect()
        const nextBlock = element.closest("figure").nextElementSibling?.getBoundingClientRect()
        return {
          clippedBy,
          covered,
          aboveGap: box.top - meta.bottom,
          belowGap: nextBlock ? nextBlock.top - box.bottom : null,
          height: box.height,
          fontSize: Number.parseFloat(getComputedStyle(element).fontSize),
        }
      })
      const label = `${readerTheme} ${JSON.stringify(state)}`
      expect(state.clippedBy, label).toEqual([])
      expect(state.covered, label).toEqual([])
      // About 6px under the meta block, and the normal rhythm (a line of body text) before the body.
      expect(state.aboveGap, label).toBeGreaterThanOrEqual(4)
      expect(state.aboveGap, label).toBeLessThanOrEqual(10)
      expect(state.belowGap ?? 16, label).toBeGreaterThanOrEqual(12)
      expect(state.belowGap ?? 16, label).toBeLessThanOrEqual(28)
      expect(state.height, label).toBeGreaterThan(state.fontSize)
    }
    await page.screenshot({ path: `test-results/audit-round-2/credit-${alignment}.png` })
    expect(errors).toEqual([])
  })
}

test("AUDIT-R2-2: on a phone, an empty Unread All list shows 0, never the stale count", async ({
  mock,
  openApp,
}) => {
  // Another client reads everything after this one loaded its counters; this one then moves to
  // "All" inside the app, so only the list answer tells it nothing is unread. (A capture that
  // forces an empty list while the counters endpoint keeps answering 150 is not this case: the
  // server's own number is then shown on purpose.)
  const { page } = await open(openApp, {
    viewport: PHONE,
    path: "/category/2",
    settings: { showStatus: "unread" },
  })
  const allTab = page.getByTestId("compact-nav-all")
  await expect(allTab).toContainText(/\d+/)
  const everything = await mock.json("/v1/entries?limit=500")
  expect(everything.entries.length).toBeGreaterThan(0)
  await fetch(`${mock.url}/v1/entries`, {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ entry_ids: everything.entries.map(({ id }) => id), status: "read" }),
  })
  await allTab.click()
  await expect(page.locator(".article-list-state[role='status']")).toBeVisible()
  await expect(page.getByText("0 unread", { exact: true })).toBeVisible()
  await expect(allTab).not.toContainText(/\d/)
})

for (const [name, viewport, theme] of [
  ["phone-light", PHONE, "light"],
  ["phone-dark", PHONE, "dark"],
  ["duo-light", DUO_OPEN, "light"],
  ["duo-dark", DUO_OPEN, "dark"],
]) {
  test(`AUDIT-R2-3-${name}: the row menu stays on screen, aligns its icons and dims a disabled item`, async ({
    openApp,
  }) => {
    const { page, errors } = await open(openApp, {
      viewport,
      settings: { themeMode: theme, articleListLayout: "card" },
    })
    await page.locator(".article-entry-card-shell > a.article-entry").first().focus()
    await page
      .getByRole("button", { name: /^More actions for / })
      .first()
      .click()
    const menu = page.locator(".mobile-action-menu")
    await expect(menu).toBeVisible()
    await page.waitForTimeout(400)
    const state = await menu.evaluate((node) => {
      const box = node.getBoundingClientRect()
      const items = [...node.querySelectorAll(".arco-dropdown-menu-item")].map((item) => {
        const row = item.getBoundingClientRect()
        const icon = item.querySelector(".arco-icon").getBoundingClientRect()
        const label = item.querySelector(".settings-menu-item > span").getBoundingClientRect()
        const style = getComputedStyle(item)
        return {
          disabled: item.classList.contains("arco-dropdown-menu-disabled"),
          color: style.color,
          height: row.height,
          iconRight: icon.right,
          labelLeft: label.left,
          rowRight: row.right,
        }
      })
      const probe = document.createElement("div")
      probe.style.color = "var(--nf-text-muted)"
      document.body.append(probe)
      const muted = getComputedStyle(probe).color
      probe.remove()
      return {
        inset: {
          left: box.left,
          right: innerWidth - box.right,
          top: box.top,
          bottom: innerHeight - box.bottom,
        },
        items,
        muted,
        coarse: matchMedia("(pointer: coarse)").matches,
      }
    })
    const label = JSON.stringify(state)
    for (const [side, value] of Object.entries(state.inset)) {
      expect(value, `${side} ${label}`).toBeGreaterThanOrEqual(8)
    }
    // Icons: one right-aligned column (all share the same right edge, and sit past every label).
    const rights = new Set(state.items.map(({ iconRight }) => Math.round(iconRight)))
    expect(rights.size, label).toBe(1)
    const widestLabelEnd = Math.max(...state.items.map(({ labelLeft }) => labelLeft))
    expect(
      state.items.every(({ iconRight }) => iconRight > widestLabelEnd),
      label,
    ).toBe(true)
    // Even rows, at least 44px on coarse pointers.
    const heights = state.items.map(({ height }) => Math.round(height))
    expect(new Set(heights).size, label).toBe(1)
    expect(heights[0], label).toBeGreaterThanOrEqual(44)
    // One disabled style: the muted text token in every theme, apart from the enabled items.
    const disabled = state.items.filter((item) => item.disabled)
    const enabled = state.items.filter((item) => !item.disabled)
    expect(disabled.length, label).toBeGreaterThan(0)
    for (const item of disabled) {
      expect(item.color, label).toBe(state.muted)
    }
    for (const item of enabled) {
      expect(item.color, label).not.toBe(state.muted)
    }
    await page.screenshot({ path: `test-results/audit-round-2/menu-${name}.png` })
    expect(errors).toEqual([])
  })
}

for (const layout of ["list", "column", "card", "editorial"]) {
  test(`AUDIT-R2-4-${layout}: the last row scrolls fully clear of the round mark-all button`, async ({
    openApp,
  }) => {
    const { page } = await open(openApp, {
      viewport: PHONE,
      path: "/feed/1",
      settings: { showStatus: "unread", articleListLayout: layout },
    })
    await expect(page.locator(".mark-all-read-compact-button")).toBeVisible()
    await page.waitForSelector(ROW_SELECTOR)
    await page.evaluate(async () => {
      const scroller = [
        ...document.querySelectorAll(".entry-list, .entry-list .simplebar-content-wrapper"),
      ].find((node) => node.scrollHeight > node.clientHeight + 50)
      scroller.scrollTop = scroller.scrollHeight
      await new Promise((resolve) => setTimeout(resolve, 400))
      scroller.scrollTop = scroller.scrollHeight
    })
    await page.waitForTimeout(500)
    const state = await page.evaluate((selector) => {
      // Runs in the page, so it cannot move to the module scope.
      // eslint-disable-next-line unicorn/consistent-function-scoping
      const rect = (node) => {
        const { bottom, left, right, top } = node.getBoundingClientRect()
        return { bottom, left, right, top }
      }
      const shells = [...document.querySelectorAll(selector)]
      const last = shells.at(-1)
      return {
        button: rect(document.querySelector(".mark-all-read-compact-button")),
        last: rect(last),
        lastLabel: last.textContent.slice(0, 40),
        count: shells.length,
      }
    }, ROW_SELECTOR)
    const label = JSON.stringify(state)
    // The final row is the real last one (the list reached its end) and shares no pixel with the button.
    expect(state.count, label).toBeGreaterThanOrEqual(3)
    expect(intersects(state.last, state.button), label).toBe(false)
    expect(state.last.bottom, label).toBeLessThanOrEqual(state.button.top)
    await page.screenshot({ path: `test-results/audit-round-2/mark-all-end-${layout}.png` })
  })
}

for (const [name, viewport, layout, touch] of [
  ["phone-column", PHONE, "column", true],
  ["wide-list", WIDE, "list", false],
  ["duo-card", DUO_OPEN, "card", true],
]) {
  test(`AUDIT-R2-5-${name}: the empty Unread state is the same component and copy`, async ({
    mock,
    openApp,
  }) => {
    await mock.fault("entries", "empty")
    const { page } = await open(openApp, {
      viewport,
      touch,
      settings: { showStatus: "unread", articleListLayout: layout },
    })
    const state = page.locator(".article-list-state[role='status']")
    await expect(state).toBeVisible()
    await expect(state.locator(".article-list-state-halo")).toBeVisible()
    await expect(state.locator(".article-list-state-icon")).toHaveCount(0)
    await expect(state.locator(".article-list-empty-message")).toHaveText("No unread stories")
    await expect(state.locator(".article-list-state-hint")).toHaveText(
      "You're all caught up. Pull down to check for new stories.",
    )
    await expect(state.getByRole("button", { name: "Show all" })).toBeVisible()
    await page.screenshot({ path: `test-results/audit-round-2/empty-${name}.png` })
  })
}

test("AUDIT-R2-6: the wide list layout puts the headline one column gap after the source", async ({
  openApp,
}) => {
  const { page } = await open(openApp, {
    viewport: WIDE,
    path: "/all",
    touch: false,
    settings: { showStatus: "all", articleListLayout: "list" },
  })
  await page.waitForSelector(".list-entry-content")
  const rows = await page.evaluate(() => {
    const out = []
    for (const content of [...document.querySelectorAll(".list-entry-content")].slice(0, 8)) {
      const name = content.querySelector(".list-entry-source-title")
      const range = document.createRange()
      range.selectNodeContents(name)
      const text = range.getBoundingClientRect()
      const title = content.querySelector(".list-entry-story").getBoundingClientRect()
      const meta = content.querySelector(".list-entry-meta").getBoundingClientRect()
      out.push({
        name: name.textContent,
        gap: title.left - text.right,
        columnGap: Number.parseFloat(getComputedStyle(content).columnGap),
        columns: getComputedStyle(content).gridTemplateColumns.split(" ").length,
        metaRight: meta.right,
        contentRight: content.getBoundingClientRect().right,
      })
    }
    return out
  })
  expect(rows.length).toBeGreaterThan(3)
  for (const row of rows) {
    const label = JSON.stringify(row)
    expect(row.columns, label).toBe(3)
    // The source text and the headline are one grid gap apart (the name's own box ends with it).
    expect(row.gap, label).toBeLessThanOrEqual(row.columnGap + 1)
  }
  await page.screenshot({ path: "test-results/audit-round-2/list-wide.png" })
})

const RAIL_THEMES = ["light", "sepia", "dark", "black", "warm-night"]
for (const appTheme of ["light", "dark"]) {
  test(`AUDIT-R2-7-${appTheme}-app: the rail star and close glyphs keep 3:1 in every reader theme`, async ({
    openApp,
  }) => {
    const { page, errors } = await open(openApp, {
      viewport: PHONE,
      path: "/all/entry/3",
      settings: { themeMode: appTheme, immersiveReader: true, readerTheme: "light" },
    })
    const rail = page.getByTestId("reader-rail")
    await expect(rail).toBeVisible()
    for (const readerTheme of RAIL_THEMES) {
      await page.locator(".article-container").evaluate((node, theme) => {
        node.dataset.readerTheme = theme
      }, readerTheme)
      // The glass fades its fill over 120ms: read the settled colours.
      await page.waitForTimeout(400)
      const tones = await page.evaluate(() => {
        const page_ = getComputedStyle(document.querySelector(".article-content--immersive"))
        const result = {}
        for (const tone of ["later", "dismiss"]) {
          const button = document.querySelector(
            `.reader-rail__button[data-tone="${CSS.escape(tone)}"]`,
          )
          const icon = button.querySelector(".reader-rail__icon")
          result[tone] = {
            glass: getComputedStyle(button).backgroundColor,
            tint: getComputedStyle(icon).backgroundColor,
            glyph: getComputedStyle(icon).color,
          }
        }
        return { ...result, page: page_.backgroundColor }
      })
      // Backdrop: the page tint, then the glass fill, then the tinted circle behind the glyph.
      const pageColour = channels(tones.page)
      for (const tone of ["later", "dismiss"]) {
        const { glass, glyph, tint } = tones[tone]
        const backdrop = over(tint, over(glass, pageColour.slice(0, 3)))
        const ratio = contrast(channels(glyph).slice(0, 3), backdrop)
        expect(
          ratio,
          `${appTheme} app, ${readerTheme} reader, ${tone}: ${ratio.toFixed(2)} ${JSON.stringify(tones[tone])}`,
        ).toBeGreaterThanOrEqual(3)
      }
    }
    expect(errors).toEqual([])
  })
}
