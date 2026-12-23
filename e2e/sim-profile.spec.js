import process from "node:process"

import { expect, test } from "./support/fixtures.js"

test.use({ essentials: true })

/*
 * SIM-PROFILE — the similarity profile selector (Settings > AI & summaries > Similarity model).
 * The server declares the profiles; the list shows the locality and calibration seals, an
 * unavailable profile is disabled with its localized reason, switching sends `profile` in the
 * next rank request, and a PROFILE_UNAVAILABLE answer falls back to the server default with a
 * warning.
 *
 * The section is a build-time choice, like the AI & summaries tab and the Discover tab: it
 * exists only in builds with VITE_ARTICLE_INTELLIGENCE_ENABLED=1 AND VITE_STORY_CANDIDATE_RANKING=1
 * (the same variables reach this Playwright process through scripts/build-and-run-e2e.js).
 * Following the repo's pattern for build-dependent suites (ON-DEVICE, READER-SUMMARIZE), every
 * scenario ID below passes in both builds — the flagged build shows and exercises the selector,
 * the unflagged build leaves no trace of it — so each ID runs and passes in the build that runs
 * it and the CI inventory validator closes.
 */

const AI_BUILD = process.env.VITE_ARTICLE_INTELLIGENCE_ENABLED === "1"
const RANKING_BUILD = process.env.VITE_STORY_CANDIDATE_RANKING === "1"
const PROFILE_BUILD = AI_BUILD && RANKING_BUILD

const PHONE = { width: 390, height: 844, touch: true }
const WIDE_TOUCH = { width: 951, height: 669, touch: true }
const DESKTOP = { width: 1280, height: 800, touch: false }
const SETTINGS = { markReadBy: "manually" }

const openSettingsAi = async (
  openApp,
  { viewport = DESKTOP, scheme = "light", settings = {} } = {},
) =>
  openApp({
    path: "/settings",
    ...viewport,
    provisionedApiKey: true,
    settings: { ...SETTINGS, themeMode: scheme, ...settings },
  })

const openSettingsDialog = async (openApp, options) => {
  const { page, errors } = await openSettingsAi(openApp, options)
  const dialog = page.getByRole("dialog", { name: "Settings" })
  await expect(dialog).toBeVisible()
  // Tabs mount lazily after the /settings redirect: wait for a known tab before anything else.
  await expect(dialog.locator('[data-settings-tab-key="general"]')).toBeVisible()
  return { page, errors, dialog }
}

const aiTab = (dialog) => dialog.locator('[data-settings-tab-key="ai-summaries"]')

// Opens the AI & summaries tab when this build registers it; returns the panel, or null.
const openAiTabIfPresent = async (dialog) => {
  if ((await aiTab(dialog).count()) === 0) {
    return null
  }
  await aiTab(dialog).click()
  const panel = dialog.locator('[data-settings-panel-key="ai-summaries"]')
  await expect(panel).toBeVisible()
  return panel
}

const similarityGroup = (panel) => panel.getByRole("radiogroup", { name: "Similarity model" })
// Arco renders the radio input visually hidden inside its label: click/tap the label, assert on the input.
const profileOption = (panel, label) => {
  const option = similarityGroup(panel).locator("label", { hasText: label })
  return { input: option.locator('input[type="radio"]'), label: option }
}

// The section's presence follows the build flags; every scenario asserts through this helper.
const expectProfileSection = async (dialog, present) => {
  if (!AI_BUILD) {
    // Without the AI build the AI & summaries tab is not registered at all.
    await expect(aiTab(dialog)).toHaveCount(0)
    return
  }
  const panel = await openAiTabIfPresent(dialog)
  expect(panel).not.toBeNull()
  const group = similarityGroup(panel)
  if (present) {
    await expect(group).toBeVisible()
    await expect(group.getByRole("radio")).toHaveCount(2)
  } else {
    await expect(group).toHaveCount(0)
    await expect(panel).not.toContainText("Similarity model")
  }
}

for (const viewport of [
  { name: "390", ...PHONE },
  { name: "1280", ...DESKTOP },
]) {
  for (const scheme of ["light", "dark"]) {
    test(`SIM-PROFILE-1-${viewport.name}-${scheme}: the profile list appears with locality and calibration seals`, async ({
      openApp,
      mock,
    }) => {
      const { page, errors, dialog } = await openSettingsDialog(openApp, { viewport, scheme })
      if (!PROFILE_BUILD) {
        await expectProfileSection(dialog, false)
        expect(await mock.storyRankRequests()).toEqual([])
        expect(errors).toEqual([])
        return
      }
      const panel = await openAiTabIfPresent(dialog)
      const group = similarityGroup(panel)
      await expect(group).toBeVisible()
      await expect(group.getByRole("radio")).toHaveCount(2)
      await expect(group).toContainText("Qwen (local)")
      await expect(group).toContainText("Mistral (hosted)")
      await expect(group).toContainText("On the home server (private)")
      await expect(group).toContainText("Hosted (sends titles to the provider)")
      await expect(group).toContainText("Provisional calibration")
      await expect(group).toContainText("Server default")
      // The server default is selected when nothing was chosen.
      await expect(profileOption(panel, "Qwen (local)").input).toBeChecked()
      await expect(panel).toContainText("Only titles are sent")
      // A plain radio list, not Settings' pill segmented control: every row shows its circle,
      // starts at the group's left edge and the group itself has no pill border.
      const layout = await group.evaluate((node) => {
        const groupBox = node.getBoundingClientRect()
        const style = getComputedStyle(node)
        return {
          groupRadius: Number.parseFloat(style.borderTopLeftRadius) || 0,
          rows: [...node.querySelectorAll(".similarity-profile-option")].map((row) => {
            const mask = row.querySelector(".arco-radio-mask-wrapper")
            const maskBox = mask?.getBoundingClientRect()
            return {
              maskVisible:
                Boolean(mask) && getComputedStyle(mask).display !== "none" && maskBox.width > 0,
              leftOffset: Math.round(row.getBoundingClientRect().left - groupBox.left),
            }
          }),
        }
      })
      expect(layout.groupRadius).toBeLessThan(16)
      expect(layout.rows).toHaveLength(2)
      for (const row of layout.rows) {
        expect(row.maskVisible).toBe(true)
        expect(row.leftOffset).toBeLessThanOrEqual(1)
      }
      if (process.env.SIM_PROFILE_SHOT) {
        await group.screenshot({
          path: `${process.env.SIM_PROFILE_SHOT}/${viewport.name}-${scheme}.png`,
        })
      }
      expect(await mock.mutations()).toEqual([])
      expect(errors).toEqual([])
    })
  }
}

for (const [suffix, viewport, scheme] of [
  ["light", DESKTOP, "light"],
  // Touch first: the phone in the dark theme is the priority target.
  ["dark", PHONE, "dark"],
]) {
  test(`SIM-PROFILE-2-${suffix}: choosing a profile stores it and the next rank request sends it`, async ({
    openApp,
    mock,
  }) => {
    const { page, errors, dialog } = await openSettingsDialog(openApp, { viewport, scheme })
    if (!PROFILE_BUILD) {
      await expectProfileSection(dialog, false)
      const home = await openApp({
        path: "/",
        ...viewport,
        provisionedApiKey: true,
        settings: { ...SETTINGS, themeMode: scheme, similarityProfile: "mistral-hosted" },
      })
      await expect(home.page.locator("li.home-essentials-item").first()).toBeVisible()
      // The ranking runtime does not start in this build: no rank request is ever sent.
      expect(await mock.storyRankRequests()).toEqual([])
      expect([...errors, ...home.errors]).toEqual([])
      return
    }
    const panel = await openAiTabIfPresent(dialog)
    const mistral = profileOption(panel, "Mistral (hosted)")
    await (viewport.touch ? mistral.label.tap() : mistral.label.click())
    await expect(mistral.input).toBeChecked()
    await expect
      .poll(() =>
        page.evaluate(() => JSON.parse(localStorage.getItem("settings")).similarityProfile),
      )
      .toBe("mistral-hosted")

    // A Home load with the chosen profile sends it in the rank body.
    const home = await openApp({
      path: "/",
      ...viewport,
      provisionedApiKey: true,
      settings: { ...SETTINGS, themeMode: scheme, similarityProfile: "mistral-hosted" },
    })
    await expect(home.page.locator("li.home-essentials-item").first()).toBeVisible()
    await expect
      .poll(async () => {
        const requests = await mock.storyRankRequests()
        return requests.map((request) => request.profile)
      })
      .toContain("mistral-hosted")
    expect([...errors, ...home.errors]).toEqual([])
  })
}

for (const [suffix, viewport, scheme] of [
  ["light", DESKTOP, "light"],
  // Touch first: the wide phone in the dark theme is the priority target.
  ["dark", WIDE_TOUCH, "dark"],
]) {
  test(`SIM-PROFILE-3-${suffix}: an unavailable profile is disabled and shows the localized reason`, async ({
    openApp,
    mock,
  }) => {
    await mock.storyProfiles("hosted-unavailable")
    const { errors, dialog } = await openSettingsDialog(openApp, { viewport, scheme })
    if (!PROFILE_BUILD) {
      await expectProfileSection(dialog, false)
      expect(errors).toEqual([])
      return
    }
    const panel = await openAiTabIfPresent(dialog)
    const group = similarityGroup(panel)
    const mistral = profileOption(panel, "Mistral (hosted)")
    await expect(mistral.input).toBeDisabled()
    // The server sends a reason code; the UI shows the en-US string mapped from it, never the code or raw text.
    await expect(group).toContainText("The hosted model key is missing on this server")
    await expect(group).not.toContainText("LITELLM_KEY_MISSING")
    await expect(profileOption(panel, "Qwen (local)").input).toBeEnabled()
    expect(errors).toEqual([])
  })

  test(`SIM-PROFILE-4-${suffix}: PROFILE_UNAVAILABLE falls back to the server default and warns`, async ({
    openApp,
    mock,
  }) => {
    // "ghost" is not a profile the server declares: the rank endpoint answers 400 PROFILE_UNAVAILABLE.
    const { page, errors } = await openApp({
      path: "/",
      ...viewport,
      provisionedApiKey: true,
      settings: { ...SETTINGS, themeMode: scheme, similarityProfile: "ghost" },
    })
    await expect(page.locator("li.home-essentials-item").first()).toBeVisible()
    if (!PROFILE_BUILD) {
      // No ranking runtime in this build: no request is sent at all, nothing falls back.
      expect(await mock.storyRankRequests()).toEqual([])
      expect(errors).toEqual([])
      return
    }
    // The first request carries the chosen profile, the fallback retry omits it (server default).
    await expect
      .poll(async () => {
        const requests = await mock.storyRankRequests()
        return requests.map((request) => request.profile)
      })
      .toEqual(["ghost", null])

    await page.goto("/settings")
    const dialog = page.getByRole("dialog", { name: "Settings" })
    await expect(dialog).toBeVisible()
    await expect(dialog.locator('[data-settings-tab-key="general"]')).toBeVisible()
    const panel = await openAiTabIfPresent(dialog)
    await expect(similarityGroup(panel)).toBeVisible()
    await expect(panel).toContainText(
      "The selected profile is not available on this server, so the server default was used",
    )
    // The saved choice is not silently rewritten: it stays until the user picks another profile,
    // and no listed radio is checked while it is not one of them.
    await expect(profileOption(panel, "Qwen (local)").input).not.toBeChecked()
    await expect
      .poll(() =>
        page.evaluate(() => JSON.parse(localStorage.getItem("settings")).similarityProfile),
      )
      .toBe("ghost")
    expect(errors).toEqual([])
  })
}

for (const [name, viewport, scheme] of [
  ["390-light", PHONE, "light"],
  ["1280-dark", DESKTOP, "dark"],
]) {
  test(`SIM-PROFILE-5-${name}: the similarity section exists exactly in the ranking build`, async ({
    openApp,
  }) => {
    // Runs in both builds: with the ranking flag (and the AI flag) the section is there, without
    // them it leaves no trace — the AI & summaries tab itself or the section within it.
    const { errors, dialog } = await openSettingsDialog(openApp, { viewport, scheme })
    await expectProfileSection(dialog, PROFILE_BUILD)
    expect(errors).toEqual([])
  })
}
