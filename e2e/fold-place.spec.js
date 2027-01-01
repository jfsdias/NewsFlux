import { expect, test } from "./support/fixtures.js"
import { expectPlace, position, SCROLLER, settle } from "./support/list-place.js"

const DUO = {
  closed: { width: 466, height: 678 },
  open: { width: 951, height: 669 },
  closedInsets: { right: 84 },
  openInsets: { right: 84, bottom: 34 },
}
const FOLD = {
  closed: { width: 475, height: 751 },
  open: { width: 933, height: 704 },
  closedInsets: { top: 42, bottom: 24 },
  openInsets: { bottom: 24 },
}
const TOTAL = 144
const ENTRY = ".entry-list a.article-entry[data-entry-id]"
// Two places in a row: what the first one noted must not outlive the scroll to the second.
const AREAS = [0.25, 0.5]

const withStories = (context) =>
  context.route(/\/v1\/(feeds\/\d+\/)?entries(\?|$)/, async (route) => {
    if (route.request().method() !== "GET") {
      await route.fallback()
      return
    }
    const response = await route.fetch()
    const body = await response.json()
    const base = body.entries?.[0]
    if (!base) {
      await route.fulfill({ response, json: body })
      return
    }
    const { origin, searchParams } = new URL(route.request().url())
    const now = Date.now()
    const entries = Array.from({ length: TOTAL }, (_, story) => {
      const photo =
        story % 3 === 0
          ? `<img src="${origin}/img/${(story % 12) + 1}.svg?w=1200&h=800" width="1200" height="800" alt="">`
          : ""
      const short = `Story ${story + 1}: a seasonal report from the harbor`
      return {
        ...base,
        content: `${photo}<p>The field survey describes how the birds use the shoreline.</p>`,
        enclosures: [],
        hash: `fold-place-${story}`,
        id: 9001 + story,
        published_at: new Date(now - story * 60_000).toISOString(),
        status: "unread",
        title:
          story % 4 === 1
            ? `${short} as a group of researchers follows the changes in wind and tide over several months`
            : short,
        url: `https://example.invalid/story/${story}`,
      }
    })
    const offset = Number(searchParams.get("offset"))
    const limit = Number(searchParams.get("limit")) || entries.length
    await route.fulfill({
      response,
      json: { ...body, entries: entries.slice(offset, offset + limit), total: entries.length },
    })
  })

const setFoldSegments = (context, openWidth) =>
  context.addInitScript((width) => {
    Object.defineProperty(globalThis, "viewport", {
      configurable: true,
      get: () => {
        if (innerWidth !== width) {
          return null
        }
        const half = Math.floor(width / 2)
        return {
          segments: [
            new DOMRect(0, 0, half, innerHeight),
            new DOMRect(half, 0, width - half, innerHeight),
          ],
        }
      },
    })
  }, openWidth)

// The window first, then its safe area: a device changes both at once, and the list puts its place
// back over the frames that follow, so the late inset is taken in too.
const resize = async (page, cdp, device, posture) => {
  await page.setViewportSize(device[posture])
  await cdp.send("Emulation.setSafeAreaInsetsOverride", {
    insets: { top: 0, right: 0, bottom: 0, left: 0, ...device[`${posture}Insets`] },
  })
}

const moveTo = async (page, fraction) => {
  const list = page.locator(SCROLLER).first()
  // Traverse the list in steps so the virtualizer replaces its estimates with actual heights.
  for (const step of [0, 0.25, 0.5, 0.75, 1]) {
    await list.evaluate((scroller, proportion) => {
      scroller.scrollTop = (scroller.scrollHeight - scroller.clientHeight) * proportion
    }, fraction * step)
    await settle(page)
  }
  // Start with the previous headline just clipped by the bar.
  const { first } = await position(page)
  if (first?.y > 20) {
    await list.evaluate((scroller, amount) => {
      scroller.scrollTop += amount
    }, first.y - 20)
    await settle(page)
  }
}

const openList = async ({ mock, openApp }, { device, path, layout, start }) => {
  await mock.dataset("lists")
  const { context, page, errors } = await openApp({
    path: null,
    ...device[start],
    touch: true,
    settings: {
      articleListLayout: layout,
      feedTriage: false,
      markReadBy: "manually",
      pageSize: TOTAL,
      removeDuplicates: "none",
      showStatus: "all",
      themeMode: "dark",
    },
  })
  await withStories(context)
  await setFoldSegments(context, device.open.width)
  const cdp = await context.newCDPSession(page)
  await resize(page, cdp, device, start)
  await page.goto(path)
  await expect(page.locator(ENTRY).first()).toBeVisible()
  return { cdp, context, errors, page }
}

for (const [name, device, path, layout] of [
  ["duo-editorial", DUO, "/all", "editorial"],
  ["duo-cards", DUO, "/all", "card"],
  ["fold-list", FOLD, "/all", "list"],
  ["fold-magazine", FOLD, "/feed/21", "editorial"],
]) {
  test(`FOLD-PLACE-${name}: the headline in sight keeps its height through two folds`, async ({
    mock,
    openApp,
  }) => {
    test.setTimeout(160_000)
    for (const start of ["closed", "open"]) {
      const opened = await openList({ mock, openApp }, { device, path, layout, start })
      const { cdp, context, errors, page } = opened
      const other = start === "closed" ? "open" : "closed"
      for (const fraction of AREAS) {
        await moveTo(page, fraction)
        const { first } = await position(page)
        expect(first).toBeTruthy()
        for (const [index, posture] of [other, start, other, start].entries()) {
          await resize(page, cdp, device, posture)
          await settle(page)
          await expectPlace(
            page,
            first,
            posture === start,
            `${start} ${fraction} ${index + 1}: ${posture}`,
          )
        }
      }
      // The reader scrolls while the rows are still being measured: the list goes with them. One
      // push is not enough: the virtualizer's own jump to the row lasts up to 150 ms.
      const { first } = await position(page)
      const { width, height } = device[other]
      await page.mouse.move(width / 4, height / 2)
      await resize(page, cdp, device, other)
      for (let push = 0; push < 5; push += 1) {
        await page.mouse.wheel(0, 120)
        await settle(page, 3)
      }
      await settle(page)
      const { anchor } = await position(page, first.id)
      expect(anchor === null || Math.abs(anchor.y - first.y) > 100, `${start}: scrolled`).toBe(true)
      expect(errors).toEqual([])
      await context.close()
    }
  })
}

test("FOLD-PLACE-duo-split: folding with a story open keeps its place beside the list", async ({
  mock,
  openApp,
}) => {
  const { cdp, errors, page } = await openList(
    { mock, openApp },
    {
      device: DUO,
      path: "/all",
      layout: "editorial",
      start: "open",
    },
  )
  await moveTo(page, 0.5)
  const { first } = await position(page)
  expect(first).toBeTruthy()
  await page.locator(`${ENTRY}[data-entry-id="${first.id}"]`).click()
  const reader = page.locator(".article-container")
  await expect(reader).toHaveClass(/article-container-docked/)
  await settle(page)
  const beside = await position(page, first.id)
  expect(beside.visible.map(({ id }) => id)).toContain(first.id)
  await resize(page, cdp, DUO, "closed")
  await expect(reader).not.toHaveClass(/article-container-docked/)
  await resize(page, cdp, DUO, "open")
  await expect(reader).toHaveClass(/article-container-docked/)
  await settle(page)
  const after = await position(page, first.id)
  expect(after.visible.map(({ id }) => id)).toContain(first.id)
  expect(Math.abs(after.anchor.y - beside.anchor.y)).toBeLessThanOrEqual(8)
  expect(errors).toEqual([])
})
