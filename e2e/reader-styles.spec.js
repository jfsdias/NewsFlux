import { customizeText } from "./support/app.js"
import { expect, test } from "./support/fixtures.js"

/*
 * READER-STYLE: the ready-made styles of the "Aa" sheet. One tap sets the reading theme, font, size,
 * line width and line height together, with the story in sight; choices made by hand are kept; the
 * line being read stays where it is. Invented stories (`immersive` dataset).
 */
const SETTINGS = {
  markReadBy: "manually",
  showStatus: "all",
  themeMode: "dark",
}
const STYLES = {
  Standard: { font: /^system-ui/, page: "app", size: 18 },
  Compact: { font: /^system-ui/, page: "app", size: 16 },
  Comfortable: { font: /^system-ui/, page: "app", size: 21 },
  Book: { font: /^"Source Serif Pro"/, page: "rgb(244, 236, 216)", size: 19 },
  Night: { font: /^"Source Serif Pro"/, page: "rgb(21, 17, 12)", size: 19 },
  Focus: { font: /^system-ui/, page: "rgb(0, 0, 0)", size: 19 },
}

const openStory = async (openApp, mock, options) => {
  await mock.dataset("immersive")
  const opened = await openApp({
    path: "/all/entry/601",
    touch: true,
    ...options,
    settings: { ...SETTINGS, ...options.settings },
  })
  await expect(opened.page.locator(".article-title")).toBeVisible()
  return opened
}

const openSheet = async (page) => {
  await page.locator("[data-reader-text-trigger]").first().tap()
  const sheet = page.getByRole("dialog", { name: "Text" })
  await expect(sheet).toBeVisible()
  return sheet
}

const styleButton = (sheet, name) =>
  sheet.getByRole("region", { name: "Style" }).getByRole("button", { exact: true, name })

const reading = (page) =>
  page.evaluate(() => {
    const text = getComputedStyle(document.querySelector(".article-body p"))
    return {
      font: text.fontFamily,
      leading: Number.parseFloat(text.lineHeight) / Number.parseFloat(text.fontSize),
      page: getComputedStyle(document.querySelector(".imm-stage")).backgroundColor,
      size: Math.round(Number.parseFloat(text.fontSize)),
    }
  })

for (const [id, width, height] of [
  ["READER-STYLE-1-420", 420, 912],
  ["READER-STYLE-2-416", 416, 657],
  ["READER-STYLE-3-951", 951, 669],
]) {
  test(`${id}: each style changes the whole page, in sight behind the sheet`, async ({
    mock,
    openApp,
  }) => {
    const { page, errors } = await openStory(openApp, mock, { height, width })
    const app = await reading(page)
    const sheet = await openSheet(page)
    await expect(styleButton(sheet, "Standard")).toHaveAttribute("aria-pressed", "true")

    // Everything fits without scrolling, and the headline (or the text beside the sheet) shows.
    const room = await sheet.evaluate((node) => ({
      hidden: node.scrollHeight - node.clientHeight,
      left: node.getBoundingClientRect().left,
      top: node.getBoundingClientRect().top,
    }))
    expect(room.hidden).toBeLessThanOrEqual(1)
    const title = await page.locator(".article-title").boundingBox()
    expect(title.y + title.height <= room.top || title.x + 40 <= room.left).toBe(true)

    for (const [name, style] of Object.entries(STYLES)) {
      const button = styleButton(sheet, name)
      const box = await button.boundingBox()
      expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44)
      await button.tap()
      await expect(button).toHaveAttribute("aria-pressed", "true")
      await expect(sheet.locator('.reader-sheet__style[aria-pressed="true"]')).toHaveCount(1)
      const now = await reading(page)
      expect(now.font, name).toMatch(style.font)
      expect(now.size, name).toBe(style.size)
      expect(now.page, name).toBe(style.page === "app" ? app.page : style.page)
    }
    // The last one also spaces the lines more than the first.
    const last = await reading(page)
    expect(last.leading).toBeGreaterThan(app.leading)

    // Kept for the next visit: opening the app again seeds this test's settings, so read them here.
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("settings")))
    expect(saved).toMatchObject({ articleWidth: 55, readerOwnStyle: null, readerTheme: "black" })
    expect(errors).toEqual([])
  })
}

test("READER-STYLE-4-420: choices made by hand survive a style and come back in one tap", async ({
  mock,
  openApp,
}) => {
  const { page, errors } = await openStory(openApp, mock, {
    height: 912,
    settings: { articleWidth: 77, fontFamily: "serif", fontSize: 1.4, readerTheme: "sepia" },
    width: 420,
  })
  const mine = await reading(page)
  const sheet = await openSheet(page)
  const back = sheet.getByRole("button", { name: "Back to my own style" })
  // No style is the one in use, and there is nothing to go back to yet.
  await expect(sheet.locator('.reader-sheet__style[aria-pressed="true"]')).toHaveCount(0)
  await expect(back).toHaveCount(0)

  // Trying one after another, in a larger size too, keeps the hand-made choices.
  await styleButton(sheet, "Night").tap()
  await sheet.getByRole("button", { name: "Larger text" }).tap()
  await styleButton(sheet, "Compact").tap()
  await expect(styleButton(sheet, "Compact")).toHaveAttribute("aria-pressed", "true")
  expect(await reading(page)).toMatchObject({ page: "rgb(18, 18, 18)", size: 16 })
  await back.tap()
  await expect(back).toHaveCount(0)
  expect(await reading(page)).toEqual(mine)

  // Each choice is still one by one under Customize, and changing one leaves the style.
  await styleButton(sheet, "Focus").tap()
  await expect(sheet.getByRole("region", { name: "Reading theme" })).toHaveCount(0)
  await customizeText(sheet)
  await sheet
    .getByRole("region", { name: "Reading theme" })
    .getByRole("button", { exact: true, name: "Sepia" })
    .tap()
  await expect(sheet.locator('.reader-sheet__style[aria-pressed="true"]')).toHaveCount(0)
  expect(await reading(page)).toMatchObject({ page: mine.page, size: 19 })
  expect(errors).toEqual([])
})

test("READER-STYLE-5-420: the line being read stays in place when a style reflows the text", async ({
  mock,
  openApp,
}) => {
  const { page, errors } = await openStory(openApp, mock, { height: 657, width: 416 })
  // Safari on the iPhone has no native scroll anchoring.
  await page.addStyleTag({ content: "* { overflow-anchor: none !important; }" })
  const scroller = page
    .locator(
      ".article-container .adaptive-scroll-area-native, .article-container .simplebar-content-wrapper",
    )
    .first()
  // A word in the middle of a paragraph far down, at the top of the reader.
  const wordTop = () =>
    scroller.evaluate((node) => {
      const paragraphs = [...node.querySelectorAll(".article-body p")]
      const text = paragraphs[Math.floor(paragraphs.length * 0.7)].firstChild
      const range = document.createRange()
      const middle = Math.floor(text.data.length / 2)
      range.setStart(text, middle)
      range.setEnd(text, middle + 1)
      return range.getBoundingClientRect().top - node.getBoundingClientRect().top
    })
  const distance = await wordTop()
  await scroller.evaluate((node, value) => {
    node.scrollTop += value
  }, distance)
  await expect.poll(async () => Math.abs(await wordTop())).toBeLessThan(4)
  // Book's font arrives late, as over a slow network: the text reflows a second time.
  await page.route(/\.woff2?(\?|$)/u, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 600))
    await route.continue()
  })
  // The place is read once the scroll rests; the rail comes back on the way up.
  await page.waitForTimeout(300)
  await page.locator("[data-reader-text-trigger]").first().dispatchEvent("click")
  const sheet = page.getByRole("dialog", { name: "Text" })
  await expect(sheet).toBeVisible()

  for (const name of ["Comfortable", "Book", "Compact", "Focus"]) {
    await styleButton(sheet, name).tap()
    await expect(styleButton(sheet, name)).toHaveAttribute("aria-pressed", "true")
    await page.evaluate(() => document.fonts.ready)
    // Within two lines of the largest size: the anchor is the line, the word may move along it.
    await expect.poll(async () => Math.abs(await wordTop()), { message: name }).toBeLessThan(80)
  }
  expect(errors).toEqual([])
})
