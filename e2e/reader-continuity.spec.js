import { cards } from "./support/app.js"
import { expect, test } from "./support/fixtures.js"

const longBody = (version) =>
  Array.from(
    { length: 60 },
    (_, index) =>
      `<p>${version} paragraph ${index + 1}: ${"Synthetic article content for continuity. ".repeat(12)}</p>`,
  ).join("")

test("NF-E03-1: reader reload restores matching content without mutations and changed content starts at top", async ({
  openApp,
  mock,
}) => {
  const { page, context } = await openApp({ path: null, settings: { markReadBy: "manually" } })
  const entry = await mock.json("/v1/entries/1")
  let version = "Original"
  await context.route(`${mock.url}/v1/entries/1`, (route) =>
    route.fulfill({ json: { ...entry, content: longBody(version) } }),
  )
  await page.goto("/all/entry/1")
  await expect(page.getByText("Original paragraph 1:", { exact: false })).toBeVisible()
  const scrollArea = page
    .locator(
      ".scroll-container .simplebar-content-wrapper, .scroll-container.adaptive-scroll-area-native",
    )
    .first()
  await expect
    .poll(() => scrollArea.evaluate((node) => node.scrollHeight - node.clientHeight))
    .toBeGreaterThan(1000)
  // Wait until the asynchronous fingerprint and restoration setup is complete.
  await page.waitForTimeout(500)
  await scrollArea.hover()
  await page.mouse.wheel(0, 800)
  await expect
    .poll(async () =>
      page.evaluate(() => {
        const stored = JSON.parse(localStorage.getItem("reading-continuity-v1") || "null")
        return (
          stored?.records?.find((record) => record.kind === "reader" && record.entryId === 1)
            ?.offset ?? 0
        )
      }),
    )
    .toBeGreaterThan(500)
  const beforeReload = await scrollArea.evaluate((node) => node.scrollTop)
  await page.reload()
  await expect(page.getByText("Original paragraph 1:", { exact: false })).toBeVisible()
  await expect
    .poll(() => scrollArea.evaluate((node) => node.scrollTop))
    .toBeGreaterThan(beforeReload - 50)
  expect(await mock.mutations()).toEqual([])

  version = "Changed"
  await page.reload()
  await expect(page.getByText("Changed paragraph 1:", { exact: false })).toBeVisible()
  await page.waitForTimeout(500)
  expect(await scrollArea.evaluate((node) => node.scrollTop)).toBeLessThan(20)
  expect(await mock.mutations()).toEqual([])
})

test("NF-E03-1B: the saved position survives a width that changes while the story opens", async ({
  openApp,
  mock,
}) => {
  const { page, context } = await openApp({ path: null, settings: { markReadBy: "manually" } })
  const entry = await mock.json("/v1/entries/1")
  await context.route(`${mock.url}/v1/entries/1`, (route) =>
    route.fulfill({ json: { ...entry, content: longBody("Original") } }),
  )
  await page.goto("/all/entry/1")
  await expect(page.getByText("Original paragraph 1:", { exact: false })).toBeVisible()
  const scrollArea = page
    .locator(
      ".scroll-container .simplebar-content-wrapper, .scroll-container.adaptive-scroll-area-native",
    )
    .first()
  // Wait until the asynchronous fingerprint and restoration setup is complete.
  await page.waitForTimeout(500)
  await scrollArea.hover()
  await page.mouse.wheel(0, 800)
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem("reading-continuity-v1") ?? ""))
    .toContain('"kind":"reader"')
  const before = await scrollArea.evaluate((node) => node.scrollTop)
  expect(before).toBeGreaterThan(500)

  // An app that opens from scratch mounts the story beside the rail and then gives it the whole
  // width, in the very frames where the position comes back.
  await page.addInitScript(() => {
    const narrow = ({ target }) => {
      if (target.scrollTop > 0 && target.closest?.(".scroll-container")) {
        document.removeEventListener("scroll", narrow, true)
        target.style.width = `${target.clientWidth - 80}px`
        globalThis.positionCameBack = true
      }
    }
    document.addEventListener("scroll", narrow, true)
  })
  await page.reload()
  await expect(page.getByText("Original paragraph 1:", { exact: false })).toBeVisible()
  await page.waitForFunction(() => globalThis.positionCameBack === true)
  await page.waitForTimeout(500)
  expect(await scrollArea.evaluate((node) => node.scrollTop)).toBeGreaterThan(before - 100)
  expect(await mock.mutations()).toEqual([])
})

// Photos in a feed rarely say their size: until each one loads it takes no room, so a distance in
// pixels saved with the photos in place points far ahead in the text when the story opens again.
const PHOTO_SIZES = [
  [1200, 675],
  [800, 1000],
  [900, 600],
]
const photoBody = (server) =>
  Array.from({ length: 30 }, (_, index) => {
    const text = `<p>Line ${index + 1}: ${"The lock keeper wrote the levels down before noon. ".repeat(6)}</p>`
    return index % 3 === 1
      ? `${text}<p><img src="${server}/img/late/${index}.svg" alt="Photo ${index}"></p>`
      : text
  }).join("")

const scroller = (target) => target.locator(".scroll-container.adaptive-scroll-area-native").first()

test("NF-E03-5: going back in the middle of a scroll keeps the position", async ({ openApp }) => {
  const { page } = await openApp({
    path: "/all",
    width: 420,
    height: 912,
    touch: true,
    settings: { markReadBy: "manually" },
  })
  await cards(page).first().tap()
  await expect(page).toHaveURL(/\/entry\/\d+/)
  await expect(page.locator(".article-body p").first()).toBeVisible()
  // Wait until the asynchronous fingerprint and restoration setup is complete.
  await page.waitForTimeout(500)
  // The system's back gesture sends the page no touch: only the history entry changes, here right
  // after a scroll frame.
  await page.evaluate(() => {
    const goBack = ({ target }) => {
      if (target.scrollTop > 100) {
        document.removeEventListener("scroll", goBack, true)
        history.back()
      }
    }
    document.addEventListener("scroll", goBack, true)
  })
  await page.touchscreen.tap(210, 500)
  await scroller(page).evaluate((node) => {
    node.scrollTop = 300
  })
  await expect(page).not.toHaveURL(/\/entry\//)
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem("reading-continuity-v1") ?? ""))
    .toContain('"offset":300')
})

for (const [id, reopened] of [
  ["NF-E03-3", { width: 420, height: 912 }],
  ["NF-E03-4", { width: 951, height: 669 }],
]) {
  test(`${id}: a story with late photos reopens at the line being read (${reopened.width}px)`, async ({
    openApp,
    mock,
  }) => {
    const { page, context } = await openApp({
      path: null,
      width: 420,
      height: 912,
      touch: true,
      settings: { markReadBy: "manually" },
    })
    const entry = await mock.json("/v1/entries/1")
    await context.route(`${mock.url}/v1/entries/1`, (route) =>
      route.fulfill({ json: { ...entry, content: photoBody(mock.url) } }),
    )
    await context.route("**/img/late/**", async (route) => {
      const index = Number(
        route
          .request()
          .url()
          .match(/(\d+)\.svg/)[1],
      )
      const [width, height] = PHOTO_SIZES[index % PHOTO_SIZES.length]
      await new Promise((resolve) => {
        setTimeout(resolve, 400)
      })
      await route
        .fulfill({
          contentType: "image/svg+xml",
          headers: { "Cache-Control": "no-store" },
          body: `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"/>`,
        })
        .catch(() => {})
    })
    await page.goto("/all/entry/1")
    await expect(page.getByText("Line 1:", { exact: false })).toBeVisible()
    // The first words under the top edge, by the paragraph and the character they start at.
    const reading = (target) =>
      scroller(target).evaluate((node) => {
        const edge = node.getBoundingClientRect().top
        const range = document.createRange()
        for (const paragraph of node.querySelectorAll(".article-body p")) {
          const text = paragraph.firstChild
          for (let at = 0; text?.nodeType === Node.TEXT_NODE && at < text.length; at += 1) {
            range.setStart(text, at)
            range.setEnd(text, at + 1)
            const box = range.getBoundingClientRect()
            if (box.height > 0 && box.top + box.height / 2 >= edge) {
              return {
                paragraph: Number.parseInt(text.data.slice(5), 10),
                at,
                top: Math.round(box.top - edge),
              }
            }
          }
        }
        return null
      })
    // Wait until the asynchronous fingerprint and restoration setup is complete.
    await page.waitForTimeout(500)
    for (let step = 0; step < 9; step += 1) {
      // A touch on the text (never on a photo, which opens it) lets the position be recorded.
      const spot = await scroller(page).evaluate((node) => {
        for (const paragraph of node.querySelectorAll(".article-body p")) {
          const box = paragraph.getBoundingClientRect()
          const top = Math.max(box.top, 160)
          const bottom = Math.min(box.bottom, node.clientHeight - 160)
          if (paragraph.textContent.startsWith("Line ") && bottom - top > 40) {
            return (top + bottom) / 2
          }
        }
        return null
      })
      await page.touchscreen.tap(120, spot)
      await scroller(page).evaluate((node) => {
        node.scrollTop += 450
      })
      await page.waitForTimeout(250)
    }
    // The last photos on the way are in place.
    await page.waitForTimeout(900)
    const before = await reading(page)
    expect(before.paragraph).toBeGreaterThan(8)

    const again = await context.newPage()
    await again.setViewportSize(reopened)
    await again.goto("/all/entry/1")
    await expect
      .poll(async () => {
        const now = await reading(again)
        return now?.paragraph
      })
      .toBe(before.paragraph)
    // It stays there while the photos above and around it load.
    await again.waitForTimeout(1500)
    const after = await reading(again)
    expect(after.paragraph).toBe(before.paragraph)
    // The line that holds the same words starts within one line's length of them.
    expect(Math.abs(after.at - before.at)).toBeLessThan(reopened.width === 420 ? 1 : 110)
    expect(Math.abs(after.top - before.top)).toBeLessThanOrEqual(reopened.width === 420 ? 2 : 30)

    // A touch gives the place back to the reader: photos that load later do not undo the scroll.
    await again.touchscreen.tap(reopened.width / 2, 300)
    const moved = await scroller(again).evaluate((node) => {
      node.scrollTop -= 700
      return node.scrollTop
    })
    await again.waitForTimeout(1200)
    const later = await reading(again)
    expect(later.paragraph).toBeLessThan(before.paragraph)
    expect(moved).toBeGreaterThan(0)
    expect(await mock.mutations()).toEqual([])
  })
}
