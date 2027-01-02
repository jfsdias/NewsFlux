import { cards } from "./support/app.js"
import { expect, test } from "./support/fixtures.js"
import { settle } from "./support/list-place.js"
import { EVERY_LIST_TOOL } from "./support/list-tools.js"

/*
 * BACK-CLOSES — Back (Android's gesture, the iPhone's edge swipe, a browser's button) belongs first
 * to what is open over the page; only then does it leave the page.
 */

const SETTINGS = { markReadBy: "manually", showStatus: "all", articleListLayout: "column" }
const menu = (page) => page.locator(".mobile-action-menu").filter({ visible: true })
const more = (page) => page.getByRole("dialog", { name: "More", exact: true })
const historyIndex = (page) => page.evaluate(() => history.state?.idx)

// Home, then the list: Back from the list has a page of the app to go to.
// A story with a link to a note far below it.
const withFootnotes = async (context) => {
  const paragraphs =
    "<p>The report describes the shoreline and the wildlife of the bay.</p>".repeat(60)
  const content = `<p><a href="#shore-note">See the note</a> <a href="#lost">A lost note</a></p>${paragraphs}
    <p id="shore-note">The shoreline note</p>${paragraphs}`
  await context.route(
    /\/v1\/(?:(?:feeds|categories)\/\d+\/)?entries(?:\/\d+)?(?:\?|$)/,
    async (route) => {
      if (route.request().method() !== "GET") {
        await route.fallback()
        return
      }
      const response = await route.fetch()
      const json = await response.json()
      if (Array.isArray(json.entries)) {
        json.entries = json.entries.map((entry) => ({ ...entry, content }))
      } else if (json.id) {
        json.content = content
      }
      await route.fulfill({ response, json })
    },
  )
}

const openList = async (openApp, { width, height, settings, footnotes }) => {
  const { context, page, errors } = await openApp({
    path: footnotes ? null : "/",
    width,
    height,
    touch: true,
    settings: { ...SETTINGS, ...settings },
  })
  if (footnotes) {
    await withFootnotes(context)
    await page.goto("/")
  }
  await page.locator('main a[href="/category/1"]').first().click()
  await expect(page).toHaveURL(/\/category\/1$/)
  await expect(cards(page).first()).toBeVisible()
  return { page, errors }
}

const openStory = async (openApp, size) => {
  const app = await openList(openApp, size)
  await cards(app.page).nth(1).click()
  await expect(app.page).toHaveURL(/\/category\/1\/entry\/\d+$/)
  await expect(app.page.locator(".article-title")).toBeVisible()
  return app
}

const openMore = async (page) => {
  await page
    .getByRole("button", { name: "More actions", exact: true })
    .filter({ visible: true })
    .first()
    .click()
  await expect(more(page)).toBeVisible()
}

const holdStory = async (page) => {
  const { x, y } = await cards(page).first().boundingBox()
  const client = await page.context().newCDPSession(page)
  await client.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [{ id: 1, x: x + 60, y: y + 30 }],
  })
  await expect(menu(page)).toBeVisible()
  await client.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] })
  await client.detach()
  await expect(menu(page)).toBeVisible()
}

// A link to a note is a step of its own: Back, a jump of two steps and Back with a sheet open go on
// as in any story, and the app is never loaded again. Ends two steps back, on the list.
const checkFootnote = async (page, { story, index }) => {
  // Gone if the page is ever loaded again.
  await page.evaluate(() => {
    globalThis.loadedOnce = true
  })
  const expectNoReload = async () => {
    expect(await page.evaluate(() => globalThis.loadedOnce)).toBe(true)
  }
  const link = page.getByRole("link", { name: "See the note" })
  const note = page.locator(".article-body [id]").filter({ hasText: "The shoreline note" })
  const scroller = page.locator(
    ".article-content .scroll-container.adaptive-scroll-area-native, .article-content .scroll-container .simplebar-content-wrapper",
  )
  const scrollTop = () => scroller.evaluate((element) => element.scrollTop)
  await link.scrollIntoViewIfNeeded()
  const top = await scrollTop()
  const followNote = async () => {
    await link.tap()
    await expect(page).toHaveURL(/#.*shore-note$/)
    await expect(note).toBeInViewport()
    await expect.poll(scrollTop).toBeGreaterThan(top + 900)
    expect(await historyIndex(page)).toBe(index + 1)
  }
  // The reader's controls leave on the way down and come back with a move up.
  const showControls = () =>
    scroller.evaluate((element) => {
      element.scrollTop -= 200
    })
  const expectStory = async () => {
    await expect.poll(() => page.url()).toBe(story)
    await expect.poll(scrollTop).toBe(top)
    await expectNoReload()
  }

  // A note that is not in the story is no step.
  await page.getByRole("link", { name: "A lost note" }).tap()
  await settle(page)
  expect(await historyIndex(page)).toBe(index)
  await expectStory()

  // Back returns to where the link was.
  await followNote()
  await page.goBack()
  await expectStory()

  // A long press on Back with a menu open: the menu closes and the step is undone.
  await followNote()
  const atNote = page.url()
  await showControls()
  await openMore(page)
  await page.evaluate(() => history.go(-2))
  await expect(more(page)).toHaveCount(0)
  await expect.poll(() => page.url()).toBe(atNote)
  await expectNoReload()

  // Back with a menu open, after the note.
  await page.goBack()
  await expectStory()
  await openMore(page)
  await page.goBack()
  await expect(more(page)).toHaveCount(0)
  await expectStory()

  // A long press on Back from the note: past the story, to the list.
  await followNote()
  await page.evaluate(() => history.go(-2))
}

for (const { width, height } of [
  { width: 420, height: 912 },
  { width: 951, height: 669 },
]) {
  test(`BACK-CLOSES-1-${width}: Back closes "More actions" and stays in the story`, async ({
    openApp,
  }) => {
    const { page, errors } = await openStory(openApp, { width, height, footnotes: true })
    const story = page.url()
    const index = await historyIndex(page)
    await openMore(page)

    await page.goBack()
    await expect(more(page)).toHaveCount(0)
    await expect.poll(() => page.url()).toBe(story)
    await expect(page.locator(".article-title")).toBeVisible()
    expect(await historyIndex(page)).toBe(index)
    // Nothing came or went behind it: a moment later it is still the story.
    await page.waitForTimeout(400)
    expect(page.url()).toBe(story)
    await expect(page.locator(".article-title")).toBeVisible()

    await checkFootnote(page, { story, index })
    await expect(page).toHaveURL(/\/category\/1$/)
    await expect(page.locator(".article-title")).toHaveCount(0)
    expect(await page.evaluate(() => globalThis.loadedOnce)).toBe(true)
    expect(errors).toEqual([])
  })

  test(`BACK-CLOSES-2-${width}: Back closes the menu of a held story and stays in the list`, async ({
    openApp,
  }) => {
    const { page, errors } = await openList(openApp, { width, height })
    await holdStory(page)
    await page.goBack()
    await expect(menu(page)).toHaveCount(0)
    await expect(page).toHaveURL(/\/category\/1$/)
    await expect(cards(page).first()).toBeVisible()

    await page.goBack()
    await expect(page).toHaveURL(/\/$/)
    expect(errors).toEqual([])
  })
}

test("BACK-CLOSES-3-420: Back goes through Settings, a page at a time, and then out of it", async ({
  openApp,
}) => {
  const { page, errors } = await openList(openApp, { width: 420, height: 912 })
  await page.getByRole("button", { name: "More list options" }).click()
  await page.getByRole("menuitem", { name: "Settings", exact: true }).click()
  const settings = page.locator(".settings-modal")
  await expect(settings).toBeVisible()
  await expect(page.getByRole("menuitem", { name: "Settings", exact: true })).toHaveCount(0)
  await settings.getByRole("button", { name: /^Reading/ }).click()
  await expect(settings.getByRole("heading", { level: 1 })).toHaveText(/^Reading/)

  await page.goBack()
  await expect(settings.getByRole("heading", { level: 1 })).toHaveText("Settings")
  await page.goBack()
  await expect(settings).toBeHidden()
  await expect(page).toHaveURL(/\/category\/1$/)
  await page.goBack()
  await expect(page).toHaveURL(/\/$/)
  expect(errors).toEqual([])
})

test("BACK-CLOSES-4-420: an action of the sheet that leaves the page goes once", async ({
  openApp,
}) => {
  const { page, errors } = await openStory(openApp, { width: 420, height: 912 })
  const story = page.url()
  await openMore(page)
  await more(page).locator('[data-action="previous"]').click()
  await expect(page).not.toHaveURL(story)
  await expect(page).toHaveURL(/\/category\/1\/entry\/\d+$/)
  await expect(more(page)).toHaveCount(0)
  const other = page.url()
  await page.waitForTimeout(400)
  expect(page.url()).toBe(other)
  expect(errors).toEqual([])
})

test("BACK-CLOSES-5-420: Back leaves a selection of stories before the list", async ({
  openApp,
}) => {
  const { page, errors } = await openList(openApp, { width: 420, height: 912 })
  await page.getByRole("button", { name: "More list options" }).click()
  await page.getByRole("menuitem", { name: "Select", exact: true }).click()
  const selection = page.locator(".article-selection-controls").filter({ visible: true })
  await expect(selection).toBeVisible()
  await expect(page.getByRole("menuitem", { name: "Select", exact: true })).toHaveCount(0)
  await page.goBack()
  await expect(selection).toHaveCount(0)
  await expect(page).toHaveURL(/\/category\/1$/)
  await page.goBack()
  await expect(page).toHaveURL(/\/$/)
  expect(errors).toEqual([])
})

test("BACK-CLOSES-6-1600: beside an open story the list keeps its selection and Back leaves the story", async ({
  openApp,
}) => {
  const { page, errors } = await openStory(openApp, {
    width: 1600,
    height: 900,
    settings: { listTools: EVERY_LIST_TOOL },
  })
  await page.getByRole("button", { name: "Select", exact: true }).first().click()
  const selection = page.locator(".article-selection-controls").filter({ visible: true })
  await expect(selection).toBeVisible()
  await page.goBack()
  await expect(page).toHaveURL(/\/category\/1$/)
  await expect(page.locator(".article-title")).toHaveCount(0)
  await expect(selection).toBeVisible()
  await page.goBack()
  await expect(selection).toHaveCount(0)
  await expect(page).toHaveURL(/\/category\/1$/)
  expect(errors).toEqual([])
})

test("BACK-CLOSES-7-420: Back closes a dialog opened from the story, and the story stays", async ({
  openApp,
}) => {
  const { page, errors } = await openStory(openApp, { width: 420, height: 912 })
  const story = page.url()
  await openMore(page)
  await more(page).locator('[data-action="mute_source"]').click()
  await expect(more(page)).toHaveCount(0)
  const dialog = page.getByRole("dialog").filter({ visible: true })
  await expect(dialog).toBeVisible()
  await page.goBack()
  await expect(dialog).toHaveCount(0)
  await page.waitForTimeout(400)
  expect(page.url()).toBe(story)
  await expect(page.locator(".article-title")).toBeVisible()
  await page.goBack()
  await expect(page).toHaveURL(/\/category\/1$/)
  expect(errors).toEqual([])
})

// A link to a place of the same story is an entry the browser makes, with no number of the router.
const withAnchor = (entry) => ({
  ...entry,
  content:
    '<p id="text"><a href="#note">To the note</a></p><p id="note">Note. <a href="#text">Up</a></p>',
})

test("BACK-CLOSES-8-420: after a link inside the story, Back still closes first and leaves once", async ({
  openApp,
}) => {
  const { page, errors } = await openList(openApp, { width: 420, height: 912 })
  await page.context().route(
    ({ pathname }) => /\/v1\/(?:categories\/\d+\/|feeds\/\d+\/)?entries(?:\/\d+)?$/.test(pathname),
    async (route) => {
      if (route.request().method() !== "GET") {
        await route.fallback()
        return
      }
      const response = await route.fetch()
      const body = await response.json()
      const json = body.entries
        ? { ...body, entries: body.entries.map((entry) => withAnchor(entry)) }
        : withAnchor(body)
      await route.fulfill({ response, json })
    },
  )
  await page.reload()
  await cards(page).nth(1).click()
  await expect(page).toHaveURL(/\/category\/1\/entry\/\d+$/)
  const story = page.url()
  await page.evaluate(() => {
    globalThis.sameDocument = true
  })
  await page.getByRole("link", { name: "To the note" }).click()
  await expect(page).toHaveURL(/#/)
  const note = page.url()
  await page.getByRole("link", { name: "Up", exact: true }).click()
  await expect(page).not.toHaveURL(note)
  // From one place of the story to the other, and from there to where the story opened.
  for (const place of [note, story]) {
    // The jump hid the bar of the reader; going up shows it.
    await page.locator(".article-content .scroll-container").evaluate((node) => {
      node.scrollTop = 0
    })
    await openMore(page)
    await page.goBack()
    await expect(more(page)).toHaveCount(0)
    await page.waitForTimeout(400)
    expect(page.url()).toBe(place)
  }
  await expect(page.locator(".article-title")).toBeVisible()
  await page.goBack()
  await expect(page).toHaveURL(/\/category\/1$/)
  await expect(page.locator(".article-title")).toHaveCount(0)
  await expect(cards(page).first()).toBeVisible()
  expect(await page.evaluate(() => globalThis.sameDocument)).toBe(true)
  expect(errors).toEqual([])
})
