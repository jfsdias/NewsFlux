/** The row "Outside the news" at the end of a list, of Home and of Catch up. */

export const AIR = { width: 420, height: 912, touch: true }
export const DUO_OPEN = { width: 951, height: 669, touch: true }
export const aside = (page) => page.getByTestId("aside-stories")
export const toggle = (page) => page.getByTestId("aside-toggle")
export const asideRow = (page, id) =>
  page.locator(".aside-story").filter({ has: page.locator(`a[data-entry-id="${id}"]`) })
export const badge = (page, id) =>
  page.locator(`[data-testid="not-news-badge"][data-entry-id="${id}"]`)
export const undo = (page) =>
  page.getByRole("button", { name: "Undo", exact: true, disabled: false })
