import { readdirSync } from "node:fs"
import process from "node:process"

import { cards } from "./support/app.js"
import { expect, test } from "./support/fixtures.js"
import { waitForCopy } from "./support/offline.js"

/*
 * READER-FIT — what floats over the reader on the phone apps' screens. The end of a story stays
 * clear of the offline notice, and where the side rail is shown the summary sheet and the
 * translation banner end before its buttons. Both panels are stand-ins wearing the real classes,
 * so the scenario holds in a build with AI off too.
 */

const SIZES = [
  { width: 420, height: 912, rail: false },
  { width: 466, height: 678, rail: false },
  { width: 475, height: 751, rail: false },
  { width: 704, height: 933, rail: true },
  { width: 951, height: 669, rail: true },
]

const box = (locator) => locator.evaluate((node) => node.getBoundingClientRect().toJSON())

const edge = async (locator, side) => {
  const rect = await box(locator)
  return rect[side]
}

// The sheet is loaded on first use; its styles are all the stand-in needs.
const sheetStyles = () => {
  const directory = `${process.env.E2E_BUILD_DIR ?? "build"}/assets`
  return `/assets/${readdirSync(directory).find((name) => /^SummarySheet-.*\.css$/u.test(name))}`
}

for (const { width, height, rail } of SIZES) {
  test(`READER-FIT-${width}: notice and panels leave the reader's buttons free`, async ({
    openApp,
  }) => {
    const { page } = await openApp({
      path: "/all",
      width,
      height,
      touch: true,
      // Changes are only kept for later where articles can be kept offline.
      serviceWorkers: "allow",
      settings: { markReadBy: "manually", offlineArticleLimit: 50 },
    })
    await page.evaluate(() => navigator.serviceWorker.ready)
    await page.reload()
    await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true)
    await cards(page).nth(2).click()
    const buttons = page.getByTestId("reader-rail")
    await expect(buttons).toBeVisible()

    await test.step("the panels end before the side rail", async () => {
      await page.addStyleTag({ url: sheetStyles() })
      await page.evaluate(() => {
        const banner = document.createElement("section")
        banner.className = "article-translation-banner"
        banner.textContent = "Translated by AI"
        document.querySelector(".imm-stage .article-body").before(banner)
        const sheet = document.createElement("div")
        sheet.className = "arco-modal-wrapper summary-sheet-wrap summary-sheet-wrap--right"
        sheet.innerHTML = '<div class="arco-modal">Summary</div>'
        document.body.append(sheet)
      })
      const banner = page.locator(".article-translation-banner")
      const sheet = page.locator(".summary-sheet-wrap .arco-modal")
      if (rail) {
        const { left } = await box(buttons)
        await expect.poll(() => edge(banner, "right")).toBeLessThanOrEqual(left)
        await expect.poll(() => edge(sheet, "right")).toBeLessThanOrEqual(left)
      } else {
        // Narrow phones keep their bottom bar and a full-width sheet; the banner stays in the column.
        await expect.poll(() => edge(banner, "left")).toBe(18)
        await expect.poll(() => edge(banner, "right")).toBe(width - 18)
        await expect.poll(() => edge(sheet, "width")).toBe(width)
      }
      await page.evaluate(() => {
        for (const node of document.querySelectorAll(
          ".summary-sheet-wrap, .article-translation-banner",
        )) {
          node.remove()
        }
      })
    })

    await test.step("the offline notice covers nothing at the end of the story", async () => {
      await waitForCopy(page)
      await page.context().setOffline(true)
      await buttons.getByRole("button", { name: /^Save/u }).click()
      const notice = page.locator(".offline-status")
      await expect(notice).toBeVisible()
      const previous = page.getByTestId("article-end-previous")
      await expect
        .poll(async () => {
          // To the very bottom, where Previous sits lowest on the screen it ever will.
          await previous.evaluate((node) => {
            let parent = node.parentElement
            while (parent) {
              parent.scrollTop = parent.scrollHeight
              parent = parent.parentElement
            }
          })
          return (await edge(notice, "top")) - (await edge(previous, "bottom"))
        })
        .toBeGreaterThanOrEqual(0)

      if (width === 420 || width === 951) {
        // After 5 seconds the notice shrinks to a cloud mark on the bar/rail, freeing the end of
        // the story and hiding whenever the bar/rail hides.
        const offlineMark = page.locator(".offline-status--mark")
        await expect(offlineMark).toBeVisible({ timeout: 7000 })
        await expect(notice.locator("span")).toHaveText("Offline · 1 change to sync")
        const endReserve = await page
          .locator(".article-end")
          .evaluate((node) => Number.parseFloat(getComputedStyle(node, "::after").height) || 0)
        expect(endReserve).toBe(0)

        const markBox = await box(offlineMark)
        const hostBox = await box(buttons)
        expect(markBox.x).toBeGreaterThanOrEqual(hostBox.x - 1)
        expect(markBox.x + markBox.width).toBeLessThanOrEqual(hostBox.x + hostBox.width + 1)
        expect(markBox.y).toBeGreaterThanOrEqual(hostBox.y - 1)
        expect(markBox.y + markBox.height).toBeLessThanOrEqual(hostBox.y + hostBox.height + 1)
        const barCheck = await buttons.evaluate((railEl, m) => {
          const items = [...railEl.querySelectorAll("button, .rail-action-word")]
          const btnSizes = [...railEl.querySelectorAll("button")].map((el) => {
            const r = el.getBoundingClientRect()
            return Math.min(r.width, r.height)
          })
          return {
            minButtonSide: Math.min(...btnSizes),
            overlaps: items.some((el) => {
              const r = el.getBoundingClientRect()
              return (
                Math.min(m.x + m.width, r.right) - Math.max(m.x, r.left) > 1 &&
                Math.min(m.y + m.height, r.bottom) - Math.max(m.y, r.top) > 1
              )
            }),
          }
        }, markBox)
        expect(barCheck.overlaps).toBe(false)
        expect(barCheck.minButtonSide).toBeGreaterThanOrEqual(43.5)

        // At the end of the story (once focus leaves the rail) the reader chrome hides, and the mark hides with it.
        await page.evaluate(() => document.activeElement?.blur?.())
        await expect(buttons).toHaveClass(/reader-rail--hidden/)
        await expect(offlineMark).toBeHidden()

        // Returning to the app still offline restores the full notice for 5 seconds.
        await page.evaluate(() => {
          Object.defineProperty(document, "visibilityState", {
            value: "visible",
            configurable: true,
          })
          document.dispatchEvent(new Event("visibilitychange"))
        })
        await expect(offlineMark).toHaveCount(0)
        await expect(notice).toBeVisible()
      }
    })
  })
}
