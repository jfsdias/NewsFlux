import { cards } from "./support/app.js"
import { expect, test } from "./support/fixtures.js"

/*
 * NF-VISUAL mobile visual defects (PR A)
 *
 * Objective, measurable defects only: the off-state switch track must be visible against the panel
 * (computed styles, so the scoped rule is proven to apply), switches keep a 44px hit area, the
 * Sources drawer category title never sits under its disclosure icon, and signing in shows no
 * success toast.
 */

const PHONE = { width: 390, height: 844 }
const FOLD_OPEN = { width: 884, height: 1104 }
const THEMES = ["light", "dark"]
const MIN_HIT_AREA = 44
const MIN_TRACK_CONTRAST = 3

const parseRgb = (value) => {
  const channels = value.match(/[\d.]+/g)?.map(Number) ?? []
  return { alpha: channels[3] ?? 1, rgb: channels.slice(0, 3) }
}

const luminance = ([red, green, blue]) => {
  const [r, g, b] = [red, green, blue].map((channel) => {
    const value = channel / 255
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

const contrastRatio = (first, second) => {
  const [lighter, darker] = [luminance(first), luminance(second)].toSorted((a, b) => b - a)
  return (lighter + 0.05) / (darker + 0.05)
}

// The colour the switch is painted on: the first opaque ancestor background.
const paintedPanelBackground = (locator) =>
  locator.evaluate((element) => {
    for (let node = element.parentElement; node; node = node.parentElement) {
      const color = getComputedStyle(node).backgroundColor
      if (!/rgba\(.*,\s*0\)$/.test(color) && color !== "transparent") {
        return color
      }
    }
    return getComputedStyle(document.body).backgroundColor
  })

const openReadingSettings = async (page, { compact }) => {
  // The user menu lives on the Sources page (390) or in the Sources drawer opened from the rail (884).
  await (
    compact
      ? page.getByTestId("compact-nav-sources")
      : page.getByRole("button", { name: /^Sources/ }).first()
  ).click()
  await page.getByRole("button", { name: "User menu" }).click()
  await page.getByRole("menuitem", { name: "Settings", exact: true }).click()
  // Compact Settings is a list of categories; wider layouts keep the tabs.
  await (
    compact
      ? page.locator('[data-settings-tab-key="reading"]')
      : page.getByRole("tab", { name: "Reading", exact: true })
  ).click()
  return page.getByRole("switch", { name: "Learn from my reading" })
}

test.describe("NF-VISUAL off-state switches", () => {
  for (const [label, viewport, compact] of [
    ["390", PHONE, true],
    ["884", FOLD_OPEN, false],
  ]) {
    for (const themeMode of THEMES) {
      test(`NF-VISUAL-1-${label}-${themeMode}: the off switch track is visible and the hit area is 44px`, async ({
        openApp,
      }) => {
        const { page } = await openApp({
          path: "/all",
          ...viewport,
          touch: compact,
          settings: { themeMode },
        })
        await expect(cards(page).first()).toBeVisible()
        const learning = await openReadingSettings(page, { compact })
        await expect(learning).toHaveAttribute("aria-checked", "false")

        const offSwitches = page.locator('button[role="switch"][aria-checked="false"]')
        await expect(offSwitches.first()).toBeVisible()
        const track = parseRgb(
          await learning.evaluate((el) => getComputedStyle(el).backgroundColor),
        )
        const panel = parseRgb(await paintedPanelBackground(learning))
        expect(track.alpha).toBe(1)
        expect(contrastRatio(track.rgb, panel.rgb)).toBeGreaterThanOrEqual(MIN_TRACK_CONTRAST)

        // The token resolves to the same colour, so the scoped rule (not a fallback) is what paints it.
        const tokenColor = await learning.evaluate((el) => {
          const probe = document.createElement("span")
          probe.style.color = "var(--nf-control-track-off)"
          el.append(probe)
          const value = getComputedStyle(probe).color
          probe.remove()
          return value
        })
        expect(parseRgb(tokenColor).rgb).toEqual(track.rgb)

        // Every off switch uses the visible track, not only the first one.
        for (const background of await offSwitches.evaluateAll((elements) =>
          elements.map((el) => getComputedStyle(el).backgroundColor),
        )) {
          expect(parseRgb(background).rgb).toEqual(track.rgb)
        }

        // 44px hit area on touch layouts: points 21px above and below the centre still hit the switch.
        await learning.scrollIntoViewIfNeeded()
        if (compact) {
          const box = await learning.boundingBox()
          const probes = [
            [box.x + box.width / 2, box.y + box.height / 2 - (MIN_HIT_AREA / 2 - 1)],
            [box.x + box.width / 2, box.y + box.height / 2 + (MIN_HIT_AREA / 2 - 1)],
          ]
          for (const [x, y] of probes) {
            const hit = await page.evaluate(
              ([pointX, pointY]) =>
                document.elementFromPoint(pointX, pointY)?.closest('[role="switch"]')?.ariaLabel,
              [x, y],
            )
            expect(hit).toBe("Learn from my reading")
          }
        }
      })
    }
  }
})

test.describe("NF-VISUAL Sources drawer disclosure icon", () => {
  for (const themeMode of THEMES) {
    // The phone no longer uses the drawer (MOBILE-SOURCES-1 checks the page chevron at 390); the
    // drawer remains the Sources navigation at the Fold open width.
    test(`NF-VISUAL-2-${themeMode}: category titles start after the disclosure icon in the 884px drawer`, async ({
      openApp,
    }) => {
      const { page } = await openApp({
        path: "/all",
        ...FOLD_OPEN,
        settings: { themeMode },
      })
      await expect(cards(page).first()).toBeVisible()
      await page
        .getByRole("button", { name: /^Sources/ })
        .first()
        .click()
      const headers = page.locator(".sidebar-drawer .category-disclosure-header")
      await expect(headers.first()).toBeVisible()

      const measurements = await headers.evaluateAll((elements) =>
        elements.map((header) => {
          const icon = header
            .querySelector(".arco-collapse-item-header-icon svg")
            .getBoundingClientRect()
          const title = header.querySelector(".category-title")
          const range = document.createRange()
          range.selectNodeContents(title.firstElementChild ?? title)
          const text = range.getBoundingClientRect()
          return { iconRight: icon.right, textLeft: text.left }
        }),
      )
      expect(measurements.length).toBeGreaterThan(0)
      for (const { iconRight, textLeft } of measurements) {
        expect(textLeft).toBeGreaterThanOrEqual(iconRight)
      }
    })
  }
})

test.describe("NF-VISUAL sign-in feedback", () => {
  test("NF-VISUAL-3: signing in opens Home without a success toast", async ({ openApp, mock }) => {
    const { page } = await openApp({ path: "/login", ...PHONE, touch: true, authenticated: false })
    await page.getByPlaceholder("Please input server address").fill(mock.url)
    const token = page.getByPlaceholder("Please input API token")
    if (!(await token.isVisible())) {
      await page.getByRole("button", { name: "API Token", exact: true }).click()
    }
    await token.fill("synthetic-token")
    await page.getByRole("button", { name: "Login", exact: true }).click()
    await expect(page).toHaveURL(/\/$/)
    await expect(cards(page).first()).toBeVisible()
    await page.waitForTimeout(800)
    await expect(page.getByText(/login successfully|signed in/i)).toHaveCount(0)
    await expect(page.locator(".arco-notification, .arco-message")).toHaveCount(0)
  })
})
