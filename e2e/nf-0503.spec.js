import { expect, test } from "./support/fixtures.js"

test.use({ essentials: true })

// Duo closed, as in duo-closed-nav.spec.js.
const home = async (openApp) => {
  const { page } = await openApp({
    path: "/",
    width: 466,
    height: 678,
    touch: true,
    settings: { themeMode: "dark", markReadBy: "manually" },
  })
  const tools = page.getByRole("button", { name: "Home tools" })
  const toggle = page.getByRole("switch", { name: "Balance sources" })
  const close = page.getByRole("button", { name: "Close", exact: true })
  await expect(tools).toBeVisible()
  return { page, tools, toggle, close }
}

test("NF-0503-BALANCE: opt in by touch on dark Duo closed", async ({ openApp }) => {
  const { page, tools, toggle, close } = await home(openApp)
  await tools.tap()
  await expect(toggle).not.toBeChecked()
  await expect(page.getByText("Give less frequent sources a chance to appear.")).toBeVisible()
  await toggle.tap()
  await expect(toggle).toBeChecked()
  await close.tap()
  expect(
    await page.evaluate(
      () => JSON.parse(localStorage.getItem("settings")).homeQuietSourceDiversity,
    ),
  ).toBe(true)
  await tools.tap()
  await expect(toggle).toBeChecked()
})

test("NF-0503-EXPLAIN-UNDO: disclose a reason and undo a change", async ({ openApp }) => {
  const { page, tools, toggle, close } = await home(openApp)
  await tools.tap()
  await toggle.tap()
  await page.getByRole("button", { name: "Undo", exact: true }).tap()
  await expect(toggle).not.toBeChecked()
  await toggle.tap()
  await close.tap()
  const reason = page.locator(".home-balance-reason").first()
  await expect(reason.locator("p")).toBeHidden()
  await reason.locator("summary").tap()
  await expect(reason.locator("p")).toHaveText(
    /One eligible story from this source|More sources represented/,
  )
})

test("NF-0503-CHRONOLOGY-NO-WRITES: All retains order without mutations", async ({ openApp }) => {
  const { page, tools, toggle, close } = await home(openApp)
  const writes = []
  await page.route("**/v1/**", (route) => {
    const method = route.request().method()
    if (["GET", "HEAD", "OPTIONS"].includes(method)) {
      return route.continue()
    }
    writes.push(method)
    return route.abort()
  })
  const all = async () => {
    await page.getByTestId("compact-nav-all").tap()
    const rows = page.locator("a.article-entry[data-entry-id]")
    await expect(page).toHaveURL(/\/all$/)
    await expect(rows.nth(4)).toBeVisible()
    return rows.evaluateAll((nodes) => nodes.slice(0, 5).map((node) => node.dataset.entryId))
  }
  const before = await all()
  await page.getByTestId("compact-nav-home").tap()
  await tools.tap()
  await toggle.tap()
  await close.tap()
  expect(await all()).toEqual(before)
  expect(writes).toEqual([])
})
