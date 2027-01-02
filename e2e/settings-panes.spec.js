import { readFileSync } from "node:fs"

import Polyglot from "node-polyglot"

/* eslint-disable import/no-relative-parent-imports -- the catalogue the app searches is the list to walk */
import { getVisibleSettingsTabs } from "../src/utils/settings-navigation.js"
import SETTINGS_SEARCH_CATALOG from "../src/utils/settings-search-catalog.js"
/* eslint-enable import/no-relative-parent-imports */

import { expect, test } from "./support/fixtures.js"

/*
 * SETTINGS-PANES: under the desktop width Settings fills the window. Up to 819px one pane shows the
 * list or the open page; from 820px up, and on any open book, the list stays beside the page.
 * The iPhone Duo's pages are in DUO-BOOK-3 (WebKit).
 */

const FOLD_UPRIGHT = { width: 704, height: 933 }
const FOLD_SIDEWAYS = { width: 933, height: 704 }
const TABLET_UPRIGHT = { width: 820, height: 1180 }
const TABLET_SIDEWAYS = { width: 1180, height: 820 }

const openSettings = async (openApp, size, options = {}) => {
  const app = await openApp({ path: "/settings", ...size, touch: true, ...options })
  const dialog = app.page.getByRole("dialog", { name: "Settings" })
  await expect(dialog.locator(".settings-compact")).toBeVisible()
  // The opening animation settles before anything is measured.
  await expect
    .poll(() => dialog.evaluate((node) => Math.round(node.getBoundingClientRect().width)))
    .toBe(size.width)
  return { ...app, dialog, view: dialog.locator(".settings-compact") }
}

const row = (dialog, key) => dialog.locator(`button[data-settings-tab-key="${key}"]`)

const en = new Polyglot({
  locale: "en-US",
  phrases: JSON.parse(readFileSync(new URL("../src/locales/en-US.json", import.meta.url), "utf8")),
})

const DESKTOP = { width: 1280, height: 800 }

// The settings a desktop browser tab never draws, and why.
const NOT_IN_WEB = [
  [/^(push-|app-icon-badge$)/u, "needs the installed app (web push, icon badge)"],
  [/^(phone-|trouble-record$)/u, "the phone apps only"],
  [/^(ai-|litellm-|similarity-profile$)/u, "needs the AI build and a key"],
  [
    /^(enable-swipe-gesture|swipe-sensitivity|edge-to-edge-images)$/u,
    "below the medium width only",
  ],
]

// Drawn with one list layout only; the rest are searched with the first one.
const ONE_LAYOUT = { "show-list-summary": "List", "show-card-summary": "Card" }

/** Whether the focus is on the control named `title`, not on a page's or a section's heading. */
const onControl = (title) => {
  const active = document.activeElement
  const row = active.closest(".settings-compact-panel .setting-row")
  if (row?.querySelector(".setting-row-header h6")?.textContent.trim() === title) {
    return true
  }
  if (active.closest(".data-action, .add-category-button")?.textContent.startsWith(title)) {
    return true
  }
  // "Source health" and "Outside the news" are blocks: their heading is the setting.
  return active.matches(".settings-compact-panel :is(h2, h5)") && active.textContent === title
}

// One kept correction, so that "Forget" is drawn.
const seedCorrection = () =>
  localStorage.setItem(
    "owner-marks:v1",
    JSON.stringify({
      version: 1,
      migration: "complete",
      revision: 1,
      legacyDismissals: {},
      marks: {
        1: {
          mark: "clickbait",
          feedId: "1",
          at: 1,
          kind: "sponsored",
          sample: { title: "An offer", url: "", tags: [], author: "" },
        },
      },
    }),
  )

/** Searches each setting by its title and presses the result; returns what did not get there. */
const missedSettings = async (page) => {
  const tabs = new Map(
    getVisibleSettingsTabs(false, true, true).map(({ key, labelKey }) => [key, en.t(labelKey)]),
  )
  const dialog = page.getByRole("dialog", { name: "Settings" })
  const search = dialog.getByRole("searchbox", { name: "Search settings" })
  const missed = []
  const visit = async ({ id, tabKey, titleKey, sectionKey }) => {
    const title = en.t(titleKey, { smart_count: 1 })
    await search.fill(title)
    const result = dialog
      .locator(".settings-compact-search-row")
      .filter({
        has: page.locator(".settings-compact-nav-label").getByText(title, { exact: true }),
      })
      .filter({
        has: page
          .locator(".settings-compact-search-path")
          .getByText(`${tabs.get(tabKey)} · ${en.t(sectionKey)}`, { exact: true }),
      })
    if (NOT_IN_WEB.some(([ids]) => ids.test(id))) {
      if ((await result.count()) > 0) {
        missed.push(`${id}: drawn after all`)
      }
      return
    }
    if ((await result.count()) !== 1) {
      missed.push(`${id}: no result`)
      return
    }
    await result.click()
    await page.waitForFunction(onControl, title, { timeout: 1000 }).catch(async () => {
      const focused = await page.evaluate(() => document.activeElement.textContent.slice(0, 40))
      missed.push(`${id}: focus on "${focused}"`)
    })
  }

  for (const entry of SETTINGS_SEARCH_CATALOG) {
    if (!ONE_LAYOUT[entry.id]) {
      await visit(entry)
    }
  }
  for (const [id, layout] of Object.entries(ONE_LAYOUT)) {
    await search.fill("")
    await dialog.locator('button[data-settings-tab-key="lists"]').click()
    await dialog.getByRole("radio", { name: layout }).check()
    await visit(SETTINGS_SEARCH_CATALOG.find((entry) => entry.id === id))
  }
  return missed
}

/** What sticks out sideways: scrollers wider than they show, and controls past the window. */
const sidewaysOverflow = (dialog) =>
  dialog.evaluate((node) => [
    ...[...node.querySelectorAll(".settings-compact-scroll, .setting-section-items")]
      .filter((element) => element.scrollWidth > element.clientWidth + 1)
      .map((element) => element.className),
    ...[...node.querySelectorAll("button, input, h1, h2")]
      .filter((element) => element.getClientRects().length > 0)
      .filter((element) => !element.closest(".arco-table-content-inner, .arco-table"))
      .filter((element) => element.getBoundingClientRect().right > innerWidth + 1)
      .map((element) => element.textContent),
  ])

/** The setting at the top of a page and where it stands. */
const placeOf = (scroller) =>
  scroller.evaluate((node) => {
    const { top } = node.getBoundingClientRect()
    const first = [...node.querySelectorAll(".setting-row")].find(
      (item) => item.getBoundingClientRect().bottom > top,
    )
    return [
      first.querySelector("h6").textContent,
      Math.round(first.getBoundingClientRect().top - top),
    ]
  })

/** Selected values that do not fit their select. */
const cutValues = (dialog) =>
  dialog
    .locator(".setting-control .arco-select-view-value")
    .evaluateAll((nodes) =>
      nodes
        .filter((node) => node.scrollWidth > node.clientWidth + 1)
        .map((node) => node.textContent),
    )

test("SETTINGS-PANES-704: on the upright Fold the list opens one page at a time, on the whole screen", async ({
  openApp,
}) => {
  const { page, dialog, errors, view } = await openSettings(openApp, FOLD_UPRIGHT)
  expect(await dialog.boundingBox()).toEqual({ x: 0, y: 0, ...FOLD_UPRIGHT })
  await expect(page.getByRole("tab")).toHaveCount(0)
  await expect(view).toHaveAttribute("data-settings-page", "list")
  const groups = await dialog.locator(".settings-compact-group").evaluateAll((nodes) =>
    nodes.map((node, index) => {
      const heading = node.querySelector("h2")
      const list = node.querySelector("ul")
      const prevList = index > 0 ? nodes[index - 1].querySelector("ul") : null
      return {
        text: heading.textContent,
        labelled: list.getAttribute("aria-labelledby") === heading.id,
        transform: getComputedStyle(heading).textTransform,
        gap: prevList
          ? Math.round(node.getBoundingClientRect().top - prevList.getBoundingClientRect().bottom)
          : null,
      }
    }),
  )
  // The headings name the lists; a named region round each would have them read twice.
  await expect(dialog.getByRole("region", { name: "Appearance" })).toHaveCount(0)
  expect(groups).toEqual([
    { text: "Appearance", labelled: true, transform: "none", gap: null },
    { text: "Reading", labelled: true, transform: "none", gap: 24 },
    { text: "Sources and sync", labelled: true, transform: "none", gap: 24 },
  ])

  await row(dialog, "appearance").tap()
  await expect(dialog.getByRole("heading", { name: "Look and bars", level: 1 })).toBeVisible()
  await expect(row(dialog, "general")).toHaveCount(0)
  expect(await sidewaysOverflow(dialog)).toEqual([])

  // Back (Escape) goes to the list first and closes Settings only from there.
  await page.keyboard.press("Escape")
  await expect(view).toHaveAttribute("data-settings-page", "list")
  await page.keyboard.press("Escape")
  await expect(dialog).toBeHidden()
  expect(errors).toEqual([])
})

test("SETTINGS-PANES-933: on the Fold on its side the list stays beside every page", async ({
  openApp,
}) => {
  const { page, dialog, errors } = await openSettings(openApp, FOLD_SIDEWAYS, {
    provisionedApiKey: true,
  })
  expect(await dialog.boundingBox()).toEqual({ x: 0, y: 0, ...FOLD_SIDEWAYS })
  // The second pane is never empty.
  await expect(dialog.locator('[data-settings-panel-key="appearance"]')).toBeVisible()

  const rows = dialog.locator("nav button[data-settings-tab-key]")
  const count = await rows.count()
  expect(count).toBeGreaterThanOrEqual(8)
  for (let index = 0; index < count; index += 1) {
    const name = await rows.nth(index).textContent()
    await rows.nth(index).tap()
    await expect(dialog.getByRole("heading", { name, exact: true, level: 2 })).toBeVisible()
    await expect(dialog.locator('button[data-settings-tab-key][aria-current="page"]')).toHaveText(
      name,
    )
    const panel = await dialog.locator("[data-settings-panel-key]").boundingBox()
    const list = await rows.nth(index).boundingBox()
    expect(panel.x, name).toBeGreaterThanOrEqual(list.x + list.width)
    expect(await sidewaysOverflow(dialog), name).toEqual([])
  }

  // A page opens at its top, wherever the last one was left.
  await row(dialog, "lists").tap()
  const scroller = dialog.locator(".settings-compact-pane--page .settings-compact-scroll")
  await scroller.evaluate((node) => (node.scrollTop = 600))
  expect(await scroller.evaluate((node) => node.scrollTop)).toBeGreaterThan(300)
  await row(dialog, "reading").tap()
  await expect(dialog.locator('[data-settings-panel-key="reading"]')).toBeVisible()
  await expect.poll(() => scroller.evaluate((node) => node.scrollTop)).toBe(0)

  // Nothing to step back to: Escape closes Settings at once.
  await page.keyboard.press("Escape")
  await expect(dialog).toBeHidden()
  expect(errors).toEqual([])
})

test("SETTINGS-PANES-turn: turning the Fold keeps the open page, or goes to the list where it has none", async ({
  openApp,
}) => {
  const { page, dialog, errors, view } = await openSettings(openApp, FOLD_SIDEWAYS)
  await row(dialog, "lists").tap()
  await expect(view).toHaveAttribute("data-settings-page", "lists")

  await page.setViewportSize(FOLD_UPRIGHT)
  await expect(dialog.getByRole("heading", { name: "Lists", level: 1 })).toBeVisible()
  await page.setViewportSize(FOLD_SIDEWAYS)
  await expect(dialog.locator('button[data-settings-tab-key][aria-current="page"]')).toHaveText(
    "Lists",
  )

  // The page stays where it was read, with the focus on its title, not on its first control.
  const pageScroller = dialog.locator(".settings-compact-pane--page .settings-compact-scroll")
  const scrollTop = () => pageScroller.evaluate((node) => node.scrollTop)
  await page.setViewportSize(FOLD_UPRIGHT)
  await row(dialog, "general").waitFor({ state: "detached" })
  await dialog.getByRole("button", { name: "Back to Settings" }).tap()
  await row(dialog, "lists").tap()
  await expect(dialog.getByRole("heading", { name: "Lists", level: 1 })).toBeFocused()
  await pageScroller.evaluate((node) => (node.scrollTop = 500))
  await expect.poll(scrollTop).toBe(500)
  const start = await placeOf(pageScroller)
  for (let turn = 0; turn < 3; turn += 1) {
    await page.setViewportSize(FOLD_SIDEWAYS)
    await expect(dialog.getByRole("heading", { name: "Lists", level: 2 })).toBeFocused()
    await expect.poll(() => placeOf(pageScroller)).toEqual(start)
    await page.setViewportSize(FOLD_UPRIGHT)
    await expect(dialog.getByRole("heading", { name: "Lists", level: 1 })).toBeFocused()
    await expect.poll(() => placeOf(pageScroller)).toEqual(start)
  }

  // The same in the middle of the pictures of the layouts, much taller upright, and at the end of
  // the page, where the other layout has less to scroll.
  const picker = dialog.locator(".layout-picker")
  const intoPicker = () =>
    picker.evaluate((node) => {
      const scroller = node.closest(".settings-compact-scroll")
      const { top } = scroller.getBoundingClientRect()
      scroller.scrollTop += node.getBoundingClientRect().top - top + 150
    })
  const toEnd = () => pageScroller.evaluate((node) => (node.scrollTop = node.scrollHeight))
  for (const size of [{ width: 475, height: 751 }, FOLD_UPRIGHT]) {
    for (const scroll of [intoPicker, toEnd]) {
      await page.setViewportSize(size)
      await expect(dialog.getByRole("heading", { name: "Lists", level: 1 })).toBeVisible()
      await scroll()
      await page.waitForTimeout(100)
      const before = await scrollTop()
      for (let turn = 0; turn < 2; turn += 1) {
        await page.setViewportSize(FOLD_SIDEWAYS)
        await expect(dialog.getByRole("heading", { name: "Lists", level: 2 })).toBeVisible()
        await page.waitForTimeout(100)
        await page.setViewportSize(size)
        await expect(dialog.getByRole("heading", { name: "Lists", level: 1 })).toBeVisible()
        await expect
          .poll(async () => Math.abs((await scrollTop()) - before), `${size.width} ${scroll.name}`)
          .toBeLessThanOrEqual(2)
      }
    }
  }
  await page.setViewportSize(FOLD_SIDEWAYS)

  // The page is the same one, with the text half typed in it and the cursor there.
  await row(dialog, "reading").tap()
  const word = dialog.getByRole("textbox", { name: "Word or phrase" })
  await word.fill("half typed")
  await page.setViewportSize(FOLD_UPRIGHT)
  await expect(dialog.getByRole("heading", { name: "Reading & gestures", level: 1 })).toBeVisible()
  await expect(dialog.locator("input:focus")).toHaveValue("half typed")
  await page.setViewportSize(FOLD_SIDEWAYS)
  await expect(dialog.locator('button[data-settings-tab-key][aria-current="page"]')).toHaveText(
    "Reading & gestures",
  )
  await expect(dialog.locator("input:focus")).toHaveValue("half typed")

  // The table of sources is only for wide windows; the upright one has the Sources page.
  await row(dialog, "feeds").tap()
  await expect(dialog.locator('[data-settings-panel-key="feeds"]')).toBeVisible()
  await page.setViewportSize(FOLD_UPRIGHT)
  await expect(view).toHaveAttribute("data-settings-page", "list")

  // Never chosen, the first category is only what the second pane shows: upright starts on the list.
  await page.setViewportSize(FOLD_SIDEWAYS)
  await expect(dialog.locator('button[data-settings-tab-key][aria-current="page"]')).toHaveText(
    "Look and bars",
  )
  await page.setViewportSize(FOLD_UPRIGHT)
  await expect(view).toHaveAttribute("data-settings-page", "list")

  // A tablet turns across the desktop width: the dialog uses the same grouped list, both ways.
  await row(dialog, "appearance").tap()
  await page.setViewportSize(TABLET_SIDEWAYS)
  await expect(dialog.locator(".settings-compact--dialog")).toBeVisible()
  await expect(dialog.locator('button[data-settings-tab-key][aria-current="page"]')).toHaveText(
    "Look and bars",
  )
  await row(dialog, "categories").tap()
  await page.setViewportSize(TABLET_UPRIGHT)
  await expect(view).toHaveAttribute("data-settings-page", "categories")

  // In the desktop dialog with a mouse, a switch aligns with the first line of its title.
  const desktop = await openApp({
    path: "/settings",
    width: 1280,
    height: 800,
    touch: false,
    settings: { themeMode: "dark" },
  })
  const desktopDialog = desktop.page.getByRole("dialog", { name: "Settings" })
  await expect(desktopDialog.locator(".settings-compact--dialog")).toBeVisible()
  const switchOffset = await desktopDialog
    .locator(".setting-row")
    .filter({ hasText: "Pure black" })
    .evaluate((node) => {
      const heading = node.querySelector(".setting-row-header .arco-typography")
      const range = document.createRange()
      range.selectNodeContents(heading)
      const firstLine = range.getClientRects()[0]
      const toggle = node.querySelector(".arco-switch").getBoundingClientRect()
      const lineMid = firstLine.top + firstLine.height / 2
      const toggleMid = toggle.top + toggle.height / 2
      return Math.abs(toggleMid - lineMid)
    })
  expect(switchOffset).toBeLessThanOrEqual(2)
  expect([...errors, ...desktop.errors]).toEqual([])
})

test("SETTINGS-PANES-search: a result opens beside the results, which stay", async ({
  mock,
  openApp,
}) => {
  const { dialog, errors } = await openSettings(openApp, FOLD_SIDEWAYS, {
    settings: { themeMode: "dark" },
  })
  const search = dialog.getByRole("searchbox", { name: "Search settings" })
  const result = (name) =>
    dialog.locator(".settings-compact-search-row").filter({ hasText: name }).first()
  const control = (title) =>
    dialog.locator(".setting-row").filter({ hasText: title }).getByRole("switch")

  await search.fill("black")
  await result("Pure black").tap()
  await expect(dialog.getByRole("heading", { name: "Look and bars", level: 2 })).toBeVisible()
  await expect(control("Pure black")).toBeFocused()
  await expect(search).toHaveValue("black")

  // Another setting of the page already open.
  await search.fill("compact sidebar")
  await result("Compact sidebar groups").tap()
  await expect(control("Compact sidebar groups")).toBeFocused()

  await dialog.getByRole("button", { name: "Clear settings search" }).tap()
  await expect(dialog.locator('button[data-settings-tab-key][aria-current="page"]')).toHaveText(
    "Look and bars",
  )
  expect(errors).toEqual([])

  // In the desktop dialog every setting is reached on its own control, disabled ones too (light
  // theme: "Pure black" is off limits).
  const desktop = await openApp({
    path: null,
    ...DESKTOP,
    settings: { themeMode: "light", articleListLayout: "column", discoverAutoRefresh: true },
  })
  const { page } = desktop
  await page.addInitScript(seedCorrection)
  let release
  let held
  await page.route(`${mock.url}/v1/feeds`, async (route) => {
    await held
    await route.continue()
  })
  await page.goto("/settings")
  const wide = page.getByRole("dialog", { name: "Settings" })
  expect(await missedSettings(page)).toEqual([])

  // Found by search, the last page's row is in sight once the list is back.
  const current = wide.locator('button[data-settings-tab-key][aria-current="page"]')
  await wide.getByRole("searchbox", { name: "Search settings" }).fill("log out")
  await wide.locator(".settings-compact-search-row").first().click()
  await wide.getByRole("button", { name: "Clear settings search" }).click()
  await expect(current).toHaveText("Notifications and account")
  await expect(current).toBeInViewport({ ratio: 1 })

  // A control still loading is waited for, with the focus on the page's title; a reader who does
  // something meanwhile is left where they are.
  const title = wide.getByRole("heading", { name: "Sources", level: 2 })
  const health = wide.getByRole("heading", { name: "Source health" })
  for (const readerActs of [false, true]) {
    held = new Promise((resolve) => (release = resolve))
    await page.goto("/settings")
    await wide.getByRole("searchbox", { name: "Search settings" }).fill("source health")
    await wide.locator(".settings-compact-search-row").first().click()
    await expect(title).toBeFocused()
    if (readerActs) {
      await page.keyboard.press("Shift")
    }
    release()
    await expect(health).toBeVisible()
    await expect(readerActs ? title : health).toBeFocused()
  }

  // Opened from Home on a page far down the list, its row is scrolled to.
  const home = await openApp({ path: null, ...DESKTOP })
  await home.page.goto("/")
  await home.page.getByRole("button", { name: "Home tools" }).click()
  await home.page.locator(".home-tools-bridge-link").click()
  const chosen = home.page.locator('button[data-settings-tab-key][aria-current="page"]')
  await expect(chosen).toHaveText("Offline & data")
  await expect(chosen).toBeInViewport({ ratio: 1 })
  expect([...desktop.errors, ...home.errors]).toEqual([])
})

test("SETTINGS-PANES-layouts: the list layouts are pictures, two by two or in a line, and one touch changes the lists", async ({
  openApp,
}) => {
  const { page, dialog, errors } = await openSettings(openApp, { width: 475, height: 751 })
  await row(dialog, "lists").tap()
  const group = dialog.getByRole("group", { name: "Story list layout" })
  const radios = group.getByRole("radio")
  await expect(radios).toHaveCount(4)
  await expect(group.getByRole("radio", { name: "Editorial" })).toBeChecked()
  const lines = () =>
    group
      .locator(".layout-thumb")
      .evaluateAll(
        (nodes) => new Set(nodes.map((node) => Math.round(node.getBoundingClientRect().top))).size,
      )
  expect(await lines()).toBe(2)
  await expect(group).toHaveAccessibleDescription("Choose how stories are arranged in the list")
  expect(await sidewaysOverflow(dialog)).toEqual([])

  await page.setViewportSize(FOLD_SIDEWAYS)
  await expect.poll(lines).toBe(1)
  // The picture is part of the target.
  await group.locator(".layout-thumb").nth(2).tap()
  await expect(group.getByRole("radio", { name: "Card" })).toBeChecked()

  // Large text: the names stay whole.
  for (const size of [{ width: 360, height: 780 }, { width: 820, height: 1180 }, FOLD_SIDEWAYS]) {
    await page.setViewportSize(size)
    for (const rootSize of ["24px", "32px", ""]) {
      await page.evaluate((value) => (document.documentElement.style.fontSize = value), rootSize)
      const broken = await group.locator(".layout-picker-name").evaluateAll(
        (nodes) =>
          nodes
            .filter((node) => node.getClientRects().length > 0 && node.offsetHeight > 0)
            .filter((node) => {
              const range = document.createRange()
              range.selectNodeContents(node)
              return range.getClientRects().length > 1
            }).length,
      )
      expect(broken, `${size.width} ${rootSize}`).toBe(0)
    }
  }

  // The search lands on the layout in force, not on the first one.
  await dialog.getByRole("searchbox", { name: "Search settings" }).fill("list layout")
  await dialog.locator(".settings-compact-search-row").first().tap()
  await expect(group.getByRole("radio", { name: "Card" })).toBeFocused()

  await dialog.getByRole("button", { name: "Close Settings" }).tap()
  await expect(dialog).toBeHidden()
  await page.locator('a[href$="/all"]').first().tap()
  await expect(page.locator(".entry-list-layout-card")).toBeVisible()
  expect(errors).toEqual([])
})

test("SETTINGS-PANES-insets: both panes keep clear of the clock, the camera and the gesture line", async ({
  openApp,
}) => {
  const { page, dialog } = await openSettings(openApp, FOLD_SIDEWAYS)
  const insets = { top: 42, bottom: 48, left: 40, right: 32 }
  const cdp = await page.context().newCDPSession(page)
  await cdp.send("Emulation.setSafeAreaInsetsOverride", { insets })
  await row(dialog, "appearance").tap()

  const close = await dialog.getByRole("button", { name: "Close Settings" }).boundingBox()
  const title = await dialog.getByRole("heading", { name: "Look and bars", level: 2 }).boundingBox()
  const first = await row(dialog, "appearance").boundingBox()
  const panel = await dialog.locator(".setting-section-items").first().boundingBox()
  expect(close.y).toBeGreaterThanOrEqual(insets.top)
  expect(close.x).toBeGreaterThanOrEqual(insets.left)
  expect(title.y).toBeGreaterThanOrEqual(insets.top)
  expect(first.x).toBeGreaterThanOrEqual(insets.left)
  expect(panel.x + panel.width).toBeLessThanOrEqual(FOLD_SIDEWAYS.width - insets.right)

  // The last setting scrolls clear of the gesture line.
  const scroller = dialog.locator(".settings-compact-pane--page .settings-compact-scroll")
  await scroller.evaluate((node) => (node.scrollTop = node.scrollHeight))
  const last = await dialog.locator(".setting-section-items").last().boundingBox()
  expect(last.y + last.height).toBeLessThanOrEqual(FOLD_SIDEWAYS.height - insets.bottom)

  // One pane, between two side cutouts.
  const small = { width: 812, height: 375 }
  await page.setViewportSize(small)
  await dialog.getByRole("button", { name: "Back to Settings" }).tap()
  for (const part of [dialog.locator(".settings-compact-search"), row(dialog, "appearance")]) {
    const box = await part.boundingBox()
    expect(box.x).toBeGreaterThanOrEqual(insets.left)
    expect(box.x + box.width).toBeLessThanOrEqual(small.width - insets.right)
  }
})

test("SETTINGS-PANES-half-open: a Fold held as a book gives each page its own pane", async ({
  openApp,
}) => {
  const size = { width: 616, height: 816 }
  const { page, errors } = await openApp({ path: null, ...size, touch: true })
  await page.addInitScript(() => {
    Object.defineProperty(globalThis, "viewport", {
      configurable: true,
      value: {
        segments: [new DOMRect(0, 0, 300, innerHeight), new DOMRect(316, 0, 300, innerHeight)],
      },
    })
  })
  await page.goto("/settings")
  const dialog = page.getByRole("dialog", { name: "Settings" })
  await expect(dialog.locator('[data-settings-panel-key="appearance"]')).toBeVisible()
  await expect
    .poll(() => dialog.evaluate((node) => Math.round(node.getBoundingClientRect().width)))
    .toBe(size.width)
  for (const key of ["general", "reading", "appearance"]) {
    await row(dialog, key).tap()
    await expect(dialog.locator(`[data-settings-panel-key="${key}"]`)).toBeVisible()
    const list = await row(dialog, key).boundingBox()
    const panel = await dialog.locator(`[data-settings-panel-key="${key}"]`).boundingBox()
    expect(list.x + list.width, key).toBeLessThanOrEqual(300)
    expect(panel.x, key).toBeGreaterThanOrEqual(316)
    expect(await sidewaysOverflow(dialog), key).toEqual([])
    // The window is wide and its pages are not: the selects go by the page.
    for (const rootSize of ["", "24px"]) {
      await page.evaluate((value) => (document.documentElement.style.fontSize = value), rootSize)
      expect(await cutValues(dialog), `${key} ${rootSize}`).toEqual([])
    }
    await page.evaluate(() => (document.documentElement.style.fontSize = ""))
  }
  expect(errors).toEqual([])
})

test("SETTINGS-PANES-loading: a Settings slow to arrive can be closed", async ({ openApp }) => {
  const { page } = await openApp({ path: null, ...FOLD_SIDEWAYS, touch: true })
  let release
  const held = new Promise((resolve) => (release = resolve))
  await page.route(/\/SettingsTabs-[^/]*\.js/, async (route) => {
    await held
    await route.continue()
  })
  await page.goto("/settings")
  const dialog = page.getByRole("dialog", { name: "Settings" })
  await expect(dialog.getByRole("status")).toContainText("Loading settings")
  await dialog.getByRole("button", { name: "Close Settings" }).tap()
  await expect(dialog).toBeHidden()
  release()
})
