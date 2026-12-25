import process from "node:process"

import { expect, test } from "@playwright/test"

/*
 * MODEL_SHEET: on a touch screen the model list is a page of its own. The first version of the
 * picker opened its list under the field, where the keyboard covers it, and choosing a model changed
 * nothing while another engine made the summaries.
 * The iPhone Duo keeps a strip on the right for its camera and clock (84px).
 */
test.skip(
  process.env.VITE_ARTICLE_INTELLIGENCE_ENABLED !== "1",
  "requires explicit build-time AI UI enablement",
)

const HARNESS = "/scripts/tests/settings-ai-ux.html"
const STRIP = 84
const DUO = { width: 466, height: 678 }
const IPHONE_UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 27_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.0 Mobile/15E148 Safari/604.1"

const openSettings = async (browser, query) => {
  const context = await browser.newContext({
    viewport: DUO,
    hasTouch: true,
    isMobile: true,
    userAgent: IPHONE_UA,
  })
  const page = await context.newPage()
  const cdp = await context.newCDPSession(page)
  await cdp.send("Emulation.setSafeAreaInsetsOverride", {
    insets: { top: 0, right: STRIP, bottom: 0, left: 0 },
  })
  await page.goto(`${HARNESS}?theme=dark&${query}`)
  return page
}

const picker = (page) => page.getByRole("button", { name: /^AI model/ })
const sheet = (page) => page.getByRole("dialog", { name: "AI model" })
const setting = (page, name) =>
  page.evaluate((key) => JSON.parse(localStorage.getItem("settings") ?? "{}")[key], name)

test("MODEL_SHEET lists the models without the keyboard and clear of the Duo's strip", async ({
  browser,
}, testInfo) => {
  const page = await openSettings(browser, "catalog=d1&primary=auto")
  await expect(picker(page)).toContainText("Automatic")
  await picker(page).tap()
  const dialog = sheet(page)
  await expect(dialog.getByRole("radio", { name: /^Automatic/ })).toBeChecked()
  await expect(dialog.getByRole("button", { name: /^Close/ })).toBeFocused()
  // The model's own name first, its maker under it; what cannot run is last, with the reason.
  await expect(
    dialog.getByRole("radio", { name: /^nemotron-3-ultra-550b-a55b:free\s*nvidia$/ }),
  ).toBeVisible()
  await expect(dialog.getByRole("radio").last()).toHaveAccessibleName(/^kimi-k2/)
  await expect(dialog.getByRole("radio").nth(5)).toBeInViewport({ ratio: 1 })

  const rightEdge = await dialog.evaluate((element) =>
    Math.max(
      ...[...element.querySelectorAll("button, input, .home-page-target-label")]
        .map((node) => node.getBoundingClientRect())
        .filter((box) => box.width > 0)
        .map((box) => box.right),
    ),
  )
  expect(rightEdge).toBeLessThanOrEqual(DUO.width - STRIP)
  await page.screenshot({ path: testInfo.outputPath("model-sheet-duo.png") })

  await dialog.getByRole("searchbox").or(dialog.getByRole("textbox")).fill("gemini")
  await expect(dialog.getByRole("radio", { name: /^gemini/ })).toHaveCount(2)
  await dialog.getByRole("radio", { name: /^gemini-2.5-pro/ }).tap()
  await expect(dialog).toBeHidden()
  await expect(picker(page)).toContainText("gemini-2.5-pro")
  await expect(picker(page)).toBeFocused()
  await page.context().close()
})

test("MODEL_SHEET choosing a server model, even the one already saved, makes the server write the summaries", async ({
  browser,
}, testInfo) => {
  const page = await openSettings(browser, "catalog=d1&primary=gw-d1000000001&engine=shortcut")
  await expect(page.getByText(/^Not in use: summaries come from/)).toBeVisible()
  // The server's fallback does not apply either.
  await expect(page.getByRole("switch", { name: "Fallback model" })).toHaveCount(0)
  await page.getByText(/^Not in use/).scrollIntoViewIfNeeded()
  await page.screenshot({ path: testInfo.outputPath("model-not-in-use-duo.png") })

  await picker(page).tap()
  await sheet(page)
    .getByRole("radio", { name: /^gpt-4o\s*openai$/ })
    .tap()
  await expect(page.getByText(/^Not in use/)).toHaveCount(0)
  await expect(page.locator(".arco-message")).toContainText("NewsFlux server")
  await expect(page.getByRole("switch", { name: "Fallback model" })).toBeVisible()
  expect(await setting(page, "aiSummaryEngine")).toBe("server")
  expect(await setting(page, "aiSummaryModel")).toBe("gw-d1000000001")
  await page.context().close()
})

test("MODEL_SHEET Automatic says when the server has no default model", async ({ browser }) => {
  const page = await openSettings(browser, "catalog=d1-no-default&primary=auto")
  await expect(
    page.getByText("This server has no automatic model. Choose one from the list."),
  ).toBeVisible()
  await page.context().close()
})
