import { expect, test } from "./support/fixtures.js"

test.use({ essentials: true })

/*
 * SIM-PROFILE — the similarity profile selector (Settings > AI & summaries > Similarity model).
 * The server declares the profiles; the list shows the locality and calibration seals, an
 * unavailable profile is disabled with its reason, switching sends `profile` in the next rank
 * request, a PROFILE_UNAVAILABLE answer falls back to the server default with a warning, and
 * without the VITE_STORY_CANDIDATE_RANKING build flag the section does not exist at all.
 *
 * These scenarios need a build with VITE_STORY_CANDIDATE_RANKING=1 (and VITE_ARTICLE_INTELLIGENCE_ENABLED=1
 * so the AI & summaries tab exists); SIM-PROFILE-5 runs against the build without the ranking flag.
 */

const PHONE = { width: 390, height: 844, touch: true }
const DESKTOP = { width: 1280, height: 800, touch: false }
const SETTINGS = { markReadBy: "manually" }

const openSettingsAi = async (openApp, { viewport = DESKTOP, scheme = "light", settings = {} } = {}) =>
  openApp({
    path: "/settings",
    ...viewport,
    provisionedApiKey: true,
    settings: { ...SETTINGS, themeMode: scheme, ...settings },
  })

const openAiTab = async (page) => {
  const dialog = page.getByRole("dialog", { name: "Settings" })
  await expect(dialog).toBeVisible()
  // Tabs mount lazily after the /settings redirect: wait for a known tab before clicking.
  await expect(dialog.locator('[data-settings-tab-key="general"]')).toBeVisible()
  await dialog.locator('[data-settings-tab-key="ai-summaries"]').click()
  const panel = dialog.locator('[data-settings-panel-key="ai-summaries"]')
  await expect(panel).toBeVisible()
  return panel
}

const similarityGroup = (panel) => panel.getByRole("radiogroup", { name: "Similarity model" })
// Arco renders the radio input visually hidden inside its label: click the label, assert on the input.
const profileOption = (panel, label) => {
  const option = similarityGroup(panel).locator("label", { hasText: label })
  return { input: option.locator('input[type="radio"]'), label: option }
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
      const { page, errors } = await openSettingsAi(openApp, { viewport, scheme })
      const panel = await openAiTab(page)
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
      expect(await mock.mutations()).toEqual([])
      expect(errors).toEqual([])
    })
  }
}

for (const scheme of ["light", "dark"]) {
  test(`SIM-PROFILE-2-${scheme}: choosing a profile stores it and the next rank request sends it`, async ({
    openApp,
    mock,
  }) => {
    const { page, errors } = await openSettingsAi(openApp, { scheme })
    const panel = await openAiTab(page)
    const mistral = profileOption(panel, "Mistral (hosted)")
    await mistral.label.click()
    await expect(mistral.input).toBeChecked()
    await expect
      .poll(() => page.evaluate(() => JSON.parse(localStorage.getItem("settings")).similarityProfile))
      .toBe("mistral-hosted")

    // A Home load with the chosen profile sends it in the rank body.
    const home = await openApp({
      path: "/",
      ...DESKTOP,
      provisionedApiKey: true,
      settings: { ...SETTINGS, themeMode: scheme, similarityProfile: "mistral-hosted" },
    })
    await expect(home.page.locator(".home-essentials-item").first()).toBeVisible()
    await expect
      .poll(async () => {
        const requests = await mock.storyRankRequests()
        return requests.map((request) => request.profile)
      })
      .toContain("mistral-hosted")
    expect([...errors, ...home.errors]).toEqual([])
  })

  test(`SIM-PROFILE-3-${scheme}: an unavailable profile is disabled and shows the server reason`, async ({
    openApp,
    mock,
  }) => {
    await mock.storyProfiles("hosted-unavailable")
    const { page, errors } = await openSettingsAi(openApp, { scheme })
    const panel = await openAiTab(page)
    const group = similarityGroup(panel)
    const mistral = profileOption(panel, "Mistral (hosted)")
    await expect(mistral.input).toBeDisabled()
    await expect(group).toContainText("LiteLLM não configurado neste servidor")
    await expect(profileOption(panel, "Qwen (local)").input).toBeEnabled()
    expect(errors).toEqual([])
  })

  test(`SIM-PROFILE-4-${scheme}: PROFILE_UNAVAILABLE falls back to the server default and warns`, async ({
    openApp,
    mock,
  }) => {
    // "ghost" is not a profile the server declares: the rank endpoint answers 400 PROFILE_UNAVAILABLE.
    const { page, errors } = await openApp({
      path: "/",
      ...DESKTOP,
      provisionedApiKey: true,
      settings: { ...SETTINGS, themeMode: scheme, similarityProfile: "ghost" },
    })
    await expect(page.locator(".home-essentials-item").first()).toBeVisible()
    // The first request carries the chosen profile, the fallback retry omits it (server default).
    await expect
      .poll(async () => {
        const requests = await mock.storyRankRequests()
        return requests.map((request) => request.profile)
      })
      .toEqual(["ghost", null])

    await page.goto("/settings")
    const panel = await openAiTab(page)
    await expect(similarityGroup(panel)).toBeVisible()
    await expect(panel).toContainText(
      "The selected profile is not available on this server, so the server default was used",
    )
    // The saved choice is not silently rewritten: it stays until the user picks another profile,
    // and no listed radio is checked while it is not one of them.
    await expect(profileOption(panel, "Qwen (local)").input).not.toBeChecked()
    await expect
      .poll(() => page.evaluate(() => JSON.parse(localStorage.getItem("settings")).similarityProfile))
      .toBe("ghost")
    expect(errors).toEqual([])
  })
}

for (const [name, viewport, scheme] of [
  ["390-light", PHONE, "light"],
  ["1280-dark", DESKTOP, "dark"],
]) {
  test(`SIM-PROFILE-5-${name}: without the ranking build flag the section does not appear`, async ({
    openApp,
  }) => {
    // Runs against the build made without VITE_STORY_CANDIDATE_RANKING (but with the AI flag, so
    // the AI & summaries tab itself exists).
    const { page, errors } = await openSettingsAi(openApp, { viewport, scheme })
    const panel = await openAiTab(page)
    await expect(panel).toBeVisible()
    await expect(similarityGroup(panel)).toHaveCount(0)
    await expect(panel).not.toContainText("Similarity model")
    expect(errors).toEqual([])
  })
}
