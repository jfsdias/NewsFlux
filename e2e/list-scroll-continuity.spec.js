import { expect, test } from "./support/fixtures.js"

/*
 * LIST-SCROLL — a virtualized list keeps every row that is inside the viewport mounted while the
 * reader scrolls in small steps. The list sits below a header (a single source's hero, or the glass
 * header that overlays a touch list), so the rows' scroll positions start below that header; when
 * the virtualizer ignored that offset it unmounted rows that were still on screen and left an empty
 * band at the top of the viewport. Virtua also sizes its viewport from the scroller's content box,
 * so vertical padding on the scroller (the glass header's reserve) left rows at the bottom of the
 * screen unmounted while scrolling back up.
 */

const DUO_OPEN = { width: 951, height: 669 }
const PHONE = { width: 390, height: 844 }
const LIST_SCROLLER =
  ".entry-list.adaptive-scroll-area-native, .entry-list .simplebar-content-wrapper"
const STEP = 70
const MAX_STEPS = 40
// Sub-pixel rounding and the 1px row dividers; an empty band is hundreds of pixels.
const TOLERANCE = 24

const openList = (openApp, { viewport, path, layout, scheme }) =>
  openApp({
    path,
    ...viewport,
    touch: true,
    settings: {
      articleListLayout: layout,
      markReadBy: "manually",
      markReadOnScroll: false,
      showStatus: "all",
      themeMode: scheme,
    },
  })

// Geometry of the rendered list, in viewport pixels: where content must start (the top of the
// scroller, or of the list itself while a header above it is still on screen) and every mounted row.
const measure = (page) =>
  page.evaluate((selector) => {
    const scroller = document.querySelector(selector)
    const list = scroller.querySelector("[role=list]")
    const box = scroller.getBoundingClientRect()
    const listBox = list.getBoundingClientRect()
    const rows = [...list.firstElementChild.children].map((row) => {
      const rect = row.getBoundingClientRect()
      return { top: rect.top, bottom: rect.bottom }
    })
    const entries = [...list.querySelectorAll("a.article-entry[data-entry-id]")].map((link) => {
      const rect = link.getBoundingClientRect()
      return { id: link.dataset.entryId, top: rect.top, bottom: rect.bottom }
    })
    return {
      contentTop: Math.max(box.top, listBox.top),
      listBottom: listBox.bottom,
      viewportBottom: box.bottom,
      scrollTop: scroller.scrollTop,
      maxScrollTop: scroller.scrollHeight - scroller.clientHeight,
      rows,
      entries,
    }
  }, LIST_SCROLLER)

const settle = (page) =>
  page.evaluate(
    () =>
      new Promise((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(resolve))
      }),
  )

// Scrolls with the wheel in small steps (down, then part of the way back up) and checks after each
// step that the top and the bottom of the visible list are covered by mounted rows and that rows
// which were well inside the viewport before the step are still mounted.
const scrollAndCheck = async (page) => {
  const scroller = page.locator(LIST_SCROLLER).first()
  await expect(scroller.locator("[role=list] a.article-entry").first()).toBeVisible()
  await settle(page)
  const box = await scroller.boundingBox()
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  let previous = await measure(page)
  // The list must be long enough for the rows to scroll well past the header.
  expect(previous.maxScrollTop).toBeGreaterThan(800)
  const down = Math.min(MAX_STEPS, Math.ceil(previous.maxScrollTop / STEP))
  const directions = [
    ...Array.from({ length: down }, () => STEP),
    ...Array.from({ length: 10 }, () => -STEP),
  ]
  const failures = []
  for (const [step, delta] of directions.entries()) {
    await page.mouse.wheel(0, delta)
    await page.waitForTimeout(60)
    await settle(page)
    const current = await measure(page)
    const reference = current.contentTop
    const covering = current.rows.some(
      (row) => row.top <= reference + TOLERANCE && row.bottom > reference,
    )
    const listReachesTop = current.listBottom > reference + TOLERANCE
    if (listReachesTop && !covering) {
      const firstTop = Math.min(
        ...current.rows.filter((row) => row.bottom > reference).map((row) => row.top),
      )
      failures.push(
        `step ${step} (scrollTop ${Math.round(current.scrollTop)}): empty band of ${Math.round(firstTop - reference)}px above the first row`,
      )
    }
    // The same at the bottom: virtua only renders ahead in the scroll direction, so on the way back
    // up the rows at the bottom of the viewport are the ones it may wrongly leave out.
    const bottom = Math.min(current.viewportBottom, current.listBottom)
    const coveringBottom = current.rows.some(
      (row) => row.top < bottom && row.bottom >= bottom - TOLERANCE,
    )
    if (bottom > reference + TOLERANCE && !coveringBottom) {
      const lastBottom = Math.max(
        ...current.rows.filter((row) => row.top < bottom).map((row) => row.bottom),
      )
      failures.push(
        `step ${step} (scrollTop ${Math.round(current.scrollTop)}): empty band of ${Math.round(bottom - lastBottom)}px below the last row`,
      )
    }
    const moved = current.scrollTop - previous.scrollTop
    const mounted = new Set(current.entries.map(({ id }) => id))
    const lost = previous.entries.filter(
      ({ id, top, bottom }) =>
        top - moved > previous.contentTop + TOLERANCE &&
        bottom - moved < previous.viewportBottom - TOLERANCE &&
        !mounted.has(id),
    )
    if (lost.length > 0) {
      failures.push(
        `step ${step} (scrollTop ${Math.round(current.scrollTop)}): ${lost.length} on-screen rows unmounted`,
      )
    }
    previous = current
  }
  expect(failures).toEqual([])
}

for (const scheme of ["dark", "light"]) {
  test(`LIST-SCROLL-1-${scheme}: an unfolded Duo keeps a single source's on-screen rows mounted below its hero`, async ({
    openApp,
  }) => {
    const { page } = await openList(openApp, {
      viewport: DUO_OPEN,
      path: "/feed/1",
      layout: "editorial",
      scheme,
    })
    await expect(page.locator(".list-hero")).toBeVisible()
    await scrollAndCheck(page)
  })
}

test("LIST-SCROLL-2: Column rows under a single source's hero stay mounted on an unfolded Duo", async ({
  openApp,
}) => {
  const { page } = await openList(openApp, {
    viewport: DUO_OPEN,
    path: "/feed/1",
    layout: "column",
    scheme: "dark",
  })
  await expect(page.locator(".list-hero")).toBeVisible()
  await scrollAndCheck(page)
})

test("LIST-SCROLL-3: a phone keeps the rows under its glass list header mounted", async ({
  openApp,
}) => {
  const { page } = await openList(openApp, {
    viewport: PHONE,
    path: "/feed/1",
    layout: "editorial",
    scheme: "dark",
  })
  await scrollAndCheck(page)
})

test("LIST-SCROLL-4: All on an unfolded Duo keeps its on-screen rows mounted", async ({
  openApp,
}) => {
  const { page } = await openList(openApp, {
    viewport: DUO_OPEN,
    path: "/all",
    layout: "editorial",
    scheme: "dark",
  })
  await scrollAndCheck(page)
})

test("LIST-SCROLL-5: Today on a folded Duo keeps its on-screen rows mounted", async ({
  openApp,
}) => {
  const { page } = await openList(openApp, {
    viewport: { width: 466, height: 678 },
    path: "/today",
    layout: "editorial",
    scheme: "dark",
  })
  await scrollAndCheck(page)
})
