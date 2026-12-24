import { expect, test } from "./support/fixtures.js"

/*
 * NF-0502 explicit source and category preference, kept on the device (NF-0501).
 *
 * "More" and "Less" in Home tools stay until the reader changes them, each account with its own.
 * Every kept choice is listed with a button that clears it. They rank Essentials only: the lists stay
 * in order of time, and nothing about them is ever sent to the server.
 */

test.use({ essentials: true })

const SETTINGS = { markReadBy: "manually", themeMode: "dark" }
const STORE = "home-preferences-v1"
const NOTE = "These apply to Essentials only. They stay on this device until you change them."

const openTools = async (page) => {
  await page.getByRole("button", { name: "Home tools" }).click()
  const tools = page.getByRole("dialog", { name: "Home tools" })
  await expect(tools).toBeVisible()
  return tools
}
const saved = (tools) => tools.getByRole("list", { name: "Saved choices" })
const savedRow = (tools, name) => saved(tools).getByRole("listitem").filter({ hasText: name })
const pick = async (tools, picker, name, action) => {
  const select = tools.getByLabel(picker)
  await expect(select.locator("option", { hasText: name })).toHaveCount(1)
  await select.selectOption({ label: name })
  await tools.getByRole("button", { name: action }).click()
}
const stored = (page) => page.evaluate((name) => JSON.parse(localStorage.getItem(name)), STORE)
const lead = (page) => page.locator("li.home-essentials-item").first()
const listTitles = async (page) => {
  await expect(page.locator(".article-entry-title").first()).toBeVisible()
  const titles = await page.locator(".article-entry-title").allTextContents()
  return titles.slice(0, 6)
}

for (const [id, width, height] of [
  ["NF-0502-1-420", 420, 912],
  ["NF-0502-1-466", 466, 678],
  ["NF-0502-1-951", 951, 669],
]) {
  test(`${id}: a choice in Home tools is kept, listed and cleared one by one`, async ({
    openApp,
    mock,
  }) => {
    const { page, context, errors } = await openApp({
      path: null,
      width,
      height,
      touch: true,
      settings: SETTINGS,
    })
    if (width === 951) {
      // The Duo open: two halves with the hinge between them.
      await context.addInitScript(() => {
        Object.defineProperty(globalThis, "viewport", {
          configurable: true,
          value: {
            segments: [new DOMRect(0, 0, 460, innerHeight), new DOMRect(491, 0, 460, innerHeight)],
          },
        })
      })
    }
    await page.goto("/")
    let tools = await openTools(page)
    await expect(tools.getByText(NOTE)).toBeVisible()
    await expect(saved(tools)).toHaveCount(0)
    await expect(tools.getByRole("button", { name: "Reset preferences" })).toBeDisabled()

    await pick(tools, "Source preference", "Theta Lab", "More from this source")
    await pick(tools, "Category preference", "Mundo", "Less from this category")
    await expect(savedRow(tools, "Theta Lab")).toContainText("More from this source")
    await expect(savedRow(tools, "Mundo")).toContainText("Less from this category")
    // Choosing a preference does not narrow Essentials to that source.
    await expect(tools.getByLabel("Focus on source")).toHaveValue("")

    for (const row of await saved(tools).getByRole("listitem").all()) {
      await row.scrollIntoViewIfNeeded()
      const [name, button, sheet] = [
        await row.locator("span").first().boundingBox(),
        await row.getByRole("button").boundingBox(),
        await tools.boundingBox(),
      ]
      expect(button.height).toBeGreaterThanOrEqual(44)
      expect(button.width).toBeGreaterThanOrEqual(44)
      expect(name.x + name.width).toBeLessThanOrEqual(button.x)
      expect(button.x + button.width).toBeLessThanOrEqual(sheet.x + sheet.width)
      if (width === 951) {
        expect(name.x).toBeGreaterThan(491)
      }
    }

    // Kept over a reload, with the pickers empty again and nothing to undo.
    await page.reload()
    tools = await openTools(page)
    await expect(saved(tools).getByRole("listitem")).toHaveCount(2)
    const undo = tools.getByRole("button", { name: "Undo last change" })
    await expect(undo).toBeDisabled()
    await expect(tools.getByLabel("Source preference")).toHaveValue("")
    await tools.getByLabel("Source preference").selectOption({ label: "Theta Lab" })
    await expect(tools.getByRole("button", { name: "More from this source" })).toHaveAttribute(
      "aria-pressed",
      "true",
    )

    await tools.getByRole("button", { name: "Clear choice: Theta Lab" }).tap()
    await expect(savedRow(tools, "Theta Lab")).toHaveCount(0)
    await expect(undo).toBeFocused()
    await undo.tap()
    await expect(savedRow(tools, "Theta Lab")).toContainText("More from this source")
    await tools.getByRole("button", { name: "Clear choice: Theta Lab" }).tap()

    await page.reload()
    tools = await openTools(page)
    await expect(saved(tools).getByRole("listitem")).toHaveCount(1)
    const reset = tools.getByRole("button", { name: "Reset preferences" })
    await reset.tap()
    await expect(saved(tools)).toHaveCount(0)
    await expect(undo).toBeFocused()
    await undo.tap()
    await expect(saved(tools).getByRole("listitem")).toHaveCount(1)
    await reset.tap()
    await expect(saved(tools)).toHaveCount(0)
    await page.reload()
    tools = await openTools(page)
    await expect(tools.getByText(NOTE)).toBeVisible()
    await expect(saved(tools)).toHaveCount(0)

    expect(await mock.mutations()).toEqual([])
    expect(errors).toEqual([])
  })
}

test("NF-0502-2: a kept choice orders Essentials only, and is never sent", async ({
  openApp,
  mock,
}) => {
  const { page, errors } = await openApp({
    path: "/all",
    width: 420,
    height: 912,
    touch: true,
    settings: SETTINGS,
  })
  const before = await listTitles(page)

  await page.goto("/")
  await expect(lead(page)).toBeVisible()
  const first = await lead(page).textContent()
  const chosen = ["Alfa Tech", "Theta Lab"].find((name) => !first.includes(name))
  let tools = await openTools(page)
  await page.waitForLoadState("networkidle")
  const requests = []
  page.on("request", (request) => requests.push(`${request.method()} ${request.url()}`))
  await pick(tools, "Source preference", chosen, "More from this source")
  await expect(lead(page)).toContainText(chosen)
  await tools.getByRole("button", { name: `Clear choice: ${chosen}` }).tap()
  await expect(lead(page)).not.toContainText(chosen)
  await tools.getByRole("button", { name: "Undo last change" }).tap()
  await expect(lead(page)).toContainText(chosen)
  await page.waitForLoadState("networkidle")
  // Images of the stories may load again; the app itself asks for nothing.
  expect(requests.filter((request) => !/^GET .*\/(?:img|icons?)\//u.test(request))).toEqual([])
  await page.reload()
  await expect(lead(page)).toContainText(chosen)

  tools = await openTools(page)
  await pick(tools, "Source preference", chosen, "Less from this source")
  await expect(lead(page)).not.toContainText(chosen)

  // Only ids and the direction are written down.
  const { accounts } = await stored(page)
  expect(accounts).toHaveLength(1)
  expect(Object.values(accounts[0].preferences.sources)).toEqual([-1])
  expect(JSON.stringify(accounts[0].preferences)).not.toContain(chosen)

  await page.goto("/all")
  expect(await listTitles(page)).toEqual(before)
  expect(await mock.mutations()).toEqual([])
  expect(errors).toEqual([])
})

test("NF-0502-3: the choices of another account are neither shown nor touched", async ({
  openApp,
}) => {
  const other = {
    key: JSON.stringify(["https://other.example", 1]),
    preferences: { sources: { 8: 1 }, categories: {} },
  }
  const { page, errors } = await openApp({
    path: null,
    width: 416,
    height: 657,
    touch: true,
    settings: SETTINGS,
  })
  await page.addInitScript(
    ([name, value]) => {
      if (localStorage.getItem(name) === null) {
        localStorage.setItem(name, value)
      }
    },
    [STORE, JSON.stringify({ version: 1, accounts: [other] })],
  )
  await page.goto("/")
  const tools = await openTools(page)
  await expect(tools.getByText(NOTE)).toBeVisible()
  await expect(saved(tools)).toHaveCount(0)
  await pick(tools, "Source preference", "Alfa Tech", "Less from this source")
  await expect(saved(tools).getByRole("listitem")).toHaveCount(1)
  await tools.getByRole("button", { name: "Reset preferences" }).tap()
  await expect(saved(tools)).toHaveCount(0)
  expect(await stored(page)).toEqual({ version: 1, accounts: [other] })

  // Signing out keeps the choices on this device, each with its account.
  await tools.getByRole("button", { name: "Undo last change" }).tap()
  await expect(saved(tools).getByRole("listitem")).toHaveCount(1)
  const kept = await stored(page)
  expect(kept.accounts).toHaveLength(2)
  await page.keyboard.press("Escape")
  await expect(tools).toBeHidden()
  await page.getByTestId("compact-nav-sources").tap()
  await page.getByRole("button", { name: "User menu" }).tap()
  await page.getByRole("menuitem", { name: "Logout" }).tap()
  await page.getByRole("dialog", { name: "Confirm logout" }).getByRole("button").last().tap()
  await expect(page).toHaveURL(/\/login/u)
  expect(await stored(page)).toEqual(kept)
  expect(errors).toEqual([])
})

test("NF-0502-4: when the device refuses to write, the choice is not shown as kept", async ({
  openApp,
}) => {
  const { page, errors } = await openApp({
    width: 420,
    height: 912,
    touch: true,
    settings: SETTINGS,
  })
  const tools = await openTools(page)
  // Fill the storage of the page down to the last character.
  await page.evaluate(() => {
    for (let size = 2 ** 22; size >= 1; size = Math.floor(size / 2)) {
      try {
        for (let index = 0; ; index += 1) {
          localStorage.setItem(`filler-${size}-${index}`, "x".repeat(size))
        }
      } catch {
        // This size no longer fits: go on with half of it.
      }
    }
  })
  await pick(tools, "Source preference", "Alfa Tech", "More from this source")
  await expect(page.getByText("Your choice could not be saved on this device.")).toBeVisible()
  await expect(saved(tools)).toHaveCount(0)
  expect(errors).toEqual([])
})
