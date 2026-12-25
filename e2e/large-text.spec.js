import { customizeText } from "./support/app.js"
import { expect, test } from "./support/fixtures.js"

/*
 * LARGE-TEXT — the phone's text at 200%: no word is split in the middle, no label covers another, and
 * no control leaves the screen. LARGE-TEXT-3 also holds at the normal size: Arco splits words anywhere.
 */

test.use({ essentials: true })

const enlarge = (page) => page.addStyleTag({ content: "html { font-size: 200% !important }" })

// The words of each match that take more than one line although they have no place to break.
const splitWords = (locator) =>
  locator.evaluateAll((nodes) =>
    nodes.flatMap((root) => {
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
      const split = []
      while (walker.nextNode()) {
        const node = walker.currentNode
        for (const { 0: word, index } of node.data.matchAll(/[^\s\-/·]+/gu)) {
          const range = document.createRange()
          range.setStart(node, index)
          range.setEnd(node, index + word.length)
          const lines = new Set([...range.getClientRects()].map(({ top }) => Math.round(top)))
          if (lines.size > 1) {
            split.push(word)
          }
        }
      }
      return split
    }),
  )

// Boxes that only touch may share a fraction of a pixel.
const overlap = (a, b) =>
  Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x) > 1 &&
  Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y) > 1

// The box of the words, not of the block that holds them.
const textBox = (locator) =>
  locator.evaluate((node) => {
    const range = document.createRange()
    range.selectNodeContents(node)
    const { x, y, width, height } = range.getBoundingClientRect()
    return { x, y, width, height }
  })

const PHONE = { width: 420, height: 912, touch: true }

test("LARGE-TEXT-1-420: Home and Sources keep names whole and every button on the screen", async ({
  openApp,
  mock,
}) => {
  for (const [index, feed] of [2, 3, 4].entries()) {
    await mock.inject(1, { title: "Harbor closes after the storm", feed, age: index + 1 })
  }
  const { page, errors } = await openApp({ path: "/", ...PHONE })
  const sources = page.locator("button.home-essentials-sources").first()
  await expect(sources).toBeVisible()
  await enlarge(page)
  expect(await splitWords(page.locator(".home-essentials-chip-name"))).toEqual([])
  const chip = await sources.locator(".home-essentials-chip").boundingBox()
  expect(overlap(chip, await sources.locator(".home-essentials-plus").boundingBox())).toBe(false)
  const actions = await page.locator(".home-essentials .home-section-actions button").all()
  expect(actions.length).toBeGreaterThanOrEqual(3)
  for (const action of actions) {
    const { x, width } = await action.boundingBox()
    expect(x).toBeGreaterThanOrEqual(0)
    expect(x + width).toBeLessThanOrEqual(PHONE.width)
  }

  await page.goto("/sources")
  const title = page.locator(".sources-title")
  await expect(title).toBeVisible()
  await enlarge(page)
  const add = page.getByTestId("sources-add-feed")
  expect(overlap(await textBox(title), await add.boundingBox())).toBe(false)
  expect(errors).toEqual([])
})

test("LARGE-TEXT-2-951: the Settings categories stand apart on the open Duo", async ({
  openApp,
}) => {
  const { page, errors } = await openApp({
    path: "/settings",
    width: 951,
    height: 669,
    touch: true,
  })
  const titles = page.locator(".settings-modal .settings-compact-nav-label")
  await expect(titles.first()).toBeVisible()
  await enlarge(page)
  const all = await titles.all()
  const boxes = await Promise.all(all.map((title) => textBox(title)))
  expect(boxes.length).toBeGreaterThan(4)
  const covered = boxes.filter((box, index) =>
    boxes.some((other, otherIndex) => otherIndex > index && overlap(box, other)),
  )
  expect(covered).toEqual([])
  expect(await splitWords(titles)).toEqual([])
  expect(errors).toEqual([])
})

test("LARGE-TEXT-3-420: Settings and the Aa sheet never split a word", async ({
  openApp,
  mock,
}) => {
  const settings = await openApp({ path: "/settings", ...PHONE })
  await settings.page.getByText("Reading & gestures").first().click()
  const texts = settings.page.locator(".settings-compact-panel .arco-typography")
  await expect(texts.first()).toBeVisible()
  expect(await splitWords(texts)).toEqual([])
  await enlarge(settings.page)
  expect(await splitWords(texts)).toEqual([])
  expect(settings.errors).toEqual([])

  const { entries } = await mock.json("/v1/entries?limit=1")
  const { page, errors } = await openApp({
    path: `/all/entry/${entries[0].id}`,
    ...PHONE,
    settings: { language: "pt-BR", markReadBy: "manually" },
  })
  await page.getByRole("button", { name: "Texto", exact: true }).click()
  await customizeText(page.getByRole("dialog"))
  const names = page.locator(
    ":is(.reader-sheet__style, .reader-sheet__theme, .reader-sheet__font) > span:last-child",
  )
  await expect(names.first()).toBeVisible()
  // The normal size keeps its rows: three styles, three themes, four fonts.
  const columns = (selector) =>
    page
      .locator(selector)
      .first()
      .evaluate((node) => getComputedStyle(node).gridTemplateColumns.split(" ").length)
  expect(await columns(".reader-sheet__styles")).toBe(3)
  expect(await columns(".reader-sheet__themes")).toBe(3)
  expect(await columns(".reader-sheet__fonts")).toBe(4)
  expect(await splitWords(names)).toEqual([])
  await enlarge(page)
  expect(await splitWords(names)).toEqual([])
  expect(errors).toEqual([])
})
