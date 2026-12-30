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
const listBar = ".entry-col .list-pill-bar"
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

const MORE = "More list options"
const MARK_ALL = "Mark all as read"
const rail = (page) => page.locator(".list-control-rail")
const inBar = (page, name) =>
  page.locator(listBar).getByRole("button", { name, exact: true, includeHidden: false })
const inRail = (page, name) => rail(page).getByRole("button", { name, exact: true })
const openStory = async (page) => {
  await cards(page).first().tap()
  await expectSplit(page)
}
/** Without a tap, which would also close what is open over the list. */
const closeStoryUnder = async (page) => {
  await reader(page)
    .getByRole("button", { name: "Back to list" })
    .first()
    .evaluate((button) => button.click())
  await expect(reader(page)).toHaveCount(0)
}

test("OPEN-DUO-DOCK-TOOLS: beside a story the list takes its whole page and its tools stand in the pinned bar", async ({
  mock,
  openApp,
}) => {
  await mock.dataset("lists")
  const page = await openDuo(openApp, { settings: { listRailButtons: ["refresh", "mark-all"] } })
  await expect(inRail(page, "Refresh")).toBeVisible()
  await openStory(page)
  await expect(rail(page)).toBeHidden()

  // The page ends at 475.5 and the list keeps 12px from it.
  const card = await box(cards(page).first())
  expect(card.right).toBeCloseTo(463.5, 0)
  const names = [MORE, MARK_ALL, "Undo"]
  const places = () => Promise.all(names.map((name) => box(inBar(page, name))))
  const bounds = await places()
  expect(bounds.map(({ width, height }) => [width, height])).toEqual([
    [48, 48],
    [48, 48],
    [48, 48],
  ])
  expect(bounds.slice(1).map(({ left }, index) => left - bounds[index].right)).toEqual([8, 8])
  expect(bounds[2].right).toBeCloseTo(463.5, 0)
  expect(new Set(bounds.map(({ top }) => top)).size).toBe(1)
  await expect(inBar(page, "Undo")).toHaveAttribute("aria-disabled", "true")
  await expect(inBar(page, MARK_ALL)).not.toHaveAttribute("aria-disabled", "true")

  // Pinned: they stay at the top while the stories go by, under no word of the crease.
  await scrollBy(page, 650)
  const pinned = await places()
  expect(Math.max(...pinned.map(({ bottom }) => bottom))).toBeLessThanOrEqual(70)
  expect(pinned.map(({ left }) => left)).toEqual(bounds.map(({ left }) => left))
  expect(await inBand(page, ".entry-col", CREASE)).toEqual([])

  // Marking all dims one and lights the other; neither moves.
  await inBar(page, MARK_ALL).tap()
  await expect(inBar(page, "Undo")).not.toHaveAttribute("aria-disabled", "true")
  await expect(inBar(page, MARK_ALL)).toHaveAttribute("aria-disabled", "true")
  expect(await places()).toEqual(pinned)
})

test("OPEN-DUO-DOCK-FOCUS: closing the story takes the focus to the same button in the rail", async ({
  openApp,
}) => {
  const page = await openDuo(openApp)
  for (const name of [MARK_ALL, "Undo", MORE]) {
    await openStory(page)
    await inBar(page, name).focus()
    await closeStory(page)
    // More is in the rail only while it has something to hold.
    await expect(
      name === MORE ? rail(page).getByRole("button").first() : inRail(page, name),
    ).toBeFocused()
  }
  const few = await openDuo(openApp, { settings: { listRailButtons: ["refresh"] } })
  await openStory(few)
  await inBar(few, MORE).focus()
  await closeStory(few)
  await expect(inRail(few, MORE)).toBeFocused()
  // Mark all is in the rail's More here: the focus goes to the button that has it.
  await openStory(few)
  await inBar(few, MARK_ALL).focus()
  await closeStory(few)
  await expect(inRail(few, MORE)).toBeFocused()
})

test("OPEN-DUO-DOCK-MENU: More has all the rail had, its dialog outlives the story, and selecting takes the bar", async ({
  mock,
  openApp,
}) => {
  await mock.dataset("lists")
  const page = await openDuo(openApp)
  await openStory(page)
  await inBar(page, MORE).tap()
  await expect(page.getByRole("menuitem")).toHaveText([
    "Search",
    "Refresh",
    "Select",
    "DateAny time",
    "SortNewest first",
    "Mark older articles as read",
    "Choose buttons",
  ])
  const menu = await box(page.getByRole("menu").first())
  expect(menu.right).toBeLessThanOrEqual(CREASE[0])
  await page.getByRole("menuitem", { name: "Mark older articles as read" }).tap()
  await page
    .getByRole("menuitem", { name: /^Older than/ })
    .first()
    .tap()
  const ageDialog = page.getByRole("dialog", { name: /^Older than/ })
  await expect(ageDialog).toBeVisible()
  await closeStoryUnder(page)
  await expect(ageDialog).toBeVisible()
  await ageDialog.getByRole("button", { name: "Cancel", exact: true }).tap()
  await expect(ageDialog).toBeHidden()

  await openStory(page)
  await inBar(page, MORE).tap()
  await page.getByRole("menuitem", { name: "Select" }).tap()
  await expect(inBar(page, "Cancel")).toBeVisible()
  for (const name of [MORE, MARK_ALL, "Undo"]) {
    await expect(inBar(page, name)).toHaveCount(0)
  }
  await inBar(page, "Cancel").tap()
  await expect(inBar(page, MARK_ALL)).toBeVisible()
})

test("OPEN-DUO-DOCK-FILTER: a search made from More keeps its chip beside the three buttons", async ({
  openApp,
}) => {
  const page = await openDuo(openApp)
  await openStory(page)
  const before = await box(inBar(page, MORE))
  await inBar(page, MORE).tap()
  await page.getByRole("menuitem", { name: "Search", exact: true }).tap()
  await page.getByRole("dialog").getByRole("textbox").first().fill("curto")
  await page.keyboard.press("Enter")
  // Another list: the story closes, as from the rail. The next one opens beside it.
  await expect(reader(page)).toHaveCount(0)
  await openStory(page)
  const chip = page.locator(listBar).locator(".active-search-filter")
  await expect(chip).toContainText("curto")
  const after = await box(inBar(page, MORE))
  expect([after.left, after.width]).toEqual([before.left, before.width])
  const chipBounds = await box(chip)
  expect(chipBounds.right).toBeLessThanOrEqual(after.left)
  expect(await inBand(page, listBar, CREASE)).toEqual([])
})

test("OPEN-DUO-DOCK-BULK: Mark all asks inside the list's page, and the question and its Undo outlive the story", async ({
  mock,
  openApp,
}) => {
  const page = await openDuo(openApp, { settings: { skipMarkAllReadConfirmation: false } })
  await openStory(page)
  const alreadyRead = await mock.readIds()
  const question = page.locator(".mark-all-read-popconfirm")
  await inBar(page, MARK_ALL).tap()
  await expect(question).toBeVisible()
  await expect
    .poll(async () => {
      const bounds = await box(question)
      return bounds.left >= 80 && bounds.right <= CREASE[0]
    })
    .toBe(true)
  await closeStoryUnder(page)
  await expect(question).toBeVisible()
  await question.getByRole("button", { name: "Cancel", exact: true }).tap()
  await expect(question).toBeHidden()
  expect(await mock.readIds()).toEqual(alreadyRead)

  await openStory(page)
  await inBar(page, MARK_ALL).tap()
  await question.getByRole("button", { name: MARK_ALL, exact: true }).tap()
  await expect(inBar(page, "Undo")).not.toHaveAttribute("aria-disabled", "true")
  await expect(reader(page)).toBeVisible()
  const marked = await mock.readIds()
  expect(marked.length).toBeGreaterThan(alreadyRead.length)
  await closeStory(page)
  await inRail(page, "Undo").tap()
  await expect.poll(() => mock.readIds()).toEqual(alreadyRead)
})

test("OPEN-DUO-DOCK-RUNNING: a bulk mark goes on while the story closes, and gives its Undo", async ({
  mock,
  openApp,
}) => {
  const page = await openDuo(openApp)
  await openStory(page)
  let release
  const held = new Promise((resolve) => {
    release = resolve
  })
  let requests = 0
  await page.route("**/v1/entries", async (route) => {
    if (route.request().method() === "PUT") {
      requests += 1
      await held
    }
    await route.continue()
  })
  await inBar(page, MARK_ALL).tap()
  await expect(inBar(page, MARK_ALL)).toHaveAttribute("aria-busy", "true")
  await expect.poll(() => requests).toBe(1)
  await closeStory(page)
  await expect(inRail(page, MARK_ALL)).toHaveAttribute("aria-busy", "true")
  release()
  await expect(inRail(page, "Undo")).not.toHaveAttribute("aria-disabled", "true")
  await openStory(page)
  const marked = await mock.readIds()
  await inBar(page, "Undo").tap()
  await expect
    .poll(async () => {
      const now = await mock.readIds()
      return now.length < marked.length
    })
    .toBe(true)
})

test("OPEN-DUO-DOCK-HISTORY: History has More and Undo in the bar, and no Mark all", async ({
  mock,
  openApp,
}) => {
  await mock.inject(5, { status: "read" })
  const page = await openDuo(openApp, { path: "/history" })
  await openStory(page)
  await expect(inBar(page, MORE)).toBeVisible()
  await expect(inBar(page, "Undo")).toBeVisible()
  await expect(inBar(page, MARK_ALL)).toHaveCount(0)
  await inBar(page, MORE).tap()
  await expect(page.getByRole("menuitem", { name: "Search", exact: true })).toBeVisible()
  await expect(page.getByRole("menuitem", { name: /^Mark/ })).toHaveCount(0)
})

for (const [size, percent] of [
  ["regular", 100],
  ["large", 200],
]) {
  test(`OPEN-DUO-DOCK-NAME-${size}: a long Portuguese name takes its own line under the three buttons, at ${percent}% text`, async ({
    mock,
    openApp,
  }) => {
    await mock.dataset("lists")
    const title = "Agência de notícias internacionais e reportagens extraordinárias"
    await mock.renameFeed(21, title)
    await mock.inject(16, { feed: 21 })
    const page = await openDuo(openApp, {
      path: "/feed/21",
      settings: { language: "pt-BR", themeMode: "light" },
    })
    await page.addStyleTag({ content: `html { font-size: ${percent}% !important }` })
    await openStory(page)
    const name = page.locator(`${listBar} .list-pinned-name`)
    await expect(async () => {
      await scrollBy(page, 1000)
      await expect(name).toBeVisible({ timeout: 300 })
    }).toPass()
    await expect(name).toHaveText(title)
    const buttons = await page
      .locator(".list-dock-tools")
      .getByRole("button")
      .evaluateAll((all) => all.map((button) => button.getBoundingClientRect().toJSON()))
    expect(buttons.map(({ width, height }) => [width, height])).toEqual([
      [48, 48],
      [48, 48],
      [48, 48],
    ])
    expect(new Set(buttons.map(({ top }) => top)).size).toBe(1)
    const bounds = await box(name)
    expect(bounds.top).toBeGreaterThanOrEqual(buttons[2].bottom)
    expect(bounds.right).toBeLessThanOrEqual(CREASE[0])
    // Nothing is cut: the words fit the box that shows them.
    expect(
      await name.evaluate((node) =>
        [node, ...node.querySelectorAll("*")].every(
          (part) =>
            part.scrollWidth <= part.clientWidth + 1 || getComputedStyle(part).display === "inline",
        ),
      ),
    ).toBe(true)
    expect(await inBand(page, listBar, CREASE)).toEqual([])
  })
}
