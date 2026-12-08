import { expect, test } from "#e2e/support/fixtures.js"

test("UX-REACH-01: diagnostic wide split list geometry", async ({ openApp }) => {
  const { page } = await openApp({
    path: "/all",
    width: 951,
    height: 669,
    touch: true,
    settings: { showStatus: "all", markReadBy: "manually", markReadOnScroll: false },
  })
  await expect(page.locator("a.article-entry").first()).toBeVisible()
  const list = page.locator(
    ".entry-list.adaptive-scroll-area-native, .entry-list .simplebar-content-wrapper",
  )
  console.log(`DIAG-COUNT ${await list.count()}`)
  await list.evaluate((node) => node.scrollTo(0, 900))
  await page.waitForTimeout(1500)
  const info = await list.evaluate((node) => {
    const root = node.getBoundingClientRect()
    const rows = [...node.querySelectorAll("a.article-entry")].map((link) => {
      const box = link.getBoundingClientRect()
      return [Math.round(box.top), Math.round(box.bottom), Math.round(box.height)]
    })
    return {
      cls: node.className,
      root: [root.top, root.bottom, root.height],
      scrollTop: node.scrollTop,
      scrollHeight: node.scrollHeight,
      rows: rows.slice(0, 12),
      rowCount: rows.length,
      ui: document.querySelector(".app")?.getAttribute("data-touch-ui"),
      winClass: document.querySelector(".app")?.getAttribute("data-window-class"),
    }
  })
  console.log(`DIAG-INFO ${JSON.stringify(info)}`)
})
