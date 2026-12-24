import { cards } from "./support/app.js"
import { expect, test } from "./support/fixtures.js"

/*
 * NF-VISUAL mobile visual defects (PR A)
 *
 * Objective, measurable defects only: the off-state switch track must be visible against the panel
 * (computed styles, so the scoped rule is proven to apply), switches keep a 44px hit area, the
 * sidebar category title never sits under its disclosure icon, and signing in shows no
 * success toast.
 */

const PHONE = { width: 390, height: 844 }
const FOLD_OPEN = { width: 884, height: 1104 }
const DESKTOP = { width: 1280, height: 800 }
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

const openSettings = async (page, { compact }) => {
  // The user menu lives on the Sources page, opened from the tab bar (390) or the rail (884).
  await page.getByTestId(compact ? "compact-nav-sources" : "medium-nav-sources").click()
  await page.getByRole("button", { name: "User menu" }).click()
  await page.getByRole("menuitem", { name: "Settings", exact: true }).click()
  await expect(page.getByRole("dialog", { name: "Settings" })).toBeVisible()
}

const openSettingsCategory = async (page, { compact }, { key, tabName }) => {
  // Compact Settings is a list of categories; wider layouts keep the tabs.
  await (
    compact
      ? page.locator(`[data-settings-tab-key="${key}"]`)
      : page.getByRole("tab", { name: tabName, exact: true })
  ).click()
  await expect(page.locator(`[data-settings-panel-key="${key}"]`)).toBeVisible()
}

const openOfflineDataSettings = async (page, options) => {
  await openSettings(page, options)
  await openSettingsCategory(page, options, { key: "offline-data", tabName: "Offline & data" })
  return page.getByRole("switch", { name: "Learn from my reading" })
}

// The toggles that moved out of the old Reading tab into Reading & gestures (all off by
// default), plus the feed-triage toggles that ship on the same panel (also off by default; the
// "Story triage" master switch is on by default, so it is not an off switch), so both panels get
// the same off-switch validation.
const READING_GESTURES_OFF_TOGGLES = [
  "Mark articles as read when scrolled off screen",
  "Jump to next unread after marking all as read",
  "Open source links when clicking articles",
  "Auto-save fetched content",
  "Hide clickbait",
  "Keep LLM verdicts as training candidates",
]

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
        const learning = await openOfflineDataSettings(page, { compact })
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

        // Off switches on the Offline & data panel, counted before moving on.
        const offlineOff = page.locator(
          '[data-settings-panel-key="offline-data"] button[role="switch"][aria-checked="false"]',
        )
        const offlineOffCount = await offlineOff.count()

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

        // The Reading split moved four toggles into Reading & gestures (six there with the
        // feed-triage pair): the same validation runs on that panel, so the off switches
        // inspected total 7 at 390px and 8 at 884px.
        if (compact) {
          await page.getByRole("button", { name: "Back to Settings" }).click()
          await expect(page.locator('[data-settings-tab-key="reading"]')).toBeVisible()
        }
        await openSettingsCategory(
          page,
          { compact },
          { key: "reading", tabName: "Reading & gestures" },
        )
        const readingOff = page.locator(
          '[data-settings-panel-key="reading"] button[role="switch"][aria-checked="false"]',
        )
        await expect(readingOff).toHaveCount(READING_GESTURES_OFF_TOGGLES.length)
        for (const name of READING_GESTURES_OFF_TOGGLES) {
          const toggle = page.getByRole("switch", { name, exact: true })
          await expect(toggle).toHaveAttribute("aria-checked", "false")
          const toggleTrack = parseRgb(
            await toggle.evaluate((el) => getComputedStyle(el).backgroundColor),
          )
          expect(toggleTrack.alpha).toBe(1)
          expect(toggleTrack.rgb).toEqual(track.rgb)
          const togglePanel = parseRgb(await paintedPanelBackground(toggle))
          expect(contrastRatio(toggleTrack.rgb, togglePanel.rgb)).toBeGreaterThanOrEqual(
            MIN_TRACK_CONTRAST,
          )
        }

        // Every off switch in the DOM — both visited panels at 884 — uses the visible track.
        for (const background of await offSwitches.evaluateAll((elements) =>
          elements.map((el) => getComputedStyle(el).backgroundColor),
        )) {
          expect(parseRgb(background).rgb).toEqual(track.rgb)
        }

        // Totals restored: 7 off switches at 390px (Offline & data + Reading & gestures), 8 at
        // 884px, where the General pane stays mounted next to both visited panels.
        const totalOff = compact
          ? offlineOffCount + (await readingOff.count())
          : await offSwitches.count()
        expect(totalOff).toBe(compact ? 7 : 8)
      })
    }
  }
})

test.describe("NF-VISUAL sidebar disclosure icon", () => {
  for (const themeMode of THEMES) {
    // Phones and the Fold open width use the Sources page (MOBILE-SOURCES-1 checks its chevron);
    // the sidebar with collapsible categories is the desktop navigation.
    test(`NF-VISUAL-2-${themeMode}: category titles start after the disclosure icon in the desktop sidebar`, async ({
      openApp,
    }) => {
      const { page } = await openApp({
        path: "/all",
        ...DESKTOP,
        settings: { themeMode },
      })
      await expect(cards(page).first()).toBeVisible()
      const headers = page.locator(".sidebar-container .category-disclosure-header")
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
      await page.getByRole("button", { name: "API token", exact: true }).click()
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
