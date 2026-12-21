import { cards } from "./support/app.js"
import { expect, test } from "./support/fixtures.js"

/*
 * SKIP-LINK — "Skip to main content" stays off screen until keyboard focus reaches it. Portrait
 * phones and the Duo held portrait have a tall top safe area (status bar, camera), so the scenarios
 * emulate one: the link sits below that inset and must still be hidden there.
 */

const PORTRAIT_INSETS = { top: 59, right: 0, bottom: 34, left: 0 }
const VIEWPORTS = [
  // The open Duo held portrait: MEDIUM, with the navigation rail.
  { id: "669", width: 669, height: 951, nav: "medium-nav" },
  // One Duo screen held portrait: COMPACT, with the bottom navigation bar.
  { id: "466", width: 466, height: 678, nav: "compact-nav" },
]

const openPortrait = async (openApp, viewport) => {
  const { page, context } = await openApp({
    path: null,
    width: viewport.width,
    height: viewport.height,
    touch: true,
    settings: {
      showStatus: "all",
      themeMode: "dark",
      // BAR-PICK: the scenario taps all/starred/sources/home, so the bar must show those four.
      compactNavDestinations: ["home", "all", "starred", "sources"],
    },
  })
  const cdp = await context.newCDPSession(page)
  await cdp.send("Emulation.setSafeAreaInsetsOverride", { insets: PORTRAIT_INSETS })
  await page.goto("/feed/1")
  await expect(cards(page).first()).toBeVisible()
  return page
}

const skipLink = (page) => page.locator("a.skip-link")

// Where the link paints, clipped to the viewport: null when no pixel of it is on screen.
const onScreenBox = (page) =>
  skipLink(page).evaluate((link) => {
    const rect = link.getBoundingClientRect()
    const top = Math.max(rect.top, 0)
    const left = Math.max(rect.left, 0)
    const bottom = Math.min(rect.bottom, window.innerHeight)
    const right = Math.min(rect.right, window.innerWidth)
    return bottom > top && right > left
      ? { top: rect.top, bottom: rect.bottom, left: rect.left, right: rect.right }
      : null
  })

const expectOffScreen = async (page, where) => {
  await expect.poll(() => onScreenBox(page), { message: `skip link on screen ${where}` }).toBeNull()
}

for (const viewport of VIEWPORTS) {
  test(`SKIP-LINK-1-${viewport.id}: portrait with a top safe area keeps the skip link off screen after load and rail taps`, async ({
    openApp,
  }) => {
    const page = await openPortrait(openApp, viewport)
    await expect(skipLink(page)).toBeAttached()
    await expectOffScreen(page, "after load")

    for (const destination of ["all", "starred", "sources", "home"]) {
      await page.getByTestId(`${viewport.nav}-${destination}`).tap()
      await expect(page.getByTestId(`${viewport.nav}-${destination}`)).toHaveAttribute(
        "aria-current",
        "page",
      )
      await expectOffScreen(page, `after tapping ${destination}`)
    }
  })

  test(`SKIP-LINK-2-${viewport.id}: portrait keyboard Tab reveals the skip link fully on screen`, async ({
    openApp,
  }) => {
    const page = await openPortrait(openApp, viewport)
    await expectOffScreen(page, "before Tab")

    await page.evaluate(() => document.activeElement?.blur())
    await page.keyboard.press("Tab")
    await expect(skipLink(page)).toBeFocused()
    await expect
      .poll(async () => {
        const box = await onScreenBox(page)
        return box !== null && box.top >= PORTRAIT_INSETS.top && box.left >= 0
      })
      .toBe(true)
  })
}
