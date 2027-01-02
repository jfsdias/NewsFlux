import { expect, test } from "./support/fixtures.js"
import { expectPlace, position, SCROLLER, settle } from "./support/list-place.js"

const DUO = {
  closed: { width: 466, height: 678 },
  open: { width: 951, height: 669 },
  closedInsets: { right: 84 },
  openInsets: { right: 84, bottom: 34 },
}
const AIR = { closed: { width: 420, height: 912 }, open: { width: 420, height: 912 } }
const DESKTOP = { closed: { width: 1440, height: 950 }, open: { width: 1440, height: 950 } }
const HOME_SCROLLER =
  ".home-editorial-scroll.adaptive-scroll-area-native, .home-editorial-scroll .simplebar-content-wrapper"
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

const withStories = (context, read = new Set()) =>
  context.route(/\/v1\/(feeds\/\d+\/)?entries(\?|$)/, async (route) => {
    if (route.request().method() !== "GET") {
      const { entry_ids: ids = [], status } = route.request().postDataJSON() ?? {}
      for (const id of ids) {
        if (status === "read") {
          read.add(id)
        }
      }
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
        status: read.has(9001 + story) ? "read" : "unread",
        title:
          story % 4 === 1
            ? `${short} as a group of researchers follows the changes in wind and tide over several months`
            : short,
        url: `https://example.invalid/story/${story}`,
      }
    })
    const offset = Number(searchParams.get("offset"))
    const limit = Number(searchParams.get("limit")) || entries.length
    const wanted = searchParams.getAll("status")
    const listed = entries.filter(({ status }) => wanted.length === 0 || wanted.includes(status))
    await route.fulfill({
      response,
      json: { ...body, entries: listed.slice(offset, offset + limit), total: listed.length },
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
  if (path === "/starred") {
    await mock.inject(1, { starred: true })
  }
  const { context, page, errors } = await openApp({
    path: null,
    ...device[start],
    touch: true,
    settings: {
      articleListLayout: layout,
      compactNavDestinations: ["home", "all", "today", "sources"],
      feedTriage: false,
      markReadBy: "manually",
      pageSize: TOTAL,
      removeDuplicates: "none",
      showStatus: "all",
      themeMode: "dark",
    },
  })
  await withStories(context)
  if (device === DUO || device === FOLD) {
    await setFoldSegments(context, device.open.width)
  }
  // A test can let minutes pass.
  await context.addInitScript(() => {
    const now = Date.now.bind(Date)
    let later = 0
    Date.now = () => now() + later
    globalThis.passMinutes = (minutes) => {
      later += minutes * 60_000
    }
  })
  const cdp = await context.newCDPSession(page)
  await resize(page, cdp, device, start)
  await page.goto(path)
  await expect(page.locator(ENTRY).first()).toBeVisible()
  return { cdp, context, errors, page }
}

// The tabs: where each one was left is found again (`src/utils/tab-place.js`).
const tapTab = async (page, surface, key) => {
  if (surface === "sidebar") {
    await page.locator(`.sidebar-container a[href="/${key}"]`).first().click()
    return
  }
  const pill = page.locator('.compact-nav-item[aria-expanded="false"]')
  if (surface === "compact" && (await pill.isVisible())) {
    await pill.tap()
    await expect(pill).toHaveCount(0)
  }
  await page.getByTestId(`${surface}-nav-${key}`).tap()
}

// The story at the top of the reading area, or the one asked for: its headline's height below the
// bar, and the scroll.
const storyAt = (page, scroller = SCROLLER, wanted = null) =>
  page
    .locator(scroller)
    .first()
    .evaluate((element, id) => {
      const bar = element
        .closest(".entry-col")
        ?.querySelector(".list-header-overlay, .list-pill-bar, .home-header")
      const top = Math.max(
        element.getBoundingClientRect().top,
        bar?.getBoundingClientRect().bottom ?? 0,
      )
      for (const story of element.querySelectorAll(
        "a.article-entry[data-entry-id], [data-tab-anchor]",
      )) {
        const headline = story.dataset.tabAnchor
          ? story
          : (story.closest(".article-entry-card-shell") ?? story).querySelector(
              ".article-entry-title",
            )
        const bounds = headline?.getBoundingClientRect()
        const storyId = story.dataset.tabAnchor ?? story.dataset.entryId
        if (bounds?.height && (id ? storyId === id : bounds.top >= top - 0.5)) {
          return { id: storyId, y: Math.round(bounds.top - top), scroll: element.scrollTop }
        }
      }
      return null
    }, wanted)

const scrollOf = (page, scroller = SCROLLER) =>
  page
    .locator(scroller)
    .first()
    .evaluate((element) => element.scrollTop)

const showStories = async (page, scroller = SCROLLER) => {
  await expect(page.locator(scroller).first().locator("a[data-entry-id]").first()).toBeVisible()
  await settle(page)
}

// A key, as a reader's own input: from then on the list keeps its "Resume list position".
const readList = async (page, fraction) => {
  await page.locator(SCROLLER).first().focus()
  await page.keyboard.press("Shift")
  await moveTo(page, fraction)
}

const readHome = async (page) => {
  await page
    .locator(HOME_SCROLLER)
    .first()
    .evaluate((element) => {
      element.scrollTop = (element.scrollHeight - element.clientHeight) * 0.4
    })
  await settle(page)
}

const openSource = async (page, surface) => {
  await tapTab(page, surface, "sources")
  await expect(page).toHaveURL(/\/sources$/)
  const link = page.locator('.sources-page a[href="/feed/21"]').first()
  const folder = page.locator('[data-category-disclosure="11"]')
  await expect(folder).toBeVisible()
  if ((await folder.getAttribute("aria-expanded")) !== "true") {
    await folder.tap()
  }
  await link.tap()
  await expect(page).toHaveURL(/\/feed\/21$/)
}

// The story's height below the bar in every frame that shows stories at this path, from the tap on.
const watchFrames = (page, { path, id, scroller = SCROLLER }) =>
  page.evaluate(
    ({ selector, path, id }) => {
      const seen = []
      globalThis.seenHeights = seen
      const read = () => {
        // Another watch, or the end of this one, stops it.
        if (globalThis.seenHeights !== seen) {
          return
        }
        const list = document.querySelector(selector)
        const bar = list
          ?.closest(".entry-col")
          ?.querySelector(".list-header-overlay, .list-pill-bar, .home-header")
        if (
          location.pathname === path &&
          list?.querySelector("a[data-entry-id], [data-tab-anchor]") &&
          getComputedStyle(list).visibility !== "hidden"
        ) {
          const title =
            list.querySelector(`[data-tab-anchor="${CSS.escape(id)}"]`) ??
            list
              .querySelector(`a.article-entry[data-entry-id="${CSS.escape(id)}"]`)
              ?.closest(".article-entry-card-shell")
              ?.querySelector(".article-entry-title")
          const edge = Math.max(
            list.getBoundingClientRect().top,
            bar?.getBoundingClientRect().bottom ?? 0,
          )
          globalThis.seenHeights.push({
            list: bar?.textContent.trim().slice(0, 24) ?? "",
            y: title ? Math.round(title.getBoundingClientRect().top - edge) : null,
          })
        }
        requestAnimationFrame(() => setTimeout(read))
      }
      requestAnimationFrame(() => setTimeout(read))
    },
    { selector: scroller, path, id },
  )

// No frame of the list that was asked for shows the story anywhere else.
const expectNoJump = async (page, label, before) => {
  const seen = await seenFrames(page)
  console.log(`${label}: frames shown ${JSON.stringify(seen)}`)
  for (const frame of seen.filter((frame) => !frame.list.includes("Morning La"))) {
    expect(Math.abs(frame.y - before.y), label).toBeLessThanOrEqual(2)
  }
}

const seenFrames = (page) =>
  page.evaluate(() => {
    const seen = globalThis.seenHeights
    globalThis.seenHeights = null
    return [...new Set(seen.map((frame) => JSON.stringify(frame)))].map((frame) =>
      JSON.parse(frame),
    )
  })

const expectBack = async (page, label, before, scroller = SCROLLER) => {
  await showStories(page, scroller)
  await expect
    .poll(
      async () => {
        const story = await storyAt(page, scroller, before.id)
        return Math.abs(story?.y - before.y)
      },
      { message: label },
    )
    .toBeLessThanOrEqual(2)
  const after = await storyAt(page, scroller)
  console.log(
    `${label}: story ${before.id} at ${before.y} px -> story ${after.id} at ${after.y} px`,
  )
  expect(after.id, label).toBe(before.id)
}

const checkTabPlaces = async ({ mock, openApp }, { device, surface, label }) => {
  const { context, cdp, page, errors } = await openList(
    { mock, openApp },
    { device, path: "/today", layout: "editorial", start: "open" },
  )
  await showStories(page)
  await readList(page, 0.3)
  const today = await storyAt(page)
  await tapTab(page, surface, "home")
  await showStories(page, HOME_SCROLLER)
  await readHome(page)
  const home = await storyAt(page, HOME_SCROLLER)
  await openSource(page, surface)
  await showStories(page)
  await readList(page, 0.3)
  const source = await storyAt(page)

  await watchFrames(page, { path: "/today", id: today.id })
  await tapTab(page, surface, "today")
  await expectBack(page, `${label}, Today`, today)
  await expectNoJump(page, `${label}, Today`, today)
  await expect(page.locator("[data-continuity-resume]")).toHaveCount(0)
  await watchFrames(page, { path: "/", id: home.id, scroller: HOME_SCROLLER })
  await tapTab(page, surface, "home")
  await expectBack(page, `${label}, Home`, home, HOME_SCROLLER)
  await expectNoJump(page, `${label}, Home`, home)
  await openSource(page, surface)
  await expectBack(page, `${label}, one source`, source)

  if (device === DUO) {
    // The phone folds while another tab is on screen, and unfolds again.
    await tapTab(page, surface, "home")
    await showStories(page, HOME_SCROLLER)
    await resize(page, cdp, DUO, "closed")
    await settle(page)
    await tapTab(page, "compact", "today")
    await showStories(page)
    await expect
      .poll(async () => {
        const story = await storyAt(page, SCROLLER, today.id)
        return story?.y
      })
      .toBeGreaterThanOrEqual(0)
    const closed = await storyAt(page, SCROLLER, today.id)
    await resize(page, cdp, DUO, "open")
    await settle(page)
    const open = await storyAt(page, SCROLLER, today.id)
    console.log(`Duo, Today left open: closed ${closed.y} px, open again ${open.y} px`)
    expect(Math.abs(open.y - today.y)).toBeLessThanOrEqual(8)
  }
  expect(errors).toEqual([])
  await context.close()
}

// A tap on the tab one is on: to the top at once, and nothing else. A story beside the list closes
// and the list stays.
const checkOwnTab = async ({ mock, openApp }, { device, surface, label }) => {
  const { context, page, errors } = await openList(
    { mock, openApp },
    { device, path: "/all", layout: "editorial", start: "open" },
  )
  await showStories(page)
  await moveTo(page, 0.3)
  const before = await scrollOf(page)
  expect(before).toBeGreaterThan(100)
  const pill = page.locator('.compact-nav-item[aria-expanded="false"]')
  if (surface === "compact" && (await pill.isVisible())) {
    // The first tap on the minimized bar only opens it.
    await pill.tap()
    await expect(pill).toHaveCount(0)
    expect(await scrollOf(page)).toBe(before)
  }
  const visit = () => page.evaluate(() => [history.length, history.state?.idx, location.pathname])
  const visited = await visit()
  const asked = []
  page.on("request", (request) => {
    if (request.method() === "GET" && /\/v1\/entries(\?|$)/.test(request.url())) {
      asked.push(request.url())
    }
  })
  await tapTab(page, surface, "all")
  expect(await scrollOf(page)).toBe(0)
  await tapTab(page, surface, "all")
  await settle(page)
  expect(await scrollOf(page)).toBe(0)
  expect(await visit()).toEqual(visited)
  expect(asked).toEqual([])
  console.log(`${label}, own tab: ${before} px -> 0 px, same history entry, no request`)
  // What is kept for the tab is now the top.
  await tapTab(page, surface, "today")
  await showStories(page)
  await tapTab(page, surface, "all")
  await showStories(page)
  expect(await scrollOf(page)).toBe(0)

  if (device === DUO) {
    await moveTo(page, 0.3)
    const left = await storyAt(page)
    await page.locator(`${ENTRY}[data-entry-id="${left.id}"]`).tap()
    await expect(page).toHaveURL(/\/all\/entry\/\d+$/)
    await settle(page)
    await tapTab(page, surface, "all")
    await expect(page).toHaveURL(/\/all$/)
    // Closed as Back closes it: the two columns return with that story still in view.
    await showStories(page)
    const after = await storyAt(page, SCROLLER, left.id)
    expect(after.y).toBeGreaterThanOrEqual(0)
    expect(after.y).toBeLessThan(device.open.height)
    expect(after.scroll).toBeGreaterThan(100)
    console.log(`${label}, own tab with a story open: closed, story ${left.id} in view`)
    // Below the destination the tap goes to it.
    await openSource(page, surface)
    await tapTab(page, surface, "sources")
    await expect(page).toHaveURL(/\/sources$/)
  }
  if (surface === "sidebar") {
    // Home is the name of the app at the top.
    const home = page.locator(".home-brand")
    await home.click()
    await showStories(page, HOME_SCROLLER)
    await readHome(page)
    expect(await scrollOf(page, HOME_SCROLLER)).toBeGreaterThan(100)
    const atHome = await visit()
    await home.click()
    expect(await scrollOf(page, HOME_SCROLLER)).toBe(0)
    expect(await visit()).toEqual(atHome)
  }
  expect(errors).toEqual([])
  await context.close()
}

const pickStatus = (page, name) =>
  page.getByRole("radio", { name }).locator("xpath=ancestor::label[1]").tap()

// When a tab starts at its top instead.
const checkStartsAtTop = async ({ mock, openApp }) => {
  const { context, page, errors } = await openList(
    { mock, openApp },
    { device: AIR, path: "/today", layout: "editorial", start: "open" },
  )
  const surface = "compact"
  const leaveToday = async () => {
    await showStories(page)
    await readList(page, 0.3)
    const left = await storyAt(page)
    expect(left.scroll).toBeGreaterThan(100)
    await tapTab(page, surface, "all")
    await showStories(page)
    return left
  }
  const expectTop = async (label, left) => {
    await tapTab(page, surface, "today")
    await showStories(page)
    await expect.poll(() => scrollOf(page), { message: label }).toBe(0)
    console.log(`Air, ${label}: ${left.scroll} px -> 0 px`)
  }

  let left = await leaveToday()
  await page.evaluate(() => globalThis.passMinutes(31))
  await expectTop("over 30 minutes", left)

  left = await leaveToday()
  await pickStatus(page, "Unread")
  await showStories(page)
  await expectTop("filter changed", left)

  // Refreshed while away: the refresh of one list makes the others anew too.
  left = await leaveToday()
  await page.getByRole("button", { name: "More list options" }).tap()
  await page.getByRole("menuitem", { name: /^Refresh/ }).tap()
  await showStories(page)
  await expectTop("refreshed", left)

  // Home loading itself again on the app's return is not a refresh the reader asked for.
  left = await leaveToday()
  await tapTab(page, surface, "home")
  await showStories(page, HOME_SCROLLER)
  const reloading = page.waitForRequest(/\/v1\/entries\?.*status=unread/)
  await page.evaluate(() => {
    globalThis.passMinutes(2)
    globalThis.dispatchEvent(new Event("blur"))
    globalThis.dispatchEvent(new Event("focus"))
  })
  await reloading
  await showStories(page, HOME_SCROLLER)
  await tapTab(page, surface, "today")
  await expectBack(page, "Air, after Home loaded itself again", left)
  await tapTab(page, surface, "all")

  // Home: the edition left further down stays; left at its top it is made again when old.
  const asked = []
  page.on("request", (request) => {
    // An edition of Home asks for the unread stories; the other requests are counts and checks.
    if (request.method() === "GET" && /\/v1\/entries\?.*status=unread/.test(request.url())) {
      asked.push(request.url())
    }
  })
  await tapTab(page, surface, "all")
  await pickStatus(page, "All")
  await tapTab(page, surface, "home")
  await showStories(page, HOME_SCROLLER)
  await readHome(page)
  const home = await storyAt(page, HOME_SCROLLER)
  await tapTab(page, surface, "today")
  await showStories(page)
  await page.evaluate(() => globalThis.passMinutes(16))
  asked.length = 0
  await tapTab(page, surface, "home")
  await expectBack(page, "Air, Home read 16 minutes ago", home, HOME_SCROLLER)
  await settle(page)
  expect(asked).toEqual([])
  await tapTab(page, surface, "home")
  expect(await scrollOf(page, HOME_SCROLLER)).toBe(0)
  await tapTab(page, surface, "today")
  await showStories(page)
  await page.evaluate(() => globalThis.passMinutes(16))
  asked.length = 0
  await tapTab(page, surface, "home")
  await showStories(page, HOME_SCROLLER)
  await expect.poll(() => asked.length).toBeGreaterThan(0)
  console.log("Air, Home left at its top, 16 minutes: a new edition was asked for")

  await tapTab(page, surface, "today")
  await showStories(page)
  await readList(page, 0.3)
  const signed = await storyAt(page)
  await tapTab(page, surface, "sources")
  await page.getByRole("button", { name: "User menu" }).tap()
  await page.getByRole("menuitem", { name: "Logout" }).tap()
  await page.getByRole("dialog", { name: "Confirm logout" }).getByRole("button").last().tap()
  await expect(page).toHaveURL(/\/login$/)
  await page.locator("input").nth(0).fill(mock.url)
  await page.locator("input").nth(1).fill("another-session")
  await page.getByRole("button", { name: "Login", exact: true }).first().tap()
  await expect(page).not.toHaveURL(/\/login$/)
  await expectTop("signed out", signed)

  await readList(page, 0.3)
  const marked = await storyAt(page)
  await page.getByRole("button", { name: "More list options" }).tap()
  const marking = page.waitForRequest(
    (request) => request.method() !== "GET" && /\/v1\/entries(\?|$)/.test(request.url()),
  )
  await page.getByRole("menuitem", { name: "Mark all as read", exact: true }).tap()
  await marking
  await tapTab(page, surface, "all")
  await tapTab(page, surface, "today")
  await showStories(page)
  await expect.poll(() => scrollOf(page)).toBe(0)
  console.log(`Air, marked read as a whole: ${marked.scroll} px -> 0 px`)
  expect(errors).toEqual([])
  await context.close()
}

const checkFoldTextSize = async ({ mock, openApp }) => {
  const { context, page } = await openList(
    { mock, openApp },
    { device: DUO, path: "/starred", layout: "editorial", start: "open" },
  )
  const right = page.locator(".article-fold-pair").first().locator(".article-fold-page").last()
  const atCut = right.locator("a[data-entry-id]").first()
  const before = await atCut.getAttribute("data-entry-id")
  await page.evaluate(() => {
    document.documentElement.style.fontSize = "32px"
    globalThis.dispatchEvent(new Event("nf-root-font-size-change"))
  })
  await expect(atCut).not.toHaveAttribute("data-entry-id", before)
  const headline = right.locator(".article-entry-title").first()
  await expect(headline).toBeVisible()
  const bounds = await headline.boundingBox()
  expect(bounds.x).toBeGreaterThanOrEqual(483)
  await context.close()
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
    if (name === "duo-editorial") {
      await checkFoldTextSize({ mock, openApp })
    }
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
  test.setTimeout(420_000)
  // The same holds between tabs: each one is found again where it was left.
  await checkTabPlaces({ mock, openApp }, { device: AIR, surface: "compact", label: "Air" })
  await checkTabPlaces({ mock, openApp }, { device: DUO, surface: "medium", label: "Duo open" })
  await checkOwnTab({ mock, openApp }, { device: AIR, surface: "compact", label: "Air bar" })
  await checkOwnTab({ mock, openApp }, { device: DUO, surface: "medium", label: "Duo rail" })
  await checkOwnTab({ mock, openApp }, { device: DESKTOP, surface: "sidebar", label: "Sidebar" })
  await checkStartsAtTop({ mock, openApp })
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
