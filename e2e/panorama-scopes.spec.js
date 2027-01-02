import { expect, test } from "./support/fixtures.js"

/*
 * PANORAMA-SCOPE — the Home panorama split into Local, National and World (NF-0906).
 *
 * The reader marks folders in Settings › Reading & gestures. A story goes to the group most of its
 * outlets are in; stories of unmarked folders only leave the band and stay in the rest of Home. With
 * nothing marked the band is one list, as before.
 *
 * The mock has eight outlets in four folders: Tecnologia 1 and 5, Mundo 2 and 6, Economia 3 and 7,
 * Ciência 4 and 8. Essentials is off, so every story of three outlets is in the band.
 */

const LOCAL = "Harbor authority closes main port after storm damage"
const NATIONAL = "Ferry fleet adds a third night crossing after the terminal reopens"
const WORLD = "Mountain observatory records the longest aurora in forty winters"
const SETTINGS = { markReadBy: "manually", themeMode: "dark" }
const MARKS = { 1: "local", 2: "world", 3: "national" }

const seedStories = async (mock) => {
  for (const [title, feeds, age] of [
    [WORLD, [2, 6, 8, 3], 1],
    [NATIONAL, [3, 7, 4], 10],
    [LOCAL, [1, 5, 2], 20],
  ]) {
    for (const [index, feed] of feeds.entries()) {
      await mock.inject(1, { title, feed, age: age + index })
    }
  }
}

const band = (page) => page.locator("section.home-panorama")
// The band as the reader sees it: [heading or null, its headlines] per list.
const lists = (page) =>
  band(page)
    .locator(".home-panorama-group")
    .evaluateAll((groups) =>
      groups.map((group) => [
        group.querySelector("h3")?.textContent ?? null,
        [...group.querySelectorAll("a.home-essentials-title")].map((link) => link.textContent),
      ]),
    )

const openFolders = async (page) => {
  await page.getByRole("button", { name: /^(Account and settings|User menu)$/u }).click()
  await page.getByRole("menuitem", { name: "Settings", exact: true }).click()
  const settings = page.getByRole("dialog", { name: "Settings" })
  await settings.locator('[data-settings-tab-key="reading"]').click()
  const button = settings.getByRole("button", { name: /^(Choose folders|\d+ folders? chosen)$/u })
  await button.click()
  const dialog = page.getByRole("dialog", { name: "Local, national and world" })
  await expect(dialog).toBeVisible()
  return { button, dialog, settings }
}

test("PANORAMA-SCOPE-1-420: folders chosen in Settings split the band into Local, National and World", async ({
  openApp,
  mock,
}) => {
  await seedStories(mock)
  // No stored settings: a reload must keep what the page saved.
  const { page, errors } = await openApp({
    path: "/",
    width: 420,
    height: 912,
    touch: true,
    deviceScaleFactor: 3,
  })
  // Nothing marked: one list, the story of four outlets first.
  await expect.poll(() => lists(page)).toEqual([[null, [WORLD, NATIONAL, LOCAL]]])

  const { button, dialog, settings } = await openFolders(page)
  const rows = dialog.getByRole("radiogroup")
  await expect(rows).toHaveCount(4)
  for (const row of await rows.all()) {
    await expect(row.getByRole("radio", { name: "None", exact: true })).toBeChecked()
  }
  for (const [folder, choice] of [
    ["Tecnologia", "Local"],
    ["Economia", "National"],
    ["Mundo", "World"],
  ]) {
    const row = dialog.getByRole("radiogroup", { name: folder, exact: true })
    const option = row.locator("label").filter({ hasText: choice })
    // The layout size: the dialog may still be scaling up.
    const [width, height] = await option.evaluate((label) => [
      label.offsetWidth,
      label.offsetHeight,
    ])
    expect(Math.min(width, height)).toBeGreaterThanOrEqual(44)
    await option.tap()
    await expect(row.getByRole("radio", { name: choice, exact: true })).toBeChecked()
  }
  await dialog.getByRole("button", { name: "Close Local, national and world" }).click()
  await expect(dialog).toBeHidden()
  await expect(button).toHaveText("3 folders chosen")
  await page.keyboard.press("Escape")
  await page.keyboard.press("Escape")
  await expect(settings).toBeHidden()

  const split = [
    ["Local", [LOCAL]],
    ["National", [NATIONAL]],
    ["World", [WORLD]],
  ]
  await expect.poll(() => lists(page)).toEqual(split)
  for (const [name] of split) {
    await expect(band(page).getByRole("list", { name, exact: true })).toHaveCount(1)
  }
  // The choice stays on this device.
  await page.reload()
  await expect.poll(() => lists(page)).toEqual(split)
  expect(await mock.mutations()).toEqual([])
  expect(errors).toEqual([])
})

test("PANORAMA-SCOPE-2-416: a story of unmarked folders only leaves the band and stays on Home", async ({
  openApp,
  mock,
}) => {
  await seedStories(mock)
  const { page, errors } = await openApp({
    path: "/",
    width: 416,
    height: 657,
    touch: true,
    deviceScaleFactor: 3,
    settings: { ...SETTINGS, panoramaScopes: { 1: "local" } },
  })
  await expect.poll(() => lists(page)).toEqual([["Local", [LOCAL]]])
  const below = page.locator("section.home-highlights, .home-article-section")
  for (const title of [NATIONAL, WORLD]) {
    await expect(below.getByText(title, { exact: true }).first()).toBeAttached()
  }
  await expect(below.getByText(LOCAL, { exact: true })).toHaveCount(0)
  expect(await mock.mutations()).toEqual([])
  expect(errors).toEqual([])
})

test("PANORAMA-SCOPE-3-951: on the open Duo no story or heading of the groups crosses the fold", async ({
  openApp,
  mock,
}) => {
  await seedStories(mock)
  const { context, page, errors } = await openApp({
    path: null,
    width: 951,
    height: 669,
    touch: true,
    deviceScaleFactor: 3,
    settings: { ...SETTINGS, panoramaScopes: MARKS },
  })
  await context.addInitScript(() => {
    Object.defineProperty(globalThis, "viewport", {
      configurable: true,
      value: {
        segments: [new DOMRect(0, 0, 460, innerHeight), new DOMRect(491, 0, 460, innerHeight)],
      },
    })
  })
  await page.goto("/")
  await expect(page.locator(".app")).toHaveAttribute("data-book-fold", "segments")
  await expect(band(page).locator("h3")).toHaveText(["Local", "National", "World"])
  const boxes = await band(page)
    .locator(".home-panorama-item")
    .evaluateAll((items) =>
      items.map((item) => {
        const { left, right } = item.getBoundingClientRect()
        return { left, right }
      }),
    )
  expect(boxes).toHaveLength(3)
  for (const { left, right } of boxes) {
    expect(right <= 460.5 || left >= 490.5).toBe(true)
  }

  // The dialog of the folders keeps to the right page.
  const { dialog } = await openFolders(page)
  await expect
    .poll(() => dialog.evaluate((element) => element.getBoundingClientRect().left))
    .toBeGreaterThanOrEqual(491)
  const { right } = await dialog.evaluate((element) => element.getBoundingClientRect().toJSON())
  expect(right).toBeLessThanOrEqual(951)
  expect(errors).toEqual([])
})
