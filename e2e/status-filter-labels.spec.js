import { cards } from "./support/app.js"
import { expect, test } from "./support/fixtures.js"

/*
 * STATUS-LABELS — on a source list, the status filter (Starred | Unread | All) is a row of pills
 * (docs/design/list-views.md): the selected pill shows its icon and its label in full, the others
 * are 44px round icon buttons that keep their names for assistive tech. The Duo held portrait (669
 * wide, MEDIUM) shows it under the list title; one Duo screen (466 wide, COMPACT) in the list
 * header. (Before the list views redesign every label was painted; only the selected one is now.)
 */

const LABELS = ["Starred", "Unread", "All"]
const VIEWPORTS = [
  { id: "669", width: 669, height: 951 },
  { id: "466", width: 466, height: 678 },
]

// For each pill: its accessible label, whether that label is painted, and whether it is clipped.
const pillMetrics = (group) =>
  group.locator("label.arco-radio-button").evaluateAll((pills) =>
    pills.map((pill) => {
      const label = pill.querySelector("[data-pill-label]")
      const bounds = pill.getBoundingClientRect()
      const painted = (label?.getBoundingClientRect().width ?? 0) > 1
      return {
        text: label?.textContent ?? "",
        painted,
        // Only a painted label can be clipped; the others are visually hidden on purpose.
        clipped: painted
          ? pill.scrollWidth > pill.clientWidth || label.scrollWidth > label.clientWidth + 1
          : null,
        target: bounds.width >= 44 && bounds.height >= 44,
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
      const radio = group.getByRole("radio", { name: selected })
      await radio.locator("xpath=ancestor::label[1]").tap()
      await expect(radio).toBeChecked()
      await expect
        .poll(() => pillMetrics(group), { message: `${selected} selected` })
        .toEqual(
          LABELS.map((text) => ({
            text,
            painted: text === selected,
            clipped: text === selected ? false : null,
            target: true,
          })),
        )
      // The group holds all three pills without scrolling.
      expect(await group.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true)
    }
  })
}
