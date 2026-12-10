import { cards } from "./support/app.js"
import { expect, test } from "./support/fixtures.js"

/*
 * STATUS-LABELS — on a source list, the status filter (Starred | Unread | All) shows every label in
 * full whichever segment is selected. The Duo held portrait (669 wide, MEDIUM, rail) shows it in
 * the floating footer; one Duo screen (466 wide, COMPACT) shows it in the list header.
 */

const LABELS = ["Starred", "Unread", "All"]
const VIEWPORTS = [
  { id: "669", width: 669, height: 951 },
  { id: "466", width: 466, height: 678 },
]

// For each segment: its visible text and whether the text or the segment itself is clipped.
const segmentMetrics = (group) =>
  group.locator("label.arco-radio-button").evaluateAll((segments) =>
    segments.map((segment) => {
      const label = segment.querySelector(".entry-panel-filter-label, .list-status-segmented-label")
      return {
        text: label?.textContent ?? "",
        clipped: segment.scrollWidth > segment.clientWidth || label.scrollWidth > label.clientWidth,
      }
    }),
  )

for (const viewport of VIEWPORTS) {
  test(`STATUS-LABELS-1-${viewport.id}: portrait source list shows Starred, Unread and All in full`, async ({
    openApp,
  }) => {
    const { page } = await openApp({
      path: "/feed/1",
      width: viewport.width,
      height: viewport.height,
      touch: true,
      settings: { showStatus: "unread", themeMode: "dark" },
    })
    await expect(cards(page).first()).toBeVisible()
    const group = page.getByRole("radiogroup", { name: "Filter articles by status" })
    await expect(group).toBeVisible()

    for (const selected of ["Unread", "All", "Starred"]) {
      await group.getByText(selected, { exact: true }).tap()
      await expect(group.getByRole("radio", { name: selected })).toBeChecked()
      await expect
        .poll(() => segmentMetrics(group), { message: `${selected} selected` })
        .toEqual(LABELS.map((text) => ({ text, clipped: false })))
      // The group clips its overflow, so it must hold all three segments too.
      expect(await group.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true)
    }
  })
}
