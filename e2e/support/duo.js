import { expect } from "@playwright/test"

/* The iPhone Duo in the browser tests: its two postures, the panes of an open story and the crease. */

const FOLD = 951 / 2
export const IPHONE_UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 26_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.2 Mobile/15E148 Safari/604.1"
export const LANDSCAPE = { width: 951, height: 669 }
export const PORTRAIT = { width: 669, height: 951 }
export const RESIZE_LOOP = "ResizeObserver loop completed with undelivered notifications."

export const reader = (page) => page.locator(".article-container")
export const home = (page) => page.locator(".entry-col")
export const fullScreen = (page) => reader(page).getByRole("button", { name: "Full screen" })
export const splitView = (page) => reader(page).getByRole("button", { name: "Split view" })
export const box = (locator) => locator.evaluate((node) => node.getBoundingClientRect().toJSON())

export const expectSplit = async (page) => {
  await expect(reader(page)).toHaveClass(/article-container-docked/)
  await expect(home(page)).not.toHaveAttribute("inert", /.*/)
  const left = await box(home(page))
  const right = await box(reader(page))
  expect(Math.abs(left.right - FOLD)).toBeLessThanOrEqual(1)
  expect(Math.abs(right.left - FOLD)).toBeLessThanOrEqual(1)
  expect(right.right).toBe(LANDSCAPE.width)
}

export const expectFullSize = async (page, { width, height }) => {
  await expect(reader(page)).toHaveClass(/article-container-full-size/)
  await expect(home(page)).toHaveAttribute("inert", /.*/)
  expect(await box(reader(page))).toMatchObject({ left: 0, top: 0, width, height })
}

/** Texts and controls on show that enter the band, once cut to what their clipping ancestors show. */
export const inBand = (page, selector, [from, to], { controlsOnly = false } = {}) =>
  page.locator(selector).evaluateAll(
    (roots, band) => {
      const found = []
      for (const node of roots.flatMap((root) => [...root.querySelectorAll("*")])) {
        // The headline and the links of the text are text.
        const isControl =
          node.matches("a[href], button, input, [role=button]") &&
          !(band.controlsOnly && node.matches("h1 a, .article-body a"))
        const hasText = [...node.childNodes].some(
          (child) => child.nodeType === 3 && child.data.trim(),
        )
        const isOff = node.closest(
          "[inert], [aria-hidden=true], .a11y-visually-hidden, .visually-hidden",
        )
        if ((!isControl && (band.controlsOnly || !hasText)) || isOff) {
          continue
        }
        let { left, right, top, bottom, width, height } = node.getBoundingClientRect()
        for (let clip = node.parentElement; clip; clip = clip.parentElement) {
          if (getComputedStyle(clip).overflowX !== "visible") {
            const box = clip.getBoundingClientRect()
            left = Math.max(left, box.left)
            right = Math.min(right, box.right)
          }
        }
        const isShown = width > 0 && height > 0 && right > left && bottom > 0 && top < innerHeight
        if (isShown && left < band.to && right > band.from) {
          found.push(`${node.tagName}.${node.className} ${Math.round(left)}-${Math.round(right)}`)
        }
      }
      return found
    },
    { controlsOnly, from, to },
  )
