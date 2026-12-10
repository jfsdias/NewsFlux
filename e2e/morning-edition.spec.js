import process from "node:process"

import { expect, test } from "./support/fixtures.js"

/*
 * MORNING — the Catch up triage view, formerly Morning Edition (docs/design/morning-edition.md,
 * stage 1). The mock swaps in a small invented queue: six unread stories in three folders (oldest first:
 * 501 … 506), one story without an image (503), and a fourth folder with nothing unread.
 */

const INNER_LANDSCAPE = { width: 951, height: 669 }
const OUTER_LANDSCAPE = { width: 678, height: 466 }
const INNER_PORTRAIT = { width: 669, height: 951 }
const OUTER_PORTRAIT = { width: 466, height: 678 }
const QUEUE = [501, 502, 503, 504, 505, 506]
const ACTIONS = ["Skip", "Later", "Open", "Summarize"]
// Set MORNING_SCREENSHOTS=1 to keep a picture of each posture under test-results/morning-edition.
const SCREENSHOTS = process.env.MORNING_SCREENSHOTS === "1"

const openMorning = async (openApp, mock, viewport, settings = {}) => {
  await mock.dataset("morning")
  return openApp({
    path: "/catch-up",
    ...viewport,
    touch: true,
    settings: { markReadBy: "manually", ...settings },
  })
}

const story = (page) => page.getByTestId("morning-story")
const actionBar = (page) => page.getByRole("group", { name: "Story actions" })
const action = (page, name) => actionBar(page).getByRole("button", { name, exact: true })
const progress = (page) => page.getByTestId("morning-progress")
const starredIds = async (mock) => {
  const state = await mock.state()
  return state.starred
}

const expectStory = async (page, id) => {
  await expect(story(page)).toHaveAttribute("data-entry-id", String(id))
}

const storyGeometry = (page) =>
  page.evaluate(async () => {
    const card = document.querySelector('[data-testid="morning-story"]')
    const media = card.querySelector(".morning-story-media").getBoundingClientRect()
    const body = card.querySelector(".morning-story-body").getBoundingClientRect()
    const headline = card.querySelector(".morning-story-headline")
    const buttons = [
      ...document.querySelectorAll('[role="group"][aria-label="Story actions"] button'),
    ].map((button) => {
      const box = button.getBoundingClientRect()
      const label = button.querySelector(".morning-action-label")
      return {
        name: button.textContent.trim(),
        top: box.top,
        bottom: box.bottom,
        left: box.left,
        right: box.right,
        height: box.height,
        width: box.width,
        labelClipped: label ? label.scrollWidth > label.clientWidth + 1 : true,
        color: getComputedStyle(button).color,
        background: getComputedStyle(button).backgroundColor,
      }
    })
    const parse = (value) =>
      value
        .match(/\d+(\.\d+)?/g)
        .slice(0, 3)
        .map(Number)
    const cardStyle = getComputedStyle(card)
    return {
      media: { top: media.top, bottom: media.bottom, left: media.left, right: media.right },
      body: { top: body.top, bottom: body.bottom, left: body.left, right: body.right },
      headlineSize: Number.parseFloat(getComputedStyle(headline).fontSize),
      cardsOnScreen: document.querySelectorAll('[data-testid="morning-story"]').length,
      tint: parse(cardStyle.backgroundColor),
      ink: parse(getComputedStyle(headline).color),
      buttons,
      title: getComputedStyle(document.querySelector(".morning-title")).color,
      paper: getComputedStyle(document.querySelector(".morning-edition")).backgroundColor,
      viewport: { width: innerWidth, height: innerHeight },
      scrollWidth: document.documentElement.scrollWidth,
    }
  })

// "rgb(r, g, b)" → [r, g, b]; a transparent "rgba(…, 0)" has no fill and yields [].
const parse = (value) => {
  const channels = value.match(/[\d.]+/g)?.map(Number) ?? []
  return channels.length === 4 && channels[3] === 0 ? [] : channels.slice(0, 3)
}
const luminance = (rgb) => {
  const [r, g, b] = rgb.map((channel) => {
    const value = channel / 255
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
const contrast = (first, second) => {
  const [high, low] = [luminance(first), luminance(second)].toSorted((a, b) => b - a)
  return (high + 0.05) / (low + 0.05)
}

const postures = [
  { id: "951-light", viewport: INNER_LANDSCAPE, landscape: true, theme: "light" },
  { id: "951-dark", viewport: INNER_LANDSCAPE, landscape: true, theme: "dark" },
  { id: "678-light", viewport: OUTER_LANDSCAPE, landscape: true, theme: "light" },
  { id: "678-dark", viewport: OUTER_LANDSCAPE, landscape: true, theme: "dark" },
  { id: "669", viewport: INNER_PORTRAIT, landscape: false, theme: "light" },
  { id: "466", viewport: OUTER_PORTRAIT, landscape: false, theme: "dark" },
]

for (const posture of postures) {
  test(`MORNING-1-${posture.id}: one story at a time, image ${posture.landscape ? "beside" : "above"} the text, four full-size actions`, async ({
    mock,
    openApp,
  }) => {
    const { page, errors } = await openMorning(openApp, mock, posture.viewport, {
      themeMode: posture.theme,
    })
    await expectStory(page, QUEUE[0])
    await expect(progress(page)).toHaveText("1 of 6")
    // Time-neutral: the view is read at any hour.
    await expect(page.getByRole("heading", { name: "Catch up", exact: true })).toBeVisible()
    await expect(page.locator(".morning-edition")).not.toContainText(
      /overnight|this morning|last night|Morning Edition/i,
    )
    await expect(page.locator(".morning-story-media img")).toBeVisible()
    await expect(story(page)).toHaveAttribute("data-tint-source", "image")

    const geometry = await storyGeometry(page)
    expect(geometry.cardsOnScreen).toBe(1)
    if (posture.landscape) {
      expect(geometry.media.right).toBeLessThanOrEqual(geometry.body.left + 1)
    } else {
      expect(geometry.media.bottom).toBeLessThanOrEqual(geometry.body.top + 1)
    }
    expect(geometry.headlineSize).toBeGreaterThanOrEqual(22)
    expect(geometry.headlineSize).toBeLessThanOrEqual(30)
    // Text on the derived tint keeps at least 4.5:1.
    expect(contrast(geometry.tint, geometry.ink)).toBeGreaterThanOrEqual(4.5)

    expect(geometry.buttons.map(({ name }) => name)).toEqual(ACTIONS)
    // Solid buttons and the title read at ≥ 4.5:1 (Summarize is a gradient wash, checked by eye).
    expect(contrast(parse(geometry.title), parse(geometry.paper))).toBeGreaterThanOrEqual(4.5)
    for (const button of geometry.buttons.filter(({ name }) => name !== "Summarize")) {
      expect(parse(button.background).length, `${button.name} has a fill`).toBe(3)
      expect(
        contrast(parse(button.color), parse(button.background)),
        button.name,
      ).toBeGreaterThanOrEqual(4.5)
    }
    for (const button of geometry.buttons) {
      expect(button.height, button.name).toBeGreaterThanOrEqual(44)
      expect(button.width, button.name).toBeGreaterThanOrEqual(44)
      expect(button.labelClipped, button.name).toBe(false)
      expect(button.top, button.name).toBeGreaterThanOrEqual(0)
      expect(button.left, button.name).toBeGreaterThanOrEqual(0)
      expect(button.bottom, button.name).toBeLessThanOrEqual(geometry.viewport.height)
      expect(button.right, button.name).toBeLessThanOrEqual(geometry.viewport.width)
    }
    // The action bar sits under the card, never over it.
    expect(Math.min(...geometry.buttons.map(({ top }) => top))).toBeGreaterThanOrEqual(
      Math.max(geometry.media.bottom, geometry.body.bottom) - 1,
    )
    expect(geometry.scrollWidth).toBeLessThanOrEqual(geometry.viewport.width)

    if (SCREENSHOTS) {
      await page.evaluate(async () => {
        await document.fonts.ready
        await Promise.all(document.getAnimations().map((animation) => animation.finished))
      })
      await page.screenshot({ path: `test-results/morning-edition/morning-${posture.id}.png` })
    }
    expect(errors).toEqual([])
  })
}

test("MORNING-2: Skip marks the story read and advances; Undo in the toast restores it", async ({
  mock,
  openApp,
}) => {
  const { page } = await openMorning(openApp, mock, INNER_LANDSCAPE)
  await expectStory(page, 501)
  await action(page, "Skip").click()

  await expectStory(page, 502)
  await expect(progress(page)).toHaveText("2 of 6")
  await expect.poll(() => mock.readIds()).toContain(501)
  const toast = page.getByTestId("morning-undo-toast")
  await expect(toast).toContainText("Skipped “Canal boats carry the early shift")
  await expect(page.getByTestId("morning-announcer")).toContainText("Skipped")

  await toast.getByRole("button", { name: "Undo" }).click()
  await expectStory(page, 501)
  await expect(progress(page)).toHaveText("1 of 6")
  await expect.poll(() => mock.readIds()).not.toContain(501)
  await expect(toast).toBeHidden()
})

test("MORNING-3: Later stars and reads the story; Z undoes it (unstar, unread)", async ({
  mock,
  openApp,
}) => {
  const { page } = await openMorning(openApp, mock, OUTER_LANDSCAPE)
  await expectStory(page, 501)
  await action(page, "Later").click()

  await expectStory(page, 502)
  await expect(page.getByTestId("morning-undo-toast")).toContainText("Saved “Canal boats")
  await expect.poll(() => starredIds(mock)).toContain(501)
  await expect.poll(() => mock.readIds()).toContain(501)

  await page.keyboard.press("z")
  await expectStory(page, 501)
  await expect.poll(() => starredIds(mock)).not.toContain(501)
  await expect.poll(() => mock.readIds()).not.toContain(501)

  // Keyboard accelerators: → saves for later, ← skips.
  await page.keyboard.press("ArrowRight")
  await expectStory(page, 502)
  await page.keyboard.press("ArrowLeft")
  await expectStory(page, 503)
  await expect.poll(() => mock.readIds()).toEqual(expect.arrayContaining([501, 502]))
})

test("MORNING-4-951: folder chips filter the queue and its count; the choice persists", async ({
  mock,
  openApp,
}) => {
  const { page } = await openMorning(openApp, mock, INNER_LANDSCAPE)
  const folders = page.getByRole("group", { name: "Folders" })
  await expect(folders.getByRole("button")).toHaveText([
    "All6",
    "Cities2",
    "Kitchen2",
    "Science Desk2",
  ])
  // A folder with nothing unread has no chip.
  await expect(folders.getByRole("button", { name: /Gadgets/ })).toHaveCount(0)
  await expect(folders.getByRole("button", { name: /^All/ })).toHaveAttribute(
    "aria-pressed",
    "true",
  )

  await folders.getByRole("button", { name: /^Kitchen/ }).click()
  await expect(folders.getByRole("button", { name: /^Kitchen/ })).toHaveAttribute(
    "aria-pressed",
    "true",
  )
  await expectStory(page, 502)
  await expect(progress(page)).toHaveText("1 of 2")
  await action(page, "Skip").click()
  await expectStory(page, 505)
  await expect(folders.getByRole("button", { name: /^Kitchen/ })).toHaveText("Kitchen1")
  await expect(folders.getByRole("button", { name: /^All/ })).toHaveText("All5")

  await page.reload()
  await expect(
    page.getByRole("group", { name: "Folders" }).getByRole("button", { name: /^Kitchen/ }),
  ).toHaveAttribute("aria-pressed", "true")
  await expectStory(page, 505)
  await expect(progress(page)).toHaveText("1 of 1")
})

test("MORNING-4-678: the outer screen picks the folder from a compact pill", async ({
  mock,
  openApp,
}) => {
  const { page } = await openMorning(openApp, mock, OUTER_LANDSCAPE)
  await expect(page.getByRole("group", { name: "Folders" })).toBeHidden()
  const pill = page.getByRole("combobox", { name: "Folder" })
  await expect(pill).toBeVisible()
  await expect(pill.locator("option:checked")).toHaveText("All · 6")
  await pill.selectOption({ label: "Science Desk · 2" })
  await expectStory(page, 503)
  await expect(progress(page)).toHaveText("1 of 2")
  // Without an image the card is a full tinted panel, tinted from the feed.
  await expect(story(page)).toHaveAttribute("data-tint-source", "feed")
  await expect(story(page)).toHaveClass(/morning-story--text-only/)
})

test("MORNING-5: the last decision ends on the Caught-up card with a tally", async ({
  mock,
  openApp,
}) => {
  const { page } = await openMorning(openApp, mock, INNER_LANDSCAPE)
  await expectStory(page, 501)
  for (const [index, name] of ["Later", "Skip", "Skip", "Later", "Skip", "Skip"].entries()) {
    await expectStory(page, QUEUE[index])
    await action(page, name).click()
  }
  const caughtUp = page.getByTestId("morning-caught-up")
  await expect(caughtUp.getByRole("heading", { name: "You're caught up" })).toBeVisible()
  await expect(caughtUp).toContainText("6 stories triaged · 2 saved for later")
  await expect(story(page)).toHaveCount(0)
  await expect(actionBar(page)).toHaveCount(0)

  await caughtUp.getByRole("button", { name: "Open Later list" }).click()
  await expect(page).toHaveURL(/\/starred$/)
})

test("MORNING-6: nothing unread opens straight on the Caught-up card", async ({
  mock,
  openApp,
}) => {
  await mock.dataset("morning")
  await mock.fault("entries", "empty")
  const { page } = await openApp({ path: "/catch-up", ...INNER_PORTRAIT, touch: true })
  const caughtUp = page.getByTestId("morning-caught-up")
  await expect(caughtUp.getByRole("heading", { name: "You're caught up" })).toBeVisible()
  await expect(caughtUp).toContainText("Nothing new right now")
  await caughtUp.getByRole("button", { name: "Done" }).click()
  await expect(page).toHaveURL(/\/$/)
})

test("MORNING-7: Open shows the story in the reader; back returns to the next story", async ({
  mock,
  openApp,
}) => {
  const { page } = await openMorning(openApp, mock, OUTER_PORTRAIT)
  await expectStory(page, 501)
  await action(page, "Open").click()
  await expect(page).toHaveURL(/\/catch-up\/entry\/501$/)
  await expect(page.locator(".article-title, .article-header h1").first()).toContainText(
    "Canal boats carry the early shift",
  )
  await expect.poll(() => mock.readIds()).toContain(501)

  await page.keyboard.press("Escape")
  await expect(page).toHaveURL(/\/catch-up$/)
  await expectStory(page, 502)
  await expect(progress(page)).toHaveText("2 of 6")
})

test("MORNING-8: Summarize opens the summary sheet; Esc returns focus; Later saves from it", async ({
  mock,
  openApp,
}) => {
  const { page } = await openMorning(openApp, mock, INNER_PORTRAIT)
  await expectStory(page, 501)
  await action(page, "Summarize").click()
  const sheet = page.getByRole("dialog", { name: "Summary" })
  await expect(sheet).toBeVisible()
  await expect(sheet).toContainText("Canal boats carry the early shift")
  await expect(sheet.getByRole("button", { name: "Read the article" })).toBeVisible()
  await expect(sheet).not.toContainText(/Apple Intelligence|on-device/i)

  await page.keyboard.press("Escape")
  await expect(sheet).toBeHidden()
  await expect(action(page, "Summarize")).toBeFocused()
  await expectStory(page, 501)

  await page.keyboard.press("s")
  await expect(sheet).toBeVisible()
  await sheet.getByRole("button", { name: "Later" }).click()
  await expect(sheet).toBeHidden()
  await expectStory(page, 502)
  await expect.poll(() => starredIds(mock)).toContain(501)
})

test("MORNING-9: swipes are accelerators — left skips, right saves for later", async ({
  mock,
  openApp,
}) => {
  const { page } = await openMorning(openApp, mock, INNER_LANDSCAPE)
  await expectStory(page, 501)
  const drag = async (dx) => {
    const box = await story(page).boundingBox()
    const y = box.y + box.height / 2
    const x = box.x + box.width / 2
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(x + dx / 2, y, { steps: 4 })
    await page.mouse.move(x + dx, y, { steps: 4 })
    await page.mouse.up()
  }
  await drag(-220)
  await expectStory(page, 502)
  await expect.poll(() => mock.readIds()).toContain(501)
  await drag(220)
  await expectStory(page, 503)
  await expect.poll(() => starredIds(mock)).toContain(502)
})

test("MORNING-10: on the outer screen every rail destination and Settings fit, at touch size", async ({
  mock,
  openApp,
}) => {
  const { page } = await openMorning(openApp, mock, OUTER_LANDSCAPE)
  await expectStory(page, 501)
  const rail = page.getByTestId("medium-navigation-rail")
  await expect(rail.getByRole("link", { name: "Catch up" })).toHaveAttribute("aria-current", "page")
  const items = await rail.evaluate((node) =>
    [...node.querySelectorAll(".medium-navigation-item")].map((item) => {
      const box = item.getBoundingClientRect()
      return {
        name: item.getAttribute("aria-label"),
        top: box.top,
        bottom: box.bottom,
        width: box.width,
        height: box.height,
      }
    }),
  )
  expect(items.length).toBe(7)
  expect(items.at(-1).name).toBe("Settings")
  for (const item of items) {
    expect(item.top, item.name).toBeGreaterThanOrEqual(0)
    expect(item.bottom, item.name).toBeLessThanOrEqual(OUTER_LANDSCAPE.height)
    expect(item.height, item.name).toBeGreaterThanOrEqual(44)
    expect(item.width, item.name).toBeGreaterThanOrEqual(44)
  }
  // No two destinations overlap.
  for (const [index, item] of items.slice(1).entries()) {
    expect(item.top, item.name).toBeGreaterThanOrEqual(items[index].bottom - 0.5)
  }
})

// fallbackTint(21) in src/utils/card-tint.js: the colour story 501's card has if sampling never runs.
const FEED_21_FALLBACK_TINT = "#002d32"

// Story 501 (feed 21) carries the one photo-like raster in the mock: a graded sky over a dark hill line.
const hero = (page) =>
  page.evaluate(async () => {
    const card = document.querySelector('[data-testid="morning-story"]')
    const media = card.querySelector(".morning-story-media")
    const image = media.querySelector("img")
    const [imageBox, mediaBox, bodyBox] = [
      image,
      media,
      card.querySelector(".morning-story-body"),
    ].map((node) => {
      const { top, right, bottom, left } = node.getBoundingClientRect()
      return { top, right, bottom, left }
    })
    // Coarse colour buckets in a 32×32 sample of the same file (fetched with CORS, as the app's
    // sampler does): a flat fill has 1, a photo many.
    const copy = new Image()
    copy.crossOrigin = "anonymous"
    copy.src = image.currentSrc
    await copy.decode()
    const canvas = document.createElement("canvas")
    canvas.width = 32
    canvas.height = 32
    const context = canvas.getContext("2d")
    context.drawImage(copy, 0, 0, 32, 32)
    const { data } = context.getImageData(0, 0, 32, 32)
    const buckets = new Set()
    for (let index = 0; index < data.length; index += 4) {
      buckets.add(`${data[index] >> 5},${data[index + 1] >> 5},${data[index + 2] >> 5}`)
    }
    const overlay = getComputedStyle(media, "::after")
    return {
      src: image.currentSrc,
      naturalWidth: image.naturalWidth,
      objectFit: getComputedStyle(image).objectFit,
      image: imageBox,
      media: mediaBox,
      body: bodyBox,
      colourBuckets: buckets.size,
      overlay: { width: overlay.width, right: overlay.right, background: overlay.backgroundImage },
      tint: card.style.getPropertyValue("--card-tint").trim().toLowerCase(),
      source: card.dataset.tintSource,
    }
  })

for (const viewport of [INNER_LANDSCAPE, OUTER_LANDSCAPE]) {
  test(`MORNING-11-${viewport.width}: the hero photo fills its column and gives the card its colour`, async ({
    mock,
    openApp,
  }) => {
    const { page } = await openMorning(openApp, mock, viewport)
    await expectStory(page, 501)
    await expect(story(page)).toHaveAttribute("data-tint-source", "image")
    await page.waitForFunction(
      () => document.querySelector(".morning-story-media img")?.complete === true,
    )
    const result = await hero(page)
    expect(result.src).toMatch(/\/img\/501\.png/)
    expect(result.naturalWidth).toBeGreaterThanOrEqual(800)
    expect(result.colourBuckets, "a photo, not a flat fill").toBeGreaterThanOrEqual(8)
    // object-fit: cover, edge to edge in the image column.
    expect(result.objectFit).toBe("cover")
    for (const side of ["top", "right", "bottom", "left"]) {
      expect(Math.abs(result.image[side] - result.media[side]), side).toBeLessThanOrEqual(1)
    }
    // The blend sits over the image's own edge; the text column lies wholly on the tint.
    expect(result.overlay.right).toBe("0px")
    expect(Number.parseFloat(result.overlay.width)).toBeGreaterThanOrEqual(32)
    expect(result.overlay.background).toContain("linear-gradient")
    expect(result.body.left).toBeGreaterThanOrEqual(result.media.right - 1)
    // Sampling ran: the card colour is the photo's, not feed 21's fallback.
    expect(result.source).toBe("image")
    expect(result.tint).toMatch(/^#[0-9a-f]{6}$/)
    expect(result.tint).not.toBe(FEED_21_FALLBACK_TINT)
  })
}

test("MORNING-12: the eyebrow keeps the source in small caps and the age in plain words", async ({
  mock,
  openApp,
}) => {
  const { page } = await openMorning(openApp, mock, INNER_LANDSCAPE)
  await expectStory(page, 501)
  const eyebrow = story(page).locator(".morning-story-eyebrow")
  await expect(eyebrow).toHaveText("Morning Lantern · 9 hours ago")
  const styles = await eyebrow.evaluate((node) => ({
    source: getComputedStyle(node.querySelector(".morning-story-source")).textTransform,
    age: getComputedStyle(node.querySelector("time")).textTransform,
  }))
  expect(styles.source).toBe("uppercase")
  expect(styles.age).toBe("none")
})

test("CATCH-UP-REDIRECT-1: the old /morning address moves to /catch-up in place", async ({
  mock,
  openApp,
}) => {
  await mock.dataset("morning")
  const { page, errors } = await openApp({
    path: "/all",
    ...INNER_LANDSCAPE,
    touch: true,
    settings: { markReadBy: "manually" },
  })
  await expect(page).toHaveURL(/\/all$/)

  // A bookmark keeps its query and hash, and replaces itself: Back skips the old address.
  await page.goto("/morning?from=bookmark#queue")
  await expect(page).toHaveURL(/\/catch-up\?from=bookmark#queue$/)
  await expectStory(page, 501)
  await page.goBack()
  await expect(page).toHaveURL(/\/all$/)

  // An old reader link opens the same story under /catch-up.
  await page.goto("/morning/entry/502")
  await expect(page).toHaveURL(/\/catch-up\/entry\/502$/)
  await expect(page.locator(".article-title")).toBeVisible()
  expect(errors).toEqual([])
})
