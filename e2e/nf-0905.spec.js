import { expect, test } from "./support/fixtures.js"
import { paintedContrast } from "./support/painted-contrast.js"

test.use({ essentials: true })

const reason = "You open more of the stories you see from this source than from your other sources."
const label = "Move up the sources I open most"
const tools = (page) => page.getByRole("button", { name: "Home tools" })
const toggle = (page) => page.getByRole("switch", { name: label })
const titles = (page) => page.locator(".home-essentials-title")
const cards = (page) => page.locator(".home-essentials-item")
const source = (id) => ({
  feed_id: id,
  decayed_impressions: 100,
  decayed_opens: 80,
  decayed_read_to_end: 22,
  state: "preferred",
  weight: 1.3,
  affinity: 0.72,
})

const home = async (openApp, { open = false, learning = true } = {}) => {
  const { page } = await openApp({
    path: null,
    width: open ? 951 : 466,
    height: open ? 669 : 678,
    touch: true,
    provisionedApiKey: true,
  })
  // Seed only once so reload exercises the persisted switch.
  await page.addInitScript(
    ({ open, learning }) => {
      if (!localStorage.getItem("settings")) {
        localStorage.setItem(
          "settings",
          JSON.stringify({
            language: open ? "pt-BR" : "en-US",
            languageChosen: true,
            themeMode: "dark",
            learnFromReading: learning,
            homeQuietSourceDiversity: open,
            markReadBy: "manually",
          }),
        )
      }
      if (open) {
        Object.defineProperty(globalThis, "viewport", {
          configurable: true,
          value: {
            segments: [new DOMRect(0, 0, 460, innerHeight), new DOMRect(491, 0, 460, innerHeight)],
          },
        })
      }
    },
    { open, learning },
  )
  // Remove the independent favourites boost so the original order is reproducible.
  await page.route(
    (url) => url.pathname === "/v1/entries" && url.searchParams.get("starred") === "true",
    (route) => route.fulfill({ json: { total: 0, entries: [] } }),
  )
  const calls = []
  await page.route("**/api/reading-signals/**", async (route) => {
    const request = route.request()
    const { pathname } = new URL(request.url())
    calls.push(`${request.method()} ${pathname}`)
    // In the default fixture story 1 (feed 4) stays first, story 3 (feed 2) overtakes story 2.
    const json = pathname.endsWith("/affinity")
      ? { account_open_rate: 0.25, half_life_days: 30, sources: [source(4), source(2)] }
      : { status: "ok", accepted: 1 }
    await route.fulfill({ json })
  })
  await page.goto("/")
  await expect(titles(page)).toHaveCount(5)
  if (learning) {
    await expect(titles(page).nth(1)).toHaveText(/^Notícia 3:/)
  }
  return { page, calls }
}

test("NF-0905-REASON: only a card lifted by reading explains itself on the closed Duo", async ({
  openApp,
}, testInfo) => {
  const { page } = await home(openApp)
  await expect(titles(page).first()).toHaveText(/^Notícia 1:/)
  await expect(cards(page).first().locator("details")).toHaveCount(0)
  const why = cards(page).nth(1).locator("details")
  await expect(why.locator("p")).toBeHidden()
  await why.getByText("Why this story?").tap()
  await expect(why.locator("p")).toHaveText(reason)
  await expect(why.locator("p")).toBeVisible()
  await page.setViewportSize({ width: 420, height: 912 })
  await expect(why.locator("p")).toBeInViewport()
  await page.screenshot({
    path: testInfo.outputPath("reason.png"),
    scale: "css",
    animations: "disabled",
  })
  for (const part of ["summary", "p"]) {
    const contrast = await paintedContrast(page, `.home-balance-reason ${part}`)
    expect.soft(contrast, part).toBeGreaterThanOrEqual(4.5)
  }
})

test("NF-0905-SWITCH: restoring the unweighted order leaves learning and its data intact", async ({
  openApp,
}) => {
  const off = await home(openApp, { learning: false })
  const baseline = await titles(off.page).allTextContents()
  expect(baseline[0]).toMatch(/^Notícia 1:/)
  expect(baseline[2]).toMatch(/^Notícia 3:/)
  await tools(off.page).tap()
  await expect(off.page.locator(".home-tools-bridge")).toBeVisible()
  await expect(toggle(off.page)).toHaveCount(0)
  expect(off.calls).toEqual([])

  const { page, calls } = await home(openApp)
  expect(await titles(page).allTextContents()).not.toEqual(baseline)
  await tools(page).tap()
  await expect(toggle(page)).toBeChecked()
  await expect(toggle(page)).toHaveAccessibleDescription(
    "Only in Essentials. Sources you rarely open also move down. Turning it off keeps what was learned.",
  )
  await toggle(page).tap()
  await expect(toggle(page)).not.toBeChecked()
  await page.getByRole("button", { name: "Close", exact: true }).tap()
  await expect(titles(page)).toHaveText(baseline)
  await expect(cards(page).locator("details")).toHaveCount(0)
  const requests = () => calls.filter((call) => call.endsWith("/v1/affinity"))
  expect(requests()).toHaveLength(1)
  await page.reload()
  await expect(titles(page)).toHaveText(baseline)
  await expect(cards(page).locator("details")).toHaveCount(0)
  await tools(page).tap()
  await expect(toggle(page)).not.toBeChecked()
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem("settings")))).toMatchObject({
    learnFromReading: true,
    homeLearnedWeight: false,
  })
  expect(requests()).toHaveLength(1)
  expect(calls.filter((call) => call.startsWith("DELETE ") || call.endsWith("/reset"))).toEqual([])
})

const clearOfCrease = async (locator) => {
  await expect
    .poll(() =>
      locator.evaluate((node) => {
        const { left, right } = node.getBoundingClientRect()
        return right <= 467 || left >= 483
      }),
    )
    .toBe(true)
}
const touchTarget = async (locator) => {
  const size = await locator.evaluate((node) => {
    const rect = node.getBoundingClientRect()
    // Arco's small visual switch has a centred 44px hit area on touch screens.
    const before = getComputedStyle(node, "::before")
    return Math.min(
      Math.max(rect.width, Number.parseFloat(before.width) || 0),
      Math.max(rect.height, Number.parseFloat(before.height) || 0),
    )
  })
  expect(size).toBeGreaterThanOrEqual(44)
}

test("NF-0905-DUO-OPEN: the sheet and combined explanation stay on their page", async ({
  openApp,
}, testInfo) => {
  const { page } = await home(openApp, { open: true })
  await expect(page.locator(".app")).toHaveAttribute("data-book-fold", "segments")
  const why = cards(page).nth(1).locator("details")
  await expect(why).toHaveCount(1)
  const summary = why.locator("summary")
  await summary.tap()
  await expect(why.locator("p")).toHaveText(["Mais fontes representadas", /uma proporção maior/])
  await clearOfCrease(why)
  await touchTarget(summary)
  await page.getByRole("button", { name: "Ferramentas do Início" }).tap()
  const sheet = page.getByRole("dialog", { name: "Ferramentas do Início" })
  const weight = sheet.getByRole("switch", { name: "Subir as fontes que mais abro" })
  await expect(weight).toBeChecked()
  await sheet.locator(".home-tools-bridge-link").scrollIntoViewIfNeeded()
  await expect(weight).toBeInViewport()
  await clearOfCrease(sheet)
  await touchTarget(weight)
  await page.screenshot({
    path: testInfo.outputPath("tools.png"),
    scale: "css",
    animations: "disabled",
  })
})
