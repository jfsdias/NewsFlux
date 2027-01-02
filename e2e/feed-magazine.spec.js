import { expect, test } from "./support/fixtures.js"
import { paintedContrast, solidPhotos } from "./support/painted-contrast.js"

/*
 * FEED-MAG — All, Today, one source or one folder read as a magazine in the editorial layout: each
 * story has a shape by its photo and its score, in the order of the list, with every headline whole
 * (docs/design/FEED_MAGAZINE.md). Sizes and top insets of the owner's phones.
 */

const AIR = { width: 420, height: 912, top: 62 }
const FOLD = { width: 475, height: 751, top: 42 }
const DUO = { width: 466, height: 678, top: 0 }
const DUO_OPEN = { width: 951, height: 669, top: 0 }
const CREASE = { left: 467, right: 483 }

// [title, photo]: "large" fills a frame, "small" is declared small, "none" has no picture.
const STORIES = [
  ["Nobody planned the hill path that four villages now share every single morning", "large"],
  ["Owls return to the old centre", "large"],
  ["A new point on the lightning map", "large"],
  ["Stones that walk: ten years of measuring one shoreline a centimetre at a time", "large"],
  ["Nobody plants a forest, says a botanist after thirty years on the same hectare", "none"],
  ["The parrot that learned to ask for silence and now teaches the neighbours", "large"],
  ["Leaves drink dew", "large"],
  [
    "A road closed two years ago turned into a corridor for deer, foxes, and one stubborn cyclist who still counts them all",
    "large",
  ],
  ["Penguins choose their neighbours by the noise they make", "small"],
  ["Three blue eggs and a very old riddle", "large"],
  ["Town hall opens a consultation on park hours", "none"],
  ["When the fog arrives before the boat", "large"],
  ["Stripes confuse flies, not lions", "large"],
  ["A day grew shorter and almost nobody noticed", "large"],
]
const FIRST_ID = 9001
const IDS = STORIES.map((_, index) => FIRST_ID + index)
const PHOTO_SIZES = { large: [1200, 800], small: [150, 100] }

const withStories = (context, stories) =>
  context.route(/\/v1\/((feeds|categories)\/\d+\/)?entries(\?|$)/, async (route) => {
    if (route.request().method() !== "GET") {
      await route.fallback()
      return
    }
    // Saved, the plain editorial list, is served the stories of All.
    const source = new URL(route.request().url())
    source.searchParams.delete("starred")
    const response = await route.fetch({ url: source.href })
    const body = await response.json()
    const base = body.entries ?? []
    if (base.length === 0) {
      await route.fulfill({ response, json: body })
      return
    }
    const { origin } = new URL(route.request().url())
    const now = Date.now()
    const entries = stories.map(([title, photo, feedId], index) => {
      const [width, height] = PHOTO_SIZES[photo] ?? []
      const figure = width
        ? `<figure><img src="${origin}/img/${index + 1}.svg?w=${width}&h=${height}" width="${width}" height="${height}" alt=""></figure>`
        : ""
      return {
        ...base[index % base.length],
        ...(feedId && { feed_id: feedId, feed: { ...base[0].feed, id: feedId } }),
        id: FIRST_ID + index,
        hash: `magazine-${index}`,
        title,
        status: "unread",
        url: `https://example.invalid/${index}`,
        enclosures: [],
        published_at: new Date(now - index * 60_000).toISOString(),
        content: `${figure}<p>An inventory shows why the morning mist is worth more than summer rain. The rest of the story goes on in the full text.</p>`,
      }
    })
    await route.fulfill({ response, json: { ...body, entries, total: entries.length } })
  })

const withFold = (context) =>
  context.addInitScript(() => {
    // eslint-disable-next-line unicorn/consistent-function-scoping -- Runs inside the page.
    const segment = (left, width) => ({
      bottom: 669,
      height: 669,
      left,
      right: left + width,
      top: 0,
      width,
      x: left,
      y: 0,
    })
    Object.defineProperty(globalThis, "viewport", {
      configurable: true,
      value: { segments: [segment(0, 475), segment(475, 476)] },
    })
  })

const openMagazine = async (
  { mock, openApp },
  { bottom = 24, height, right = 0, top, width } = AIR,
  { path = "/feed/21", prepare, settings, stories = STORIES } = {},
) => {
  await mock.dataset("lists")
  const { context, page } = await openApp({
    path: null,
    width,
    height,
    touch: true,
    settings: { markReadBy: "manually", themeMode: "dark", ...settings },
  })
  await withStories(context, stories)
  await prepare?.(context)
  const cdp = await context.newCDPSession(page)
  await cdp.send("Emulation.setSafeAreaInsetsOverride", { insets: { bottom, right, top } })
  await page.goto(path)
  await expect(page.locator(".entry-list a.article-entry").first()).toBeVisible()
  return { cdp, page }
}

const SCROLLER = ".entry-list.adaptive-scroll-area-native, .entry-list .simplebar-content-wrapper"
const scrollTo = (page, top) =>
  page
    .locator(SCROLLER)
    .first()
    .evaluate((element, value) => {
      element.scrollTop = value
    }, top)

/** Every story on screen and just past it: its shape, its box and whether its headline is whole. */
const readStories = (page) =>
  page.evaluate(() =>
    [...document.querySelectorAll(".entry-list .feedmag-cell")].map((cell) => {
      const card = cell.getBoundingClientRect()
      const title = cell.querySelector(".article-entry-title")
      const range = document.createRange()
      range.selectNodeContents(title)
      const text = range.getBoundingClientRect()
      return {
        id: Number(cell.querySelector("a.article-entry").dataset.entryId),
        shape: cell.dataset.feedmagShape,
        box: { bottom: card.bottom, left: card.left, right: card.right, top: card.top },
        isWhole:
          getComputedStyle(title).webkitLineClamp === "none" &&
          text.top >= card.top &&
          text.bottom <= card.bottom + 1 &&
          text.left >= card.left &&
          text.right <= card.right + 1 &&
          title.scrollWidth <= title.clientWidth + 1,
      }
    }),
  )

const onScreen = async (page, { height }) => {
  const stories = await readStories(page)
  return stories.filter(({ box }) => box.bottom > 140 && box.top < height - 100).map(({ id }) => id)
}

/** Scrolls the whole list and returns its stories in the order they are read on the page. */
const readWholeList = async (page) => {
  const seen = new Map()
  for (let top = 0; seen.size < IDS.length && top < 12_000; top += 450) {
    await scrollTo(page, top)
    await page.waitForTimeout(80)
    for (const story of await readStories(page)) {
      seen.set(story.id, story)
    }
  }
  return [...seen.values()]
}

for (const phone of [AIR, FOLD, DUO]) {
  test(`FEED-MAG-${phone.width}: varied shapes, in the list's order, with whole headlines`, async ({
    mock,
    openApp,
  }) => {
    const { page } = await openMagazine({ mock, openApp }, phone)
    const stories = await readWholeList(page)
    expect(stories.map(({ id }) => id)).toEqual(IDS)
    expect(stories.filter(({ isWhole }) => !isWhole)).toEqual([])
    const byId = new Map(stories.map((story) => [story.id, story]))
    const shapeOf = (index) => byId.get(IDS[index]).shape
    expect(shapeOf(0)).toBe("cover")
    expect([shapeOf(4), shapeOf(10)]).toEqual(["text", "text"])
    // Too long for half the width, and too small a photo to fill a frame.
    expect(shapeOf(7)).toMatch(/wide|poster/)
    expect(shapeOf(8)).toBe("inset")
    const shapes = stories.map(({ shape }) => shape)
    expect(shapes.filter((shape) => shape === "tile").length).toBeGreaterThanOrEqual(4)
    expect(shapes.filter((shape) => shape === "tile").length % 2).toBe(0)
    expect(shapes).toContain("wide")

    await scrollTo(page, 0)
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - globalThis.innerWidth,
    )
    expect(overflow).toBeLessThanOrEqual(0)
    await expect(page.locator(".feedmag-tile .grid-card-content").first()).toHaveCSS(
      "border-radius",
      "20px",
    )
  })
}

test("FEED-MAG-duo-open: a spread, read down the left page and then the right, clear of the crease", async ({
  mock,
  openApp,
}) => {
  for (const path of ["/feed/21", "/all", "/today"]) {
    const { page } = await openMagazine({ mock, openApp }, DUO_OPEN, { path, prepare: withFold })
    await expect(page.locator(".feedmag-page").first()).toBeVisible()
    // DOM order is the order of the list, whichever column a story stands in.
    const stories = await readWholeList(page)
    expect(stories.map(({ id }) => id)).toEqual(IDS)
    expect(stories.filter(({ isWhole }) => !isWhole)).toEqual([])

    await scrollTo(page, 0)
    await expect(page.locator(".feedmag-cell-cover")).toBeVisible()
    const first = await page
      .locator(".feedmag-page")
      .first()
      .evaluate((element) => {
        const { bottom, top } = element.getBoundingClientRect()
        const columns = [...element.children].map((column) => {
          const last = column.lastElementChild.getBoundingClientRect()
          const { left, right } = column.getBoundingClientRect()
          return { bottom: last.bottom, left, right }
        })
        return { bottom, columns, top }
      })
    expect(first.top).toBe(0)
    expect(first.columns).toHaveLength(2)
    expect(first.columns[0].right).toBeLessThanOrEqual(CREASE.left)
    expect(first.columns[1].left).toBeGreaterThanOrEqual(CREASE.right)
    expect(Math.abs(first.columns[0].bottom - first.columns[1].bottom)).toBeLessThanOrEqual(1)
    expect(first.bottom).toBeGreaterThanOrEqual(DUO_OPEN.height - 1)
  }
})

for (const themeMode of ["dark", "light"]) {
  test(`FEED-MAG-contrast-${themeMode}: the text of every shape reads over a white photo`, async ({
    mock,
    openApp,
  }) => {
    const { page } = await openMagazine({ mock, openApp }, AIR, {
      path: "/category/11",
      prepare: (context) => solidPhotos(context, "#fff"),
      settings: { themeMode },
    })
    for (const shape of ["tile", "wide"]) {
      const card = `.feedmag-cell-${shape}`
      const found = page.locator(card).first()
      await expect
        .poll(async () => {
          if ((await found.count()) === 0) {
            await page
              .locator(SCROLLER)
              .first()
              .evaluate((element) => element.scrollBy(0, 300))
          }
          return found.count()
        })
        .toBe(1)
      await found.evaluate((element) => element.scrollIntoView({ block: "center" }))
      await expect(found.locator(".grid-card-bleed")).toBeVisible()
      await page.waitForTimeout(300)
      for (const part of ["title", "time", "source-title"]) {
        expect
          .soft(await paintedContrast(page, `${card} .grid-card-${part}`), `${shape} ${part}`)
          .toBeGreaterThanOrEqual(4.5)
      }
    }
  })
}

test("FEED-MAG-photos: a photo that fails moves nothing, one that arrives small is not stretched", async ({
  mock,
  openApp,
}) => {
  const { page } = await openMagazine({ mock, openApp })
  await expect(page.locator(".feedmag-tile .grid-card-cover-ready").first()).toBeVisible()
  const loaded = await readStories(page)

  const broken = await openMagazine({ mock, openApp }, AIR, {
    prepare: (context) => context.route(/\/img\//, (route) => route.abort()),
  })
  await expect(broken.page.locator(".feedmag-tile .grid-card-media:empty").first()).toBeAttached()
  expect(await readStories(broken.page)).toEqual(loaded)

  const tiny = await openMagazine({ mock, openApp }, AIR, {
    prepare: (context) =>
      context.route(/\/img\//, (route) =>
        route.fulfill({
          contentType: "image/svg+xml",
          body: '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="80"><rect width="120" height="80" fill="#3a7"/></svg>',
        }),
      ),
  })
  const small = tiny.page.locator(".feedmag-tile .grid-card-cover-small").first()
  await expect(small).toBeAttached()
  expect(await small.evaluate((element) => getComputedStyle(element).objectFit)).toBe("none")
  expect(await readStories(tiny.page)).toEqual(loaded)
})

test("FEED-MAG-unfold: opening and closing the phone keeps the stories on screen", async ({
  mock,
  openApp,
}) => {
  const { page } = await openMagazine({ mock, openApp }, FOLD)
  await scrollTo(page, 1500)
  await page.waitForTimeout(300)
  const before = await onScreen(page, FOLD)
  expect(before.length).toBeGreaterThan(0)
  const open = { width: 933, height: 704 }
  await page.setViewportSize(open)
  await expect(page.locator(".feedmag-column").first()).toBeVisible()
  const stillShown = async (size) => {
    const ids = await onScreen(page, size)
    return ids.some((id) => before.includes(id))
  }
  await expect.poll(() => stillShown(open)).toBe(true)
  await page.setViewportSize(FOLD)
  await expect(page.locator(".feedmag-column")).toHaveCount(0)
  await expect.poll(() => stillShown(FOLD)).toBe(true)
})

test("FEED-MAG-swipe: a tile answers the swipe, and reading it moves nothing", async ({
  mock,
  openApp,
}) => {
  const { cdp, page } = await openMagazine({ mock, openApp })
  const tile = page.locator(".feedmag-cell-tile").first()
  await expect(tile).toBeVisible()
  await scrollTo(page, 300)
  await page.waitForTimeout(300)
  const before = await readStories(page)
  const box = await tile.boundingBox()
  const y = box.y + box.height / 2
  const touch = (type, x) =>
    cdp.send("Input.dispatchTouchEvent", {
      type,
      touchPoints: x === undefined ? [] : [{ id: 1, x, y }],
    })
  const start = box.x + box.width - 20
  await touch("touchStart", start)
  for (const step of [20, 50, 80, 110, 130]) {
    await touch("touchMove", start - step)
  }
  const shell = tile.locator(".article-entry-card-shell")
  await expect(shell).toHaveClass(/entry-swiping/)
  await expect(tile.locator(".entry-swipe-indicator")).toBeVisible()
  await touch("touchEnd")
  await expect(shell).toHaveClass(/\bread\b/)
  // The card glides back under the finger's mark; then every story is where it was.
  await expect.poll(() => readStories(page)).toEqual(before)
})

test("FEED-MAG-select: the checkbox stands clear of the text and a tap on the photo selects", async ({
  mock,
  openApp,
}) => {
  const { page } = await openMagazine({ mock, openApp })
  await scrollTo(page, 420)
  await page.getByRole("button", { name: "More list options" }).tap()
  await page.getByRole("menuitem", { name: /^Select/ }).tap()
  await expect(page.locator(".list-header-selection")).toBeVisible()
  const tile = page.locator(".feedmag-cell-tile").first()
  await tile.evaluate((element) => element.scrollIntoView({ block: "center" }))
  const boxes = await tile.evaluate((element) => {
    const card = element.getBoundingClientRect()
    const checkbox = element.querySelector('input[type="checkbox"]').getBoundingClientRect()
    const range = document.createRange()
    range.selectNodeContents(element.querySelector(".article-entry-title"))
    const title = range.getBoundingClientRect()
    return { card, checkbox, title }
  })
  expect(boxes.title.left).toBeGreaterThanOrEqual(boxes.checkbox.right)
  expect(boxes.title.right).toBeLessThanOrEqual(boxes.card.right)
  // `tap` waits until the list has stopped: while it scrolls, virtua lets no story take a touch.
  await tile
    .locator("a.article-entry")
    .tap({ position: { x: boxes.card.right - boxes.card.left - 60, y: 40 } })
  await expect(tile.locator('input[type="checkbox"]')).toBeChecked()
  // The photo stays in its colours: the mark is the ring.
  await expect(tile.locator(".grid-card-cover")).toBeVisible()
})

/** Replaces the stories of the feed: each item overrides the fields of one unread story. */
const onlyStories = (items) => (context) =>
  context.route(/\/v1\/feeds\/\d+\/entries(\?|$)/, async (route) => {
    const response = await route.fetch()
    const {
      entries: [base],
    } = await response.json()
    const { origin } = new URL(route.request().url())
    const entries = items.map((item, index) => ({
      ...base,
      id: FIRST_ID + index,
      hash: `only-${index}`,
      status: "unread",
      enclosures: [],
      url: `https://example.invalid/only-${index}`,
      title: `The river and the people who live beside it, part ${index + 1}`,
      published_at: new Date(Date.now() - index * 60_000).toISOString(),
      ...item,
      content: `${item.photo?.(origin) ?? ""}<p>Some words about the river go here.</p>`,
    }))
    await route.fulfill({ response, json: { entries, total: entries.length } })
  })

const openStories = (fixtures, size, items, settings) =>
  openMagazine(fixtures, size, {
    settings,
    prepare: async (context) => {
      if (size === DUO_OPEN) {
        await withFold(context)
      }
      await onlyStories(items)(context)
    },
  })

const boxOf = (locator) => locator.evaluate((node) => node.getBoundingClientRect().toJSON())
// Measured on iOS 27.3: the clock's strip takes 84px of the right page.
const DUO_REAL = { bottom: 34, height: 669, right: 84, top: 0, width: 951 }

test("FEED-MAG-duo-cover: beside a tall right page the cover is one screen high and stays in view", async ({
  mock,
  openApp,
}) => {
  // Headlines too long for tiles: every story of the right page takes its whole width.
  const stories = STORIES.map(([title], index) => [
    index === 0
      ? title
      : `${title}, and what ten years of patient measuring say about the next ten`,
    "large",
  ])
  const { page } = await openMagazine({ mock, openApp }, DUO_REAL, { prepare: withFold, stories })
  const cover = page.locator(".feedmag-cell-cover")
  await expect(cover).toBeVisible()
  await expect
    .poll(async () => {
      const { bottom } = await boxOf(cover.locator(".article-entry-title"))
      return bottom
    })
    .toBeLessThan(DUO_REAL.height - DUO_REAL.bottom)
  const { height } = await boxOf(page.locator(".feedmag-page-cover"))
  expect(height).toBeGreaterThan(DUO_REAL.height + 40)
  await scrollTo(page, 40)
  await expect
    .poll(async () => {
      const { top } = await boxOf(cover)
      return Math.round(top)
    })
    .toBe(0)
})

// Whole: under the pinned pills and above the foot of the window.
const isBelowPills = (card, windowHeight) =>
  card.evaluate((node, bottom) => {
    const box = node.getBoundingClientRect()
    const pills = document.querySelector(".entry-col .list-pill-bar").getBoundingClientRect()
    return box.top >= pills.bottom && box.bottom <= bottom
  }, windowHeight)

test("FEED-MAG-beside: a story opened from two columns stays in view, marked, in the one beside it", async ({
  mock,
  openApp,
}) => {
  for (const path of ["/feed/21", "/all"]) {
    const { page } = await openMagazine({ mock, openApp }, DUO_REAL, { path, prepare: withFold })
    const [id] = IDS.slice(9)
    const card = page.locator(`.feedmag-cell:has(a.article-entry[data-entry-id="${id}"])`)
    await scrollTo(page, 714)
    await expect(card).toBeInViewport()
    await card.locator("a.article-entry").tap()
    await expect(page.locator(".article-container")).toHaveClass(/article-container-docked/)
    await expect(page.locator(".feedmag-page")).toHaveCount(0)
    await expect(card.locator("a.article-entry")).toHaveAttribute("aria-current", "true")
    await expect.poll(() => isBelowPills(card, DUO_REAL.height)).toBe(true)
    const ring = await card
      .locator(".grid-card-content")
      .evaluate((node) => getComputedStyle(node, "::after").boxShadow)
    expect(ring).toContain("inset")
    await page.waitForTimeout(600)
    expect(await isBelowPills(card, DUO_REAL.height)).toBe(true)

    await page
      .locator(".article-container")
      .getByRole("button", { name: "Back to list" })
      .first()
      .tap()
    await expect(page.locator(".feedmag-page").first()).toBeVisible()
    await expect(card).toBeInViewport()
  }
})

test("FEED-MAG-beside-top: a story opened near the top of the list is whole under the name it gets", async ({
  mock,
  openApp,
}) => {
  const { page } = await openMagazine({ mock, openApp }, DUO_REAL, { prepare: withFold })
  const list = page.locator(SCROLLER).first()
  const bar = page.locator(".entry-col .list-pill-bar")
  const cardOf = (index) =>
    page.locator(`.feedmag-cell:has(a.article-entry[data-entry-id="${IDS[index]}"])`)
  const open = async (index) => {
    await cardOf(index)
      .locator("a.article-entry")
      .tap({ position: { x: 100, y: 200 } })
    await expect(page.locator(".article-container")).toHaveClass(/article-container-docked/)
    await expect(page.locator(".feedmag-page")).toHaveCount(0)
  }
  const close = async () => {
    await page
      .locator(".article-container")
      .getByRole("button", { name: "Back to list" })
      .first()
      .tap()
    await expect(page.locator(".feedmag-page").first()).toBeVisible()
  }
  /** What the bar leaves between itself and the story. */
  const readGap = async (index) => {
    const [story, pills] = [await boxOf(cardOf(index)), await boxOf(bar)]
    return Math.round(story.top - pills.bottom)
  }

  // Beside the cover, with the whole header still in sight: the bar has no name in it yet.
  await expect(bar).not.toHaveAttribute("data-pinned")
  await open(1)
  await expect(bar).toHaveAttribute("data-pinned")
  await expect.poll(() => readGap(1)).toBe(8)
  await page.waitForTimeout(400)
  expect(await readGap(1)).toBe(8)
  await close()

  // The cover itself stays the top of the page, behind the header.
  await expect.poll(() => list.evaluate((node) => node.scrollTop)).toBe(0)
  await open(0)
  await page.waitForTimeout(400)
  expect(await list.evaluate((node) => node.scrollTop)).toBe(0)
  await expect(bar).not.toHaveAttribute("data-pinned")
})

// Each with a headline of its own: the same one twice is shown once.
const LONG_LIST = Array.from({ length: 60 }, (_, index) => {
  const [title, photo] = STORIES[index % STORIES.length]
  return [`word${index + 1} ${title}`, photo]
})
/** The stories on screen, top to bottom as the list has them. */
const idsOnScreen = (page) =>
  page.locator(".entry-list a.article-entry").evaluateAll((links) =>
    links
      .filter((node) => {
        const { bottom, top } = node.getBoundingClientRect()
        return bottom > 0 && top < innerHeight
      })
      .map((node) => Number(node.dataset.entryId)),
  )
const openBeside = async (page) => {
  await scrollTo(page, 900)
  await page.waitForTimeout(400)
  const before = await idsOnScreen(page)
  const id = before.at(-1)
  await page
    .locator(`.entry-list a.article-entry[data-entry-id="${id}"]`)
    .tap({ position: { x: 40, y: 20 } })
  await expect(page.locator(".article-container")).toHaveClass(/article-container-docked/)
  await page.waitForTimeout(400)
  return before
}
const closeStory = async (page) => {
  await page
    .locator(".article-container")
    .getByRole("button", { name: "Back to list" })
    .first()
    .tap()
  await expect(page.locator(".article-container")).toHaveCount(0)
  await page.waitForTimeout(600)
}

for (const [name, path, settings] of [
  ["magazine", "/feed/21", {}],
  ["card", "/feed/21", { articleListLayout: "card" }],
]) {
  test(`FEED-MAG-beside-gone-${name}: closing a story finds its place though the first one on screen was muted`, async ({
    mock,
    openApp,
  }) => {
    const { page } = await openMagazine({ mock, openApp }, DUO_REAL, {
      path,
      prepare: withFold,
      settings,
      stories: LONG_LIST,
    })
    const before = await openBeside(page)
    const [gone] = before
    await page.evaluate(
      (word) => {
        const value = JSON.stringify([
          {
            id: "m1",
            kind: "word",
            term: word,
            label: word,
            createdAt: Date.now(),
            expiresAt: Date.now() + 1e8,
          },
        ])
        localStorage.setItem("mutes-v1", value)
        globalThis.dispatchEvent(
          new StorageEvent("storage", {
            key: "mutes-v1",
            newValue: value,
            storageArea: localStorage,
          }),
        )
      },
      `word${gone - FIRST_ID + 1}`,
    )
    await page.waitForTimeout(600)
    await closeStory(page)
    const after = await idsOnScreen(page)
    expect(after).not.toContain(gone)
    expect(after.length).toBeGreaterThan(1)
    expect(after.filter((id) => before.includes(id)).length).toBeGreaterThan(0)
  })
}

test("FEED-MAG-beside-turned: a story closed upright leaves the list where it is when the Duo turns", async ({
  mock,
  openApp,
}) => {
  const { page } = await openMagazine({ mock, openApp }, DUO_REAL, {
    path: "/today",
    prepare: async (context) => {
      await withFold(context)
      // Upright the fold lies across: one page.
      await context.addInitScript(() => {
        const flat = globalThis.viewport
        Object.defineProperty(globalThis, "viewport", {
          configurable: true,
          get: () => (innerWidth > innerHeight ? flat : undefined),
        })
      })
    },
    stories: LONG_LIST,
  })
  const before = await openBeside(page)
  const opened = before.at(-1)
  await page.setViewportSize({ height: DUO_REAL.width, width: DUO_REAL.height })
  await page.waitForTimeout(400)
  await closeStory(page)
  // Read on, with that story now at the top of the screen.
  const link = page.locator(`.entry-list a.article-entry[data-entry-id="${opened}"]`)
  await link.evaluate((node) => {
    let scroller = node.parentElement
    while (scroller && !/auto|scroll/.test(getComputedStyle(scroller).overflowY)) {
      scroller = scroller.parentElement
    }
    scroller.scrollTop += node.getBoundingClientRect().top - scroller.getBoundingClientRect().top
  })
  await page.waitForTimeout(500)
  await page.setViewportSize({ height: DUO_REAL.height, width: DUO_REAL.width })
  await page.waitForTimeout(800)
  // Across the fold a tall story and those beside it are one block, and the list starts at a block:
  // the one with that story stands at the top of the screen, whole, not where the story was opened.
  await expect(link).toBeInViewport()
  const top = await link.evaluate(
    (node) => node.closest('[role="list"] > * > *').getBoundingClientRect().top,
  )
  expect(Math.abs(top)).toBeLessThan(2)
})

// Beside a story the lists of every layout become one column; closed, they are as they were. With
// marking on scroll on, none of that movement is the reader's: it marks no other story.
// "copy" opens the version of another source, which has no card: the card that lists it is the one that stays.
for (const [name, path, settings, stories = LONG_LIST] of [
  ["magazine", "/feed/21", {}],
  ["editorial", "/starred", { showStatus: "all" }],
  ["list", "/feed/21", { articleListLayout: "list" }],
  [
    "copy",
    "/category/11",
    { removeDuplicates: "title", feedTriage: false },
    [21, 22].flatMap((feedId) => LONG_LIST.map((story) => [...story, feedId])),
  ],
]) {
  test(`FEED-MAG-beside-${name}: a story of the right page stays in view, and closing it moves nothing`, async ({
    mock,
    openApp,
  }) => {
    const { cdp, page } = await openMagazine({ mock, openApp }, DUO_REAL, {
      path,
      prepare: withFold,
      settings: { ...settings, markReadOnScroll: true },
      stories,
    })
    // Slow enough for a frame to be painted between the new width and the new rows.
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 })
    const list = page.locator(".entry-list a.article-entry")
    const readTops = () =>
      list.evaluateAll((links) =>
        links
          .map((node) => [node.dataset.entryId, node.getBoundingClientRect().top])
          .filter(([, top]) => top > -100 && top < 669),
      )
    /** How far the stories that were on screen are now from where they stood. */
    const shiftFrom = async (places) => {
      const tops = new Map(
        await list.evaluateAll((links) =>
          links.map((node) => [node.dataset.entryId, node.getBoundingClientRect().top]),
        ),
      )
      return Math.max(
        ...places.map(([entryId, top]) => Math.abs((tops.get(entryId) ?? Infinity) - top)),
      )
    }
    const readIds = async () => {
      const mutations = await mock.mutations()
      return mutations.flatMap(({ entryIds, status }) => (status === "read" ? entryIds : []))
    }
    await scrollTo(page, 420)
    await page.waitForTimeout(900)
    const id = await list.evaluateAll((links) => {
      const link = links.findLast((node) => {
        const { left, top } = node.getBoundingClientRect()
        return left > 475 && top < 610
      })
      return Number(link.dataset.entryId)
    })
    const link = page.locator(`.entry-list a.article-entry[data-entry-id="${id}"]`)
    const copies = page
      .locator(".article-entry-card-shell")
      .filter({ has: page.locator(`a.article-entry[data-entry-id="${id}"]`) })
      .locator(".story-copies-button")
    if (name === "copy") {
      // It is at the foot of the card: the list is where the reader leaves it once it is in sight.
      await copies.scrollIntoViewIfNeeded()
      await page.waitForTimeout(900)
    }
    const before = await readTops()
    const readBefore = await readIds()
    if (name === "copy") {
      await copies.tap()
      expect(await shiftFrom(before)).toBeLessThanOrEqual(1.5)
      await page.locator(".story-copy").tap()
    } else {
      await link.tap({ position: { x: 40, y: 20 } })
    }
    await expect(page.locator(".article-container")).toHaveClass(/article-container-docked/)
    await expect(link).toHaveAttribute("aria-current", "true")
    await page.waitForTimeout(900)
    const { top } = await boxOf(link)
    const { bottom: pills } = await boxOf(page.locator(".entry-col .list-pill-bar"))
    expect(top).toBeGreaterThanOrEqual(pills)
    expect(top).toBeLessThan(DUO_REAL.height / 2)

    await page
      .locator(".article-container")
      .getByRole("button", { name: "Back to list" })
      .first()
      .tap()
    await expect(page.locator(".article-container")).toHaveCount(0)
    await expect.poll(() => shiftFrom(before)).toBeLessThanOrEqual(1.5)
    await page.waitForTimeout(900)
    expect(await shiftFrom(before)).toBeLessThanOrEqual(1.5)
    const readNow = await readIds()
    expect(readNow.filter((read) => !readBefore.includes(read) && read !== id)).toEqual([])
  })
}

for (const [name, phone, prepare, distance] of [
  ["duo-open", DUO_OPEN, withFold, 760],
  ["phone", AIR, undefined, 1130],
]) {
  test(`FEED-MAG-resume-${name}: going back to the place in the list finds the story exactly there`, async ({
    mock,
    openApp,
  }) => {
    const stories = Array.from({ length: 24 }, (_, index) => [
      `Story ${index + 1} walks slowly along the quiet river before the morning bells`,
      "none",
    ])
    const { page } = await openMagazine({ mock, openApp }, phone, { prepare, stories })
    const list = page.locator(SCROLLER).first()
    const placeOfFirst = () =>
      list.evaluate((root) => {
        const { bottom, top } = root.getBoundingClientRect()
        const story = [...root.querySelectorAll("a.article-entry")].find((link) => {
          const box = link.getBoundingClientRect()
          return box.bottom > top && box.top < bottom
        })
        return {
          id: story.dataset.entryId,
          inItem:
            story.getBoundingClientRect().top -
            story.closest('[role="list"] > * > *').getBoundingClientRect().top,
          top: story.getBoundingClientRect().top - top,
        }
      })
    await list.hover()
    await page.mouse.wheel(0, distance)
    await page.waitForTimeout(900)
    const left = await placeOfFirst()
    // On two columns the story is well inside its page: the page's own top is another place.
    if (name === "duo-open") {
      expect(left.inItem).toBeGreaterThan(200)
    }

    await page.reload()
    await page.getByRole("button", { name: "Resume list position" }).click()
    await page.waitForTimeout(900)
    const back = await placeOfFirst()
    expect(back.id).toBe(left.id)
    expect(Math.abs(back.top - left.top)).toBeLessThanOrEqual(2)
  })
}

test("FEED-MAG-one-story: a single story on an open Duo keeps to one side of the crease", async ({
  mock,
  openApp,
}) => {
  const { page } = await openStories({ mock, openApp }, DUO_OPEN, [{}])
  await expect(page.locator(".feedmag-column")).toHaveCount(1)
  const card = await page.locator(".feedmag-cell").boundingBox()
  expect(card.x + card.width).toBeLessThanOrEqual(CREASE.left)
})

const openVersions = async (page, id) => {
  await page
    .locator(`a.article-entry[data-entry-id="${id}"]`)
    .dispatchEvent("contextmenu", { button: 2 })
  await page.getByText("Other versions", { exact: true }).tap()
  await expect(page.locator(".story-copy")).toHaveAttribute("data-copy-id", String(id + 1))
  await page.locator(".list-sheet-wrap .accessible-modal-close-button").tap()
  await expect(page.locator(".story-copy")).toHaveCount(0)
}

test("FEED-MAG-repeated: other versions leave the list in order", async ({ mock, openApp }) => {
  const items = Array.from({ length: 12 }, () => ({}))
  const twice = { title: "The same story twice", url: "https://example.invalid/twice" }
  items[1] = twice
  items[2] = twice
  const { page } = await openStories({ mock, openApp }, DUO_OPEN, items, {
    removeDuplicates: "title",
  })
  const ids = items.map((_, index) => FIRST_ID + index)
  const shown = async () => {
    const stories = await readStories(page)
    return stories.map(({ id }) => id)
  }
  await expect.poll(shown).toEqual(ids.filter((id) => id !== FIRST_ID + 2))
  await openVersions(page, FIRST_ID + 1)
  await expect.poll(shown).toEqual(ids.filter((id) => id !== FIRST_ID + 2))
})

const largePhoto = (origin) =>
  `<figure><img src="${origin}/img/1.svg?w=1200&h=800" width="1200" height="800" alt=""></figure>`

test("FEED-MAG-repeated-phone: other versions keep tile partners together through scrolling", async ({
  mock,
  openApp,
}) => {
  const items = Array.from({ length: 12 }, () => ({ photo: largePhoto }))
  const twice = {
    photo: largePhoto,
    title: "The same story twice",
    url: "https://example.invalid/twice",
  }
  items[3] = twice
  items[4] = twice
  const { page } = await openStories({ mock, openApp }, AIR, items, { removeDuplicates: "title" })
  // The one shown shares its row with the story after its copy.
  const mates = page.locator(".feedmag-pair", {
    has: page.locator(`a.article-entry[data-entry-id="${FIRST_ID + 3}"]`),
  })
  await expect(mates.locator(`a.article-entry[data-entry-id="${FIRST_ID + 5}"]`)).toBeAttached()
  await openVersions(page, FIRST_ID + 3)
  await expect(mates.locator(`a.article-entry[data-entry-id="${FIRST_ID + 5}"]`)).toBeAttached()
  await expect(page.locator(`a.article-entry[data-entry-id="${FIRST_ID + 4}"]`)).toHaveCount(0)
  for (const top of [700, 1100, 1900, 1100, 0, 1900, 0]) {
    await scrollTo(page, top)
    await page.waitForTimeout(120)
    const stories = await readStories(page)
    const ids = stories.map(({ id }) => id)
    expect(new Set(ids).size, `at ${top}`).toBe(ids.length)
  }
})

/** The common WordPress markup: a small slot, a large file. */
const smallSlotPhoto = (origin) =>
  `<figure><img src="${origin}/img/1.svg?w=200&h=133" width="200" height="133" srcset="${origin}/img/1.svg?w=1200&h=800 1200w" sizes="(max-width: 200px) 100vw, 200px" alt=""></figure>`

test("FEED-MAG-srcset: a large file declared for a small slot fills its frame", async ({
  mock,
  openApp,
}) => {
  const { page } = await openStories({ mock, openApp }, AIR, [{ photo: smallSlotPhoto }])
  const cover = page.locator(".feedmag-cell-cover .grid-card-cover")
  await expect(page.locator(".feedmag-cell-cover .grid-card-bleed")).toBeAttached()
  await expect(cover).toHaveCSS("object-fit", "cover")
})

test("FEED-MAG-large-text: no tiles, no broken words, nothing wider than the phone", async ({
  mock,
  openApp,
}) => {
  const { page } = await openMagazine({ mock, openApp }, AIR, {
    path: "/category/11",
    prepare: (context) =>
      context.addInitScript(() => {
        const style = document.createElement("style")
        style.textContent = "html { font-size: 26px !important; }"
        document.addEventListener("DOMContentLoaded", () => document.head.append(style))
      }),
  })
  const stories = await readWholeList(page)
  expect(stories.map(({ id }) => id)).toEqual(IDS)
  expect(stories.filter(({ isWhole }) => !isWhole)).toEqual([])
  expect(stories.map(({ shape }) => shape)).not.toContain("tile")
  const wide = await page.evaluate(() => document.documentElement.scrollWidth)
  expect(wide).toBeLessThanOrEqual(AIR.width)

  // Enlarging an already open magazine stacks each pair one story below the other without JS.
  const open = await openMagazine({ mock, openApp }, DUO, { path: "/category/11" })
  const pair = open.page.locator(".feedmag-pair").first()
  await expect(pair).toBeVisible()
  await open.page.addStyleTag({ content: "html { font-size: 200% !important; }" })
  const stacked = await pair.evaluate((node) => {
    const [first, second] = [...node.children].map((child) => child.getBoundingClientRect())
    return {
      columns: getComputedStyle(node).gridTemplateColumns.split(" ").length,
      firstWidth: Math.round(first.width),
      pairWidth: Math.round(node.getBoundingClientRect().width),
      stackedVertically: second.top >= first.bottom - 1,
    }
  })
  expect(stacked.columns).toBe(1)
  expect(stacked.firstWidth).toBe(stacked.pairWidth)
  expect(stacked.stackedVertically).toBe(true)
})

test("FEED-MAG-elsewhere: other lists and other layouts stay as they are", async ({
  mock,
  openApp,
}) => {
  const saved = await openMagazine({ mock, openApp }, AIR, { path: "/starred" })
  await expect(saved.page.locator("[data-editorial-module]").first()).toBeVisible()
  await expect(saved.page.locator(".feedmag-cell")).toHaveCount(0)
  const column = await openMagazine({ mock, openApp }, AIR, {
    settings: { articleListLayout: "column" },
  })
  await expect(column.page.locator(".row-card-shell").first()).toBeVisible()
  await expect(column.page.locator(".feedmag-cell")).toHaveCount(0)
})
