import { expect, test } from "./support/fixtures.js"

/*
 * CLOCK-BAND — the page reaches under the phone's clock, but nothing to read or touch sits there:
 * neither when a page opens nor while it scrolls. Sizes and top insets of the owner's phones.
 */

const SIZES = [
  { width: 420, height: 912, top: 62, bottom: 24, stories: 5 },
  // The Z Fold 8 as measured on the phone: closed, open upright and open flat.
  { width: 475, height: 751, top: 42, bottom: 48, stories: 3 },
  { width: 704, height: 933, top: 42, bottom: 48, stories: 6 },
  { width: 933, height: 704, top: 42, bottom: 48, stories: 5 },
  { width: 951, height: 669, top: 32, bottom: 24, stories: 5 },
]

const PAGES = [
  { path: "/", ready: ".home-header-title" },
  { path: "/all", ready: ".list-title-text" },
  { path: "/feed/2", ready: ".list-title-text" },
  { path: "/sources", ready: ".sources-title" },
  { path: "/catch-up", ready: ".mag-lead" },
]

/** Text, icons and pictures that a finger would find inside the band. */
const inTheBand = (page, top) =>
  page.evaluate((height) => {
    const found = new Set()
    for (let x = 4; x < innerWidth; x += 8) {
      for (let y = 3; y < height - 1; y += 5) {
        const node = document.elementFromPoint(x, y)
        const hasText = [...(node?.childNodes ?? [])].some(
          (child) => child.nodeType === Node.TEXT_NODE && child.data.trim(),
        )
        if (node && (hasText || node.closest("svg, img, button, a"))) {
          found.add(node.closest("[class]")?.getAttribute("class") ?? node.tagName)
        }
      }
    }
    return [...found]
  }, top)

for (const { width, height, top, bottom, stories } of SIZES) {
  test(`CLOCK-BAND-${width}: pages open and scroll clear of the clock`, async ({ openApp }) => {
    const { page } = await openApp({
      path: PAGES[0].path,
      width,
      height,
      touch: true,
      settings: { markReadBy: "manually" },
    })
    const cdp = await page.context().newCDPSession(page)
    await cdp.send("Emulation.setSafeAreaInsetsOverride", { insets: { top, bottom } })

    for (const { path, ready } of PAGES) {
      await test.step(path, async () => {
        await page.goto(path)
        await expect(page.locator(ready).first()).toBeVisible()
        await expect.poll(() => inTheBand(page, top), "at rest").toEqual([])
        await page.evaluate(() => {
          for (const node of document.querySelectorAll(".entry-list, .sources-page")) {
            node.scrollTop = 130
          }
        })
        await expect.poll(() => inTheBand(page, top), "scrolled").toEqual([])
      })
    }

    // Catch up: what is chosen for a page fits it, each story whole and apart from the next.
    await expect(page.locator(".mag-lead, .mag-secondary")).toHaveCount(stories)
    const [lead, rows, sheet] = await page.evaluate(() => {
      const rect = (selector) => document.querySelector(selector).getBoundingClientRect().toJSON()
      const { clientHeight, scrollHeight } = document.querySelector(".mag-page")
      return [rect(".mag-lead"), rect(".mag-secondaries"), { clientHeight, scrollHeight }]
    })
    expect(lead.bottom).toBeLessThanOrEqual(rows.top)
    expect(sheet.scrollHeight).toBe(sheet.clientHeight)
  })
}
