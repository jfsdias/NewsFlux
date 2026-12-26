import { expect, test } from "./support/fixtures.js"

test.use({ essentials: true })

/*
 * HOME-LEAD — Essential #1 becomes a magazine lead when its photo passes the app's large-photo
 * rule (getPhotoSize === "large"): full-width photo fading into the card's neutral surface, larger
 * whole headline below it, items 2-5 staying the compact numbered list in the same rounded card.
 * On the open iPhone Duo (951x669) the lead fills the left page and items 2-5 stack on the right
 * page, clear of the crease [467, 483] and the 84px right safe-area strip. On the open Fold with
 * no fold reported, the photo sits beside its text once the card is at least 640px wide.
 */

const AIR = { width: 420, height: 912 }
const DUO_CLOSED = { width: 466, height: 678 }
const FOLD_CLOSED_NARROW = { width: 416, height: 657 }
const FOLD_CLOSED = { width: 475, height: 751 }
const FOLD_OPEN_COMPACT = { width: 616, height: 816 }
const FOLD_OPEN_PORTRAIT = { width: 704, height: 933 }
const FOLD_OPEN_LANDSCAPE = { width: 933, height: 704 }
const DUO_OPEN = { width: 951, height: 669 }
const CREASE = [467, 483]
const STRIP = 84

const BASE_STORIES = [
  {
    id: 9501,
    feedIndex: 0,
    photo: "large",
    title: "Coastal ferry timetable returns to all-night crossings after pier rebuild",
  },
  {
    id: 9502,
    feedIndex: 1,
    photo: "large",
    title: "Botanical archive digitises nineteenth-century meadow drawings",
  },
  {
    id: 9503,
    feedIndex: 2,
    photo: "large",
    title: "City tramway tests regenerative braking along the hillside loop",
  },
  {
    id: 9504,
    feedIndex: 3,
    photo: "none",
    title: "Municipal library extends quiet reading hours on winter Sundays",
  },
  {
    id: 9505,
    feedIndex: 4,
    photo: "large",
    title: "Harbour lightkeepers publish forty years of foghorn logbooks",
  },
  {
    id: 9506,
    feedIndex: 5,
    photo: "large",
    title: "Regional bakers agree on a shared heritage grain standard",
  },
]

const PHOTO_DIMS = {
  large: [1200, 800],
  small: [150, 100],
}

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

const buildFigure = (origin, story) => {
  if (story.photo === "none") {
    return ""
  }
  if (story.photo === "broken") {
    return `<figure><img src="${origin}/img/broken-${story.id}.png" width="1200" height="800" alt=""></figure>`
  }
  const [width, height] = PHOTO_DIMS[story.photo] ?? PHOTO_DIMS.large
  const path = story.photoPath ?? `/img/${story.id}.svg?w=${width}&h=${height}`
  return `<figure><img src="${origin}${path}" width="${width}" height="${height}" alt=""></figure>`
}

const withLeadStories = (context, stories) =>
  context.route(/\/v1\/entries(\?|$)/, async (route) => {
    if (route.request().method() !== "GET") {
      await route.fallback()
      return
    }
    const url = new URL(route.request().url())
    if (
      url.searchParams.get("status") === "read" ||
      url.searchParams.get("starred") === "true" ||
      url.searchParams.get("order") === "id"
    ) {
      await route.fulfill({ status: 200, json: { entries: [], total: 0 } })
      return
    }
    const response = await route.fetch()
    const body = await response.json()
    const base = body.entries ?? []
    if (base.length === 0) {
      await route.fulfill({ response, json: body })
      return
    }
    // Distinct feeds from the mock dataset so each story keeps its own source chip.
    const uniqueFeeds = []
    const seenFeeds = new Set()
    for (const entry of base) {
      if (entry.feed && !seenFeeds.has(entry.feed.id)) {
        seenFeeds.add(entry.feed.id)
        uniqueFeeds.push(entry.feed)
      }
    }
    const { origin } = url
    const now = Date.now()
    const entries = stories.map((story, index) => {
      const feed = uniqueFeeds[story.feedIndex % uniqueFeeds.length]
      const stamp = new Date(now - (story.ageMinutes ?? index + 1) * 60_000).toISOString()
      return {
        ...base[index % base.length],
        id: story.id,
        hash: `lead-${story.id}`,
        title: story.title,
        status: story.status ?? "unread",
        url: `https://example.invalid/story/${story.id}`,
        published_at: stamp,
        created_at: stamp,
        changed_at: stamp,
        feed_id: feed.id,
        feed,
        enclosures: [],
        content: `${buildFigure(origin, story)}<p>Detailed dispatch on the coastal timetable and its engineering milestones.</p>`,
      }
    })
    await route.fulfill({ response, json: { ...body, entries, total: entries.length } })
  })

const openLeadHome = async (
  { mock, openApp },
  {
    fold = false,
    insets = null,
    prepare,
    settings = {},
    stories = BASE_STORIES,
    viewport = AIR,
  } = {},
) => {
  await mock.dataset("lists")
  const opened = await openApp({
    path: null,
    ...viewport,
    touch: true,
    settings: {
      homePanorama: false,
      markReadBy: "manually",
      themeMode: "dark",
      ...settings,
    },
  })
  const { context, page } = opened
  await withLeadStories(context, stories)
  if (fold) {
    await withFold(context)
  }
  await prepare?.(context, page)
  if (insets) {
    const cdp = await context.newCDPSession(page)
    await cdp.send("Emulation.setSafeAreaInsetsOverride", { insets })
  }
  await page.goto("/")
  await expect(page.locator("li.home-essentials-item").first()).toBeVisible()
  await page.evaluate(() => document.fonts.ready)
  return opened
}

const box = async (locator) => {
  const rect = await locator.boundingBox()
  expect(rect).not.toBeNull()
  return rect
}

const hasHorizontalOverflow = (page) =>
  page.evaluate(
    () => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
  )

/** Texts and interactive elements inside `root` whose painted bounds reach `[from, to]`. */
const inBand = (page, [from, to], root = "body") =>
  page.evaluate(
    ([start, end, selector]) => {
      const reaches = (rect, element) => {
        let { bottom, left, right, top } = rect
        for (let node = element; node && node !== document.body; node = node.parentElement) {
          if (getComputedStyle(node).overflowX !== "visible") {
            const clip = node.getBoundingClientRect()
            bottom = Math.min(bottom, clip.bottom)
            left = Math.max(left, clip.left)
            right = Math.min(right, clip.right)
            top = Math.max(top, clip.top)
          }
        }
        return (
          right > left &&
          bottom > Math.max(0, top) &&
          top < innerHeight &&
          left < end - 1 &&
          right > start + 1
        )
      }
      const found = []
      // eslint-disable-next-line unicorn/consistent-function-scoping -- Runs inside the page.
      const isShown = (element) =>
        element.checkVisibility({ opacityProperty: true, visibilityProperty: true })
      for (const base of document.querySelectorAll(selector)) {
        const walker = document.createTreeWalker(base, NodeFilter.SHOW_TEXT)
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          const parent = node.parentElement
          if (
            !node.data.trim() ||
            !isShown(parent) ||
            parent.closest(".a11y-visually-hidden, script, style")
          ) {
            continue
          }
          const range = document.createRange()
          range.selectNodeContents(node)
          if ([...range.getClientRects()].some((rect) => reaches(rect, parent))) {
            found.push(node.data.trim().slice(0, 40))
          }
        }
        for (const element of base.querySelectorAll(
          "a[href], button, input, select, [role='button']",
        )) {
          if (isShown(element) && reaches(element.getBoundingClientRect(), element)) {
            found.push(`<${element.tagName} ${element.className}>`)
          }
        }
      }
      return found
    },
    [from, to, root],
  )

test("HOME-LEAD-1: Essential #1 with a large photo becomes a magazine lead; no-photo and small photo stay compact rows", async ({
  mock,
  openApp,
}) => {
  // Large photo on item #1.
  const withPhoto = await openLeadHome({ mock, openApp })
  const items = withPhoto.page.locator("li.home-essentials-item")
  await expect(items).toHaveCount(5)

  const first = items.nth(0)
  const second = items.nth(1)
  await expect(first).toHaveClass(/home-essentials-lead/)
  await expect(second).not.toHaveClass(/home-essentials-lead/)

  // Only item #1 has a lead photo; items 2-5 keep the compact numbered list inside the same card.
  await expect(withPhoto.page.locator(".home-essentials-lead-media")).toHaveCount(1)
  const photo = first.locator(".home-essentials-lead-photo")
  await expect(photo).toBeVisible()
  await expect(photo).toHaveAttribute("alt", "")
  await expect(first.locator("a[href]")).toHaveCount(1)

  const cardBox = await box(withPhoto.page.locator(".home-essentials-card"))
  const mediaBox = await box(first.locator(".home-essentials-lead-media"))
  const titleBox = await box(first.locator("a.home-essentials-title"))
  expect(Math.abs(mediaBox.width - cardBox.width)).toBeLessThanOrEqual(1.5)
  expect(Math.abs(mediaBox.width / mediaBox.height - 16 / 9)).toBeLessThan(0.05)
  expect(mediaBox.height).toBeLessThanOrEqual(AIR.height * 0.4 + 1)
  // Headline sits on the neutral surface below the photo, not on the photo.
  expect(titleBox.y).toBeGreaterThanOrEqual(mediaBox.y + mediaBox.height - 1)

  // Type token one step above card title (22px vs 17px).
  const leadFontSize = await first
    .locator("a.home-essentials-title")
    .evaluate((el) => Number.parseFloat(getComputedStyle(el).fontSize))
  const rowFontSize = await second
    .locator("a.home-essentials-title")
    .evaluate((el) => Number.parseFloat(getComputedStyle(el).fontSize))
  expect(leadFontSize).toBeGreaterThan(rowFontSize)
  expect(withPhoto.errors).toEqual([])

  // Read state keeps regular weight (400) on the lead headline too.
  const readLead = await openLeadHome({ mock, openApp }, { settings: { markReadBy: "view" } })
  await readLead.page.locator("li.home-essentials-lead a.home-essentials-title").click()
  await expect(readLead.page).toHaveURL(/\/entry\/9501$/)
  await readLead.page.goBack()
  const readFirst = readLead.page.locator("li.home-essentials-item.home-essentials-lead.read")
  await expect(readFirst).toBeVisible()
  const readWeight = await readFirst
    .locator("a.home-essentials-title")
    .evaluate((el) => Number(getComputedStyle(el).fontWeight))
  expect(readWeight).toBe(400)
  expect(readLead.errors).toEqual([])

  // No photo on item #1: today's compact row, no empty frame.
  const noPhoto = await openLeadHome(
    { mock, openApp },
    {
      stories: BASE_STORIES.map((story, index) =>
        index === 0 ? { ...story, photo: "none" } : story,
      ),
    },
  )
  await expect(noPhoto.page.locator(".home-essentials-lead")).toHaveCount(0)
  await expect(noPhoto.page.locator(".home-essentials-lead-media")).toHaveCount(0)
  expect(noPhoto.errors).toEqual([])

  // Small photo on item #1: rejected by getPhotoSize, stays today's compact row, no empty frame.
  const smallPhoto = await openLeadHome(
    { mock, openApp },
    {
      stories: BASE_STORIES.map((story, index) =>
        index === 0 ? { ...story, photo: "small" } : story,
      ),
    },
  )
  await expect(smallPhoto.page.locator(".home-essentials-lead")).toHaveCount(0)
  await expect(smallPhoto.page.locator(".home-essentials-lead-media")).toHaveCount(0)
  expect(smallPhoto.errors).toEqual([])
})

test("HOME-LEAD-2: a lead photo that fails to load falls back to today's row with no empty frame", async ({
  mock,
  openApp,
}) => {
  let failPhoto
  const gate = new Promise((resolve) => {
    failPhoto = resolve
  })
  const { page, errors } = await openLeadHome(
    { mock, openApp },
    {
      stories: BASE_STORIES.map((story, index) =>
        index === 0 ? { ...story, photo: "broken" } : story,
      ),
      prepare: async (context) => {
        await context.route("**/img/broken-9501.png", async (route) => {
          await gate
          await route.fulfill({ status: 404, body: "Not found" })
        })
      },
    },
  )

  // Before the failure settles, the lead reserves its frame.
  await expect(page.locator("li.home-essentials-item").first()).toHaveClass(/home-essentials-lead/)
  await expect(page.locator(".home-essentials-lead-media")).toHaveCount(1)

  failPhoto()

  // Once the photo fails, the lead collapses to today's compact row with zero empty frame.
  await expect(page.locator(".home-essentials-lead")).toHaveCount(0)
  await expect(page.locator(".home-essentials-lead-media")).toHaveCount(0)
  await expect(page.locator("li.home-essentials-item")).toHaveCount(5)
  await expect(
    page.locator("li.home-essentials-item").first().locator("a.home-essentials-title"),
  ).toHaveText(BASE_STORIES[0].title)
  expect(errors).toEqual([])
})

test("HOME-LEAD-3: a long lead headline stays whole with no ellipsis and keeps coverage controls working", async ({
  mock,
  openApp,
}) => {
  const longHeadline =
    "Coastal transit consortium publishes a comprehensive forty-page engineering timetable for rebuilding every storm-damaged breakwater and ferry terminal before winter"
  const stories = [
    { id: 9601, feedIndex: 0, photo: "large", title: longHeadline, ageMinutes: 1 },
    { id: 9602, feedIndex: 1, photo: "large", title: longHeadline, ageMinutes: 2 },
    { id: 9603, feedIndex: 2, photo: "large", title: longHeadline, ageMinutes: 3 },
    ...BASE_STORIES.slice(1),
  ]
  const { page, errors } = await openLeadHome({ mock, openApp }, { stories })
  const first = page.locator("li.home-essentials-item").first()
  await expect(first).toHaveClass(/home-essentials-lead/)

  const title = first.locator("a.home-essentials-title")
  await expect(title).toHaveText(longHeadline)
  const metrics = await title.evaluate((node) => {
    const style = getComputedStyle(node)
    return {
      lineClamp: style.webkitLineClamp,
      overflowX: node.scrollWidth - node.clientWidth,
      overflowY: node.scrollHeight - node.clientHeight,
      textOverflow: style.textOverflow,
    }
  })
  expect(metrics.lineClamp).toBe("none")
  expect(metrics.textOverflow).not.toBe("ellipsis")
  expect(metrics.overflowX).toBeLessThanOrEqual(1)
  expect(metrics.overflowY).toBeLessThanOrEqual(1)

  // Coverage ("+N") button stays clickable and opens the coverage list without opening the story.
  const coverageTrigger = first.locator("button.home-essentials-sources")
  await expect(coverageTrigger).toBeVisible()
  await coverageTrigger.click()
  await expect(page).toHaveURL(/\/$/)
  await expect(first.locator(".home-coverage-panel")).toBeVisible()
  await expect(first.locator(".home-essentials-others a")).toHaveCount(3)
  expect(await hasHorizontalOverflow(page)).toBe(false)
  expect(errors).toEqual([])
})

test("HOME-LEAD-4: loading the lead photo does not move the items below it", async ({
  mock,
  openApp,
}) => {
  let releasePhoto
  const gate = new Promise((resolve) => {
    releasePhoto = resolve
  })
  const { page, errors } = await openLeadHome(
    { mock, openApp },
    {
      prepare: async (context) => {
        await context.route("**/img/9501.svg*", async (route) => {
          await gate
          await route.continue()
        })
      },
    },
  )

  const media = page.locator(".home-essentials-lead-media")
  const photo = page.locator(".home-essentials-lead-photo")
  const secondItem = page.locator("li.home-essentials-item").nth(1)

  await expect(media).toBeVisible()
  // Confirm the image has not loaded yet while held.
  expect(await photo.evaluate((img) => img.naturalWidth)).toBe(0)
  const mediaBefore = await box(media)
  const secondBefore = await box(secondItem)
  expect(mediaBefore.height).toBeGreaterThan(150)

  releasePhoto()
  await expect.poll(() => photo.evaluate((img) => img.complete && img.naturalWidth > 0)).toBe(true)

  const mediaAfter = await box(media)
  const secondAfter = await box(secondItem)
  expect(Math.abs(mediaAfter.height - mediaBefore.height)).toBeLessThanOrEqual(1)
  expect(Math.abs(secondAfter.y - secondBefore.y)).toBeLessThanOrEqual(1)
  expect(errors).toEqual([])
})

test("HOME-LEAD-5: clicking the photo opens the story through the same primary link as the headline", async ({
  mock,
  openApp,
}) => {
  const { page, errors } = await openLeadHome({ mock, openApp })
  const first = page.locator("li.home-essentials-item").first()
  await expect(first).toHaveClass(/home-essentials-lead/)

  const primaryLink = first.locator("a.home-essentials-title")
  const expectedHref = await primaryLink.getAttribute("href")
  expect(expectedHref).toMatch(/\/entry\/9501$/)

  const mediaBox = await box(first.locator(".home-essentials-lead-media"))
  const cx = mediaBox.x + mediaBox.width / 2
  const cy = mediaBox.y + mediaBox.height / 2

  // The hit target at the center of the photo resolves to the single primary link.
  const hitsPrimaryLink = await page.evaluate(
    ([x, y]) => {
      const hit = document.elementFromPoint(x, y)
      const link = document.querySelector("li.home-essentials-lead a.home-essentials-title")
      return Boolean(hit && link && (hit === link || link.contains(hit)))
    },
    [cx, cy],
  )
  expect(hitsPrimaryLink).toBe(true)

  await page.mouse.click(cx, cy)
  await expect(page).toHaveURL(/\/entry\/9501$/)
  expect(errors).toEqual([])
})

test("HOME-LEAD-6: on the open iPhone Duo the lead fills the left page and items 2-5 stack on the right, clear of crease and right strip", async ({
  mock,
  openApp,
}) => {
  const { page, errors } = await openLeadHome(
    { mock, openApp },
    {
      viewport: DUO_OPEN,
      fold: true,
      insets: { top: 0, right: STRIP, bottom: 34, left: 0 },
    },
  )

  await expect(page.locator(".app")).toHaveAttribute("data-book-fold", /.+/)
  await expect(page.locator(".app")).toHaveAttribute("data-window-class", "MEDIUM")

  const items = page.locator("li.home-essentials-item")
  await expect(items).toHaveCount(5)
  const lead = items.nth(0)
  await expect(lead).toHaveClass(/home-essentials-lead/)

  const leadBox = await box(lead)
  const mediaBox = await box(lead.locator(".home-essentials-lead-media"))
  expect(leadBox.x + leadBox.width).toBeLessThanOrEqual(CREASE[0])
  expect(mediaBox.height).toBeLessThanOrEqual(DUO_OPEN.height * 0.4 + 1)

  // Items 2-5 stack vertically on the right page, clear of crease and right 84px strip.
  const rightBoxes = []
  for (let index = 1; index < 5; index += 1) {
    const itemBox = await box(items.nth(index))
    expect(itemBox.x).toBeGreaterThanOrEqual(CREASE[1])
    expect(itemBox.x + itemBox.width).toBeLessThanOrEqual(DUO_OPEN.width - STRIP + 1)
    rightBoxes.push(itemBox)
  }
  for (let index = 1; index < rightBoxes.length; index += 1) {
    expect(Math.abs(rightBoxes[index].x - rightBoxes[0].x)).toBeLessThanOrEqual(1)
    expect(rightBoxes[index].y).toBeGreaterThan(rightBoxes[index - 1].y)
  }

  expect(await inBand(page, CREASE, "section.home-essentials")).toEqual([])
  expect(
    await inBand(page, [DUO_OPEN.width - STRIP, DUO_OPEN.width], "section.home-essentials"),
  ).toEqual([])
  expect(await hasHorizontalOverflow(page)).toBe(false)
  expect(errors).toEqual([])
  // A lead taller than the right page leaves no gap between items 2-5: they stay one card.
  const tall = await openLeadHome(
    { mock, openApp },
    {
      viewport: DUO_OPEN,
      fold: true,
      insets: { top: 0, right: STRIP, bottom: 34, left: 0 },
      stories: BASE_STORIES.map((story, index) =>
        index === 0
          ? {
              ...story,
              title:
                "Coastal transit consortium publishes a comprehensive forty-page engineering timetable for rebuilding every storm-damaged breakwater, ferry terminal and lighthouse road before the winter crossings begin again",
            }
          : story,
      ),
    },
  )
  const tallItems = tall.page.locator("li.home-essentials-item")
  await expect(tallItems).toHaveCount(5)
  const edges = await tallItems.evaluateAll((nodes) =>
    nodes.map((node) => {
      const { bottom, top } = node.getBoundingClientRect()
      return { bottom, top }
    }),
  )
  expect(edges[0].bottom).toBeGreaterThan(edges[4].bottom + 8)
  for (let index = 2; index < 5; index += 1) {
    expect(Math.abs(edges[index].top - edges[index - 1].bottom)).toBeLessThanOrEqual(0.5)
  }

  // With a story open beside it, Home is one column on the left page: photo, headline, then 2-5.
  await tall.page.locator("li.home-essentials-lead a.home-essentials-title").click()
  await expect(tall.page.locator(".entry-col-split")).toBeVisible()
  await expect(tall.page.locator("li.home-essentials-lead")).toBeVisible()
  const stacked = await tallItems.evaluateAll((nodes) =>
    nodes.map((node) => {
      const { bottom, left, right, top } = node.getBoundingClientRect()
      return { bottom, left, right, top }
    }),
  )
  for (const [index, item] of stacked.entries()) {
    expect(item.right).toBeLessThanOrEqual(CREASE[0])
    expect(Math.abs(item.left - stacked[0].left)).toBeLessThanOrEqual(0.5)
    if (index > 0) {
      expect(Math.abs(item.top - stacked[index - 1].bottom)).toBeLessThanOrEqual(0.5)
    }
  }
  expect(tall.errors).toEqual([])
})

test("HOME-LEAD-7: open Fold switches photo side-by-side at 640px card width and all priority sizes have no horizontal overflow", async ({
  mock,
  openApp,
}) => {
  const cases = [
    { name: "420x912", viewport: AIR, expectSideBySide: false },
    { name: "466x678", viewport: DUO_CLOSED, expectSideBySide: false },
    { name: "416x657", viewport: FOLD_CLOSED_NARROW, expectSideBySide: false },
    { name: "475x751", viewport: FOLD_CLOSED, expectSideBySide: false },
    { name: "616x816", viewport: FOLD_OPEN_COMPACT, expectSideBySide: false },
    { name: "704x933", viewport: FOLD_OPEN_PORTRAIT, expectSideBySide: false },
    { name: "933x704", viewport: FOLD_OPEN_LANDSCAPE, expectSideBySide: true },
    {
      name: "951x669",
      viewport: DUO_OPEN,
      fold: true,
      insets: { top: 0, right: STRIP, bottom: 34, left: 0 },
      expectSideBySide: false,
    },
  ]

  for (const scenario of cases) {
    const { page, errors } = await openLeadHome(
      { mock, openApp },
      {
        viewport: scenario.viewport,
        fold: Boolean(scenario.fold),
        insets: scenario.insets ?? null,
      },
    )
    const lead = page.locator("li.home-essentials-item.home-essentials-lead")
    await expect(lead, scenario.name).toBeVisible()
    const mediaBox = await box(lead.locator(".home-essentials-lead-media"))
    const titleBox = await box(lead.locator("a.home-essentials-title"))
    expect(mediaBox.height, `${scenario.name} max-height`).toBeLessThanOrEqual(
      scenario.viewport.height * 0.4 + 1,
    )
    if (scenario.expectSideBySide) {
      expect(titleBox.x, `${scenario.name} side-by-side`).toBeGreaterThanOrEqual(
        mediaBox.x + mediaBox.width - 1,
      )
    } else {
      expect(titleBox.y, `${scenario.name} stacked`).toBeGreaterThanOrEqual(
        mediaBox.y + mediaBox.height - 1,
      )
    }
    expect(await hasHorizontalOverflow(page), `${scenario.name} overflow`).toBe(false)
    expect(errors, `${scenario.name} console errors`).toEqual([])
    await page.close()
  }
})
