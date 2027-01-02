/** Small page helpers shared by the scenarios. */

import { expect } from "@playwright/test"

export const cards = (page) => page.locator("a.article-entry")

/**
 * The story is open with its text drawn: the headline comes a render before the body, so a scenario
 * that measures the text cannot go by the headline.
 */
export const expectStoryDrawn = async (page) => {
  await expect(page.locator(".article-title")).toBeVisible()
  await expect(page.locator(".article-body p").first()).toBeVisible()
}

/**
 * Leaves the list of feed 1 for History and comes back with Back: a new visit, which lays the list
 * out again with what the server has answered since. The address changes before the list does, and
 * going back in that instant leaves the first list where it was; so its stories must be gone first.
 * History takes no part in prominence, so the detour scores nothing.
 */
export const revisitFeedOne = async (page) => {
  await page.locator('nav a[href="/history"]').click()
  await expect(page).toHaveURL(/\/history$/)
  await expect(cards(page)).toHaveCount(0)
  await page.goBack()
  await expect(page).toHaveURL(/\/feed\/1$/)
  await expect(cards(page).first()).toBeVisible()
}

export const entryIds = (page) =>
  page.evaluate(() =>
    [...document.querySelectorAll("a.article-entry")].map((link) => Number(link.dataset.entryId)),
  )

export const bodyText = async (page) => {
  // Rendered (visible) text is intended here, which textContent does not provide.
  // eslint-disable-next-line unicorn/prefer-dom-node-text-content
  const text = await page.evaluate(() => document.body.innerText)
  return text.replaceAll(/\s+/g, " ").trim()
}

export const bodyTextLength = async (page) => {
  const text = await bodyText(page)
  return text.length
}

/** The element that actually receives a pointer at the center of `locator`. */
export const elementAtCenter = (locator) =>
  locator.evaluate((element) => {
    const box = element.getBoundingClientRect()
    const target = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2)
    return target?.closest("button")?.getAttribute("aria-label") ?? target?.tagName ?? null
  })

/** Captures structured DOM hit-test evidence for the actual center of a target element. */
export const inspectPointerAtCenter = (locator, inputMode = "touch") =>
  locator.evaluate((closeElement, mode) => {
    const closeButton = closeElement.closest("button") ?? closeElement
    const rect = closeElement.getBoundingClientRect()
    const center = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }
    const target = document.elementFromPoint(center.x, center.y)
    const stack = document.elementsFromPoint(center.x, center.y)

    const accessibleName = (element) => {
      const labelledBy = element.getAttribute("aria-labelledby")
      if (labelledBy) {
        const text = labelledBy
          .split(/\s+/)
          .map((id) => document.querySelector(`#${CSS.escape(id)}`)?.textContent ?? "")
          .join(" ")
          .trim()
        if (text) {
          return text
        }
      }
      return (
        element.getAttribute("aria-label") ??
        element.textContent?.replaceAll(/\s+/g, " ").trim() ??
        ""
      )
    }

    const describe = (element, isCloseArticle = false) => ({
      tagName: element.tagName,
      role:
        element.getAttribute("role") ??
        { BUTTON: "button", A: "link", INPUT: "textbox" }[element.tagName] ??
        "",
      accessibleName: accessibleName(element),
      isCloseArticle,
      rect: (() => {
        const bounds = element.getBoundingClientRect()
        return { x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height }
      })(),
    })

    const nearestButton = target?.closest("button") ?? null

    return {
      viewport: { width: window.innerWidth, height: window.innerHeight },
      inputMode: mode,
      closeButton: {
        accessibleName: accessibleName(closeButton),
        rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
      },
      center,
      hitTarget: target ? describe(target) : null,
      hitTargetIsCloseArticle: (target?.closest("button") ?? target) === closeButton,
      nearestInterceptingButton: nearestButton ? describe(nearestButton) : null,
      elementsAtCenter: stack.map((element) =>
        describe(element, element === closeButton || element.closest("button") === closeButton),
      ),
    }
  }, inputMode)

export const center = async (locator) => {
  const box = await locator.boundingBox()
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
}

export const entriesRequests = async (mock) => {
  const hits = await mock.requests()
  return hits.filter((hit) => hit.startsWith("GET /v1/entries?")).length
}

export const horizontalOverflow = (page) =>
  page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)

export const FAILURE_FEEDBACK = /(error|fail|retry|try again|unavailable|could not|unable|wrong)/i

/**
 * A time zone where it is 22:00 to 22:59 now. The synthetic stories are 37 minutes apart and dated
 * from the run's clock, so at other hours the first two of a list can fall on different days, and so
 * in different day sections: just after midnight in All, before about 17:00 in Starred (one story in
 * 13). (Etc/GMT names carry the opposite sign: Etc/GMT-3 is UTC+3.)
 */
export const lateEveningTimeZone = (now = new Date()) => {
  const ahead = 22 - now.getUTCHours()
  const offset = ahead > 14 ? ahead - 24 : ahead
  return offset === 0 ? "Etc/GMT" : `Etc/GMT${offset > 0 ? "-" : "+"}${Math.abs(offset)}`
}

/**
 * The real touch target of an element, measured with document.elementFromPoint: the box plus any
 * absolutely positioned pseudo-element (a pseudo-element answers a hit as its originating element).
 * Scans both axes around the box, keeping only hits that resolve to the element or a descendant.
 */
export const scanHitExtent = (element) => {
  const box = element.getBoundingClientRect()
  const isHit = (x, y) => {
    const at = document.elementFromPoint(x, y)
    return at != null && (at === element || element.contains(at))
  }
  const span = (horizontal) => {
    const mid = horizontal ? box.top + box.height / 2 : box.left + box.width / 2
    let min = null
    let max = null
    const from = (horizontal ? box.left : box.top) - 16
    const to = (horizontal ? box.right : box.bottom) + 16
    for (let v = Math.floor(from); v <= Math.ceil(to); v += 0.5) {
      if (isHit(horizontal ? v : mid, horizontal ? mid : v)) {
        min = min === null ? v : Math.min(min, v)
        max = max === null ? v : Math.max(max, v)
      }
    }
    return min === null ? 0 : max - min
  }
  return {
    box: { width: box.width, height: box.height },
    hit: { width: span(true), height: span(false) },
  }
}

export const hitExtent = (locator) => locator.evaluate(scanHitExtent)

/** The same scan for every match of `locator` (Playwright cannot pass functions into the page). */
export const hitExtents = async (locator) => {
  const count = await locator.count()
  return Promise.all(Array.from({ length: count }, (_, index) => hitExtent(locator.nth(index))))
}

/** The "Aa" sheet opens on the styles and the size; the other choices are one tap further. */
export const customizeText = (sheet) =>
  sheet.getByRole("button", { name: /^(Customize|Personalizar)$/ }).click()

/** The colour painted at a point of the page, as [red, green, blue]. */
export const paintedColour = async (page, x, y) => {
  const pixels = await page.screenshot({
    clip: { x: Math.round(x), y: Math.round(y), width: 4, height: 4 },
  })
  return page.evaluate(async (data) => {
    // Not fetch: the security policy lets the page ask for no data: address.
    const bytes = Uint8Array.from(atob(data), (character) => character.codePointAt(0))
    const image = await createImageBitmap(new Blob([bytes], { type: "image/png" }))
    const context = new OffscreenCanvas(1, 1).getContext("2d")
    context.drawImage(image, 0, 0)
    return [...context.getImageData(0, 0, 1, 1).data].slice(0, 3)
  }, pixels.toString("base64"))
}

/** The same colour to the eye: gradients are dithered by a level or two. */
export const isSameColour = (first, second) =>
  first.every((channel, index) => Math.abs(channel - second[index]) <= 3)
