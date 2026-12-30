import { expect, test } from "./support/fixtures.js"
import { EVERY_LIST_TOOL } from "./support/list-tools.js"

/*
 * The modern list views (docs/design/list-views.md): Column rows as rounded cards with a trailing
 * thumbnail, Card tiles with a 16:10 image over a tinted body, the shared chrome (big title with a
 * folder picker, status pills, folder hero) and, on wide landscape panes, the floating control rail.
 * Invented stories and feeds from the "lists" dataset; photographic gradient fixtures.
 */

const DUO_OPEN = { width: 951, height: 669 }
const DUO_LANDSCAPE_OUTER = { width: 678, height: 466 }
const DUO_CLOSED = { width: 466, height: 678 }

const open = (openApp, { path = "/all", layout = "column", theme = "dark", tools, ...viewport }) =>
  openApp({
    path,
    ...viewport,
    touch: true,
    settings: {
      articleListLayout: layout,
      themeMode: theme,
      markReadBy: "manually",
      ...(tools && { listTools: tools }),
    },
  })

const ready = async (page) => {
  await expect(page.locator("a.article-entry").first()).toBeVisible()
  await page.evaluate(() => document.fonts.ready)
}

const openFold = async (openApp, layout) => {
  const { page } = await openApp({
    path: "",
    ...DUO_OPEN,
    touch: true,
    settings: { articleListLayout: layout, themeMode: "dark", markReadBy: "manually" },
  })
  const cdp = await page.context().newCDPSession(page)
  await cdp.send("Emulation.setDeviceMetricsOverride", {
    ...DUO_OPEN,
    deviceScaleFactor: 2,
    mobile: true,
    displayFeature: { orientation: "vertical", offset: 467, maskLength: 16 },
  })
  await page.goto("/all")
  await ready(page)
  expect(await page.evaluate(() => globalThis.viewport.segments.length)).toBe(2)
  return page
}

const shells = (page) => page.locator(".entry-list .article-entry-card-shell")

/** Distinct left edges of the cards in the first grid row: the number of columns. */
const columnCount = (page) =>
  page.evaluate(() => {
    const row = document.querySelector(".entry-list .article-card-grid-row")
    if (!row) {
      return 1
    }
    const lefts = new Set(
      [...row.querySelectorAll(".article-entry-card-shell")].map((shell) =>
        Math.round(shell.getBoundingClientRect().left),
      ),
    )
    return lefts.size
  })

const fullyVisibleEntries = (page) =>
  page.evaluate(
    () =>
      [...document.querySelectorAll(".entry-list .article-entry-card-shell")].filter((shell) => {
        const rect = shell.getBoundingClientRect()
        return rect.height > 0 && rect.top >= -1 && rect.bottom <= innerHeight + 1
      }).length,
  )

/** WCAG contrast of an element's text against the first opaque background behind it. */
const textContrast = (locator) =>
  locator.evaluate((element) => {
    /* eslint-disable unicorn/consistent-function-scoping -- helpers must live inside evaluate */
    const parse = (value) => {
      const probe = document.createElement("canvas").getContext("2d")
      probe.fillStyle = "#000"
      probe.fillStyle = value
      probe.fillRect(0, 0, 1, 1)
      const [r, g, b, a] = probe.getImageData(0, 0, 1, 1).data
      return { r, g, b, a: a / 255 }
    }
    const luminance = ({ r, g, b }) => {
      const channel = (value) => {
        const c = value / 255
        return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
      }
      return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b)
    }
    let background = null
    for (let node = element; node; node = node.parentElement) {
      const color = parse(getComputedStyle(node).backgroundColor)
      if (color.a > 0.9) {
        background = color
        break
      }
    }
    background ??= parse(getComputedStyle(document.body).backgroundColor)
    const foreground = parse(getComputedStyle(element).color)
    const [light, dark] = [luminance(foreground), luminance(background)].toSorted((a, b) => b - a)
    return (light + 0.05) / (dark + 0.05)
  })

const box = (locator) => locator.evaluate((node) => node.getBoundingClientRect().toJSON())

const overlaps = (a, b) =>
  a.left < b.right - 0.5 &&
  b.left < a.right - 0.5 &&
  a.top < b.bottom - 0.5 &&
  b.top < a.bottom - 0.5

/** Every rail button and every card (title row and thumbnail), with the list scrolled through. */
const railOverlap = async (page) => {
  const hits = []
  for (let step = 0; step < 4; step += 1) {
    const found = await page.evaluate(() => {
      const rect = (node) => node.getBoundingClientRect().toJSON()
      const buttons = [...document.querySelectorAll(".list-control-rail button")].map((node) =>
        rect(node),
      )
      const cards = [...document.querySelectorAll(".entry-list .article-entry-card-shell")].map(
        (node) => rect(node),
      )
      const out = []
      for (const button of buttons) {
        for (const card of cards) {
          if (
            button.left < card.right - 0.5 &&
            card.left < button.right - 0.5 &&
            button.top < card.bottom - 0.5 &&
            card.top < button.bottom - 0.5
          ) {
            out.push({ button, card })
          }
        }
      }
      return out
    })
    hits.push(...found)
    await page.mouse.wheel(0, 400)
    await page.waitForTimeout(120)
  }
  return hits
}

const RAIL_CONTROLS = [
  "Search",
  // Led by the word under the button where it does not say it: "Dates: Select date".
  /Select date$/,
  /(?:Newest|Oldest) first$/,
  "Select",
  "Mark older articles as read",
  "Refresh",
  "Mark all as read",
]

const expectColumnLook = async (page, { columns, theme }) => {
  await ready(page)
  expect(await columnCount(page)).toBe(columns)

  const first = shells(page).first()
  const radius = await first.evaluate((node) =>
    Number.parseFloat(getComputedStyle(node).borderRadius),
  )
  expect(radius).toBeGreaterThanOrEqual(16)

  // The thumbnail is small and trailing: right of the title, never above it.
  const withThumb = shells(page)
    .filter({ has: page.locator(".row-card-thumb") })
    .first()
  const thumb = await box(withThumb.locator(".row-card-thumb"))
  const title = await box(withThumb.locator(".row-card-title"))
  expect(thumb.width).toBeLessThanOrEqual(112)
  expect(thumb.height).toBeLessThanOrEqual(112)
  expect(thumb.left).toBeGreaterThanOrEqual(title.right)

  // No always-visible "⋯" on rows.
  const actions = page.locator(".entry-list .card-quick-actions")
  const visibleActions = await actions.evaluateAll(
    (buttons) => buttons.filter((button) => Number(getComputedStyle(button).opacity) > 0.05).length,
  )
  expect(visibleActions).toBe(0)

  // Media labels for audio and video enclosures, coloured by type.
  const podcast = page.locator(".media-label[data-media-kind=podcast]").first()
  await expect(podcast).toContainText("Podcast")
  await expect(podcast).toContainText("43 min")
  const video = page.locator(".media-label[data-media-kind=video]").first()
  await expect(video).toContainText("Video")
  expect(await podcast.evaluate((node) => getComputedStyle(node).color)).not.toBe(
    await video.evaluate((node) => getComputedStyle(node).color),
  )

  // Contrast: titles and meta ≥ 4.5:1, the active pill ≥ 4.5:1, inactive pill icons ≥ 3:1.
  expect(await textContrast(page.locator(".row-card-title").first())).toBeGreaterThanOrEqual(4.5)
  expect(await textContrast(page.locator(".row-card-meta").first())).toBeGreaterThanOrEqual(4.5)
  expect(await textContrast(podcast)).toBeGreaterThanOrEqual(4.5)
  expect(await textContrast(video)).toBeGreaterThanOrEqual(4.5)
  expect(
    await textContrast(
      page.locator(".list-status-pills .arco-radio-checked .list-status-pill-label"),
    ),
  ).toBeGreaterThanOrEqual(4.5)
  const inactive = page.locator(".list-status-pills .arco-radio-button:not(.arco-radio-checked)")
  expect(await textContrast(inactive.first())).toBeGreaterThanOrEqual(3)
}

const expectRail = async (page) => {
  const rail = page.getByRole("group", { name: "List actions" })
  await expect(rail).toBeVisible()
  for (const name of RAIL_CONTROLS) {
    const control = rail.getByRole("button", { name, exact: typeof name === "string" })
    await expect(control, String(name)).toBeVisible()
    const rect = await box(control)
    expect(rect.width, String(name)).toBeGreaterThanOrEqual(44)
    expect(rect.height, String(name)).toBeGreaterThanOrEqual(44)
  }
  // Inside the list column, never over the navigation rail.
  const railBox = await box(rail)
  const navigation = page.locator(".app-nav-rail, nav[aria-label]").first()
  if (await navigation.count()) {
    const nav = await box(navigation)
    expect(overlaps(railBox, nav)).toBe(false)
  }
  expect(await railOverlap(page)).toEqual([])
}

test.describe("MODERN-LIST column rows", () => {
  for (const [id, viewport, theme, columns, minVisible] of [
    ["MODERN-LIST-1-951-dark", DUO_OPEN, "dark", 2, 6],
    ["MODERN-LIST-1-951-light", DUO_OPEN, "light", 2, 6],
    ["MODERN-LIST-1-678-dark", DUO_LANDSCAPE_OUTER, "dark", 1, 2],
    ["MODERN-LIST-1-466-dark", DUO_CLOSED, "dark", 1, 3],
  ]) {
    test(`${id}: rounded rows, small trailing thumbnails, media labels, no resting ⋯`, async ({
      mock,
      openApp,
    }) => {
      await mock.dataset("lists")
      // The rail with every tool in it: the owner's choice, not the two it starts with.
      const { page } = await open(openApp, { ...viewport, theme, tools: EVERY_LIST_TOOL })
      await expectColumnLook(page, { columns, theme })
      expect(await fullyVisibleEntries(page)).toBeGreaterThanOrEqual(minVisible)
      if (viewport === DUO_CLOSED) {
        await expect(page.locator(".list-control-rail")).toHaveCount(0)
        for (const name of ["Search", "More list options"]) {
          const button = page.locator(".search-and-sort-bar-compact").getByRole("button", { name })
          await expect(button).toBeVisible()
          const rect = await box(button)
          expect(rect.width).toBeGreaterThanOrEqual(44)
          expect(rect.height).toBeGreaterThanOrEqual(44)
        }
      } else {
        await expectRail(page)
        if (viewport === DUO_OPEN) {
          // Owner-chosen rail buttons (Settings > Appearance > List buttons): only the chosen
          // ones stay, in canonical order; the hidden ones move to the rail's More, which closes
          // the first group so Mark all stays last.
          const { page: chosen } = await openApp({
            path: "/all",
            ...DUO_OPEN,
            touch: true,
            settings: {
              articleListLayout: "column",
              themeMode: theme,
              markReadBy: "manually",
              listTools: ["search", "refresh", "mark-all"],
            },
          })
          await ready(chosen)
          const rail = chosen.locator(".list-control-rail")
          const labels = await rail
            .locator("button")
            .evaluateAll((els) => els.map((el) => el.getAttribute("aria-label")))
          expect(labels).toEqual([
            "Search",
            "More list options",
            "Refresh",
            "Mark all as read",
            // Not one of the choosable buttons: always the last one.
            "Undo",
          ])
          const more = rail.getByRole("button", { name: "More list options" })
          await more.click()
          const items = await chosen
            .getByRole("menuitem")
            .evaluateAll((els) => els.map((el) => el.textContent.trim()))
          expect(items).toEqual([
            "Select",
            "DateAny time",
            "SortNewest first",
            "Mark older articles as read",
            "Choose buttons",
          ])
          // "Choose buttons" opens Settings straight on the Appearance tab, where the
          // picker rows live.
          await chosen.getByRole("menuitem", { name: "Choose buttons" }).click()
          const dialog = chosen.getByRole("dialog", { name: "Settings" })
          await expect(dialog).toBeVisible()
          // Straight on the Appearance tab: the List buttons picker is only rendered there.
          const picker = chosen.getByTestId("list-buttons-picker")
          await expect(picker).toBeVisible()
          expect(
            await picker
              .locator("input[type='checkbox']")
              .evaluateAll((els) => els.map((el) => el.dataset.testid)),
          ).toEqual([
            "list-buttons-pick-search",
            "list-buttons-pick-date",
            "list-buttons-pick-sort",
            "list-buttons-pick-select",
            "list-buttons-pick-older",
            "list-buttons-pick-refresh",
            "list-buttons-pick-mark-all",
          ])
          // Unchecking Search moves it to More: the rail keeps Refresh and Mark all only.
          await chosen.getByTestId("list-buttons-pick-search").uncheck()
          expect(
            await chosen.evaluate(() => JSON.parse(localStorage.getItem("settings")).listTools),
          ).toEqual(["refresh", "mark-all"])
          await chosen.keyboard.press("Escape")
          await chosen.keyboard.press("Escape")
          await expect(dialog).toBeHidden()
          await ready(chosen)
          expect(
            await rail
              .locator("button")
              .evaluateAll((els) => els.map((el) => el.getAttribute("aria-label"))),
          ).toEqual(["More list options", "Refresh", "Mark all as read", "Undo"])
          await more.click()
          await expect(chosen.getByRole("menuitem", { name: "Search" })).toBeVisible()
          await chosen.keyboard.press("Escape")
          await expect(more).toBeFocused()
        }
      }
    })
  }

  test("MODERN-LIST-1-fold-dark: one column of rows per screen half", async ({ mock, openApp }) => {
    await mock.dataset("lists")
    const page = await openFold(openApp, "column")
    expect(await columnCount(page)).toBe(2)
    const row = page.locator(".entry-list .article-card-grid-row").first()
    const cells = row.locator(".article-entry-card-shell")
    const [left, right] = [await box(cells.nth(0)), await box(cells.nth(1))]
    // Neither card crosses the hinge (467-483).
    expect(left.right).toBeLessThanOrEqual(467.5)
    expect(right.left).toBeGreaterThanOrEqual(482.5)
  })

  test("MODERN-LIST-2: row actions open by keyboard, long-press and hover, with a named button", async ({
    mock,
    openApp,
  }) => {
    await mock.dataset("lists")
    const { page } = await open(openApp, DUO_OPEN)
    await ready(page)
    const firstLink = page.locator(".entry-list a.article-entry").first()
    const firstShell = shells(page).first()
    const firstTitleText = await firstShell.locator(".row-card-title").textContent()
    const firstTitle = firstTitleText.trim()

    // Screen readers: the hidden-at-rest button still has a name that says whose actions they are.
    const actions = firstShell.getByRole("button", { name: `More actions for ${firstTitle}` })
    await expect(actions).toHaveCount(1)

    // Keyboard: focus the row, Shift+F10 opens the menu; focus reveals the corner button.
    await page.emulateMedia({ reducedMotion: "reduce" })
    await firstLink.focus()
    expect(
      await actions.evaluate((node) => Number(getComputedStyle(node).opacity)),
    ).toBeGreaterThan(0.9)
    await page.keyboard.press("Shift+F10")
    const markRead = page.getByRole("menuitem", { name: /Mark as read/i })
    await expect(markRead).toBeVisible()
    await page.keyboard.press("Escape")
    await expect(markRead).toBeHidden()
    await page.keyboard.press("ContextMenu")
    await expect(markRead).toBeVisible()
    await page.keyboard.press("Escape")

    // Long-press on the row.
    const point = await firstLink.evaluate((element) => {
      const { x, y, width, height } = element.getBoundingClientRect()
      return { x: x + width / 3, y: y + height / 2 }
    })
    await firstLink.dispatchEvent("pointerdown", {
      bubbles: true,
      cancelable: true,
      clientX: point.x,
      clientY: point.y,
      isPrimary: true,
      pointerId: 1,
      pointerType: "touch",
    })
    await page.waitForTimeout(550)
    await firstLink.dispatchEvent("pointerup", {
      bubbles: true,
      pointerId: 1,
      pointerType: "touch",
    })
    await expect(markRead).toBeVisible()
    await page.keyboard.press("Escape")
    await expect(page).toHaveURL(/\/all$/)
  })

  test("MODERN-LIST-2-hover: a mouse hover reveals the corner ⋯ and it opens the menu", async ({
    mock,
    openApp,
  }) => {
    await mock.dataset("lists")
    const { page } = await openApp({
      path: "/all",
      ...DUO_OPEN,
      settings: { articleListLayout: "column", themeMode: "dark", markReadBy: "manually" },
    })
    await ready(page)
    const shell = shells(page).nth(1)
    const actions = shell.locator(".card-quick-actions")
    expect(await actions.evaluate((node) => Number(getComputedStyle(node).opacity))).toBeLessThan(
      0.05,
    )
    await shell.hover()
    await expect
      .poll(() => actions.evaluate((node) => Number(getComputedStyle(node).opacity)))
      .toBeGreaterThan(0.9)
    await actions.click()
    await expect(page.getByRole("menuitem", { name: /Mark as read/i })).toBeVisible()
  })
})

test.describe("MODERN-LIST card tiles", () => {
  for (const [id, viewport, theme, columns] of [
    ["MODERN-LIST-3-951-dark", DUO_OPEN, "dark", 3],
    ["MODERN-LIST-3-951-light", DUO_OPEN, "light", 3],
    ["MODERN-LIST-3-678-dark", DUO_LANDSCAPE_OUTER, "dark", 2],
    ["MODERN-LIST-3-466-dark", DUO_CLOSED, "dark", 1],
  ]) {
    test(`${id}: ${columns} column(s), 16:10 images, excerpt inside the padding`, async ({
      mock,
      openApp,
    }) => {
      await mock.dataset("lists")
      const { page } = await open(openApp, { ...viewport, theme, layout: "card" })
      await ready(page)
      expect(await columnCount(page)).toBe(columns)

      const tile = shells(page)
        .filter({ has: page.locator(".tile-card-media img") })
        .first()
      const shellBox = await box(tile)
      const image = await box(tile.locator(".tile-card-media"))
      if (viewport === DUO_CLOSED) {
        // Phone widths crop the cover to a wider, height-capped frame so two cards fit a screen.
        expect(image.width / image.height).toBeGreaterThanOrEqual(2.19)
        expect(image.height).toBeLessThanOrEqual(176.5)
      } else {
        expect(Math.abs(image.width / image.height - 1.6)).toBeLessThan(0.03)
      }
      const radius = await tile.evaluate((node) =>
        Number.parseFloat(getComputedStyle(node).borderRadius),
      )
      expect(radius).toBeGreaterThanOrEqual(16)

      const owner = shells(page)
        .filter({ has: page.locator(".tile-card-excerpt") })
        .first()
      const [text, card] = [await box(owner.locator(".tile-card-excerpt")), await box(owner)]
      expect(text.left).toBeGreaterThanOrEqual(card.left + 12)
      expect(text.right).toBeLessThanOrEqual(card.right - 12)

      // The body under the image carries the image's tint, not the flat card surface.
      const tint = await tile
        .locator(".tile-card")
        .evaluate((node) => getComputedStyle(node).backgroundColor)
      const surface = await page.evaluate(() => {
        const probe = document.createElement("div")
        probe.style.backgroundColor = "var(--nf-surface-card)"
        document.body.append(probe)
        const color = getComputedStyle(probe).backgroundColor
        probe.remove()
        return color
      })
      expect(tint).not.toBe(surface)
      expect(shellBox.width).toBeGreaterThan(0)

      // Tiles without an image are text tiles, never a flat placeholder.
      const textTile = shells(page).locator(".tile-card-no-image").first()
      if (await textTile.count()) {
        await expect(textTile.locator(".tile-card-media")).toHaveCount(0)
      }
      expect(await textContrast(page.locator(".tile-card-title").first())).toBeGreaterThanOrEqual(
        4.5,
      )
      expect(await textContrast(page.locator(".tile-card-meta").first())).toBeGreaterThanOrEqual(
        4.5,
      )
      if (viewport !== DUO_CLOSED) {
        expect(await railOverlap(page)).toEqual([])
      }
    })
  }

  test("MODERN-LIST-3-fold-dark: one column of tiles per screen half", async ({
    mock,
    openApp,
  }) => {
    await mock.dataset("lists")
    const page = await openFold(openApp, "card")
    expect(await columnCount(page)).toBe(2)
  })
})

test.describe("MODERN-LIST chrome", () => {
  test("MODERN-LIST-4: status pills — the active one has a label, the others are named icons", async ({
    mock,
    openApp,
  }) => {
    await mock.dataset("lists")
    const { page } = await open(openApp, { ...DUO_OPEN, path: "/category/11" })
    await ready(page)
    const group = page.getByRole("radiogroup", { name: /status/i })
    await expect(group).toBeVisible()
    const unread = group.getByRole("radio", { name: "Unread" })
    const all = group.getByRole("radio", { name: "All" })
    const starred = group.getByRole("radio", { name: "Saved" })
    await expect(unread).toBeChecked()

    const pill = (radio) => radio.locator("xpath=ancestor::label[1]")
    const label = (radio) => pill(radio).locator("[data-pill-label]")
    await expect(label(unread)).toBeVisible()
    for (const radio of [all, starred]) {
      const rect = await box(pill(radio))
      expect(rect.width).toBeGreaterThanOrEqual(44)
      expect(rect.width).toBeLessThanOrEqual(48)
      expect(rect.height).toBeGreaterThanOrEqual(44)
      // The name stays for assistive tech, the label is not painted.
      expect(
        await label(radio).evaluate((node) => node.getBoundingClientRect().width),
      ).toBeLessThanOrEqual(1)
    }

    await pill(all).click()
    await expect(all).toBeChecked()
    await expect(label(all)).toBeVisible()
    const unreadPill = await box(pill(unread))
    expect(unreadPill.width).toBeLessThanOrEqual(48)
  })

  test("MODERN-LIST-5: folder hero with name, count and a fading image; pills stick", async ({
    mock,
    openApp,
  }) => {
    await mock.dataset("lists")
    const { page } = await open(openApp, { ...DUO_OPEN, path: "/category/11" })
    await ready(page)
    const hero = page.locator(".list-hero")
    await expect(hero).toBeVisible()
    await expect(hero.locator(".list-title")).toContainText("Cities")
    await expect(hero.locator(".list-hero-count")).toContainText(/\d+ (unread|stories|story)/)
    await expect(hero.locator(".list-hero-media img")).toBeVisible()
    const mask = await hero
      .locator(".list-hero-media")
      .evaluate(
        (node) => getComputedStyle(node).maskImage || getComputedStyle(node).webkitMaskImage,
      )
    expect(mask).toContain("gradient")

    // The hero never covers the pills; once scrolled, the hero is gone and the pills stay on top.
    const pills = page.locator(".list-pill-bar")
    const [heroBox, pillBox] = [await box(hero), await box(pills)]
    expect(pillBox.top).toBeGreaterThanOrEqual(heroBox.bottom - 0.5)
    const firstCard = shells(page).first()
    await firstCard.hover()
    for (let step = 0; step < 4; step += 1) {
      await page.mouse.wheel(0, 300)
      await page.waitForTimeout(100)
    }
    await expect
      .poll(async () => {
        const heroNow = await box(hero)
        return heroNow.bottom
      })
      .toBeLessThanOrEqual(0)
    const stuck = await box(pills)
    expect(stuck.top).toBeGreaterThanOrEqual(-0.5)
    expect(stuck.top).toBeLessThanOrEqual(2)
    await expect(page.getByRole("radiogroup", { name: /status/i })).toBeVisible()
  })

  test("MODERN-LIST-6: the title opens a folder picker with counts that navigates", async ({
    mock,
    openApp,
  }) => {
    await mock.dataset("lists")
    const { page } = await open(openApp, { ...DUO_OPEN })
    await ready(page)
    const title = page.locator(".list-title-button")
    await expect(title).toHaveAttribute("aria-haspopup", "dialog")
    await expect(page.locator(".list-title-count")).toHaveText(/\d+ unread/)
    await title.click()
    const pickerDialog = page.getByRole("dialog", { name: "Go to" })
    await expect(pickerDialog).toBeVisible()
    const allFolders = pickerDialog.getByRole("button", { name: /^All folders, \d+ unread$/ })
    await expect(allFolders).toBeVisible()
    await expect(allFolders).toHaveAttribute("aria-current", "page")
    // The popover sits over bold titles: its fill is nearly opaque so they never read through it.
    const fillAlpha = await page
      .locator(".list-title-picker-popup .arco-popover-content")
      .evaluate((node) => {
        const probe = document.createElement("canvas").getContext("2d")
        probe.fillStyle = getComputedStyle(node).backgroundColor
        probe.fillRect(0, 0, 1, 1)
        return probe.getImageData(0, 0, 1, 1).data[3] / 255
      })
    expect(fillAlpha).toBeGreaterThanOrEqual(0.9)
    await expect(
      page.locator(
        ".list-title-picker-popup .arco-divider, .list-title-picker-popup .list-menu-divider",
      ),
    ).toHaveCount(1)
    // A folder name is a title: a long one wraps inside the popover and is never cut.
    const longName = await page
      .locator(".list-title-picker-name")
      .last()
      .evaluate((node) => {
        const text = node.textContent
        node.firstChild.data =
          "Neighbourhood associations, libraries and the regional transport plan"
        const name = node.getBoundingClientRect()
        const item = node.closest(".list-title-picker-item").getBoundingClientRect()
        const result = {
          clipped:
            node.scrollWidth > node.clientWidth || getComputedStyle(node).overflow !== "visible",
          inside: name.top >= item.top && name.bottom <= item.bottom && name.right <= item.right,
          lines: Math.round(name.height / 20),
        }
        node.firstChild.data = text
        return result
      })
    expect(longName.clipped).toBe(false)
    expect(longName.inside).toBe(true)
    expect(longName.lines).toBeGreaterThan(1)
    await pickerDialog.getByRole("button", { name: /^Kitchen, \d+ unread$/ }).click()
    await expect(page).toHaveURL(/\/category\/12$/)
    await expect(page.locator(".list-hero .list-title")).toContainText("Kitchen")

    // The popover follows the window: made short while it is open, it still fits.
    await title.click()
    await expect(pickerDialog).toBeVisible()
    await page.setViewportSize({ width: 951, height: 440 })
    await expect
      .poll(async () => {
        const popover = await page.locator(".list-title-picker-popup").boundingBox()
        return popover.y >= 0 && popover.y + popover.height <= 440
      })
      .toBe(true)
    await page.setViewportSize(DUO_OPEN)
    await page.keyboard.press("Escape")
    await expect(pickerDialog).toBeHidden()

    // Pin a source from the Sources action menu, see it first under Pinned on the open Duo,
    // verify the popover stays clear of the crease and >= 44px targets, toggle pin in place,
    // and search without accents.
    await mock.dataset("sidebar")
    await mock.renameFeed(2, "Política Diária")
    const foldPage = await openFold(openApp, "column")
    await foldPage.goto("/sources")
    await foldPage.getByRole("button", { name: "Expand Tecnologia" }).click()
    const actionsButton = foldPage.getByRole("button", { name: "Actions for Política Diária" })
    await expect(actionsButton).toBeVisible()
    await actionsButton.click()
    await foldPage.getByRole("menuitem", { name: "Pin to top" }).click()
    await actionsButton.click()
    await expect(foldPage.getByRole("menuitem", { name: "Unpin" })).toBeVisible()
    await foldPage.keyboard.press("Escape")

    await foldPage.getByRole("link", { name: /^All/ }).click()
    await ready(foldPage)
    await foldPage.locator(".list-title-button").click()
    const foldDialog = foldPage.getByRole("dialog", { name: "Go to" })
    await expect(foldDialog).toBeVisible()

    // Stays in the left page of the open Duo (nothing across [467, 483]) and fits the window.
    const popupBox = await foldPage.locator(".list-title-picker-popup").boundingBox()
    expect(popupBox.x + popupBox.width).toBeLessThanOrEqual(467)
    expect(popupBox.y).toBeGreaterThanOrEqual(0)
    expect(popupBox.y + popupBox.height).toBeLessThanOrEqual(669)

    // Pinned group appears before "All folders", and the search input is not auto-focused on touch.
    await expect(foldDialog.getByText("Pinned", { exact: true })).toBeVisible()
    const pinnedRowAction = foldDialog.getByRole("button", { name: /^Política Diária, / })
    const allFoldersRow = foldDialog.getByRole("button", { name: /^All folders, / })
    const pinnedBox = await pinnedRowAction.boundingBox()
    const allBox = await allFoldersRow.boundingBox()
    expect(pinnedBox.y).toBeLessThan(allBox.y)

    const searchInput = foldDialog.getByRole("textbox", { name: "Search folders and sources" })
    await expect(searchInput).toBeVisible()
    expect(await searchInput.evaluate((node) => node === document.activeElement)).toBe(false)

    // Every interactive target inside the picker is at least 44px (after the open transition).
    await expect
      .poll(async () => {
        const targets = await foldDialog
          .locator(
            ".list-title-picker-item, .list-title-picker-pin, .list-title-picker-search .arco-input-inner-wrapper",
          )
          .evaluateAll((elements) =>
            elements.map((element) => {
              const rect = element.getBoundingClientRect()
              return { height: rect.height, width: rect.width }
            }),
          )
        return Math.min(...targets.map((target) => Math.min(target.height, target.width)))
      })
      .toBeGreaterThanOrEqual(43.5)

    const popoverWidth = async () => {
      const popover = await foldPage.locator(".list-title-picker-popup").boundingBox()
      return Math.round(popover.width)
    }
    await expect.poll(popoverWidth).toBe(360)

    // Toggling the pin button does not navigate or remove the row while open.
    const pinButton = foldDialog.getByRole("button", { name: "Unpin Política Diária" })
    await expect(pinButton).toHaveAttribute("aria-pressed", "true")
    await pinButton.click()
    await expect(foldPage).toHaveURL(/\/all$/)
    await expect(foldDialog).toBeVisible()
    const rePinButton = foldDialog.getByRole("button", { name: "Pin Política Diária to the top" })
    await expect(rePinButton).toHaveAttribute("aria-pressed", "false")
    await expect(pinnedRowAction).toBeVisible()

    // The row goes when the picker opens again, with the focus back on the title in between.
    await foldPage.keyboard.press("Escape")
    await expect(foldDialog).toBeHidden()
    await expect(foldPage.locator(".list-title-button")).toBeFocused()
    await foldPage.locator(".list-title-button").click()
    await expect(allFoldersRow).toBeVisible()
    await expect(foldDialog.getByText("Pinned", { exact: true })).toHaveCount(0)

    // Empty search shows the calm no-match message; accentless search finds "Política Diária"
    // with its folder on a second line, and opens it.
    await searchInput.fill("zzzz-no-match")
    await expect(foldDialog.getByText("No folder or source with that name.")).toBeVisible()
    // One width whatever the results, so the popover does not jump while typing.
    await expect.poll(popoverWidth).toBe(360)
    await searchInput.fill("politica")
    await expect(pinnedRowAction).toBeVisible()
    await expect(pinnedRowAction.locator(".list-title-picker-folder")).toHaveText("Tecnologia")
    await rePinButton.click()
    await expect(foldDialog.getByRole("button", { name: "Unpin Política Diária" })).toHaveAttribute(
      "aria-pressed",
      "true",
    )
    await pinnedRowAction.click()
    await expect(foldPage).toHaveURL(/\/feed\/2$/)

    // On a phone the same picker is a bottom sheet that keeps its height while typing: a sheet that
    // shrinks to one result would take the field down behind the keyboard.
    const { page: phone } = await openApp({
      path: "all",
      width: 420,
      height: 912,
      touch: true,
      settings: { articleListLayout: "column", themeMode: "dark", markReadBy: "manually" },
    })
    await ready(phone)
    const bodyStyle = () => phone.evaluate(() => document.body.getAttribute("style") ?? "")
    const closedBodyStyle = await bodyStyle()
    // Not even for a moment: the keyboard would open over the list.
    await phone.evaluate(() => {
      globalThis.focusedFields = 0
      document.addEventListener("focusin", (event) => {
        globalThis.focusedFields += event.target.matches("input") ? 1 : 0
      })
    })
    await phone.locator(".list-title-button").tap()
    const sheet = phone.getByRole("dialog", { name: "Go to" })
    const sheetInput = sheet.getByRole("textbox", { name: "Search folders and sources" })
    await expect(sheetInput).toBeVisible()
    await expect(sheet.getByRole("button", { name: "Close" })).toBeFocused()
    expect(await phone.evaluate(() => globalThis.focusedFields)).toBe(0)
    const top = async () => {
      const field = await sheetInput.boundingBox()
      return Math.round(field.y)
    }
    // Once the sheet has finished opening.
    await expect
      .poll(async () => {
        const before = await top()
        await phone.waitForTimeout(100)
        const after = await top()
        return after - before
      })
      .toBe(0)
    const fieldTop = await top()
    await sheetInput.fill("politica")
    await expect(sheet.getByRole("button", { name: /^Política Diária, / })).toBeVisible()
    // An Android keyboard makes the window shorter, and no longer a phone's: the picker stays the
    // sheet it was, with what was typed.
    await phone.setViewportSize({ width: 420, height: 470 })
    await expect(sheetInput).toHaveValue("politica")
    await expect(phone.getByTestId("compact-nav-bar")).toBeAttached()
    await phone.setViewportSize({ width: 420, height: 912 })
    await expect(sheetInput).toHaveValue("politica")
    await expect.poll(async () => Math.abs((await top()) - fieldTop)).toBeLessThanOrEqual(4)
    await sheetInput.press("Enter")
    await expect(sheetInput).not.toBeFocused()
    await expect(sheet).toBeVisible()
    const clear = sheet.locator(".arco-input-clear-icon")
    const clearBox = await clear.boundingBox()
    expect(Math.min(clearBox.width, clearBox.height)).toBeGreaterThanOrEqual(43.5)
    await clear.tap()
    await expect(sheetInput).toHaveValue("")

    // Turned, the phone gets the wide header: the picker closes and leaves nothing of the
    // sheet on the page.
    await phone.setViewportSize({ width: 912, height: 420 })
    await expect(sheet).toHaveCount(0)
    await expect.poll(bodyStyle).toBe(closedBodyStyle)
    await phone.locator(".list-title-button").tap()
    await expect
      .poll(async () => {
        const popover = await phone.locator(".list-title-picker-popup").boundingBox()
        return popover.y >= 0 && popover.y + popover.height <= 420
      })
      .toBe(true)
  })
})
