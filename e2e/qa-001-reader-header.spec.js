import { center, elementAtCenter, inspectPointerAtCenter } from "./support/app.js"
import { expect, test } from "./support/fixtures.js"
import { assertQa001CenterHit } from "./support/qa001-hit-test.js"

/**
 * QA-001: with a coarse pointer a reader header control could cover "Back to list". R4 removed the
 * reader's sidebar trigger, so the back control owns the start of the bar at every breakpoint. Viewports are ESTIMATES derived from the official physical resolutions and assumed device
 * pixel ratios (see docs/qa/FINDINGS_REGISTER.md); they are not device measurements.
 *
 * Back to list must keep receiving its own center at every breakpoint.
 * Foldable viewport values are estimates, not physical-device measurements.
 */
const VIEWPORTS = [
  { width: 466, height: 614, label: "Duo closed (DPR 3 estimate)" },
  { width: 597, height: 880, label: "Fold closed (DPR 2.09 estimate)" },
  { width: 704, height: 869, label: "Fold open (DPR 2.625 estimate)" },
  { width: 884, height: 1107, label: "Fold open / project critical viewport" },
  { width: 939, height: 1271, label: "Duo open (DPR 2 estimate)" },
  { width: 1024, height: 768, label: "tablet landscape" },
  { width: 1440, height: 900, label: "desktop with touch screen" },
]

test.describe("QA-001 Back to list hit-testing with a coarse pointer", () => {
  for (const { width, height, label } of VIEWPORTS) {
    test(`QA-001-${width}: [touch] Back to list receives the pointer at ${width}x${height} (${label})`, async ({
      openApp,
    }) => {
      const { page } = await openApp({ path: "/all/entry/3", width, height, touch: true })
      const close = page.getByRole("button", { name: "Back to list" }).first()
      await expect(close).toBeVisible()

      const diagnostics = await inspectPointerAtCenter(close, "touch")
      await test.info().attach("qa001-center-hit.json", {
        body: Buffer.from(`${JSON.stringify(diagnostics, null, 2)}\n`),
        contentType: "application/json",
      })
      assertQa001CenterHit(diagnostics)
      await expect(page.locator(".reader-sidebar-trigger")).toHaveCount(0)

      if (width === 884) {
        await test.step("Back to list remains keyboard reachable and activatable", async () => {
          let focusedLabel = ""
          for (let index = 0; index < 30 && focusedLabel !== "Back to list"; index += 1) {
            await page.keyboard.press("Tab")
            focusedLabel = await page.evaluate(
              () => document.activeElement?.getAttribute("aria-label") ?? "",
            )
          }
          expect(focusedLabel).toBe("Back to list")
          await page.keyboard.press("Enter")
          await expect(page).toHaveURL(/\/all$/)
          await page.goto("/all/entry/3")
          await expect(close).toBeVisible()
        })

        for (const boundaryWidth of [768, 769, 992, 993]) {
          await page.setViewportSize({ width: boundaryWidth, height })
          await expect(close).toBeVisible()
          const boundaryDiagnostics = await inspectPointerAtCenter(close, "touch")
          await test.info().attach(`qa001-resize-${boundaryWidth}.json`, {
            body: Buffer.from(`${JSON.stringify(boundaryDiagnostics, null, 2)}\n`),
            contentType: "application/json",
          })
          assertQa001CenterHit(boundaryDiagnostics)

          if (boundaryWidth === 769 || boundaryWidth === 992) {
            const boundaryCenter = await center(close)
            await page.touchscreen.tap(boundaryCenter.x, boundaryCenter.y)
            await expect(page).toHaveURL(/\/all$/)
            await page.goto("/all/entry/3")
            await expect(close).toBeVisible()
          }
        }

        await page.setViewportSize({ width, height })
        const restoredViewportDiagnostics = await inspectPointerAtCenter(close, "touch")
        await test.info().attach("qa001-restored-viewport-hit.json", {
          body: Buffer.from(`${JSON.stringify(restoredViewportDiagnostics, null, 2)}\n`),
          contentType: "application/json",
        })
        assertQa001CenterHit(restoredViewportDiagnostics)
      }

      const { x, y } = await center(close)
      await page.touchscreen.tap(x, y)
      await expect(page).toHaveURL(/\/all$/)
      await expect(close).toBeHidden()
    })
  }

  test("QA-001-mouse: [mouse] Back to list receives the pointer at 884x1107", async ({
    openApp,
  }) => {
    const { page } = await openApp({ path: "/all/entry/3", width: 884, height: 1107 })
    const close = page.getByRole("button", { name: "Back to list" }).first()
    await expect(close).toBeVisible()

    expect(await elementAtCenter(close)).toBe("Back to list")
  })
})
