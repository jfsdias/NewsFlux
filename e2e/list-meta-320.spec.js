import { cards } from "./support/app.js"
import { expect, test } from "./support/fixtures.js"

/*
 * LIST-META-320 — on a narrow phone (320px wide, and 360px for headroom) the list header's meta
 * line ("N unread" plus "Updated …") must render without being cut off and without overlapping
 * the header's buttons, in the dark and the light theme. The list/feed title is never truncated
 * with an ellipsis (owner rule): when the row runs out of space the title and the meta wrap to a
 * second line instead. The feed "Morning Lantern" (morning dataset) is long enough to squeeze the
 * header at both widths.
 */

const VIEWPORTS = [
  { label: "320", width: 320, height: 640 },
  { label: "360", width: 360, height: 640 },
]

const measureHeader = (page) =>
  /* eslint-disable unicorn/consistent-function-scoping -- helpers must live inside page.evaluate */
  page.evaluate(() => {
    const header = document.querySelector(".search-and-sort-bar-compact")
    const headerRect = header.getBoundingClientRect()
    const box = (element) => element.getBoundingClientRect().toJSON()

    const buttons = [...header.querySelectorAll(".list-header-row button")].map((button) => ({
      label: button.getAttribute("aria-label") ?? button.textContent.trim(),
      rect: box(button),
    }))

    const metas = [...header.querySelectorAll(".list-header-meta")].map((meta) => {
      const rect = meta.getBoundingClientRect()
      const style = getComputedStyle(meta)
      return {
        className: meta.className,
        text: meta.textContent.trim(),
        visible: rect.width > 0 && rect.height > 0,
        rect: rect.toJSON(),
        scrollWidth: meta.scrollWidth,
        clientWidth: meta.clientWidth,
        textOverflow: style.textOverflow,
      }
    })

    const secondaryRow = header.querySelector(".list-header-row-secondary")
    const measureText = (element) =>
      element
        ? {
            rect: box(element),
            scrollWidth: element.scrollWidth,
            clientWidth: element.clientWidth,
            textOverflow: getComputedStyle(element).textOverflow,
            whiteSpace: getComputedStyle(element).whiteSpace,
          }
        : null

    return {
      viewportWidth: window.innerWidth,
      docScrollWidth: document.documentElement.scrollWidth,
      headerRect: headerRect.toJSON(),
      headerScrollWidth: header.scrollWidth,
      headerClientWidth: header.clientWidth,
      secondaryRow: secondaryRow
        ? {
            scrollWidth: secondaryRow.scrollWidth,
            clientWidth: secondaryRow.clientWidth,
            rect: box(secondaryRow),
          }
        : null,
      buttons,
      metas,
      title: measureText(header.querySelector(".list-header-name")),
      titleText: measureText(header.querySelector(".list-title-text")),
    }
  })
/* eslint-enable unicorn/consistent-function-scoping */

for (const scheme of ["light", "dark"]) {
  for (const { label, width, height } of VIEWPORTS) {
    test(`LIST-META-320-${label}-${scheme}: the meta line fits at ${label}px without being cut, without overlapping the header buttons, and the title never ellipsizes`, async ({
      mock,
      openApp,
    }) => {
      await mock.dataset("morning")
      const { page } = await openApp({
        path: "/feed/21",
        width,
        height,
        touch: true,
        settings: { showStatus: "unread", themeMode: scheme },
      })
      await expect(cards(page).first()).toBeVisible()

      const header = page.locator(".search-and-sort-bar-compact")
      const countMeta = header.locator(".list-header-meta:not(.list-header-updated)")
      await expect(countMeta).toHaveText(/^\d+ unread$/)
      // Beside the buttons there is no room for "Updated …" whole: its words give way.
      await expect(header.locator(".list-header-updated-full")).toBeHidden()

      const metrics = await measureHeader(page)

      // No horizontal overflow anywhere: the page and both header rows stay inside the viewport.
      expect(metrics.docScrollWidth).toBeLessThanOrEqual(metrics.viewportWidth)
      expect(metrics.headerScrollWidth).toBeLessThanOrEqual(metrics.headerClientWidth)
      expect(metrics.secondaryRow.scrollWidth).toBeLessThanOrEqual(metrics.secondaryRow.clientWidth)

      const { headerRect } = metrics
      for (const meta of metrics.metas.filter((meta) => meta.visible)) {
        // The meta element itself does not transborda (scrollWidth <= clientWidth) and is fully
        // inside the header box, so nothing is cut at the screen edge.
        expect(
          meta.scrollWidth,
          `${meta.className} (${meta.text}) scrollWidth ${meta.scrollWidth} > clientWidth ${meta.clientWidth}`,
        ).toBeLessThanOrEqual(meta.clientWidth)
        expect(
          meta.rect.right,
          `${meta.className} (${meta.text}) right ${meta.rect.right} beyond header right ${headerRect.right}`,
        ).toBeLessThanOrEqual(headerRect.right + 0.5)
        expect(
          meta.rect.left,
          `${meta.className} (${meta.text}) left ${meta.rect.left} before header left ${headerRect.left}`,
        ).toBeGreaterThanOrEqual(headerRect.left - 0.5)

        // The meta never overlaps a header control (title, search, options menu).
        for (const button of metrics.buttons) {
          const overlap =
            meta.rect.left < button.rect.right - 0.5 &&
            button.rect.left < meta.rect.right - 0.5 &&
            meta.rect.top < button.rect.bottom - 0.5 &&
            button.rect.top < meta.rect.bottom - 0.5
          expect(
            overlap,
            `${meta.className} (${meta.text}) overlaps header button "${button.label}"`,
          ).toBe(false)
        }
      }

      // Owner rule: the list/feed title is never truncated with an ellipsis. It may wrap, but
      // neither the title element nor its text may carry an active ellipsis.
      for (const [name, title] of [
        [".list-header-name", metrics.title],
        [".list-title-text", metrics.titleText],
      ]) {
        expect(title.textOverflow, `${name} text-overflow is ${title.textOverflow}`).not.toBe(
          "ellipsis",
        )
        expect(
          title.scrollWidth,
          `${name} scrollWidth ${title.scrollWidth} > clientWidth ${title.clientWidth} (truncated)`,
        ).toBeLessThanOrEqual(title.clientWidth)
      }

      // The count stays visible at this width (the secondary "Updated …" text may wrap or hide,
      // but never the unread count).
      const count = metrics.metas.find(
        (meta) => !meta.className.includes("list-header-updated") && meta.visible,
      )
      expect(count?.text, "the unread count meta is visible").toMatch(/^\d+ unread$/)
    })
  }
}
