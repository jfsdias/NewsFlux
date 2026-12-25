import { expect, test } from "./support/fixtures.js"

/*
 * CLOCK-BAND — the page reaches under the phone's clock, but nothing to read or touch sits there:
 * neither when a page opens nor while it scrolls. Sizes and top insets of the owner's phones.
 */

const SIZES = [
  { width: 420, height: 912, top: 62, bottom: 24, stories: 5 },
  // The Z Fold 8 as measured on the phone: closed, open upright and open flat.
  { width: 475, height: 751, top: 42, bottom: 48, stories: 3 },
  { width: 704, height: 933, top: 42, bottom: 48, stories: 6 },
  { width: 933, height: 704, top: 42, bottom: 48, stories: 5 },
  { width: 951, height: 669, top: 32, bottom: 24, stories: 5 },
]

const PAGES = [
  { path: "/", ready: ".home-header-title" },
  { path: "/all", ready: ".list-title-text" },
  { path: "/feed/2", ready: ".list-title-text" },
  { path: "/sources", ready: ".sources-title" },
  { path: "/catch-up", ready: ".mag-lead" },
]

/** Text, icons and pictures that a finger would find inside the band. */
const inTheBand = (page, top) =>
  page.evaluate((height) => {
    const found = new Set()
    for (let x = 4; x < innerWidth; x += 8) {
      for (let y = 3; y < height - 1; y += 5) {
        const node = document.elementFromPoint(x, y)
        const hasText = [...(node?.childNodes ?? [])].some(
          (child) => child.nodeType === Node.TEXT_NODE && child.data.trim(),
        )
        if (node && (hasText || node.closest("svg, img, button, a"))) {
          found.add(node.closest("[class]")?.getAttribute("class") ?? node.tagName)
        }
      }
    }
    return [...found]
  }, top)

for (const { width, height, top, bottom, stories } of SIZES) {
  test(`CLOCK-BAND-${width}: pages open and scroll clear of the clock`, async ({ openApp }) => {
    const { page } = await openApp({
      path: PAGES[0].path,
      width,
      height,
      touch: true,
      settings: { markReadBy: "manually" },
    })
    const cdp = await page.context().newCDPSession(page)
    await cdp.send("Emulation.setSafeAreaInsetsOverride", { insets: { top, bottom } })

    for (const { path, ready } of PAGES) {
      await test.step(path, async () => {
        await page.goto(path)
        await expect(page.locator(ready).first()).toBeVisible()
        await expect.poll(() => inTheBand(page, top), "at rest").toEqual([])
        await page.evaluate(() => {
          for (const node of document.querySelectorAll(".entry-list, .sources-page")) {
            node.scrollTop = 130
          }
        })
        await expect.poll(() => inTheBand(page, top), "scrolled").toEqual([])
      })
    }

    // Catch up: what is chosen for a page fits it, each story whole and apart from the next.
    await expect(page.locator(".mag-lead, .mag-secondary")).toHaveCount(stories)
    const [lead, rows, sheet] = await page.evaluate(() => {
      const rect = (selector) => document.querySelector(selector).getBoundingClientRect().toJSON()
      const { clientHeight, scrollHeight } = document.querySelector(".mag-page")
      return [rect(".mag-lead"), rect(".mag-secondaries"), { clientHeight, scrollHeight }]
    })
    expect(lead.bottom).toBeLessThanOrEqual(rows.top)
    expect(sheet.scrollHeight).toBe(sheet.clientHeight)
  })
}

const EDGE = ".reader-edge--top"
const scrollStory = (page, top) =>
  page.evaluate((value) => {
    for (const node of document.querySelectorAll(
      ".article-container .adaptive-scroll-area-native, .article-container .simplebar-content-wrapper",
    )) {
      node.scrollTop = value
    }
  }, top)

const openStory = async ({ mock, openApp }, { width, height, top, bottom }, settings = {}) => {
  await mock.dataset("morning")
  const { page } = await openApp({
    path: null,
    width,
    height,
    touch: true,
    settings: { markReadBy: "manually", ...settings },
  })
  const cdp = await page.context().newCDPSession(page)
  await cdp.send("Emulation.setSafeAreaInsetsOverride", { insets: { top, bottom } })
  await page.goto("/all/entry/501")
  await expect(page.locator(".article-body p").first()).toBeVisible()
  return page
}

/** Text and controls of the story that a finger would find in the last `height` pixels. */
const inTheButtons = (page, height) =>
  page.evaluate((band) => {
    const found = new Set()
    for (let x = 4; x < innerWidth; x += 8) {
      for (let y = innerHeight - band + 2; y < innerHeight; y += 5) {
        const node = document.elementFromPoint(x, y)
        if (node?.closest(".article-body p, .article-title, button, a")) {
          found.add(node.closest("[class]")?.getAttribute("class") ?? node.tagName)
        }
      }
    }
    return [...found]
  }, height)

for (const size of SIZES.slice(0, 3)) {
  test(`CLOCK-BAND-reader-${size.width}: a story scrolls behind the clock and the phone's buttons`, async ({
    mock,
    openApp,
  }) => {
    const page = await openStory({ mock, openApp }, size)
    // At rest the photo reaches the very edge.
    await expect(page.locator(EDGE)).toHaveCSS("opacity", "0")
    // Through the headline, the chips and the text, wherever they stop.
    for (const top of [260, 300, 340, 400, 460]) {
      await scrollStory(page, top)
      await expect
        .poll(async () => {
          const found = await inTheBand(page, size.top)
          return found.filter((name) => name !== "imm-hero__image")
        }, `clock at ${top}`)
        .toEqual([])
      if (size.bottom > 36) {
        expect(await inTheButtons(page, size.bottom), `buttons at ${top}`).toEqual([])
      }
    }
    // A gesture line lies over the page: it takes no band.
    const { height } = await page.locator(".reader-edge--bottom").boundingBox()
    expect(height).toBe(size.bottom > 36 ? size.bottom : 0)
    await scrollStory(page, 0)
    await expect(page.locator(EDGE)).toHaveCSS("opacity", "0")
  })
}

test("CLOCK-BAND-reader-theme: the band wears the reading theme, in both readers", async ({
  mock,
  openApp,
}) => {
  const page = await openStory({ mock, openApp }, SIZES[1], {
    readerTheme: "sepia",
    immersiveReader: false,
  })
  // The classic reader's glass bar is the band while it shows.
  await expect(page.locator(".article-content--immersive")).toHaveCount(0)
  await expect(page.locator(EDGE)).toHaveCSS("opacity", "0")
  await page.mouse.move(200, 400)
  await page.mouse.wheel(0, 260)
  await expect(page.locator(".action-buttons.chrome-hidden")).toHaveCount(1)
  await expect(page.locator(EDGE)).toHaveCSS("opacity", "1")
  await expect.poll(() => inTheBand(page, SIZES[1].top)).toEqual([])
  const [band, story] = await page.evaluate(() =>
    [".reader-edge--top", ".article-content"].map((selector) => {
      const node = document.querySelector(selector)
      const probe = document.createElement("i")
      probe.style.color = "var(--nf-surface-content)"
      node.append(probe)
      const color =
        selector === ".article-content"
          ? getComputedStyle(probe).color
          : getComputedStyle(node).backgroundColor
      probe.remove()
      return color
    }),
  )
  expect(band).toBe(story)
  expect(band).not.toBe("rgb(255, 255, 255)")
})

test("CLOCK-BAND-reader-933: on a wide screen the bands keep to the story's column", async ({
  mock,
  openApp,
}) => {
  const page = await openStory({ mock, openApp }, SIZES[3], {
    readerTheme: "sepia",
    readerWideMode: "blurred",
  })
  await expect(page.getByTestId("immersive-backdrop")).toBeAttached()
  await scrollStory(page, 400)
  await expect(page.locator(EDGE)).toHaveCSS("opacity", "1")
  const [story, ...bands] = await page.evaluate(() =>
    [".imm-stage", ".reader-edge--top", ".reader-edge--bottom"].map((selector) => {
      const { left, right } = document.querySelector(selector).getBoundingClientRect()
      return { left, right }
    }),
  )
  expect(story.left).toBeGreaterThan(0)
  expect(bands).toEqual([story, story])
})

test("CLOCK-BAND-reader-style: the band waits for the headline after the reader's style changes", async ({
  mock,
  openApp,
}) => {
  const page = await openStory({ mock, openApp }, SIZES[1])
  const setImmersive = (immersiveReader) =>
    page.evaluate(
      (value) => {
        const newValue = JSON.stringify({ ...JSON.parse(localStorage.settings), ...value })
        localStorage.setItem("settings", newValue)
        dispatchEvent(new StorageEvent("storage", { key: "settings", newValue }))
      },
      { immersiveReader },
    )
  const immersive = page.locator(".article-content--immersive")
  await setImmersive(false)
  await expect(immersive).toHaveCount(0)
  await setImmersive(true)
  await expect(immersive).toHaveCount(1)
  await scrollStory(page, 0)
  await scrollStory(page, 30)
  await page.waitForTimeout(300)
  await expect(page.locator(EDGE)).toHaveCSS("opacity", "0")
  await scrollStory(page, 400)
  await expect(page.locator(EDGE)).toHaveCSS("opacity", "1")
})
