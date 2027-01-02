import { cards, isSameColour, paintedColour } from "./support/app.js"
import { expect, test } from "./support/fixtures.js"
import { savedHoldsAll } from "./support/saved-list.js"

/*
 * VISUAL-CLOSE — the closing visual pass (DESIGN-CLOSE-00), one scenario per finding, on the sizes
 * where each one showed:
 *  1. Every failed page has the same notice, with a way out that is comfortable to tap.
 *  2. An empty Saved or History says how it fills.
 *  3. A list never says "0 unread" over unread stories while the counts are on their way.
 *  4. The end of a story: Done is a button, not a box, and the page keeps one colour to the bottom.
 *  5. A medium story alone in its row keeps to the text column on a wide pane.
 */

const PHONE = { width: 420, height: 912, touch: true }
const SETTINGS = { markReadBy: "manually", markReadOnScroll: false, themeMode: "dark" }

const boxOf = (locator) =>
  locator.evaluate((node) => {
    const { bottom, height, left, right, top, width } = node.getBoundingClientRect()
    return { bottom, height, left, right, top, width }
  })

test("VISUAL-CLOSE-1-420: every failed page wears the same notice, with a way out of 44px", async ({
  mock,
  openApp,
}) => {
  const failures = [
    ["/all", () => mock.fault("entries", "500")],
    ["/", () => mock.fault("entries", "500")],
    ["/sources", () => mock.fault("feeds", "500")],
    ["/discover", () => mock.discover("error")],
    ["/all/entry/1", () => mock.fault("entry", "500")],
    ["/no-such-page", () => {}],
  ]
  const looks = []
  for (const [path, fail] of failures) {
    await mock.fault("entries", "none")
    await mock.fault("feeds", "none")
    await mock.fault("entry", "none")
    await fail()
    const { page } = await openApp({ path, ...PHONE, settings: SETTINGS })
    const notice = page.locator(".state-notice")
    await expect(notice, path).toBeVisible()
    await expect(notice, path).toHaveClass(/state-notice-problem/)
    const actions = notice.getByRole("button")
    await expect(actions.first(), path).toBeVisible()
    looks.push(
      await notice.evaluate((node) => {
        const style = (selector) => {
          const target = node.querySelector(selector)
          const { backgroundColor, borderRadius, color, font, height } = getComputedStyle(target)
          return { backgroundColor, borderRadius, color, font, height }
        }
        return { action: style("button"), icon: style(".state-notice-icon") }
      }),
    )
    for (const height of await actions.evaluateAll((nodes) =>
      nodes.map((node) => node.getBoundingClientRect().height),
    )) {
      expect(height, path).toBeGreaterThanOrEqual(44)
    }
    await page.close()
  }
  for (const look of looks) {
    expect(look).toEqual(looks[0])
  }
})

test("VISUAL-CLOSE-2-420: an empty Saved and an empty History say how they fill", async ({
  mock,
  openApp,
}) => {
  await mock.fault("entries", "empty")
  for (const [path, hint] of [
    ["/starred", "Save a story and it shows up here."],
    ["/history", "Stories you read show up here."],
  ]) {
    const { page } = await openApp({
      path,
      ...PHONE,
      settings: { ...SETTINGS, showStatus: "all" },
    })
    const notice = page.locator(".state-notice[role='status']")
    await expect(notice.locator(".state-notice-body"), path).toHaveText(hint)
    await expect(notice, path).not.toHaveClass(/state-notice-problem/)
    await page.close()
  }
})

test("VISUAL-CLOSE-3-420: a list says nothing about unread stories until the counts arrive", async ({
  mock,
  openApp,
}) => {
  const { page, errors } = await openApp({
    path: null,
    ...PHONE,
    settings: { ...SETTINGS, showStatus: "unread" },
  })
  const { promise: held, resolve: release } = Promise.withResolvers()
  await page.route(`${mock.url}/v1/feeds/counters`, async (route) => {
    await held
    await route.continue()
  })
  await page.goto("/all")
  await expect(cards(page).first()).toBeVisible()
  const unread = page.getByText(/^\d[\d,]* unread$/u)
  // The stories are on the screen and the counts are not: long enough for a wrong number to show.
  await page.waitForTimeout(700)
  await expect(unread).toHaveCount(0)
  release()
  await expect(unread.first()).toBeVisible()
  await expect(unread.first()).not.toHaveText(/^0 /u)
  expect(errors).toEqual([])
})

for (const [id, width, height] of [
  ["VISUAL-CLOSE-4-616", 616, 816],
  ["VISUAL-CLOSE-5-933", 933, 704],
]) {
  test(`${id}: a story ends in a button and in one colour`, async ({ mock, openApp }) => {
    await mock.dataset("immersive")
    const { page, errors } = await openApp({
      path: "/all/entry/601",
      width,
      height,
      touch: true,
      settings: { ...SETTINGS, showStatus: "all" },
    })
    const done = page.locator(".article-end__done")
    await expect(done).toBeVisible()
    await done.scrollIntoViewIfNeeded()
    const doneBox = await boxOf(done)
    expect(doneBox.height).toBeGreaterThanOrEqual(44)
    expect(doneBox.height).toBeLessThan(60)

    // Beside the footer and below it, down to the end of the scrolled page.
    const footer = await page.locator(".imm-footer").evaluate((node) => {
      let scroller = node.parentElement
      while (scroller && scroller.scrollHeight <= scroller.clientHeight + 1) {
        scroller = scroller.parentElement
      }
      scroller.scrollTop = scroller.scrollHeight
      const { bottom, left } = scroller.getBoundingClientRect()
      const box = node.getBoundingClientRect()
      return { end: bottom, left, middle: box.top + box.height / 2 }
    })
    const beside = await paintedColour(page, footer.left + 4, footer.middle)
    const below = await paintedColour(page, footer.left + 4, footer.end - 8)
    expect(isSameColour(beside, below), `${beside} / ${below}`).toBe(true)
    expect(errors).toEqual([])
  })
}

test("VISUAL-CLOSE-7-616: the image of the Home lead fills its card", async ({ mock, openApp }) => {
  await mock.dataset("morning")
  const { page, errors } = await openApp({
    path: "/",
    width: 616,
    height: 816,
    touch: true,
    settings: { ...SETTINGS, showStatus: "all" },
  })
  const card = page.locator(".home-highlight-card:has(.grid-card-media)").first()
  await expect(card).toBeVisible()
  // Three lines of headline and more: taller than the image would be by itself.
  await card.locator(".grid-card-title").evaluate((title) => {
    title.append(" and a longer headline".repeat(8))
  })
  const heights = await card.evaluate((node) => {
    const height = (selector) => node.querySelector(selector).getBoundingClientRect().height
    return {
      content: height(".grid-card-content"),
      image: height(".grid-card-media img"),
      media: height(".grid-card-media"),
    }
  })
  expect(heights.media).toBeGreaterThan(heights.content - 2)
  expect(heights.image).toBeGreaterThan(heights.content - 2)
  expect(errors).toEqual([])
})

test("VISUAL-CLOSE-6-933: a medium story alone in its row keeps the image beside the text", async ({
  mock,
  openApp,
}) => {
  await mock.dataset("lists")
  // Read between two unread ones: the two medium stories of the first block cannot stand together.
  await fetch(`${mock.url}/v1/entries`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ entry_ids: [522], status: "read" }),
  })
  const { context, page, errors } = await openApp({
    path: null,
    width: 933,
    height: 704,
    touch: true,
    settings: { ...SETTINGS, showStatus: "all" },
  })
  // The plain editorial list: Saved, served the stories of All.
  await savedHoldsAll(context)
  await page.goto("/starred")
  await expect(cards(page).first()).toBeVisible()
  const lone = page.locator(".editorial-item-medium:has(.grid-card-media)")
  await expect(lone.first()).toBeVisible()
  const shapes = await lone.evaluateAll((nodes) =>
    nodes.map((node) => {
      const rect = (selector) => node.querySelector(selector).getBoundingClientRect()
      return {
        beside: rect(".grid-card-media").left >= rect(".grid-card-copy").right,
        share: rect(".grid-card-media").width / node.getBoundingClientRect().width,
      }
    }),
  )
  for (const { beside, share } of shapes) {
    expect(beside).toBe(true)
    expect(share).toBeLessThan(0.4)
  }
  expect(errors).toEqual([])
})
