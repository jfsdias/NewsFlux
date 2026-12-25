import { cards } from "./support/app.js"
import { expect, test } from "./support/fixtures.js"

/*
 * READER-PHOTO — a photo of the story, opened full screen.
 *
 * The first photo of an immersive story opens it, above the text; the others are in the text, and
 * the viewer goes through all of them.
 */

const NAMES = ["opening", "second", "third"]
const PHOTO = `<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="900"><rect width="1600" height="900" fill="#256"/></svg>`
const photo = (name) =>
  `<figure><img src="https://img.invalid/${name}.svg" width="1600" height="900" alt="The ${name} photo"></figure>`
const LINES = "<p>One more line of an invented story, long enough to have to scroll.</p>".repeat(14)
const STORY = [photo(NAMES[0]), LINES, photo(NAMES[1]), LINES, photo(NAMES[2]), LINES].join("")

const withPhotos = (body) =>
  body.entries
    ? { ...body, entries: body.entries.map((entry) => ({ ...entry, content: STORY })) }
    : { ...body, content: STORY }

const openStory = async (openApp, { width, height }) => {
  const { context, page } = await openApp({
    path: null,
    width,
    height,
    touch: true,
    settings: { markReadBy: "manually", showStatus: "all" },
  })
  await context.route(
    ({ pathname }) => /\/v1\/(?:feeds\/\d+\/)?entries(?:\/\d+)?$/.test(pathname),
    async (route) => {
      if (route.request().method() !== "GET") {
        await route.fallback()
        return
      }
      const response = await route.fetch()
      await route.fulfill({ response, json: withPhotos(await response.json()) })
    },
  )
  await context.route("https://img.invalid/**", (route) =>
    route.fulfill({ contentType: "image/svg+xml", body: PHOTO }),
  )
  await page.goto("/all")
  await cards(page).first().click()
  await expect(page).toHaveURL(/\/all\/entry\/\d+$/)
  return page
}

const viewer = (page) => page.locator(".yarl__portal_open")
const control = (page, name) => viewer(page).getByRole("button", { name, exact: true })
const counter = (page) => viewer(page).locator(".yarl__counter")
const shownPhoto = (page) => viewer(page).locator(".yarl__slide_current img")
const inText = (page, name) => page.locator(`.article-body img[src$="/${name}.svg"]`)

const tapPhoto = (page, name) =>
  page.getByRole("button", { name: `Preview image: The ${name} photo` }).tap()

const openPhoto = async (page, name) => {
  await tapPhoto(page, name)
  await expect(viewer(page)).toBeVisible()
  await expect(shownPhoto(page)).toBeVisible()
}

const box = (locator) =>
  locator.evaluate((node) => {
    const { left, right, top, bottom, width, height } = node.getBoundingClientRect()
    return { left, right, top, bottom, width, height }
  })

// Where the photo is when it has stopped: the same place in two readings, some frames apart.
const boxAtRest = async (page) => {
  let last = null
  await expect(async () => {
    const before = last
    last = await box(shownPhoto(page))
    expect(last).toEqual(before)
  }).toPass({ intervals: [150], timeout: 10_000 })
  return last
}

// Two fingers are left out: what one finger does is the same code on every device. The finger stops
// before it leaves: after a flick over an area that does not scroll (touch-action), Chromium on Linux
// takes the next tap, for up to a second or so, as the one that stops a scroll, and no click comes.
// It does the same on a page with only a button.
const swipeLeft = async (page) => {
  const { width, height } = page.viewportSize()
  const client = await page.context().newCDPSession(page)
  const y = height * 0.3
  const at = (x) => [{ id: 1, x, y }]
  await client.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: at(width - 80) })
  for (let step = 1; step <= 10; step += 1) {
    await client.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: at(width - 80 - ((width - 160) * step) / 10),
    })
    await page.waitForTimeout(16)
  }
  await page.waitForTimeout(150)
  await client.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] })
  await client.detach()
}

// The finger leaves at speed, as a thumb does between photos.
const flickLeft = async (page) => {
  const { width, height } = page.viewportSize()
  const client = await page.context().newCDPSession(page)
  const y = height * 0.3
  const at = (x) => [{ id: 1, x, y }]
  await client.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: at(width - 80) })
  for (let step = 1; step <= 6; step += 1) {
    await client.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: at(width - 80 - ((width - 160) * step) / 6),
    })
    await page.waitForTimeout(12)
  }
  await client.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] })
  await client.detach()
}

for (const { width, height } of [
  { width: 420, height: 912 },
  { width: 951, height: 669 },
]) {
  test(`READER-PHOTO-1-${width}: a photo opens whole, and the others follow it`, async ({
    openApp,
  }) => {
    const page = await openStory(openApp, { width, height })
    await openPhoto(page, "second")
    await expect(counter(page)).toHaveText("2 / 3")
    const whole = await boxAtRest(page)
    expect(whole.left).toBeGreaterThanOrEqual(0)
    expect(whole.right).toBeLessThanOrEqual(width)
    expect(whole.top).toBeGreaterThanOrEqual(0)
    expect(whole.bottom).toBeLessThanOrEqual(height)
    // Its own proportions: no side is cut.
    expect(whole.width / whole.height).toBeCloseTo(1600 / 900, 1)

    await swipeLeft(page)
    await expect(counter(page)).toHaveText("3 / 3")
    await expect(shownPhoto(page)).toHaveAttribute("src", /third/)
    // Nothing follows the last one.
    await expect(control(page, "Next image")).toBeDisabled()
    await control(page, "Previous image").tap()
    await expect(counter(page)).toHaveText("2 / 3")
    await control(page, "Next image").tap()
    await expect(counter(page)).toHaveText("3 / 3")

    // Closing leaves the reader at the photo that was open last.
    await control(page, "Close").tap()
    await expect(viewer(page)).toHaveCount(0)
    await expect(inText(page, "third")).toBeInViewport({ ratio: 0.5 })
  })

  test(`READER-PHOTO-2-${width}: a photo grows and goes back to its size`, async ({ openApp }) => {
    const page = await openStory(openApp, { width, height })
    await openPhoto(page, "second")
    const whole = await boxAtRest(page)
    await expect(control(page, "Zoom out")).toBeDisabled()
    await control(page, "Zoom in").tap()
    await expect(control(page, "Zoom out")).toBeEnabled()
    const enlarged = await boxAtRest(page)
    expect(enlarged.width).toBeGreaterThan(whole.width * 1.2)

    // A finger moves the photo that is larger than the screen, not the next one in.
    await swipeLeft(page)
    const moved = await boxAtRest(page)
    expect(moved.width).toBeCloseTo(enlarged.width, 0)
    expect(moved.left).toBeLessThan(enlarged.left - 50)
    await expect(counter(page)).toHaveText("2 / 3")

    await control(page, "Zoom out").tap()
    await expect(control(page, "Zoom out")).toBeDisabled()
    const back = await boxAtRest(page)
    expect(back.width).toBeCloseTo(whole.width, 0)
    expect(back.left).toBeCloseTo(whole.left, 0)
  })
}

// Chromium takes the tap after a flick as the one that stops a fling, where nothing was scrolling:
// the touch arrives and no click follows (Chrome on Android and Chromium on Linux; not on macOS).
// The viewer cancels the touch's moves, and the tap is a tap.
test("READER-PHOTO-7-951: a tap right after a flick to the next photo is a tap", async ({
  openApp,
}) => {
  const page = await openStory(openApp, { width: 951, height: 669 })
  await openPhoto(page, "second")
  await expect(counter(page)).toHaveText("2 / 3")
  await boxAtRest(page)

  await flickLeft(page)
  await control(page, "Previous image").tap()
  await expect(counter(page)).toHaveText("2 / 3")
  await expect(shownPhoto(page)).toHaveAttribute("src", /second/)

  // And again the other way, with the button that follows the flick back.
  await flickLeft(page)
  await expect(counter(page)).toHaveText("3 / 3")
  await control(page, "Close").tap()
  await expect(viewer(page)).toHaveCount(0)
})

const onPhotoEntry = (page) => page.evaluate(() => history.state?.nfPhotoViewer ?? false)

const readerScroll = (page) =>
  page.locator(".article-content .scroll-container").evaluate(({ scrollTop }) => scrollTop)

test("READER-PHOTO-3-420: Back closes the photo and stays in the story", async ({ openApp }) => {
  const page = await openStory(openApp, { width: 420, height: 912 })
  const story = page.url()
  await inText(page, "second").scrollIntoViewIfNeeded()
  await openPhoto(page, "second")
  const place = await readerScroll(page)

  await page.goBack()
  await expect(viewer(page)).toHaveCount(0)
  expect(page.url()).toBe(story)
  expect(await readerScroll(page)).toBe(place)
  await expect(inText(page, "second")).toBeInViewport({ ratio: 0.5 })

  // Closed with its own button, the photo leaves nothing behind: Back goes to the list.
  await openPhoto(page, "second")
  await control(page, "Close").tap()
  await expect(viewer(page)).toHaveCount(0)
  await expect.poll(() => onPhotoEntry(page)).toBe(false)
  expect(page.url()).toBe(story)
  await page.goBack()
  await expect(page).toHaveURL(/\/all$/)
  await expect(cards(page).first()).toBeVisible()
})

test("READER-PHOTO-4-420: a reload with a photo open is the story, one step from the list", async ({
  openApp,
}) => {
  const page = await openStory(openApp, { width: 420, height: 912 })
  const story = page.url()
  await openPhoto(page, "second")
  await page.reload()
  await expect(inText(page, "second")).toBeAttached()
  await expect(viewer(page)).toHaveCount(0)
  await expect.poll(() => onPhotoEntry(page)).toBe(false)
  expect(page.url()).toBe(story)
  await page.goBack()
  await expect(page).toHaveURL(/\/all$/)
})

// The code of the viewer comes with the first photo; here it takes its time.
const holdViewerCode = async (page) => {
  let release
  const held = new Promise((resolve) => {
    release = resolve
  })
  await page.route("**/ArticleLightbox-*.js", async (route) => {
    await held
    await route.continue()
  })
  const arrived = page.waitForResponse(/ArticleLightbox-.*\.js/)
  return async () => {
    release()
    await arrived
  }
}

test("READER-PHOTO-5-420: Back before the viewer is ready leaves nothing to open later", async ({
  openApp,
}) => {
  const page = await openStory(openApp, { width: 420, height: 912 })
  const story = page.url()
  const letCodeArrive = await holdViewerCode(page)
  await tapPhoto(page, "second")
  await expect.poll(() => onPhotoEntry(page)).toBe(true)
  await page.goBack()
  await expect.poll(() => onPhotoEntry(page)).toBe(false)
  await letCodeArrive()
  // Longer than the viewer takes to open.
  await page.waitForTimeout(800)
  await expect(page.locator(".yarl__portal")).toHaveCount(0)
  expect(page.url()).toBe(story)

  // The next photo opens and closes as always.
  await openPhoto(page, "second")
  await page.goBack()
  await expect(viewer(page)).toHaveCount(0)
  expect(page.url()).toBe(story)
})

test("READER-PHOTO-6-420: a photo tapped again before the viewer is ready still closes with Back", async ({
  openApp,
}) => {
  const page = await openStory(openApp, { width: 420, height: 912 })
  const story = page.url()
  const letCodeArrive = await holdViewerCode(page)
  await tapPhoto(page, "second")
  await expect.poll(() => onPhotoEntry(page)).toBe(true)
  await page.goBack()
  await expect.poll(() => onPhotoEntry(page)).toBe(false)
  await tapPhoto(page, "second")
  await expect.poll(() => onPhotoEntry(page)).toBe(true)
  await letCodeArrive()
  await expect(viewer(page)).toBeVisible()
  await page.goBack()
  await expect(viewer(page)).toHaveCount(0)
  expect(page.url()).toBe(story)
  await page.goBack()
  await expect(page).toHaveURL(/\/all$/)
})
