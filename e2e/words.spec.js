import { cards } from "./support/app.js"
import { expect, test } from "./support/fixtures.js"

/*
 * WORDS — the order of a story's menu, and the Sources table, which stays a table when it is laid
 * out as rows. The words themselves are held by src/utils/words.test.js.
 */

const OPEN_DUO = { width: 951, height: 669, touch: true }
const CLOSED_DUO = { width: 466, height: 678, touch: true }

test("WORDS-2: the story's menu starts with Mark, Save and Open original", async ({ openApp }) => {
  const { page } = await openApp({
    path: "/all",
    ...CLOSED_DUO,
    settings: { articleListLayout: "editorial", showStatus: "all", themeMode: "dark" },
  })
  const row = cards(page).first()
  const bounds = await row.boundingBox()
  const press = {
    bubbles: true,
    cancelable: true,
    clientX: bounds.x + 150,
    clientY: bounds.y + 60,
    isPrimary: true,
    pointerId: 1,
    pointerType: "touch",
  }
  await row.dispatchEvent("pointerdown", press)
  const menu = page.locator(".mobile-action-menu").filter({ visible: true })
  await expect(menu).toBeVisible()
  await row.dispatchEvent("pointerup", press)

  const texts = await menu.getByRole("menuitem").allInnerTexts()
  const names = texts.map((name) => name.trim())
  expect(names[0]).toMatch(/^Mark as (?:read|unread)$/u)
  expect(names[1]).toMatch(/^(?:Save|Remove from Saved)$/u)
  expect(names[2]).toBe("Open original")
  if (names.includes("Why is this large?")) {
    expect(names.at(-1)).toBe("Why is this large?")
  }
})

const sourcesTableRoles = async ({ openApp }) => {
  const { page } = await openApp({ path: "/settings", ...OPEN_DUO })
  await page.locator('[data-settings-tab-key="feeds"]').click()

  const table = page.getByRole("table")
  await expect(table).toBeVisible()
  await expect(table.getByRole("rowgroup")).toHaveCount(2)
  await expect(table.getByRole("columnheader").first()).toBeAttached()
  const row = table.getByRole("row").nth(1)
  await expect(row.getByRole("cell").first()).toBeAttached()
  // Written in the markup: what a browser infers from the tags is lost with display:block or grid.
  await expect(table).toHaveAttribute("role", "table")
  for (const [selector, role] of [
    ["thead", "rowgroup"],
    ["tbody", "rowgroup"],
    ["thead tr", "row"],
    ["tbody tr", "row"],
    ["th", "columnheader"],
    ["tbody td", "cell"],
  ]) {
    const elements = page.locator(`.feed-table ${selector}`)
    await expect(elements.first()).toBeAttached()
    const roles = await elements.evaluateAll((all) => all.map((element) => element.role))
    expect(new Set(roles)).toEqual(new Set([role]))
  }
}

test("WORDS-3: the Sources table keeps its roles on the open Duo @webkit", sourcesTableRoles)

test("WORDS-4: the Sources table keeps its roles on the open Duo in Chromium", sourcesTableRoles)
