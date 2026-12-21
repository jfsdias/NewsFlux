import { cards, entryIds } from "./support/app.js"
import { expect, test } from "./support/fixtures.js"

/**
 * OWNER-MARK-1..4 — the owner's own clickbait marks, local only (never sent to Miniflux).
 *
 * The synthetic Miniflux serves `/__e2e/triage` (feed 90 "Grande Portal", 63 entries: 5 model
 * clickbait titles 5007-5011, legitimate fillers 5019+, repeats, one uncertain-band entry).
 * Marks live in one versioned localStorage map (`owner-marks:v1`, entryId -> mark), feed the
 * prominence score (`ownerMark`) and the per-feed threshold, and migrate the old
 * `feed-triage:not-clickbait-entries` set into the new map.
 *
 * OWNER-MARK-1: multi-select -> mark 2 entries clickbait -> badges shown, layout of the open
 *   page unchanged + Undo (badges gone) + after a reload the marked former lead is no longer
 *   the lead. OWNER-MARK-2: the card ⋯ menu "Not clickbait" removes a model badge (Undo brings
 *   it back). OWNER-MARK-3: a "clickbait" mark survives a reload. OWNER-MARK-4: the legacy
 *   not-clickbait set + dismiss counters migrate into `owner-marks:v1`.
 */

const SETTINGS = {
  removeDuplicates: "none",
  markReadBy: "manually",
  markReadOnScroll: false,
  showStatus: "all",
}

const BAIT = [5007, 5008, 5009, 5010, 5011]

const seedTriage = async (mock) => {
  await fetch(`${mock.url}/__e2e/triage`).then((r) => r.json())
}

const openTriage = async (openApp, options = {}) => {
  const { settings, ...rest } = options
  // Tall viewport so the virtualized list renders every row (counts are then exact).
  const app = await openApp({
    path: "/feed/90",
    width: 884,
    height: 12_000,
    settings: { ...SETTINGS, ...settings },
    ...rest,
  })
  await expect(cards(app.page).first()).toBeVisible()
  return app
}

const badges = (page) => page.locator('[data-testid="clickbait-badge"]')
const badgeFor = (page, entryId) =>
  page.locator(`[data-testid="clickbait-badge"][data-entry-id="${entryId}"]`)
const cardFor = (page, entryId) => page.locator(`a.article-entry[data-entry-id="${entryId}"]`)
const leadWith = (page, entryId) =>
  page.locator(`[data-editorial-module="lead"] a.article-entry[data-entry-id="${entryId}"]`)
const checkboxFor = (page, entryId) =>
  page.locator(`input[data-bulk-entry-checkbox][data-bulk-entry-id="${entryId}"]`)
const undoButton = (page) => page.getByRole("button", { name: "Undo", exact: true })
const ownerMarksInStorage = (page) =>
  page.evaluate(() => JSON.parse(localStorage.getItem("owner-marks:v1") || "null"))

const waitForTriage = async (page, badgeCount = BAIT.length) => {
  await expect(page.locator('[data-testid="repeated-toggle"]').first()).toBeVisible()
  await expect(badges(page)).toHaveCount(badgeCount)
}

// The card ⋯ button only takes pointer events once the card is hovered/focused.
const openCardMenu = async (page, entryId) => {
  await cardFor(page, entryId).focus()
  const quickActions = page
    .locator(`div.article-entry-card-shell:has(a.article-entry[data-entry-id="${entryId}"])`)
    .locator(".card-quick-actions")
  await expect(quickActions).toBeVisible()
  await quickActions.click()
}

// Waits until the set of lead modules stops changing (the prominence seal settles).
const settleLeadId = async (page) => {
  let previous = ""
  for (let attempt = 0; attempt < 50; attempt += 1) {
    const current = await page
      .locator('[data-editorial-module="lead"] a.article-entry')
      .evaluateAll((elements) => elements.map((element) => element.dataset.entryId).join(","))
    if (current !== "" && current === previous) {
      break
    }
    previous = current
    await page.waitForTimeout(100)
  }
  return Number(previous.split(",", 1)[0])
}

test.describe("Owner marks (OWNER-MARK)", () => {
  test("OWNER-MARK-1: multi-select marks 2 entries clickbait — badges, layout unchanged — Undo — reload disqualifies the lead", async ({
    openApp,
    mock,
  }) => {
    await seedTriage(mock)
    const { page } = await openTriage(openApp, { settings: { articleListLayout: "editorial" } })
    await waitForTriage(page)

    // The current lead of the first block, plus one other non-badged visible entry, get selected.
    const leadId = await settleLeadId(page)
    await expect(leadWith(page, leadId)).toHaveCount(1)
    const visibleIds = await entryIds(page)
    const otherId = visibleIds.find((id) => id !== leadId && !BAIT.includes(id))
    await expect(badgeFor(page, otherId)).toHaveCount(0)

    await page.getByRole("button", { name: "Select", exact: true }).click()
    await checkboxFor(page, leadId).check()
    await checkboxFor(page, otherId).check()
    await page.getByTestId("selection-mark-clickbait").click()

    // Both entries are badged at once (owner mark wins over the model), but the layout of the
    // open page is NOT recomputed: the former lead still leads its block.
    await expect(badgeFor(page, leadId)).toBeVisible()
    await expect(badgeFor(page, otherId)).toBeVisible()
    await expect(leadWith(page, leadId)).toHaveCount(1)
    // The bulk action exits selection mode like the other bulk actions.
    await expect(page.getByRole("button", { name: "Select", exact: true })).toBeVisible()
    // Toast with Undo (~4 s), no confirm dialog; nothing was sent to the server.
    await expect(page.getByText("2 marked as clickbait/propaganda")).toBeVisible()
    await expect(undoButton(page)).toBeVisible()
    expect(await mock.mutations()).toEqual([])
    expect(await mock.readIds()).toEqual([])

    // Undo only restores the mark records: badges gone, the open page's layout still unchanged.
    await undoButton(page).click()
    await expect(badgeFor(page, leadId)).toHaveCount(0)
    await expect(badgeFor(page, otherId)).toHaveCount(0)
    await expect(leadWith(page, leadId)).toHaveCount(1)
    await expect(badges(page)).toHaveCount(BAIT.length)
    expect(await mock.mutations()).toEqual([])

    // Mark both again and reload: the marks take effect at the next seal, so the clickbait-marked
    // former lead is no longer the lead (and the badges persist in the versioned map).
    await page.getByRole("button", { name: "Select", exact: true }).click()
    await checkboxFor(page, leadId).check()
    await checkboxFor(page, otherId).check()
    await page.getByTestId("selection-mark-clickbait").click()
    await expect(badgeFor(page, leadId)).toBeVisible()
    await page.reload()
    await expect(cards(page).first()).toBeVisible()
    await waitForTriage(page, BAIT.length + 2)
    await expect(badgeFor(page, leadId)).toBeVisible()
    await expect(badgeFor(page, otherId)).toBeVisible()
    await expect(leadWith(page, leadId)).toHaveCount(0)
    const stored = await ownerMarksInStorage(page)
    expect(stored.marks[String(leadId)].mark).toBe("clickbait")
    expect(stored.marks[String(otherId)].mark).toBe("clickbait")
    expect(await mock.mutations()).toEqual([])
  })

  test("OWNER-MARK-2: the card ⋯ menu 'Not clickbait' removes a model badge; Undo brings it back", async ({
    openApp,
    mock,
  }) => {
    await seedTriage(mock)
    const { page } = await openTriage(openApp, { settings: { articleListLayout: "card" } })
    await waitForTriage(page)

    // Open the ⋯ quick-actions of a badged card and mark it "not clickbait".
    await openCardMenu(page, BAIT[0])
    const action = page.getByRole("menuitem", { name: "Not clickbait" })
    await expect(action).toBeVisible()
    await action.click()

    await expect(badgeFor(page, BAIT[0])).toHaveCount(0)
    await expect(badges(page)).toHaveCount(BAIT.length - 1)
    await expect(page.getByText("Marked as not clickbait")).toBeVisible()
    // The mark is stored locally under the versioned key.
    const stored = await ownerMarksInStorage(page)
    expect(stored.marks[String(BAIT[0])].mark).toBe("not-clickbait")
    expect(stored.marks[String(BAIT[0])].feedId).toBe("90")
    // Local only: nothing goes to Miniflux.
    expect(await mock.mutations()).toEqual([])

    // Undo restores the model badge.
    await undoButton(page).click()
    await expect(badgeFor(page, BAIT[0])).toBeVisible()
    await expect(badges(page)).toHaveCount(BAIT.length)
    const afterUndo = await ownerMarksInStorage(page)
    expect(afterUndo.marks[String(BAIT[0])]).toBeUndefined()
  })

  test("OWNER-MARK-3: a 'clickbait' mark on a non-badged story badges it and survives a reload", async ({
    openApp,
    mock,
  }) => {
    await seedTriage(mock)
    const { page } = await openTriage(openApp, { settings: { articleListLayout: "card" } })
    await waitForTriage(page)
    const target = 5019 // a filler the model does not badge
    await expect(badgeFor(page, target)).toHaveCount(0)

    await openCardMenu(page, target)
    await page.getByRole("menuitem", { name: "Mark as clickbait/propaganda" }).click()

    await expect(badgeFor(page, target)).toBeVisible()
    await expect(page.getByText("Marked as clickbait/propaganda")).toBeVisible()
    // Marking clickbait does not mark read and does not hide the story.
    await expect(cardFor(page, target)).toBeVisible()
    expect(await mock.readIds()).toEqual([])
    expect(await mock.mutations()).toEqual([])

    // The mark survives a reload (versioned localStorage map).
    await page.reload()
    await expect(cards(page).first()).toBeVisible()
    await waitForTriage(page, BAIT.length + 1)
    await expect(badgeFor(page, target)).toBeVisible()
    const stored = await ownerMarksInStorage(page)
    expect(stored.marks[String(target)].mark).toBe("clickbait")
  })

  test("OWNER-MARK-4: the legacy not-clickbait set and dismiss counters migrate into owner-marks:v1", async ({
    openApp,
    mock,
  }) => {
    await seedTriage(mock)
    const { page } = await openApp({
      path: null,
      width: 884,
      height: 12_000,
      settings: SETTINGS,
    })
    // Seed the PRE-owner-marks local feedback before the app bundle evaluates.
    await page.addInitScript(
      ([entriesKey, entries, dismissKey, dismissCount]) => {
        localStorage.setItem(entriesKey, JSON.stringify(entries))
        localStorage.setItem(dismissKey, dismissCount)
      },
      ["feed-triage:not-clickbait-entries", [BAIT[0]], "feed-triage:dismissed:90", "3"],
    )
    await page.goto("/feed/90")
    await expect(cards(page).first()).toBeVisible()
    await expect(page.locator('[data-testid="repeated-toggle"]').first()).toBeVisible()

    // The migrated mark clears that entry's model badge; the other four stay badged.
    await expect(badges(page)).toHaveCount(BAIT.length - 1)
    await expect(badgeFor(page, BAIT[0])).toHaveCount(0)

    const stored = await ownerMarksInStorage(page)
    expect(stored.version).toBe(1)
    expect(stored.marks[String(BAIT[0])].mark).toBe("not-clickbait")
    expect(stored.legacyDismissals["90"]).toBe(3)
    // The legacy keys are gone after the migration.
    const legacyLeft = await page.evaluate(() => ({
      entries: localStorage.getItem("feed-triage:not-clickbait-entries"),
      dismissed: localStorage.getItem("feed-triage:dismissed:90"),
    }))
    expect(legacyLeft.entries).toBeNull()
    expect(legacyLeft.dismissed).toBeNull()
    expect(await mock.mutations()).toEqual([])
  })
})
