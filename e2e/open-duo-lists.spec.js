import { cards } from "./support/app.js"
import { box, inBand, IPHONE_UA, LANDSCAPE, reader } from "./support/duo.js"
import { expect, test } from "./support/fixtures.js"
import { settle } from "./support/list-place.js"
import { EVERY_LIST_TOOL } from "./support/list-tools.js"
import { toggle } from "./support/not-news.js"
import { savedHoldsAll } from "./support/saved-list.js"

// `plain`: the plain editorial list, for what is checked of its two pages and its bar. It is Saved,
// served the stories of All; All itself is a magazine.
const openDuo = async (openApp, { plain = false, ...options } = {}) => {
  const { context, page } = await openApp({
    ...LANDSCAPE,
    path: plain ? null : "/all",
    touch: true,
    userAgent: IPHONE_UA,
    ...options,
    settings: { markReadBy: "manually", showStatus: "all", themeMode: "dark", ...options.settings },
  })
  if (plain) {
    await savedHoldsAll(context)
    await page.goto("/starred")
  }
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
// A page of two columns, one on each page of the book: of the magazine of All, or of the plain list.
const spreads = ".feedmag-page, .article-fold-pair"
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
      [...pair.querySelectorAll(":scope > .feedmag-column, :scope > .article-fold-page")].map(
        (column) => ({
          bottom: column.lastElementChild?.getBoundingClientRect().bottom ?? null,
          ids: [...column.querySelectorAll("a[data-entry-id]")].map((row) => row.dataset.entryId),
        }),
      ),
    ),
  )

const countInTitle = async (page) =>
  Number.parseInt(await page.locator(".list-title-count").textContent(), 10)

/**
 * Goes down the whole list, of `count` stories or as many as its title says. Returns the ids in
 * reading order, the side of each, those that changed side after they were first seen, and how far
 * apart the two columns of every spread end.
 */
const readWholeList = async (page, count = null) => {
  const total = count ?? (await countInTitle(page))
  await scrollBy(page, -100_000)
  const seen = new Map()
  const firstSides = new Map()
  await expect
    .poll(
      async () => {
        for (const [left, right] of await readSpreads(page)) {
          for (const [side, column] of [left, right].entries()) {
            for (const id of column?.ids ?? []) {
              firstSides.set(id, firstSides.get(id) ?? ["left", "right"][side])
            }
          }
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
  const sides = Object.fromEntries(
    pages.flatMap((one) => one.ids.map((id, index) => [id, one.sides[index]])),
  )
  return {
    gaps: pages.map(({ gap }) => gap),
    ids: pages.flatMap(({ ids }) => ids),
    moved: Object.keys(sides).filter((id) => sides[id] !== firstSides.get(id)),
    sides,
  }
}

/** Down the list step by step: between two steps every story moves by the step, and by nothing else. */
const expectNoJump = async (page) => {
  const readTops = () =>
    cards(page).evaluateAll((all) =>
      all.map((card) => [card.dataset.entryId, card.getBoundingClientRect().top]),
    )
  let before = new Map(await readTops())
  for (let step = 0; step < 12; step += 1) {
    const { scrollTop } = await listScroller(page).evaluate(({ scrollTop: top }) => ({
      scrollTop: top,
    }))
    await scrollBy(page, 220)
    const moved = await listScroller(page).evaluate((node, top) => node.scrollTop - top, scrollTop)
    const after = new Map(await readTops())
    const jumps = [...after]
      .filter(([id]) => before.has(id))
      .map(([id, top]) => Math.abs(before.get(id) - top - moved))
    expect(Math.max(0, ...jumps), `step ${step}`).toBeLessThanOrEqual(1)
    before = after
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
    // Without the folding of repeated stories, which has its own scenarios: here and in
    // feed-triage.spec.js, for what it does to a list on the move.
    // With this dataset the magazine of a big folder, as of All, moves 106px on the first step down:
    // the plain list is what stands still here.
    const page = await openDuo(openApp, {
      plain: dataset === "sidebar",
      settings: { feedTriage: false },
    })
    await expect(page.locator(spreads).first()).toBeVisible()
    // A day's label stands in a column, over its first story. Of the magazine's first day, it is
    // the one assistive tech reads.
    await expect(page.locator(spreads).locator("h2").first()).toBeAttached()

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
    // Further down too, where stories come into the page as the list goes by, estimated until then.
    await expectNoJump(page)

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

  // The whole list, loaded page by page on the way down: each story stays where it was first seen, at
  // the top and where more came, and is there the next time.
  await scrollBy(page, -100_000)
  const first = await readSpreads(page)
  const down = await readWholeList(page)
  for (const [side, column] of first.flatMap((columns) => [...columns.entries()])) {
    for (const story of column.ids) {
      expect(down.sides[story], story).toBe(["left", "right"][side])
    }
  }
  expect(down.moved).toEqual([])
  const again = await readWholeList(page)
  expect(again.sides).toEqual(down.sides)
  expect(again.ids).toEqual(down.ids)
})

/** Hides the stories with this word in their headline, as another tab would; none brings them back. */
const muteWord = (page, word) =>
  page.evaluate((term) => {
    const rule = {
      createdAt: Date.now(),
      expiresAt: null,
      id: "m1",
      kind: "word",
      label: term,
      term,
    }
    const newValue = JSON.stringify(term ? [rule] : [])
    localStorage.setItem("mutes-v1", newValue)
    globalThis.dispatchEvent(
      new StorageEvent("storage", { key: "mutes-v1", newValue, storageArea: localStorage }),
    )
  }, word)

/** Stories of one topic here and there among the others, with headlines of one to four lines. */
const scatter = async (mock, word, count) => {
  const tail =
    "the harbour keeps its lamps lit for the boats that come home late from the long strait"
  for (let index = 0; index < count; index += 1) {
    const words = tail.split(" ").slice(0, 2 + ((index * 5) % 15))
    await mock.inject(1, {
      age: 20 + index * 37,
      feed: 1 + (index % 6),
      title: `${word} ${index + 1}: ${words.join(" ")}`,
    })
  }
}

test("OPEN-DUO-RETURN: stories that were muted, a few on every page, come back to the places they had", async ({
  mock,
  openApp,
}) => {
  await mock.dataset("lists")
  await scatter(mock, "Zeppelin", 9)
  await scatter(mock, "Lighthouse", 7)
  // Without the folding of repeated stories, which has its own scenario.
  const page = await openDuo(openApp, { settings: { feedTriage: false } })
  // A search keeps the plain list, and mutes apply to it (Saved and History ignore them). Every
  // headline of this scenario has the letter.
  await inRail(page, "Search").tap()
  await page.getByRole("dialog").getByRole("textbox").first().fill("e")
  await page.keyboard.press("Enter")
  await expect(page.locator(".article-fold-pair").first()).toBeVisible()
  const before = await readWholeList(page)
  await muteWord(page, "zeppelin")
  const without = await readWholeList(page, before.ids.length - 9)
  expect(before.ids.filter((id) => !without.ids.includes(id))).toHaveLength(9)
  for (const [id, side] of Object.entries(without.sides)) {
    expect(side, id).toBe(before.sides[id])
  }
  // Another word instead of the first one: some come back while others go.
  await muteWord(page, "lighthouse")
  await readWholeList(page, before.ids.length - 7)
  await muteWord(page, "")
  expect(await readWholeList(page)).toEqual(before)
})

test("OPEN-DUO-REPEATED: repeated stories, folded a moment after the list opens, leave no hole", async ({
  mock,
  openApp,
}) => {
  await mock.dataset("lists")
  await scatter(mock, "Harbour", 16)
  // The same headline from four sources within minutes, as when an agency sends it: one stays.
  const titles = [
    "Government announces a sweeping reform of public transport funding in every region",
    "Night ferries return to the bay after nine years ashore",
    "The museum opens its cellar and finds a second one under it",
  ]
  for (const [group, title] of titles.entries()) {
    for (let copy = 0; copy < 4; copy += 1) {
      await mock.inject(1, { age: 30 + group * 200 + copy, feed: 1 + copy, title })
    }
  }
  for (const plain of [false, true]) {
    const page = await openDuo(openApp, { plain })
    await expect(page.locator(spreads).first()).toBeVisible()
    const { gaps, ids } = await readWholeList(page, (await countInTitle(page)) - 9)
    expect(new Set(ids).size, "no story is in two spreads").toBe(ids.length)
    expect(Math.max(...gaps.slice(0, -1)), "all but the last end together").toBeLessThanOrEqual(8)
    await page.context().close()
  }
})

/** The stories of the list itself, without those of the row at its end. */
const countNews = async (page) => {
  const all = await countInTitle(page)
  return all - (await page.locator(".aside-story").count())
}

const openAside = async (page) => {
  await expect(async () => {
    await scrollBy(page, 2000)
    await expect(toggle(page)).toBeInViewport({ timeout: 200 })
  }).toPass()
  await toggle(page).tap()
  await expect(page.locator(".aside-story").first()).toBeVisible()
}

test("OPEN-DUO-NEWS: stories given back to the list one by one leave no page uneven", async ({
  mock,
  openApp,
}) => {
  await mock.dataset("not-news")
  const page = await openDuo(openApp)
  await openAside(page)
  const count = (await countNews(page)) + 6
  for (let left = 6; left > 0; left -= 1) {
    const rows = page.locator(".aside-story")
    const id = await rows.first().locator("a[data-entry-id]").getAttribute("data-entry-id")
    await rows.first().getByTestId("this-is-news").tap()
    await expect(page.locator(`.aside-story a[data-entry-id="${id}"]`)).toHaveCount(0)
    // The list makes room for the story over the next frames: a tap meanwhile lands beside its aim.
    await settle(page)
  }
  const { gaps, ids } = await readWholeList(page, count)
  expect(new Set(ids).size).toBe(count)
  expect(Math.max(...gaps.slice(0, -1)), "all but the last end together").toBeLessThanOrEqual(8)
})

test("OPEN-DUO-ASIDE: the open row Outside the news fills both pages, with no hole beside it", async ({
  mock,
  openApp,
}) => {
  await mock.dataset("not-news")
  const page = await openDuo(openApp)
  const rows = page.locator(".aside-story")
  await openAside(page)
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

test("OPEN-DUO-ASIDE-refresh: a refresh with the row open lays its stories out again, new ones too", async ({
  mock,
  openApp,
}) => {
  await mock.dataset("not-news")
  // Refresh on the rail, as an owner who chose it has it.
  const page = await openDuo(openApp, { settings: { listTools: ["refresh", "mark-all"] } })
  await openAside(page)
  const before = await page.locator(".aside-story").count()
  await mock.inject(8, { feed: 43, title: "These lamps are 45% off today only" })
  await inRail(page, "Refresh").tap()
  // The new list starts with the row closed.
  await expect(page.locator(".aside-story")).toHaveCount(0)
  await openAside(page)
  await expect(page.locator(".aside-story")).toHaveCount(before + 8)
  const bottoms = await page.locator(".aside-stories-column").evaluateAll((all) =>
    all.map((column) => {
      const { bottom, left } = column.lastElementChild?.getBoundingClientRect() ?? {}
      return { bottom, count: column.children.length, isLeft: left < 467 }
    }),
  )
  expect(bottoms.length).toBeGreaterThanOrEqual(4)
  for (const index of bottoms.slice(0, -2).keys()) {
    if (index % 2 === 0) {
      const [left, right] = bottoms.slice(index, index + 2)
      expect([left.isLeft, right.isLeft, right.count > 0]).toEqual([true, false, true])
      expect(Math.abs(left.bottom - right.bottom)).toBeLessThanOrEqual(8)
    }
  }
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
  const page = await openDuo(openApp, {
    plain: true,
    settings: { listTools: ["refresh", "mark-all"] },
  })
  await expect(inRail(page, "Refresh")).toBeVisible()
  // One size of icon, in the rail and in the bar.
  const readIcons = (tools) =>
    tools
      .getByRole("button")
      .locator("svg")
      .evaluateAll((all) => [...new Set(all.map((icon) => icon.getBoundingClientRect().width))])
  expect(await readIcons(rail(page))).toEqual([20])
  await openStory(page)
  expect(await readIcons(page.locator(".list-dock-tools"))).toEqual([20])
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

for (const layout of ["column", "editorial"]) {
  test(`OPEN-DUO-QUICK-TAP-${layout}: a story tapped as soon as its list shows stays where it was tapped`, async ({
    openApp,
  }) => {
    const page = await openDuo(openApp, { settings: { articleListLayout: layout } })
    await expect(cards(page).first()).toBeVisible()
    const { tapped, tops } = await page.evaluate(async () => {
      /* eslint-disable unicorn/consistent-function-scoping -- they run in the page */
      const nextFrame = () => new Promise((resolve) => requestAnimationFrame(resolve))
      const findStory = (id = "") =>
        document.querySelector(
          `.entry-col a[data-entry-id][href^="/feed/2/entry/${CSS.escape(id)}"]`,
        )
      /* eslint-enable unicorn/consistent-function-scoping */
      history.pushState(null, "", "/feed/2")
      dispatchEvent(new PopStateEvent("popstate"))
      while (!findStory()) {
        await nextFrame()
      }
      await nextFrame()
      const story = findStory()
      const { entryId } = story.dataset
      const { top } = story.getBoundingClientRect()
      story.click()
      // Where the story stands in every frame while the list takes its half of the phone.
      const places = []
      for (let frame = 0; frame < 45; frame += 1) {
        await nextFrame()
        places.push(findStory(entryId)?.getBoundingClientRect().top)
      }
      return { tapped: top, tops: places }
    })
    await expectSplit(page)
    // The list may lift it a little, to show it whole; the bars above it take a few pixels too.
    const moves = tops.filter((top) => top !== undefined).map((top) => Math.abs(top - tapped))
    expect(moves.length).toBeGreaterThan(40)
    expect(Math.max(...moves)).toBeLessThan(30)
  })
}

test("OPEN-DUO-DOCK-FOCUS: closing the story takes the focus to the same button in the rail", async ({
  openApp,
}) => {
  // Every tool on the rail, so that it has no More of its own.
  const page = await openDuo(openApp, { settings: { listTools: EVERY_LIST_TOOL } })
  for (const name of [MARK_ALL, "Undo", MORE]) {
    await openStory(page)
    await inBar(page, name).focus()
    await closeStory(page)
    // More is in the rail only while it has something to hold.
    await expect(
      name === MORE ? rail(page).getByRole("button").first() : inRail(page, name),
    ).toBeFocused()
  }
  const few = await openDuo(openApp, { settings: { listTools: ["refresh"] } })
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
    // Refresh tells the age of the list as its value.
    /^RefreshUpdated /,
    "Select",
    "DateAny time",
    "SortNewest first",
    "Mark older stories as read",
    "Choose buttons",
  ])
  const menu = await box(page.getByRole("menu").first())
  expect(menu.right).toBeLessThanOrEqual(CREASE[0])
  await page.getByRole("menuitem", { name: "Mark older stories as read" }).tap()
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
  // Selecting started in More: the focus goes back there.
  await expect(inBar(page, MORE)).toBeFocused()
})

test("OPEN-DUO-DOCK-FILTER: a search made from More keeps its chip beside the three buttons", async ({
  openApp,
}) => {
  const page = await openDuo(openApp, { plain: true })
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

test("LEFTOVERS-SEARCH-DUO: the search dialog on the open book stays clear of the rail and the crease", async ({
  openApp,
}) => {
  const page = await openDuo(openApp)
  await inRail(page, "Search").tap()
  const dialog = page.locator(".search-modal")
  await expect(dialog).toBeVisible()
  // The dialog zooms in; its place is measured once it has settled.
  await expect(dialog).toHaveClass(/zoomModal-appear-done/)
  const rail = await box(page.locator(".medium-navigation-rail"))
  const fold = await page.evaluate(() =>
    Number.parseFloat(getComputedStyle(document.body).getPropertyValue("--nf-fold-left")),
  )
  const bounds = await box(dialog)
  // Sixteen pixels at least from the rail, and nothing of the dialog over the crease.
  expect(bounds.left).toBeGreaterThanOrEqual(rail.right + 16 - 0.5)
  expect(bounds.right).toBeLessThanOrEqual(fold + 0.5)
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

for (const [size, percent] of [
  ["regular", 100],
  ["large", 200],
]) {
  test(`OPEN-DUO-DOCK-ASK-${size}: the question fits the list's page in Portuguese, at ${percent}% text`, async ({
    openApp,
  }) => {
    const page = await openDuo(openApp, {
      settings: { language: "pt-BR", skipMarkAllReadConfirmation: false },
    })
    await page.addStyleTag({ content: `html { font-size: ${percent}% !important }` })
    // The headline, clear of the story's own menu. Of the second story: the header stands on the
    // first one's photo.
    await cards(page)
      .nth(1)
      .tap({ position: { x: 40, y: 40 } })
    await expectSplit(page)
    await page.locator(`${listBar} .mark-all-read-action`).tap()
    const question = page.locator(".mark-all-read-popconfirm")
    await expect(question).toBeVisible()
    await expect
      .poll(async () => {
        const { left, right } = await box(question)
        return left >= 80 && right <= CREASE[0]
      })
      .toBe(true)
    for (const button of await question.getByRole("button").all()) {
      // At its full size: the question grows into place.
      await expect
        .poll(async () => {
          const { height } = await box(button)
          return height
        })
        .toBeGreaterThanOrEqual(44)
      const [{ bottom, left, right }, bounds] = await Promise.all([box(button), box(question)])
      expect(left).toBeGreaterThanOrEqual(bounds.left)
      expect(right).toBeLessThanOrEqual(bounds.right)
      expect(bottom).toBeLessThanOrEqual(bounds.bottom)
      expect(await button.evaluate((node) => node.scrollWidth - node.clientWidth)).toBe(0)
    }
  })
}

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
