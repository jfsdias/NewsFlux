import { expect, test } from "./support/fixtures.js"

/*
 * The other sources button of a grouped story in the card GRID layout. On a wide touch pane
 * (a dual-screen phone opened in landscape) the grid shows three columns. The control belongs to its
 * card: the card keeps the full column width like its neighbours and the control sits inside it,
 * never beside it in the cell.
 */

const DUO_OPEN_LANDSCAPE = { width: 951, height: 669 }
const STORY_TITLE = "Invented grouped story"

const openGrid = (openApp, path) =>
  openApp({
    path,
    ...DUO_OPEN_LANDSCAPE,
    touch: true,
    settings: {
      articleListLayout: "card",
      removeDuplicates: "title",
      markReadBy: "manually",
      markReadOnScroll: false,
      showStatus: "all",
    },
  })

const box = (locator) => locator.evaluate((node) => node.getBoundingClientRect().toJSON())

test.describe("grouped story in the card grid", () => {
  test("DUP-GRID-1: a grouped card fills its column and its button sits within it", async ({
    openApp,
    mock,
  }) => {
    // Newest first across sources: the grouped story (two copies), then a unique neighbour.
    await mock.inject(1, { title: STORY_TITLE, feed: 2, age: 1 })
    await mock.inject(1, { title: STORY_TITLE, feed: 3, age: 2 })
    await mock.inject(1, { feed: 2, age: 3 })

    const { page } = await openGrid(openApp, "/all")
    const button = page.getByRole("button", { name: /^Also in .+ — Invented grouped story$/ })
    await expect(button).toBeVisible()

    const groupedCell = page.locator(".article-card-grid-cell").filter({ has: button })
    const row = page.locator(".article-card-grid-row").filter({ has: groupedCell })
    // Three tiles per row on the open dual screen (docs/design/list-views.md).
    await expect(row.locator(".article-card-grid-cell")).toHaveCount(3)
    const neighbourCell = row.locator(".article-card-grid-cell").filter({ hasNot: button }).first()

    const groupedCard = groupedCell.locator("a.article-entry")
    const neighbourCard = neighbourCell.locator("a.article-entry")
    const [grouped, neighbour, control] = await Promise.all([
      box(groupedCard),
      box(neighbourCard),
      box(button),
    ])

    // Same width as the neighbour without duplicates.
    expect(Math.abs(grouped.width - neighbour.width)).toBeLessThanOrEqual(2)

    // The button stays within the card's horizontal extent (never to its right) ...
    expect(control.left).toBeGreaterThanOrEqual(grouped.left - 1)
    expect(control.right).toBeLessThanOrEqual(grouped.right + 1)
    // ... and inside it, above the lower edge.
    expect(control.top).toBeGreaterThanOrEqual(grouped.top)
    expect(control.bottom).toBeLessThanOrEqual(grouped.bottom + 1)
  })
})
