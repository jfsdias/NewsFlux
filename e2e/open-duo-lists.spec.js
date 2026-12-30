import { cards } from "./support/app.js"
import { box, inBand, IPHONE_UA, LANDSCAPE, reader } from "./support/duo.js"
import { expect, test } from "./support/fixtures.js"
import { toggle } from "./support/not-news.js"

const openDuo = async (openApp, options = {}) => {
  const { context, page } = await openApp({
    ...LANDSCAPE,
    path: "/all",
    touch: true,
    userAgent: IPHONE_UA,
    ...options,
    settings: { markReadBy: "manually", showStatus: "all", themeMode: "dark", ...options.settings },
  })
  const cdp = await context.newCDPSession(page)
  await cdp.send("Emulation.setSafeAreaInsetsOverride", { insets: { bottom: 34, right: 84 } })
  return page
}

const expectSplit = async (page) => {
  await expect(reader(page)).toHaveClass(/article-container-docked/)
  await expect(page.locator(".entry-col")).not.toHaveAttribute("inert", /.*/)
  const bounds = await box(reader(page))
  expect(bounds.right).toBe(867)
}

const CREASE = [467, 483]
const spreads = ".article-fold-pair"
const listScroller = (page) =>
  page
    .locator(".entry-list.adaptive-scroll-area-native, .entry-list .simplebar-content-wrapper")
    .first()
const scrollBy = (page, distance) =>
  listScroller(page).evaluate(async (node, top) => {
    node.scrollBy(0, top)
    // The virtualized rows of the new place, laid out.
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
  }, distance)
const closeStory = async (page) => {
  await page.keyboard.press("Escape")
  await expect(reader(page)).toHaveCount(0)
}

/** The spreads on screen: the stories of each column, in order, and where each column ends. */
const readSpreads = (page) =>
  page.locator(spreads).evaluateAll((pairs) =>
    pairs.map((pair) =>
      [...pair.querySelectorAll(":scope > .article-fold-page")].map((column) => ({
        bottom: column.lastElementChild?.getBoundingClientRect().bottom ?? null,
        ids: [...column.querySelectorAll("a[data-entry-id]")].map((row) => row.dataset.entryId),
      })),
    ),
  )

/**
 * Goes down the whole list. Returns the ids in reading order, the side of each, and how far apart
 * the two columns of every spread end.
 */
const readWholeList = async (page) => {
  const total = Number.parseInt(await page.locator(".list-title-count").textContent(), 10)
  const seen = new Map()
  await expect
    .poll(
      async () => {
        for (const [left, right] of await readSpreads(page)) {
          const ids = [...left.ids, ...(right?.ids ?? [])]
          if (ids.length > 0) {
            seen.set(ids[0], {
              gap: right?.ids.length > 0 ? Math.abs(left.bottom - right.bottom) : Infinity,
              ids,
              sides: [...left.ids.map(() => "left"), ...(right?.ids ?? []).map(() => "right")],
            })
          }
        }
        const pages = [...seen.values()]
        await scrollBy(page, 260)
        return new Set(pages.flatMap(({ ids }) => ids)).size
      },
      { intervals: [0], timeout: 45_000 },
    )
    .toBe(total)
  const pages = [...seen.values()]
  return {
    gaps: pages.map(({ gap }) => gap),
    ids: pages.flatMap(({ ids }) => ids),
    sides: Object.fromEntries(
      pages.flatMap(({ ids, sides }) => ids.map((id, index) => [id, sides[index]])),
    ),
  }
}

for (const dataset of ["lists", "sidebar", "default"]) {
  test(`OPEN-DUO-BALANCE-${dataset}: the two pages of the list end together all the way down, and it does not jump`, async ({
    mock,
    openApp,
  }) => {
    if (dataset !== "default") {
      await mock.dataset(dataset)
    }
    const page = await openDuo(openApp)
    await expect(page.locator(spreads).first()).toBeVisible()
    // A day's label stands in a column, over its first story.
    await expect(page.locator(`${spreads} .editorial-section`).first()).toBeAttached()

    const story = cards(page).first()
    const before = await box(story)
    await page.mouse.move(before.left + 20, 400)
    for (const direction of [1, -1]) {
      const { top } = await box(story)
      for (let step = 0; step < 10; step += 1) {
        await page.mouse.wheel(0, direction * 24)
      }
      await expect
        .poll(async () => {
          const now = await box(story)
          return Math.abs(top - now.top - direction * 240)
        })
        .toBeLessThanOrEqual(1)
    }

    const { gaps, ids } = await readWholeList(page)
    expect(new Set(ids).size, "no story is in two spreads").toBe(ids.length)
    expect(gaps.length).toBeGreaterThan(2)
    expect(Math.max(...gaps.slice(0, -1)), "all but the last end together").toBeLessThanOrEqual(8)
  })
}

test("OPEN-DUO-KEEP: a story read, saved or opened, and more stories loaded, leave every story on its page and side", async ({
  openApp,
}) => {
  const page = await openDuo(openApp)
  await expect(page.locator(spreads).first()).toBeVisible()
  await scrollBy(page, 700)
  // A story of the right page, in full view.
  const id = await cards(page).evaluateAll(
    (all) =>
      all.find((card) => {
        const { bottom, left, top } = card.getBoundingClientRect()
        return left > 483 && top > 80 && bottom < 630
      }).dataset.entryId,
  )
  const findSpread = async () => {
    const all = await readSpreads(page)
    return all.find((columns) => columns.some(({ ids }) => ids.includes(id)))
  }
  const spread = await findSpread()
  const opened = page.locator(`a.article-entry[data-entry-id="${id}"]`)
  const place = await box(opened)

  // Opening it marks it as read, puts the list in one column, and closing it brings the pages back.
  // (The list takes no tap while it scrolls.)
  await expect(opened).toHaveCSS("pointer-events", "auto")
  await opened.tap()
  await expectSplit(page)
  await reader(page).getByRole("button", { name: "Save", exact: true }).first().tap()
  await closeStory(page)
  await expect(opened).toBeVisible()
  await expect
    .poll(async () => {
      const now = await box(opened)
      return [Math.abs(now.left - place.left), Math.abs(now.width - place.width)]
    })
    .toEqual([0, 0])
  const [left, right] = await findSpread()
  expect([left.ids, right.ids]).toEqual(spread.map(({ ids }) => ids))
  expect(Math.abs(left.bottom - right.bottom)).toBeLessThanOrEqual(8)

  // The whole list, loaded page by page on the way down, and the same places on the way up.
  await scrollBy(page, -100_000)
  const down = await readWholeList(page)
  await scrollBy(page, -100_000)
  const again = await readWholeList(page)
  expect(again.sides).toEqual(down.sides)
  expect(again.ids).toEqual(down.ids)
})

test("OPEN-DUO-ASIDE: the open row Outside the news fills both pages, with no hole beside it", async ({
  mock,
  openApp,
}) => {
  await mock.dataset("not-news")
  const page = await openDuo(openApp)
  const rows = page.locator(".aside-story")
  await expect(async () => {
    await scrollBy(page, 2000)
    await expect(toggle(page)).toBeInViewport({ timeout: 200 })
  }).toPass()
  await toggle(page).tap()
  await expect(rows.first()).toBeVisible()
  const heading = await box(toggle(page))
  const boxes = await rows.evaluateAll((all) =>
    all.map((row) => row.getBoundingClientRect().toJSON()),
  )
  // Read down the left page and then down the right one, and so on: where each column ends.
  const columns = []
  for (const { bottom, left, right, top } of boxes) {
    const isLeft = right <= CREASE[0]
    expect(isLeft || left >= CREASE[1]).toBe(true)
    if (columns.at(-1)?.isLeft !== isLeft) {
      columns.push({ isLeft, top })
    }
    columns.at(-1).bottom = bottom
  }
  expect(columns.length).toBeGreaterThan(1)
  expect(columns[0].isLeft).toBe(true)
  // Whole columns, not a zigzag: a page holds several stories.
  expect(columns.length).toBeLessThan(boxes.length / 2)
  // The right page starts level with the row's own line, and both end together.
  expect(Math.abs(columns[1].top - heading.top)).toBeLessThanOrEqual(8)
  expect(Math.abs(columns[0].bottom - columns[1].bottom)).toBeLessThanOrEqual(8)
})
