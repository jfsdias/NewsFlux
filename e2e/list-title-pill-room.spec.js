import process from "node:process"

import { expect, test } from "./support/fixtures.js"

/*
 * LIST-ROOM — the two blockers of the list polish re-review, asserted as geometry:
 *  1. A source's name in the phone list header is never cut (no ellipsis, no line clamp) at 320,
 *     354 and 366 px wide, including names that miss one line by a fraction of a pixel.
 *  2. Legacy saved positions cannot displace the rail or cover a list control.
 */

const POSITION_KEY = "newsflux:ux-reach-01:mark-all-read-position"
// Set to a folder to save the screenshots used in the PR's before/after comparison.
const SHOTS = process.env.LIST_ROOM_SHOTS

const TITLES = [
  { slug: "www", title: "WWW World TV" },
  { slug: "mundo", title: "MUNDO MÉDICO" },
  { slug: "mundo-long", title: "MUNDO MÉDICO — Notícias de Saúde e Pesquisa" },
]
const PHONES = [
  { width: 320, height: 568 },
  { width: 354, height: 678 },
  { width: 366, height: 678 },
]

const openList = (openApp, { width, height, path = "/all" }) =>
  openApp({
    path,
    width,
    height,
    touch: true,
    settings: { markReadBy: "manually", markReadOnScroll: false, showStatus: "all" },
  })

// Fractional geometry (a Range over the text), never scrollWidth/clientWidth, which round to whole
// pixels and missed "WWW World …" by 0.06px. `clipped` lists every box between the text and the
// header that hides overflow and does not hold the whole laid-out text.
const titleState = (page) =>
  page.locator(".search-and-sort-bar-compact .list-title-text").evaluate((text) => {
    const style = getComputedStyle(text)
    const range = document.createRange()
    range.selectNodeContents(text)
    const content = range.getBoundingClientRect()
    const header = text.closest(".search-and-sort-bar-compact")
    const clipped = []
    for (let node = text; node; node = node.parentElement) {
      const nodeStyle = getComputedStyle(node)
      const clips = [nodeStyle.overflowX, nodeStyle.overflowY].some((value) => value !== "visible")
      if (clips) {
        const box = node.getBoundingClientRect()
        const outside = Math.max(
          content.left - box.left < 0 ? box.left - content.left : 0,
          content.right - box.right,
          box.top - content.top,
          content.bottom - box.bottom,
        )
        if (outside > 0.01) {
          clipped.push(`${node.className || node.tagName} by ${outside.toFixed(3)}px`)
        }
      }
      if (node === header) {
        break
      }
    }
    const search = document
      .querySelector('.search-and-sort-bar-compact button[aria-label="Search"]')
      ?.getBoundingClientRect()
    return {
      text: text.textContent,
      textOverflow: style.textOverflow,
      lineClamp: style.webkitLineClamp || style.getPropertyValue("line-clamp") || "none",
      whiteSpace: style.whiteSpace,
      clipped,
      fontSize: Number.parseFloat(style.fontSize),
      lines:
        range.getClientRects().length > 0
          ? new Set([...range.getClientRects()].map((rect) => Math.round(rect.top))).size
          : 0,
      clearOfSearch: !search || content.right <= search.left + 0.5,
    }
  })

for (const { width, height } of PHONES) {
  test(`LIST-ROOM-1-${width}x${height}: a source's name in the phone header is never cut`, async ({
    mock,
    openApp,
  }) => {
    for (const [index, { slug, title }] of TITLES.entries()) {
      const feedId = index + 1
      await mock.renameFeed(feedId, title)
      const { page } = await openList(openApp, { width, height, path: `/feed/${feedId}` })
      const heading = page.locator(".search-and-sort-bar-compact .list-title-text")
      await expect(heading).toHaveText(title)
      await page.evaluate(() => document.fonts.ready)

      const state = await titleState(page)
      expect(state.text, `${title} at ${width}px`).toBe(title)
      expect(state.textOverflow, `${title} at ${width}px`).not.toBe("ellipsis")
      expect(String(state.lineClamp), `${title} at ${width}px`).toMatch(/^(none|)$/)
      expect(state.whiteSpace, `${title} at ${width}px may wrap`).not.toBe("nowrap")
      expect(state.clipped, `${title} at ${width}px`).toEqual([])
      expect(state.clearOfSearch, `${title} at ${width}px stays clear of Search`).toBe(true)
      // A name that would take more than one line at full size steps down to 22px; at full size
      // (26px) it is always on one line, so the measurement never missed it.
      expect([22, 26], `${title} at ${width}px`).toContain(state.fontSize)
      if (state.fontSize === 26) {
        expect(state.lines, `${title} at ${width}px at full size`).toBe(1)
      }

      if (SHOTS) {
        await page.screenshot({ path: `${SHOTS}/title-${width}x${height}-${slug}.png` })
      }
    }
  })
}

// Every visible list control other than the pill, by its accessible name.
const listControls = (page) =>
  page.evaluate(() => {
    const pill = document.querySelector(".mark-all-read-action")
    const selectors = [
      ".list-control-rail button",
      ".search-and-sort-bar button",
      ".search-and-sort-bar .arco-radio-button",
      ".list-status-pills .arco-radio-button",
      ".entry-panel button",
      ".entry-panel .arco-radio-button",
      // The rail layout's header: the title picker and the status filters, one by one.
      ".list-title-row button",
      ".list-hero button",
      ".list-pill-bar button",
      ".list-pill-bar .arco-radio-button",
      ":is(.search-and-sort-bar, .list-title-row, .list-hero, .list-pill-bar) :is(a[href], select, [role=tab])",
    ]
    const seen = new Set()
    const controls = []
    for (const element of document.querySelectorAll(selectors.join(","))) {
      if (seen.has(element) || pill?.contains(element) || element.contains(pill)) {
        continue
      }
      seen.add(element)
      const rect = element.getBoundingClientRect()
      const x = rect.left + rect.width / 2
      const y = rect.top + rect.height / 2
      if (
        rect.width === 0 ||
        x < 0 ||
        y < 0 ||
        x > globalThis.innerWidth ||
        y > globalThis.innerHeight
      ) {
        continue
      }
      const name =
        element.getAttribute("aria-label") || element.textContent.trim() || element.className
      const hit = document.elementFromPoint(x, y)
      controls.push({ name, coveredByPill: Boolean(hit && pill?.contains(hit)) })
    }
    return controls
  })

const expectNoControlCovered = async (page, label) => {
  await page.waitForTimeout(150)
  const controls = await listControls(page)
  expect(controls.length, `${label}: controls found`).toBeGreaterThan(2)
  expect(
    controls.filter(({ coveredByPill }) => coveredByPill).map(({ name }) => name),
    `${label}: controls under the pill`,
  ).toEqual([])
}

const openWithPreference = async (openApp, viewport, preference) => {
  const opened = await openList(openApp, viewport)
  const { page } = opened
  await page.evaluate(
    ([key, value]) => localStorage.setItem(key, JSON.stringify(value)),
    [POSITION_KEY, preference],
  )
  await page.reload()
  await expect(page.locator(".article-entry-card-shell").first()).toBeVisible()
  await expect(page.locator(".mark-all-read-floating")).toHaveCount(0)
  expect(JSON.parse(await page.evaluate((key) => localStorage.getItem(key), POSITION_KEY))).toEqual(
    preference,
  )
  return opened
}

const LANDSCAPE = { width: 844, height: 390 }
const PORTRAIT = { width: 390, height: 844 }

test("LIST-ROOM-2-v1: a legacy v1 position leaves the rail clear", async ({ openApp }) => {
  const { page } = await openWithPreference(openApp, LANDSCAPE, { version: 1, x: 1, y: 0 })
  await expectNoControlCovered(page, "v1 restored at 844x390")
  await page.setViewportSize(PORTRAIT)
  await expectNoControlCovered(page, "v1 then turned to 390x844")
})

test("LIST-ROOM-2-v1-portrait: a legacy position is ignored on phones", async ({ openApp }) => {
  const { page } = await openWithPreference(openApp, PORTRAIT, { version: 1, x: 1, y: 0 })
  await expectNoControlCovered(page, "v1 restored at 390x844")
})

test("LIST-ROOM-2-v2: a v2 place in landscape stays clear of Mark older and the rail", async ({
  openApp,
}) => {
  const { page } = await openWithPreference(openApp, LANDSCAPE, { version: 2, x: 1, lift: 68 })
  await expectNoControlCovered(page, "v2 restored at 844x390")
  if (SHOTS) {
    await page.screenshot({ path: `${SHOTS}/pill-844x390-v2.png` })
  }
})

test("LIST-ROOM-2-rotate: a place saved upright stays clear of every control after turning", async ({
  openApp,
}) => {
  const { page } = await openWithPreference(openApp, PORTRAIT, { version: 2, x: 1, lift: 68 })
  await expectNoControlCovered(page, "v2 at 390x844")
  await page.setViewportSize(LANDSCAPE)
  await expect(page.locator(".list-control-rail")).toBeVisible()
  await expectNoControlCovered(page, "turned to 844x390")
  await page.setViewportSize(PORTRAIT)
  await expectNoControlCovered(page, "turned back to 390x844")
})

test("LIST-ROOM-2-drag: dragging cannot undock the rail button", async ({ openApp }) => {
  const { page } = await openList(openApp, LANDSCAPE)
  const check = page.locator(".list-control-rail .mark-all-read-action")
  await expect(check).toBeVisible()
  await check.dragTo(page.locator(".list-control-rail").first())
  await expect(check).toBeVisible()
  await expectNoControlCovered(page, "after drag")
})

const HEADER_CONTROL_SELECTOR = [
  ":is(.search-and-sort-bar, .list-title-row, .list-hero, .list-pill-bar) button",
  ":is(.search-and-sort-bar, .list-title-row, .list-hero, .list-pill-bar) .arco-radio-button",
  ":is(.search-and-sort-bar, .list-title-row, .list-hero, .list-pill-bar) :is(a[href], select, [role=tab])",
].join(",")

// The header's and the filters' visible controls, with their centres, by accessible name.
const headerTargets = (page) =>
  page.evaluate((selector) => {
    const pill = document.querySelector(".mark-all-read-action")
    const targets = []
    for (const element of document.querySelectorAll(selector)) {
      if (pill?.contains(element) || targets.some(({ node }) => node === element)) {
        continue
      }
      const rect = element.getBoundingClientRect()
      const x = rect.left + rect.width / 2
      const y = rect.top + rect.height / 2
      if (rect.width === 0 || x < 0 || y < 0 || x > innerWidth || y > innerHeight) {
        continue
      }
      targets.push({
        node: element,
        name: element.getAttribute("aria-label") || element.textContent.trim() || element.className,
        x,
        y,
      })
    }
    return targets.map(({ name, x, y }) => ({ name, x, y }))
  }, HEADER_CONTROL_SELECTOR)

const nextFrames = (page) =>
  page.evaluate(
    () =>
      new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))),
  )

const ROOM_VIEWPORTS = [
  { width: 844, height: 390, touch: true },
  { width: 390, height: 844, touch: true },
  { width: 1280, height: 800, touch: false },
]
const ENGINES = [
  { suffix: "", details: {} },
  { suffix: "-webkit", details: { tag: "@webkit" } },
]

const openRoomList = async (openApp, { width, height, touch }) => {
  const opened = await openApp({
    path: "/all",
    width,
    height,
    touch,
    settings: { markReadBy: "manually", markReadOnScroll: false, showStatus: "all" },
  })
  await expect(opened.page.locator(".list-status-pills .arco-radio-button").first()).toBeVisible()
  return opened
}

const setListScroll = (page, top) =>
  page.evaluate((y) => {
    let box = document.querySelector("[data-e2e-list-scroller]")
    if (!box) {
      search: for (const selector of [".list-status-pills", ".entry-list"]) {
        for (let node = document.querySelector(selector); node; node = node.parentElement) {
          const { overflowY } = getComputedStyle(node)
          if (
            /(auto|scroll)/.test(overflowY) &&
            node.scrollHeight - node.clientHeight >= Math.max(y, 1)
          ) {
            box = node
            break search
          }
        }
      }
      box?.setAttribute("data-e2e-list-scroller", "")
    }
    if (!box) {
      return null
    }
    box.scrollTop = y
    return box.scrollTop
  }, top)

// The filters show before the stories do: until those arrive there is nothing to scroll.
const scrollListTo = async (page, top) => {
  await expect.poll(() => setListScroll(page, top), `the list scrolls to ${top}`).toBe(top)
  await nextFrames(page)
}

const unreadTarget = async (page, label) => {
  const targets = await headerTargets(page)
  const target = targets.find(({ name }) => name === "Unread")
  expect(target, `${label}: Unread is visible`).toBeTruthy()
  return target
}

for (const viewport of ROOM_VIEWPORTS) {
  const size = `${viewport.width}x${viewport.height}`
  for (const { suffix, details } of ENGINES) {
    for (const [id, interaction] of [
      ["3-drag", "drag"],
      ["3-keys", "keys"],
      ["4-drag", "drag"],
      ["4-keys", "keys"],
      ["4-held", "held"],
    ]) {
      test(
        `LIST-ROOM-${id}-${size}${suffix}: controls remain clear after ${interaction}`,
        details,
        async ({ openApp }) => {
          const { page } = await openRoomList(openApp, viewport)
          if (id.startsWith("4")) {
            await scrollListTo(page, 500)
          }
          const rail = viewport.width >= 600
          const control = rail
            ? page.locator(".list-control-rail .mark-all-read-action")
            : page.locator(".list-options-trigger")
          await expect(control).toBeVisible()
          if (interaction === "keys") {
            await control.focus()
            await page.keyboard.press("Shift+ArrowUp")
          } else {
            const box = await control.boundingBox()
            await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
            await page.mouse.down()
            await page.mouse.move(10, viewport.height / 2, { steps: 8 })
            if (interaction === "held") {
              await scrollListTo(page, 0)
            }
            await page.mouse.up()
          }
          await page.keyboard.press("Escape")
          await expectNoControlCovered(page, id)
          if (id.startsWith("4")) {
            await scrollListTo(page, 0)
          }
          await expectNoControlCovered(page, "at top")
          await expect(page.locator(".mark-all-read-floating")).toHaveCount(0)
          await expect(control).toBeVisible()
        },
      )
    }
  }
}

/*
 * LIST-ROOM-5 — a status filter that is not selected shows its name in a tooltip. Arco's Radio
 * takes no ref, and with React 19 the tooltip could not find its trigger once the hover delay
 * ran out: opening it threw "null is not an object (evaluating 'n.offsetParent')" and the list
 * fell to the error page. LIST-ROOM-4-drag met it whenever the pointer, left on the pinned Unread
 * filter after the drop, rested there for the tooltip's 200ms before the list returned to the top.
 * Hovering the filter, at the top and pinned, opens the tooltip and never the error page.
 */
for (const { suffix, details } of ENGINES) {
  test(
    `LIST-ROOM-5-tooltip-1280x800${suffix}: hovering an unselected status filter, at the top and pinned, opens its tooltip and never the error page`,
    details,
    async ({ openApp }) => {
      const { page } = await openRoomList(openApp, { width: 1280, height: 800, touch: false })
      const errorPage = page.locator("#error-page")

      for (const [label, top] of [
        ["at the top", 0],
        ["pinned, scrolled 500px", 500],
        ["back at the top", 0],
      ]) {
        await scrollListTo(page, top)
        const target = await unreadTarget(page, label)
        await page.mouse.move(target.x, target.y)
        const tooltip = page.locator(".arco-tooltip-content", { hasText: "Unread" })
        await expect(tooltip, `${label}: the Unread tooltip opens`).toBeVisible()
        await expect(errorPage, `${label}: no error page`).toHaveCount(0)
        // It stays while the mouse does: one that closed as it opened is seen fading out.
        await page.waitForTimeout(500)
        await expect(tooltip, `${label}: the Unread tooltip stays`).toBeVisible({ timeout: 1 })
        // Off the filter, onto the empty middle of the list header, so the tooltip closes.
        await page.mouse.move(640, 400)
        await expect(tooltip, `${label}: the Unread tooltip closes`).toBeHidden()
      }
      await expect(errorPage).toHaveCount(0)
    },
  )
}
