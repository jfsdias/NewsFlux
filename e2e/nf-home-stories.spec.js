import { cards } from "./support/app.js"
import { expect, test } from "./support/fixtures.js"

test.use({ essentials: true })

/*
 * NF-STORY — conservative Home story grouping and default duplicate grouping.
 * One story reported by three synthetic sources appears as one Essentials item labelled with its
 * source and article counts; expanding it explains why and reaches every source. The Settings kill
 * switch restores one item per article. URL duplicates are grouped by default in lists. Home shows
 * a story once: not again below Essentials, and as one row with its counts in Highlights and
 * Recent. Nothing here may change read state.
 */

const STORY = "Harbor authority closes main port after storm damage"
const SETTINGS = { markReadBy: "manually" }

const seedStory = async (mock) => {
  for (const [index, feed] of [2, 3, 4].entries()) {
    await mock.inject(1, { title: STORY, feed, age: index + 1 })
  }
}

const storyItems = (page) => page.locator("li.home-essentials-item").filter({ hasText: STORY })

test("NF-STORY-1: one story from three sources is one Essentials item that reaches every source", async ({
  openApp,
  mock,
}) => {
  await seedStory(mock)
  const { page, errors } = await openApp({ path: "/", settings: SETTINGS })
  const item = storyItems(page)
  await expect(item).toHaveCount(1)
  const sources = item.locator("button.home-essentials-sources")
  await expect(sources).toHaveAttribute("aria-expanded", "false")
  await expect(sources).toContainText("3 sources · 3 articles")
  const box = await sources.boundingBox()
  expect(box.height).toBeGreaterThanOrEqual(44)

  await sources.click()
  await expect(sources).toHaveAttribute("aria-expanded", "true")
  await expect(item.getByText("Similar headlines published within 24 hours")).toBeVisible()
  // The disclosure lists every member of the group, the representative first.
  const others = item.locator(".home-essentials-others a")
  await expect(others).toHaveCount(3)
  const hrefs = [
    await item.locator("a.home-essentials-title").getAttribute("href"),
    ...(await others.evaluateAll((links) => links.map((link) => link.getAttribute("href")))),
  ]
  expect(new Set(hrefs).size).toBe(3)
  for (const href of hrefs) {
    expect(href).toMatch(/\/entry\/\d+$/)
  }
  expect(await mock.mutations()).toEqual([])

  await others.first().click()
  await expect(page).toHaveURL(new RegExp(`${hrefs[1]}$`))
  expect(await mock.mutations()).toEqual([])
  expect(errors).toEqual([])
})

test("NF-STORY-2: the Settings kill switch shows each article on its own again", async ({
  openApp,
  mock,
}) => {
  await seedStory(mock)
  const settingsApp = await openApp({ path: "/all", settings: SETTINGS })
  const { page: settingsPage } = settingsApp
  await expect(cards(settingsPage).first()).toBeVisible()
  const userMenu = settingsPage.getByRole("button", { name: "User menu" })
  if (!(await userMenu.isVisible())) {
    // Compact and medium layouts keep the account menu on the Sources page.
    const compactSources = settingsPage.getByTestId("compact-nav-sources")
    await (
      (await compactSources.isVisible())
        ? compactSources
        : settingsPage.getByTestId("medium-nav-sources")
    ).click()
  }
  await userMenu.click()
  await settingsPage.getByRole("menuitem", { name: "Settings", exact: true }).click()
  const dialog = settingsPage.getByRole("dialog", { name: "Settings" })
  await dialog.getByRole("tab", { name: "Reading & gestures", exact: true }).click()
  const toggle = dialog.getByRole("switch", { name: "Group stories on Home" })
  await expect(toggle).toBeChecked()
  await toggle.click()
  await expect(toggle).not.toBeChecked()
  await expect
    .poll(() =>
      settingsPage.evaluate(() => JSON.parse(localStorage.getItem("settings")).groupHomeStories),
    )
    .toBe(false)

  // Home with the switch off: every article stands alone and nothing offers the coverage label.
  const { page, errors } = await openApp({
    path: "/",
    settings: { ...SETTINGS, groupHomeStories: false },
  })
  await expect(page.locator("li.home-essentials-item").first()).toBeVisible()
  await expect.poll(() => storyItems(page).count()).toBeGreaterThanOrEqual(2)
  await expect(page.locator("button.home-essentials-sources")).toHaveCount(0)
  expect(await mock.mutations()).toEqual([])
  expect([...settingsApp.errors, ...errors]).toEqual([])
})

test("NF-STORY-3: a link shared by two sources is grouped by default in lists without marking anything read", async ({
  openApp,
  mock,
}) => {
  const url = "https://wire.example.invalid/harbor-closure"
  await mock.inject(1, { title: "Wire copy one", feed: 2, age: 1, url })
  await mock.inject(1, { title: "Wire copy two", feed: 5, age: 2, url })
  const { page, errors } = await openApp({ path: "/all", settings: SETTINGS })
  await expect(cards(page).first()).toBeVisible()
  const show = page.getByRole("button", { name: "Show 1 duplicate", exact: true })
  await expect(show).toBeVisible()
  await expect(page.getByText("Wire copy two")).toHaveCount(0)
  await show.click()
  await expect(page.getByText("Wire copy two")).toBeVisible()
  expect(await mock.mutations()).toEqual([])
  expect(errors).toEqual([])
})

// Highlights, category lanes and Recent: every place below Essentials where an article row can be.
const sectionTitles = (page) =>
  page.locator("section.home-highlights, .home-article-section").getByText(STORY, { exact: true })

test("NF-STORY-4: a story shown in Essentials is not repeated below it", async ({
  openApp,
  mock,
}) => {
  await seedStory(mock)
  const { page, errors } = await openApp({ path: "/", settings: SETTINGS })
  await expect(storyItems(page)).toHaveCount(1)
  await expect(page.locator("section.home-highlights")).toBeVisible()
  await expect(sectionTitles(page)).toHaveCount(0)
  expect(await mock.mutations()).toEqual([])
  expect(errors).toEqual([])
})

test.describe("with Essentials hidden", () => {
  test.use({ essentials: false })

  test("NF-STORY-5: one story from three sources is one Home row with its source and article counts", async ({
    openApp,
    mock,
  }) => {
    await seedStory(mock)
    const { page, errors } = await openApp({ path: "/", settings: SETTINGS })
    // Essentials hidden: the story is the Panorama band's single item (with Essentials off the
    // band has no shown entries to avoid), and it is not repeated in the sections below.
    await expect(page.getByRole("region", { name: "Essentials", exact: true })).toHaveCount(0)
    const bandItem = page.locator("section.home-panorama .home-panorama-item")
    await expect(bandItem).toHaveCount(1)
    await expect(bandItem).toContainText(STORY)
    await expect(sectionTitles(page)).toHaveCount(0)
    // The accessible name carries the same counts as the visible label (Show/Hide coverage).
    const more = bandItem.getByRole("button", {
      name: /3 sources · 3 articles\. (Show|Hide) coverage$/u,
    })
    await expect(more).toHaveCount(1)
    await expect(more).toHaveAttribute("aria-expanded", "false")
    await more.click()
    await expect(more).toHaveAttribute("aria-expanded", "true")
    const others = bandItem.locator(".home-coverage-member-link")
    await expect(others).toHaveCount(3)
    for (const href of await others.evaluateAll((links) =>
      links.map((link) => link.getAttribute("href")),
    )) {
      expect(href).toMatch(/\/entry\/\d+$/)
    }
    expect(await mock.mutations()).toEqual([])
    expect(errors).toEqual([])
  })
})
