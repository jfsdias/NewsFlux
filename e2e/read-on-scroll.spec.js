import { expect, test } from "./support/fixtures.js"

/*
 * READ-SCROLL: with marking on scroll on, only what the reader scrolls past is marked. Stories the
 * page itself moves above the screen are not.
 */

const AIR = { width: 420, height: 912, touch: true }

/** Forty stories, each with a word of its own in the headline. */
const withWords = (context) =>
  context.route(/\/v1\/((feeds|categories)\/\d+\/)?entries(\?|$)/, async (route) => {
    if (route.request().method() !== "GET") {
      await route.fallback()
      return
    }
    const response = await route.fetch()
    const body = await response.json()
    if (!body.entries?.length) {
      await route.fulfill({ response, json: body })
      return
    }
    const now = Date.now()
    const entries = Array.from({ length: 40 }, (_, index) => ({
      ...body.entries[index % body.entries.length],
      id: 7001 + index,
      hash: `mute-${index}`,
      title: `word${index} opens another quiet morning by the river`,
      status: "unread",
      url: `https://example.invalid/${index}`,
      published_at: new Date(now - index * 60_000).toISOString(),
    }))
    await route.fulfill({ response, json: { ...body, entries, total: entries.length } })
  })

const SCROLLER =
  ".entry-list.adaptive-scroll-area-native, .home-editorial-scroll.adaptive-scroll-area-native"
/** Moves the list in steps, as a finger does. */
const scrollBy = async (page, distance) => {
  for (let step = 0; step < distance / 60; step++) {
    await page
      .locator(SCROLLER)
      .first()
      .evaluate((element) => {
        element.scrollTop += 60
      })
    await page.waitForTimeout(40)
  }
  await page.waitForTimeout(500)
}
const muteWords = (page, words) =>
  page.evaluate((terms) => {
    const value = JSON.stringify(
      terms.map((term, index) => ({
        id: `m${index}`,
        kind: "word",
        term,
        label: term,
        createdAt: Date.now(),
        expiresAt: Date.now() + 1e8,
      })),
    )
    localStorage.setItem("mutes-v1", value)
    globalThis.dispatchEvent(
      new StorageEvent("storage", { key: "mutes-v1", newValue: value, storageArea: localStorage }),
    )
  }, words)
const readEntryIds = async (mock) => {
  const mutations = await mock.mutations()
  return mutations.filter(({ status }) => status === "read").flatMap(({ entryIds }) => entryIds)
}
/** What the scroll itself marked, once no more marks come: a busy machine sends them late. */
const readOnceQuiet = async (page, mock) => {
  let ids = await readEntryIds(mock)
  for (let quiet = 0; quiet < 3; quiet++) {
    await page.waitForTimeout(300)
    const next = await readEntryIds(mock)
    if (next.length !== ids.length) {
      quiet = -1
    }
    ids = next
  }
  return ids
}

// Marking on scroll is on. What a mute takes away pulls the stories under it up: nobody read them.
for (const [name, path, articleListLayout] of [
  ["list", "/all", "column"],
  ["editorial", "/all", "editorial"],
  ["magazine", "/feed/21", "editorial"],
  ["home", "/", "editorial"],
]) {
  test(`READ-SCROLL-mute-${name}: the stories a mute moves up are not marked as read`, async ({
    mock,
    openApp,
  }) => {
    await mock.dataset("lists")
    const { context, page } = await openApp({
      path: null,
      ...AIR,
      settings: { articleListLayout, markReadBy: "manually", markReadOnScroll: true },
    })
    await withWords(context)
    await page.goto(path)
    await expect(page.locator("a.article-entry").first()).toBeVisible()
    await page.waitForTimeout(500)
    await scrollBy(page, 900)
    const before = await readOnceQuiet(page, mock)
    expect(before.length).toBeGreaterThan(0)

    await muteWords(
      page,
      before.slice(-3).map((id) => `word${id - 7001}`),
    )
    await page.waitForTimeout(1200)
    expect(await readEntryIds(mock)).toEqual(before)

    // Reading on still marks what goes by.
    await scrollBy(page, 900)
    const after = await readEntryIds(mock)
    expect(after.length).toBeGreaterThan(before.length)
  })
}

const lastStatus = async (mock) => {
  const mutations = await mock.mutations()
  return mutations.at(-1)?.status
}

const openScrolled = async ({ mock, openApp }, path, distance) => {
  await mock.dataset("lists")
  const { context, page } = await openApp({
    path: null,
    ...AIR,
    settings: { articleListLayout: "column", markReadBy: "manually", markReadOnScroll: true },
  })
  await withWords(context)
  await page.goto(path)
  await expect(page.locator("a.article-entry").first()).toBeVisible()
  await page.waitForTimeout(500)
  await scrollBy(page, distance)
  return page
}

test("READ-SCROLL-star: starring a story that starts above the screen does not mark it", async ({
  mock,
  openApp,
}) => {
  const page = await openScrolled({ mock, openApp }, "/all", 600)
  const before = await readOnceQuiet(page, mock)
  // The first story in view starts 30px above the top of the list.
  const id = await page
    .locator(SCROLLER)
    .first()
    .evaluate((root, read) => {
      const { top } = root.getBoundingClientRect()
      const link = [...root.querySelectorAll("a.article-entry")].find(
        (node) =>
          node.getBoundingClientRect().top > top + 100 && !read.includes(+node.dataset.entryId),
      )
      root.scrollTop += link.getBoundingClientRect().top - top + 30
      return Number(link.dataset.entryId)
    }, before)
  await page.waitForTimeout(700)
  const passed = await readOnceQuiet(page, mock)
  expect(passed).not.toContain(id)
  await page.locator(`a.article-entry[data-entry-id="${id}"]`).evaluate((node) =>
    node.dispatchEvent(
      new MouseEvent("contextmenu", {
        bubbles: true,
        cancelable: true,
        clientX: 200,
        clientY: 300,
      }),
    ),
  )
  const place = () =>
    page
      .locator(SCROLLER)
      .first()
      .evaluate((root) => root.scrollTop)
  const placeBefore = await place()
  await page.getByRole("menuitem", { name: "Save", exact: true }).click()
  await page.waitForTimeout(700)
  // Picking an item gives the focus back to the story without scrolling to it.
  expect(await place()).toBe(placeBefore)
  await expect(page.locator(`a.article-entry[data-entry-id="${id}"]`)).toBeFocused()
  expect(await readEntryIds(mock)).toEqual(passed)
})

test("READ-SCROLL-shift: a section that folds away above marks nothing", async ({
  mock,
  openApp,
}) => {
  const page = await openScrolled({ mock, openApp }, "/", 1200)
  await page.waitForTimeout(600)
  const before = await readOnceQuiet(page, mock)
  await page
    .locator(SCROLLER)
    .first()
    .evaluate((root) => {
      // Safari has no scroll anchoring: what is below moves up.
      root.style.overflowAnchor = "none"
      const { top } = root.getBoundingClientRect()
      const above = [...root.querySelectorAll("section")].filter(
        (section) => section.offsetHeight > 200 && section.getBoundingClientRect().bottom <= top,
      )
      above.at(-1).style.display = "none"
    })
  await page.waitForTimeout(900)
  expect(await readEntryIds(mock)).toEqual(before)
})

test("READ-SCROLL-momentum: a story that leaves from below while the list still rolls loses no mark", async ({
  mock,
  openApp,
}) => {
  const page = await openScrolled({ mock, openApp }, "/all", 0)
  // After the finger lifts the list rolls on without any touch.
  const rolling = scrollBy(page, 1920)
  await page.waitForTimeout(500)
  await muteWords(page, ["word39"])
  await rolling
  const passed = await page
    .locator(SCROLLER)
    .first()
    .evaluate((root) => {
      const { top } = root.getBoundingClientRect()
      const first = [...root.querySelectorAll("a.article-entry")].find(
        (node) => node.getBoundingClientRect().bottom > top,
      )
      return Number(first.dataset.entryId) - 7001
    })
  expect(passed).toBeGreaterThan(9)
  const read = await readOnceQuiet(page, mock)
  for (let index = 0; index < passed; index++) {
    expect(read).toContain(7001 + index)
  }
})

test("READ-SCROLL-next: going to the next story does not mark the ones the list leaves above", async ({
  mock,
  openApp,
}) => {
  await mock.dataset("lists")
  const { context, page } = await openApp({
    path: null,
    width: 951,
    height: 669,
    touch: true,
    settings: { articleListLayout: "column", markReadBy: "manually", markReadOnScroll: true },
  })
  await context.addInitScript(() => {
    Object.defineProperty(globalThis, "viewport", {
      configurable: true,
      value: { segments: [new DOMRect(0, 0, 475, 669), new DOMRect(475, 0, 476, 669)] },
    })
  })
  await withWords(context)
  await page.goto("/all")
  // The reader looks at the first stories, opens the fourth beside them and goes on from there.
  await page.locator('a.article-entry[data-entry-id="7004"]').tap()
  await expect(page.locator(".article-content")).toBeVisible()
  await page.waitForTimeout(700)
  for (let step = 0; step < 6; step++) {
    await page.keyboard.press("j")
    await page.waitForTimeout(700)
  }
  await expect(page).toHaveURL(/7010$/)
  // The list did move: the first stories are above it.
  const top = await page
    .locator(SCROLLER)
    .first()
    .evaluate((root) => root.scrollTop)
  expect(top).toBeGreaterThan(300)
  expect(await readEntryIds(mock)).toEqual([])

  // The reader's own scroll marks again.
  await page.locator(SCROLLER).first().hover()
  await page.mouse.wheel(0, 600)
  await page.waitForTimeout(700)
  expect(await readEntryIds(mock)).not.toEqual([])
})

test("READ-SCROLL-kept: a story set back to unread stays unread after a reload", async ({
  mock,
  openApp,
}) => {
  await mock.dataset("lists")
  const { page } = await openApp({ path: "/all", ...AIR, settings: { markReadBy: "view" } })
  await page.locator("a.article-entry").first().tap()
  await expect(page.locator(".article-content")).toBeVisible()
  await expect.poll(() => lastStatus(mock)).toBe("read")
  await page.keyboard.press("m")
  await expect.poll(() => lastStatus(mock)).toBe("unread")
  await page.reload()
  await expect(page.locator(".article-content")).toBeVisible()
  await page.waitForTimeout(1500)
  expect(await lastStatus(mock)).toBe("unread")
})
