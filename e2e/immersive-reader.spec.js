import { mkdirSync, writeFileSync } from "node:fs"
import process from "node:process"

import { cards, hitExtent } from "./support/app.js"
import { expect, test } from "./support/fixtures.js"

/*
 * IMMERSIVE — the immersive reader (docs/design/immersive-reader.md), the default presentation:
 * the lead image full bleed at the top, fading into the reading surface, the title low over the
 * faded part, one palette from the opening to the footer, a side
 * rail of round glass buttons (a bottom bar on a reader up to 520px wide) that hides while reading
 * down, three wide-screen modes, a gradient
 * when there is no image, a first-run coach mark, pull to the next story and a setting that brings
 * back the classic reader. Invented outlets and stories (`immersive` dataset), photo-like heroes
 * drawn by the mock server. Covers 951 dark/light, 678 dark, 466 dark and a fold.
 */

// Set IMMERSIVE_SCREENSHOTS=1 to keep pictures under test-results/immersive.
const SCREENSHOTS = process.env.IMMERSIVE_SCREENSHOTS === "1"
const SHOT_DIR = "test-results/immersive"
const MIN_TARGET = 44
const HINGE = { top: 326, bottom: 342 }

const VIEWPORTS = {
  951: { width: 951, height: 669 },
  678: { width: 678, height: 466 },
  466: { width: 466, height: 678 },
}

const articleContent = (page) => page.locator(".article-content")
const rail = (page) => page.getByTestId("reader-rail")
const hero = (page) => page.getByTestId("immersive-hero")
const WITH_AI = process.env.VITE_ARTICLE_INTELLIGENCE_ENABLED === "1"
// Opens the first photo story from the list; returns the layers of each opening recorded so far.
const openPhotoStory = async (page) => {
  const card = page.locator('a.article-entry[data-entry-id="601"]').first()
  // A list ignores taps while it moves and for 150ms after (virtua): the click scrolls the card into
  // view, so the list has to be there, and still, before it.
  await card.scrollIntoViewIfNeeded()
  await card.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
  )
  await expect(card).toHaveCSS("pointer-events", "auto")
  await card.click()
  await expect(page).toHaveURL(/\/all\/entry\/601$/)
  await expect(page.locator(".imm-hero__image")).toHaveCSS("opacity", "1")
  await expect(page.locator("html")).not.toHaveAttribute("data-story-opening")
  return page.evaluate(() => globalThis.openings)
}

const readerScroller = (page) =>
  page
    .locator(
      ".article-container .adaptive-scroll-area-native, .article-container .simplebar-content-wrapper",
    )
    .first()
const coach = (page) => page.getByRole("dialog", { name: "That's it." })

const settle = (page) =>
  page.evaluate(async () => {
    await document.fonts.ready
    await Promise.all(
      document
        .getAnimations()
        .filter((animation) => animation.effect?.getTiming().iterations !== Infinity)
        .map((animation) => animation.finished.catch(() => {})),
    )
  })

const shoot = async (page, name, cdp = null) => {
  if (!SCREENSHOTS) {
    return
  }
  mkdirSync(SHOT_DIR, { recursive: true })
  await settle(page)
  if (cdp) {
    const { data } = await cdp.send("Page.captureScreenshot", { format: "png" })
    writeFileSync(`${SHOT_DIR}/${name}.png`, Buffer.from(data, "base64"))
    return
  }
  await page.screenshot({ path: `${SHOT_DIR}/${name}.png` })
}

const openReader = async (
  openApp,
  mock,
  { entry = 601, fold = false, settings = {}, theme = "dark", viewport = VIEWPORTS["951"] } = {},
) => {
  await mock.dataset("immersive")
  const opened = await openApp({ path: "", ...viewport, touch: true, provisionedApiKey: fold })
  if (fold) {
    await opened.page.addInitScript(() =>
      Object.defineProperty(navigator, "share", {
        value: async () => {
          document.body.dataset.shared = "yes"
        },
      }),
    )
  }
  // Seeded once, so a change made in Settings survives the reloads below.
  await opened.page.context().addInitScript(
    (value) => {
      if (localStorage.getItem("settings") === null) {
        localStorage.setItem("settings", JSON.stringify(value))
      }
    },
    { markReadBy: "manually", showStatus: "all", themeMode: theme, ...settings },
  )
  let cdp = null
  if (fold) {
    // Surface Duo laptop posture: 951×326 above a 16px hinge, 951×327 below.
    cdp = await opened.page.context().newCDPSession(opened.page)
    await cdp.send("Emulation.setDeviceMetricsOverride", {
      width: 951,
      height: 669,
      deviceScaleFactor: 2,
      mobile: true,
      displayFeature: { orientation: "horizontal", offset: HINGE.top, maskLength: 16 },
    })
  }
  await opened.page.goto(`/all/entry/${entry}`)
  await expect(opened.page.locator(".article-title")).toBeVisible()
  return { ...opened, cdp }
}

// WCAG 2 contrast, computed from the colours the browser actually paints.
const parseRgb = (value) =>
  value
    .match(/\d+(\.\d+)?/g)
    .slice(0, 3)
    .map(Number)
const linearChannel = (value) => {
  const v = value / 255
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
}
const luminance = ([r, g, b]) =>
  0.2126 * linearChannel(r) + 0.7152 * linearChannel(g) + 0.0722 * linearChannel(b)
const contrastRatio = (first, second) => {
  const [high, low] = [luminance(parseRgb(first)), luminance(parseRgb(second))].toSorted(
    (x, y) => y - x,
  )
  return (high + 0.05) / (low + 0.05)
}

const bodyContrast = async (page) => {
  const colours = await page.evaluate(() => {
    const [stage, paragraph, body, meta, link, article] = [
      ".imm-stage",
      ".article-body p",
      ".article-body",
      ".imm-hero .article-meta-line .article-date",
      ".article-body a",
      ".article-content",
    ].map((selector) => getComputedStyle(document.querySelector(selector)))
    return {
      stageBackground: stage.backgroundColor,
      paragraph: paragraph.color,
      paragraphBackground: paragraph.backgroundColor,
      bodyBackground: body.backgroundColor,
      meta: meta.color,
      link: link.color,
      articleBackground: article.backgroundColor,
      fadesInto: article.getPropertyValue("--imm-bg").trim(),
    }
  })
  return {
    ...colours,
    body: contrastRatio(colours.paragraph, colours.stageBackground),
    meta: contrastRatio(colours.meta, colours.stageBackground),
    link: contrastRatio(colours.link, colours.stageBackground),
  }
}

const samplePixels = (page, x, y) =>
  page.screenshot({ clip: { x: Math.round(x), y: Math.round(y), width: 4, height: 4 } })

// Rail buttons against every visible line of the title, meta and body text. Body text scrolls under
// the bottom bar, so there only the hero's lines count.
const railOverlapsText = (page, { bar = false } = {}) =>
  page.evaluate((isBar) => {
    const buttons = [...document.querySelectorAll(".reader-rail__button")].map((button) =>
      button.getBoundingClientRect(),
    )
    const texts = [
      ...document.querySelectorAll(
        isBar
          ? ".imm-hero .article-title, .imm-hero .article-chips, .imm-hero .article-meta-line"
          : ".imm-hero .article-title, .imm-hero .article-chips, .imm-hero .article-meta-line, .article-body p, .article-body h2, .article-body blockquote",
      ),
    ]
    const hits = []
    for (const element of texts) {
      const range = document.createRange()
      range.selectNodeContents(element)
      for (const line of range.getClientRects()) {
        if (line.bottom < 0 || line.top > innerHeight) {
          continue
        }
        for (const button of buttons) {
          if (
            line.left < button.right &&
            button.left < line.right &&
            line.top < button.bottom &&
            button.top < line.bottom
          ) {
            hits.push(`${element.tagName}:${Math.round(line.top)}`)
          }
        }
      }
    }
    return hits
  }, bar)

// The bottom bar: one row inside the reader, 10px above its end, the text's sides equal.
const expectBottomBar = async (page) => {
  const reader = await articleContent(page).boundingBox()
  const bar = await rail(page).boundingBox()
  expect(bar.x - reader.x).toBeCloseTo(10, 0)
  expect(reader.x + reader.width - bar.x - bar.width).toBeCloseTo(10, 0)
  expect(reader.y + reader.height - bar.y - bar.height).toBeCloseTo(10, 0)
  const boxes = await rail(page)
    .getByRole("button")
    .evaluateAll((nodes) => nodes.map((node) => node.getBoundingClientRect().toJSON()))
  for (const [index, box] of boxes.entries()) {
    expect(box.y).toBeCloseTo(boxes[0].y, 0)
    expect(box.left).toBeGreaterThanOrEqual(index === 0 ? bar.x + 4 : boxes[index - 1].right)
    expect(box.right).toBeLessThanOrEqual(bar.x + bar.width - 4)
  }
  const text = await page.locator(".article-body p").first().boundingBox()
  const start = text.x - reader.x
  const end = reader.x + reader.width - text.x - text.width
  expect(Math.abs(start - end)).toBeLessThanOrEqual(2)
  expect(end).toBeLessThanOrEqual(20)
}

const scrollReaderTo = async (page, top) => {
  await readerScroller(page).evaluate((element, value) => {
    element.scrollTop = value === "end" ? element.scrollHeight : value
  }, top)
}

// Small steps, like a finger or a wheel, so the scroll-direction logic sees a real scroll.
const scrollReaderBy = async (page, delta, steps = 8) => {
  for (let step = 0; step < steps; step += 1) {
    await readerScroller(page).evaluate((element, value) => {
      element.scrollTop += value
    }, delta / steps)
    await page.waitForTimeout(40)
  }
}

const expectImmersiveFrame = async (page, { bar = false, fold = false, folded = [] } = {}) => {
  await expect(articleContent(page)).toHaveAttribute("data-reader-presentation", "immersive")
  await expect(hero(page)).toHaveAttribute("data-image", "loaded")
  const reader = await articleContent(page).boundingBox()
  const media = await hero(page).locator(".imm-hero__media").boundingBox()

  // Full bleed: edge to edge and from the very top of the reader (under Back and the status area).
  expect(Math.abs(media.x - reader.x)).toBeLessThanOrEqual(1)
  expect(Math.abs(media.width - reader.width)).toBeLessThanOrEqual(1)
  expect(Math.abs(media.y - reader.y)).toBeLessThanOrEqual(1)
  await expect(page.locator(".imm-hero__fade")).toHaveCSS("background-image", /linear-gradient/)
  // The body repeats no hero image.
  await expect(page.locator(".article-body img")).toHaveCount(0)

  // The stage paints the reading surface, which the image fades into; the body is transparent.
  const contrast = await bodyContrast(page)
  expect(contrast.fadesInto).toMatch(/^#([0-9A-F]{3}){1,2}$/i)
  expect(contrast.stageBackground).not.toBe("rgba(0, 0, 0, 0)")
  expect(contrast.bodyBackground).toBe("rgba(0, 0, 0, 0)")
  expect(contrast.paragraphBackground).toBe("rgba(0, 0, 0, 0)")
  // Body, meta and link text at AA or better, computed from the painted colours.
  expect(contrast.body).toBeGreaterThanOrEqual(4.5)
  expect(contrast.meta).toBeGreaterThanOrEqual(4.5)
  expect(contrast.link).toBeGreaterThanOrEqual(4.5)

  // The title sits low over the faded part of the hero.
  const title = await page.locator(".imm-hero .article-title").boundingBox()
  expect(title.y).toBeGreaterThanOrEqual(media.y + media.height * 0.4)
  expect(title.y).toBeLessThan(media.y + media.height)
  if (fold) {
    expect(title.y + title.height).toBeLessThanOrEqual(HINGE.top)
  }

  // The rail: named round buttons of 44px or more, clear of every line of text. Where the words
  // under them leave no room for all, the last to matter are in More.
  const buttons = rail(page).getByRole("button")
  await expect(buttons).toHaveCount(7 - folded.filter((action) => action !== "summarize").length)
  for (const [action, name] of Object.entries({
    next: "Next article",
    star: "Save",
    // "Mark read" under the button, where the rail has its words.
    status: /^Mark (as )?read$/u,
    fetch: /Fetch original content$/u,
    text: /^Text$/u,
    share: /^(Share|Open original)$/,
    more: "More actions",
  })) {
    if (!folded.includes(action)) {
      await expect(rail(page).getByRole("button", { exact: true, name })).toBeVisible()
    }
  }
  for (const box of await buttons.evaluateAll((nodes) =>
    nodes.map((node) => ({
      ...node.getBoundingClientRect().toJSON(),
      pill: node.classList.contains("reader-rail__button--pill"),
    })),
  )) {
    expect(box.width).toBeGreaterThanOrEqual(MIN_TARGET)
    expect(box.height).toBeGreaterThanOrEqual(MIN_TARGET)
    // Every button is round, but the bottom bar's labelled Save, which is a pill.
    if (box.pill) {
      expect(bar).toBe(true)
      expect(box.width).toBeGreaterThan(box.height)
    } else {
      expect(Math.abs(box.width - box.height)).toBeLessThanOrEqual(1)
    }
    if (fold) {
      expect(box.top).toBeGreaterThanOrEqual(HINGE.bottom)
      expect(box.bottom).toBeLessThanOrEqual(669)
    }
  }
  await expect(page.getByRole("button", { name: "Back to list" })).toBeVisible()
  expect(await railOverlapsText(page, { bar })).toEqual([])
  if (bar) {
    await expectBottomBar(page)
  }
  if (folded.length > 0) {
    await rail(page).getByRole("button", { name: "More actions" }).click()
    const sheet = page.getByRole("dialog", { name: "More" })
    for (const action of folded) {
      // "share" is "open" where the browser cannot share.
      const also = action === "share" ? `, [data-action="open"]` : ""
      await expect(sheet.locator(`[data-action="${action}"]${also}`)).toBeVisible()
    }
    if (fold) {
      if (WITH_AI) {
        await expect(page.locator(".reader-action-sheet__item").first()).toHaveAttribute(
          "data-action",
          "summarize",
        )
      }
      await sheet.locator('[data-action="share"]').click()
      await expect(page.locator("body")).toHaveAttribute("data-shared", "yes")
    } else {
      await page.keyboard.press("Escape")
      await expect(sheet).toHaveCount(0)
    }
  }
  return contrast
}

for (const [name, options] of [
  ["951-dark", { viewport: VIEWPORTS["951"], theme: "dark" }],
  ["951-light", { viewport: VIEWPORTS["951"], theme: "light" }],
  ["678-dark", { viewport: VIEWPORTS["678"], theme: "dark", folded: ["fetch", "share"] }],
  ["466-dark", { viewport: VIEWPORTS["466"], theme: "dark", bar: true }],
  [
    "fold-dark",
    {
      viewport: VIEWPORTS["951"],
      theme: "dark",
      fold: true,
      // Below the hinge only the four that never fold keep their place.
      folded: [...(WITH_AI ? ["summarize"] : []), "status", "fetch", "share"],
    },
  ],
]) {
  test(`IMMERSIVE-1-${name}: full-bleed hero, neutral AA body, title on the fade, a clear rail`, async ({
    mock,
    openApp,
  }) => {
    const { page, errors, cdp } = await openReader(openApp, mock, options)
    // The publisher chip under the headline is under 44px tall, but its
    // pseudo-element gives it a 44px touch target: elementFromPoint resolves to the link
    // across that whole height. (Measured before the fold posture opens its More sheet, which
    // would cover the link.)
    const publisher = page.locator(".imm-hero .article-source-link")
    const publisherArea = await hitExtent(publisher)
    expect(publisherArea.box.height).toBeLessThan(MIN_TARGET)
    expect(publisherArea.hit.height).toBeGreaterThanOrEqual(MIN_TARGET)
    expect(publisherArea.hit.width).toBeGreaterThanOrEqual(MIN_TARGET)
    const contrast = await expectImmersiveFrame(page, {
      bar: options.bar,
      fold: options.fold,
      folded: options.folded,
    })
    // Neutral surfaces follow the selected polarity.
    const [r, g, b] = contrast.stageBackground.match(/\d+/g).map(Number)
    if (options.theme === "dark") {
      expect(Math.max(r, g, b)).toBeLessThan(70)
    } else {
      expect(Math.min(r, g, b)).toBeGreaterThan(220)
    }
    await shoot(page, `after-${name}`, cdp)
    // Scrolled in a little: the column and the rail while reading.
    await scrollReaderTo(page, 260)
    await page.waitForTimeout(250)
    expect(await railOverlapsText(page, { bar: options.bar })).toEqual([])
    if (options.bar) {
      // At the end the bar leaves the space to the story's own buttons.
      await scrollReaderBy(page, 4000)
      await expect(rail(page)).toHaveCSS("opacity", "0")
      await expect(page.locator(".article-end__done")).toBeInViewport({ ratio: 1 })

      // A story too short to scroll keeps the bar, and its last button stays above it.
      await page.locator(".article-body").evaluate((body) => body.replaceChildren())
      await page.locator(".imm-hero").evaluate((element) => {
        element.style.display = "none"
      })
      await scrollReaderTo(page, 0)
      await page.evaluate(() => globalThis.dispatchEvent(new Event("resize")))
      const last = page.locator(".article-end :is(button, a)").last()
      await expect(rail(page)).toHaveCSS("opacity", "1")
      await readerScroller(page).evaluate((element) => {
        element.scrollTop = element.scrollHeight
      })
      const lastBox = await last.boundingBox()
      const barBox = await rail(page).boundingBox()
      const stage = await page.locator(".imm-stage").boundingBox()
      const gap = stage.y + stage.height - lastBox.y - lastBox.height
      expect(gap).toBeGreaterThanOrEqual(options.viewport.height - barBox.y)

      // Half-folded, even a narrow phone keeps the rail, below the hinge.
      const session = await page.context().newCDPSession(page)
      await session.send("Emulation.setDeviceMetricsOverride", {
        ...options.viewport,
        deviceScaleFactor: 2,
        mobile: true,
        displayFeature: { orientation: "horizontal", offset: 330, maskLength: 16 },
      })
      await expect(page.locator(".imm-chrome--bar")).toHaveCount(0)
      const [first, second] = await rail(page)
        .getByRole("button")
        .evaluateAll((nodes) => nodes.map((node) => node.getBoundingClientRect().toJSON()))
      expect(first.top).toBeGreaterThanOrEqual(346)
      expect(second.top).toBeGreaterThanOrEqual(first.bottom)
      // The rail has its words there too: 64px of cell, 4px from the edge.
      await expect(page.locator(".imm-stage")).toHaveCSS("--imm-pad-end", "76px")
    }
    expect(errors).toEqual([])
  })
}

test("IMMERSIVE-2: the rail hides while reading down and comes back on the way up", async ({
  mock,
  openApp,
}) => {
  const { page, errors } = await openReader(openApp, mock)
  await expect(rail(page)).not.toHaveClass(/reader-rail--hidden/)
  await scrollReaderBy(page, 600)
  await expect(rail(page)).toHaveClass(/reader-rail--hidden/)
  await expect(rail(page)).toHaveCSS("opacity", "0")
  await expect(page.getByTestId("immersive-chrome")).toHaveClass(/imm-chrome--hidden/)
  await scrollReaderBy(page, -120, 6)
  await expect(rail(page)).not.toHaveClass(/reader-rail--hidden/)
  await expect(rail(page)).toHaveCSS("opacity", "1")
  // Keyboard focus inside the rail keeps it on screen.
  await scrollReaderBy(page, 400)
  await expect(rail(page)).toHaveClass(/reader-rail--hidden/)
  await rail(page).getByRole("button", { name: "Save" }).focus()
  await expect(rail(page)).not.toHaveClass(/reader-rail--hidden/)
  expect(errors).toEqual([])
})

test("IMMERSIVE-3: every former reader action is still reachable from the rail or More", async ({
  mock,
  openApp,
}) => {
  const { page, errors } = await openReader(openApp, mock, { viewport: VIEWPORTS["466"] })

  // Rail: Later stars the story and reports it; Mark as read toggles the status; Fetch loads full content.
  const later = rail(page).getByRole("button", { name: "Save" })
  await later.click()
  await expect(rail(page).getByRole("button", { name: "Remove from Saved" })).toHaveAttribute(
    "aria-pressed",
    "true",
  )
  await rail(page)
    .getByRole("button", { name: /^Mark (as )?read$/u })
    .click()
  await expect(rail(page).getByRole("button", { name: /^Mark (as )?unread$/u })).toBeVisible()

  await page.context().route(`${mock.url}/v1/entries/601/fetch-content*`, (route) =>
    route.fulfill({
      json: {
        content: "<h2>Fetched section</h2><p>Full original story fetched from the side rail.</p>",
        reading_time: 5,
      },
    }),
  )
  const fetchButton = rail(page).getByRole("button", { name: "Fetch original content" })
  await expect(fetchButton).toBeEnabled()
  await fetchButton.click()
  await expect(
    page.getByText("Full original story fetched from the side rail.", { exact: true }),
  ).toBeVisible()
  await expect(fetchButton).toBeDisabled()

  // More: the grouped sheet carries everything else the classic bars offered.
  await rail(page).getByRole("button", { name: "More actions" }).click()
  const sheet = page.getByRole("dialog", { name: "More" })
  await expect(sheet).toBeVisible()
  for (const action of [
    "previous",
    "back",
    "table-of-contents",
    "fetch_original",
    "open-in-browser",
    "toggle-status",
    "mute_source",
    "copy-link",
  ]) {
    await expect(sheet.locator(`[data-action="${action}"]`), action).toHaveCount(1)
  }
  // Text options open from the rail, and Escape closes the sheet without leaving the story.
  await expect(sheet.locator('[data-action="text"]')).toHaveCount(0)
  await page.keyboard.press("Escape")
  await expect(sheet).toBeHidden()
  await rail(page).locator('[data-action="text"]').click()
  await expect(page.getByRole("dialog", { name: /^Text( and reading options)?$/ })).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(page.getByRole("dialog", { name: /^Text( and reading options)?$/ })).toBeHidden()
  await expect(page).toHaveURL(/\/all\/entry\/601$/)

  // Previous from More steps back through the list.
  await page.goto("/all/entry/602")
  await expect(page.locator(".article-title")).toContainText("A fern survey")
  await rail(page).getByRole("button", { name: "More actions" }).click()
  await page.getByRole("dialog", { name: "More" }).locator('[data-action="previous"]').click()
  await expect(page).toHaveURL(/\/all\/entry\/601$/)

  // Next on the rail, Back to the list.
  await rail(page).getByRole("button", { name: "Next article" }).click()
  await expect(page).toHaveURL(/\/all\/entry\/602$/)
  await page.getByRole("button", { name: "Back to list" }).click()
  await expect(page).toHaveURL(/\/all$/)
  expect(errors).toEqual([])
})

test("IMMERSIVE-4: the three wide-screen modes render at 951", async ({ mock, openApp }) => {
  for (const mode of ["fill", "bars", "blurred"]) {
    const { page, errors } = await openReader(openApp, mock, { settings: { readerWideMode: mode } })
    await expect(articleContent(page)).toHaveAttribute("data-wide-mode", mode)
    const geometry = await page.evaluate(() => {
      const article = document.querySelector(".article-content")
      const stage = document.querySelector(".imm-stage")
      const articleBox = article.getBoundingClientRect()
      const stageBox = stage.getBoundingClientRect()
      const backdrop = document.querySelector(".imm-backdrop__image")
      return {
        articleBackground: getComputedStyle(article).backgroundColor,
        stageBackground: getComputedStyle(stage).backgroundColor,
        articleWidth: articleBox.width,
        stageLeft: stageBox.left - articleBox.left,
        stageRight: articleBox.right - stageBox.right,
        stageWidth: stageBox.width,
        backdropFilter: backdrop ? getComputedStyle(backdrop).filter : null,
      }
    })
    if (mode === "fill") {
      // The reading surface fills the whole width; no grey or black side bars.
      expect(geometry.stageWidth).toBeCloseTo(geometry.articleWidth, 0)
      expect(geometry.articleBackground).toBe(geometry.stageBackground)
      expect(geometry.backdropFilter).toBeNull()
    } else {
      // A centred column with the sides left to black bars or the blurred image.
      expect(geometry.stageWidth).toBeLessThanOrEqual(721)
      expect(Math.abs(geometry.stageLeft - geometry.stageRight)).toBeLessThanOrEqual(1)
      expect(geometry.stageLeft).toBeGreaterThan(100)
    }
    if (mode === "bars") {
      expect(geometry.articleBackground).toBe("rgb(0, 0, 0)")
      expect(geometry.backdropFilter).toBeNull()
    }
    if (mode === "blurred") {
      expect(geometry.backdropFilter).toMatch(/blur\(/)
      await expect(page.getByTestId("immersive-backdrop")).toBeVisible()
    }
    expect(await railOverlapsText(page)).toEqual([])
    await shoot(page, `wide-${mode}-951-dark`)
    expect(errors).toEqual([])
  }
})

test("IMMERSIVE-5: without an image the hero glows in the feed's colour, never a flat block", async ({
  mock,
  openApp,
}) => {
  for (const [entry, viewport] of [
    [603, VIEWPORTS["466"]],
    [605, VIEWPORTS["951"]],
  ]) {
    const { page, errors } = await openReader(openApp, mock, { entry, viewport })
    await expect(hero(page)).toHaveAttribute("data-image", "none")
    // The colour of the source's own icon.
    await expect(articleContent(page)).toHaveAttribute("data-tint-source", "source")
    const glow = page.getByTestId("immersive-hero-fallback")
    await expect(glow).toBeVisible()
    const backgroundImage = await glow.evaluate((node) => getComputedStyle(node).backgroundImage)
    expect(backgroundImage.match(/gradient\(/g)?.length ?? 0).toBeGreaterThanOrEqual(2)
    // Two points of the glow paint differently: it is not one flat colour.
    const box = await glow.boundingBox()
    const nearCorner = await samplePixels(page, box.x + 8, box.y + 8)
    const farCorner = await samplePixels(page, box.x + box.width - 12, box.y + box.height * 0.55)
    expect(Buffer.compare(nearCorner, farCorner)).not.toBe(0)
    const contrast = await bodyContrast(page)
    expect(contrast.body).toBeGreaterThanOrEqual(4.5)
    if (entry === 605) {
      // The last story: Next is disabled but keeps its round shape and its name.
      const next = rail(page).getByRole("button", { name: "Next article" })
      await expect(next).toBeDisabled()
      await expect(next).toHaveClass(/nf-round-glass/)
      await expect(next).toHaveCSS("border-radius", "50%")
    }
    await shoot(page, `no-image-${viewport.width}-dark`)
    expect(errors).toEqual([])
  }
})

test.describe("IMMERSIVE coach mark", () => {
  test.use({ readerCoach: true })

  test("IMMERSIVE-6: the coach mark shows once, Skip and Escape close it, Settings replays it", async ({
    mock,
    openApp,
  }) => {
    const { page, errors } = await openReader(openApp, mock, { viewport: VIEWPORTS["466"] })
    await expect(coach(page)).toBeVisible()
    await expect(coach(page)).toHaveAttribute("aria-modal", "true")
    await expect(coach(page)).toContainText("Swipe up for the next story.")
    // Without backdrop-filter the scrim alone must leave the story behind unreadable. The scrim is
    // a flat rgba layer over an opaque page, so the ghost text's contrast is the paragraph colour
    // composited through the scrim, against the scrim over the stage's background.
    const noBlur = await page.addStyleTag({
      content:
        ".reader-coach-wrap { -webkit-backdrop-filter: none !important; backdrop-filter: none !important; }",
    })
    const probe = await page.evaluate(() => {
      const style = getComputedStyle(document.querySelector(".reader-coach-wrap"))
      return {
        background: style.backgroundColor,
        backdropFilter: style.backdropFilter,
        text: getComputedStyle(document.querySelector(".article-body p")).color,
        stage: getComputedStyle(document.querySelector(".imm-stage")).backgroundColor,
      }
    })
    await noBlur.evaluate((element) => element.remove())
    const parts = probe.background.match(/\d+(\.\d+)?/g).map(Number)
    const [sr, sg, sb, alpha] = parts.length === 4 ? parts : [...parts, 1]
    const through = (fg) =>
      parseRgb(fg).map((channel, index) => alpha * [sr, sg, sb][index] + (1 - alpha) * channel)
    const [ghostHi, ghostLo] = [
      luminance(through(probe.text)),
      luminance(through(probe.stage)),
    ].toSorted((x, y) => y - x)
    const ghostContrast = (ghostHi + 0.05) / (ghostLo + 0.05)
    expect(probe.backdropFilter).toBe("none")
    expect(alpha).toBeGreaterThanOrEqual(0.9)
    expect(ghostContrast).toBeLessThan(3)
    // The rail's main buttons, enlarged with their names.
    const listed = coach(page).getByRole("list", { name: "Reader buttons" }).getByRole("listitem")
    await expect(listed).toHaveCount(7)
    await expect(listed.first()).toContainText("Next")
    await expect(listed.filter({ hasText: "Full text" })).toHaveCount(1)
    // The status button is named after what it does to this story, unread for now.
    const status = coach(page).locator('[data-action="status"]')
    await expect(status).toHaveText("Mark read")
    // Focus starts on Skip and stays inside the dialog.
    const skip = coach(page).getByRole("button", { name: "Skip" })
    await expect(skip).toBeFocused()
    await page.keyboard.press("Tab")
    await expect(skip).toBeFocused()
    await page.keyboard.press("Shift+Tab")
    await expect(skip).toBeFocused()
    const skipBox = await skip.boundingBox()
    expect(skipBox.height).toBeGreaterThanOrEqual(MIN_TARGET)
    expect(skipBox.x + skipBox.width).toBeGreaterThan(466 - 40)
    expect(skipBox.y).toBeLessThan(40)
    await shoot(page, "coach-466-dark")

    // Escape closes the coach mark, not the story.
    await page.keyboard.press("Escape")
    await expect(coach(page)).toBeHidden()
    await expect(page).toHaveURL(/\/all\/entry\/601$/)
    expect(await page.evaluate(() => localStorage.getItem("reader-coach-seen"))).toBe("1")

    // Seen is remembered: not after a reload, nor on another story.
    await page.reload()
    await expect(page.locator(".article-title")).toBeVisible()
    await page.waitForTimeout(600)
    await expect(coach(page)).toHaveCount(0)
    await page.goto("/all/entry/602")
    await expect(page.locator(".article-title")).toContainText("A fern survey")
    await expect(coach(page)).toHaveCount(0)

    // Settings › Appearance replays it; Skip closes it.
    await page.goto("/settings")
    await page.locator('[data-settings-tab-key="appearance"]').click()
    await page.getByTestId("setting-reader-tour").click()
    await page.keyboard.press("Escape")
    await fetch(`${mock.url}/v1/entries`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ entry_ids: [603], status: "read" }),
    })
    await page.goto("/all/entry/603")
    await expect(coach(page)).toBeVisible()
    await expect(status).toHaveText("Mark unread")
    await coach(page).getByRole("button", { name: "Skip" }).click()
    await expect(coach(page)).toBeHidden()
    await page.reload()
    await expect(page.locator(".article-title")).toBeVisible()
    await page.waitForTimeout(600)
    await expect(coach(page)).toHaveCount(0)
    expect(errors).toEqual([])
  })

  test("IMMERSIVE-7: reduced motion keeps the hand still and the hero without a zoom", async ({
    mock,
    openApp,
  }) => {
    await mock.dataset("immersive")
    const { page, errors } = await openApp({
      path: "",
      ...VIEWPORTS["951"],
      touch: true,
      settings: { markReadBy: "manually", showStatus: "all", themeMode: "dark" },
    })
    await page.emulateMedia({ reducedMotion: "reduce" })
    await page.goto("/all/entry/601")
    await expect(coach(page)).toBeVisible()
    const motion = await page.evaluate(() => ({
      hand: getComputedStyle(document.querySelector(".reader-coach__hand")).animationName,
      trail: getComputedStyle(document.querySelector(".reader-coach__trail")).animationName,
      hero: getComputedStyle(document.querySelector(".imm-hero__image")).animationName,
      running: [".reader-coach-wrap", ".imm-hero"].flatMap((selector) =>
        document
          .querySelector(selector)
          .getAnimations({ subtree: true })
          // Keyframe motion only; colour transitions of the theme are not motion.
          .filter(
            (animation) => animation instanceof CSSAnimation && animation.playState === "running",
          )
          .map((animation) => animation.animationName),
      ),
    }))
    expect(motion).toEqual({ hand: "none", trail: "none", hero: "none", running: [] })
    // The still hand is drawn (not faded out mid-animation).
    await expect(page.locator(".reader-coach__hand")).toHaveCSS("opacity", "1")
    await shoot(page, "coach-951-dark-reduced-motion")
    await page.keyboard.press("Escape")
    await expect(coach(page)).toBeHidden()
    // The rail still hides and returns, just without the slide.
    await scrollReaderBy(page, 600)
    await expect(rail(page)).toHaveClass(/reader-rail--hidden/)
    const durations = await rail(page).evaluate((node) =>
      getComputedStyle(node)
        .transitionDuration.split(",")
        .map((value) => Number.parseFloat(value)),
    )
    expect(Math.max(...durations)).toBeLessThanOrEqual(0.01)

    // On a phone the card's photo grows into the hero; with reduced motion, or on a window wide
    // enough for the photo to cross the crease, the story opens at once.
    for (const [viewport, reducedMotion, grows] of [
      [VIEWPORTS["466"], "no-preference", true],
      [VIEWPORTS["466"], "reduce", false],
      [VIEWPORTS["951"], "no-preference", false],
    ]) {
      await page.setViewportSize(viewport)
      await page.emulateMedia({ reducedMotion })
      await page.goto("/all")
      const card = page.locator('a.article-entry[data-entry-id="601"]').first()
      await expect(card).toBeVisible()
      await expect
        .poll(() =>
          card.evaluate((link) => {
            const photo = link
              .closest(".article-entry-card-shell")
              .querySelector("img[srcset], img")
            return photo.complete && photo.naturalWidth > 0
          }),
        )
        .toBe(true)
      await page.evaluate(() => {
        globalThis.openings = []
        const start = document.startViewTransition.bind(document)
        document.startViewTransition = (update) => {
          const transition = start(update)
          const record = async () => {
            await transition.ready
            globalThis.openings.push(
              document
                .getAnimations()
                .map(({ effect }) => effect.pseudoElement)
                .filter((name) => name?.startsWith("::view-transition-group(")),
            )
          }
          record()
          return transition
        }
      })
      if (!grows) {
        expect(await openPhotoStory(page), `${viewport.width}px, ${reducedMotion}`).toEqual([])
        continue
      }
      // On a loaded machine the reader can miss the short wait; the next opening is quicker.
      await expect(async () => {
        if (!page.url().endsWith("/all")) {
          await page.getByRole("button", { name: "Back to list" }).click()
        }
        const openings = await openPhotoStory(page)
        expect(openings.at(-1)).toContain("::view-transition-group(story-photo)")
      }).toPass({ timeout: 15_000 })
    }
    expect(errors).toEqual([])
  })
})

test("IMMERSIVE-8: turning the setting off restores the classic reader", async ({
  mock,
  openApp,
}) => {
  const { page, errors } = await openReader(openApp, mock, { viewport: VIEWPORTS["466"] })
  await expect(rail(page)).toBeVisible()

  await page.goto("/settings")
  await page.locator('[data-settings-tab-key="appearance"]').click()
  const toggle = page.getByRole("switch", { name: "Immersive reader" })
  await expect(toggle).toHaveAttribute("aria-checked", "true")
  await toggle.click()
  await expect(toggle).toHaveAttribute("aria-checked", "false")
  await page.keyboard.press("Escape")

  await page.goto("/all/entry/601")
  await expect(page.locator(".article-title")).toBeVisible()
  await expect(articleContent(page)).toHaveAttribute("data-reader-presentation", "classic")
  await expect(hero(page)).toHaveCount(0)
  await expect(rail(page)).toHaveCount(0)
  // The classic bars are back: the top bar with Back, and the compact thumb bar.
  await expect(page.locator(".action-buttons")).toBeVisible()
  await expect(page.getByTestId("reader-action-bar")).toBeVisible()
  await expect(
    page.getByTestId("reader-action-bar").getByRole("button", { name: "More actions" }),
  ).toBeVisible()
  // And the lead image is in the body again.
  await expect(page.locator(".article-body img").first()).toBeVisible()
  // Without a hero there is nothing to grow into: the list opens the story at once.
  await page.getByRole("button", { name: "Back to list" }).first().click()
  await expect(page.locator('a.article-entry[data-entry-id="601"]').first()).toBeVisible()
  await page.evaluate(() => {
    globalThis.transitions = 0
    document.startViewTransition = () => {
      globalThis.transitions += 1
    }
  })
  await page.locator('a.article-entry[data-entry-id="601"]').first().click()
  await expect(page.locator(".article-title")).toBeVisible()
  expect(await page.evaluate(() => globalThis.transitions)).toBe(0)
  expect(
    await page.evaluate(() => JSON.parse(localStorage.getItem("settings")).immersiveReader),
  ).toBe(false)
  expect(errors).toEqual([])
})

test("IMMERSIVE-9: the split view keeps the list beside an immersive reader", async ({
  mock,
  openApp,
}) => {
  await mock.dataset("immersive")
  const { page, errors } = await openApp({
    path: "/all/entry/601",
    width: 1440,
    height: 900,
    touch: true,
    settings: { markReadBy: "manually", showStatus: "all", themeMode: "dark" },
  })
  const container = page.locator(".article-container")
  await expect(container).toHaveClass(/article-container-docked/)
  await expect(cards(page).first()).toBeVisible()
  await expect(page.locator(".entry-col")).not.toHaveAttribute("inert", /.*/)
  await expect(articleContent(page)).toHaveAttribute("data-reader-presentation", "immersive")
  const pane = await container.boundingBox()
  const media = await hero(page).locator(".imm-hero__media").boundingBox()
  const railBox = await rail(page).boundingBox()
  // The hero fills the reader pane, and the rail stays inside it, on its trailing edge.
  expect(media.x).toBeGreaterThanOrEqual(pane.x - 1)
  expect(media.x + media.width).toBeLessThanOrEqual(pane.x + pane.width + 1)
  expect(railBox.x).toBeGreaterThan(pane.x + pane.width / 2)
  expect(railBox.x + railBox.width).toBeLessThanOrEqual(pane.x + pane.width)
  // Choosing another story from the list keeps both panes.
  await cards(page).nth(1).click()
  await expect(page).toHaveURL(/\/all\/entry\/602$/)
  await expect(container).toHaveClass(/article-container-docked/)
  await expect(hero(page)).toBeVisible()
  await shoot(page, "split-1440-dark")
  expect(errors).toEqual([])
})

test("IMMERSIVE-10: pulling up past the end opens the next story", async ({ mock, openApp }) => {
  const { page, errors } = await openReader(openApp, mock, { viewport: VIEWPORTS["466"] })
  const next = page.getByTestId("article-end-next")
  await scrollReaderTo(page, "end")
  await expect(next).toBeVisible()
  await expect(next).toContainText("Next:")
  await expect(next).toContainText("A fern survey in a wet valley")
  await expect(next).toHaveAccessibleName(/^Next: A fern survey/)
  await page.waitForTimeout(200)
  await shoot(page, "pull-next-466-dark")

  const cdp = await page.context().newCDPSession(page)
  const touch = (type, y) =>
    cdp.send("Input.dispatchTouchEvent", {
      type,
      touchPoints: type === "touchEnd" ? [] : [{ x: 200, y }],
    })
  // A short pull fills the card part way and does not navigate.
  await touch("touchStart", 600)
  for (let y = 590; y >= 520; y -= 10) {
    await touch("touchMove", y)
  }
  await expect(next).not.toHaveAttribute("data-armed", /.*/)
  await touch("touchEnd", 520)
  await page.waitForTimeout(300)
  await expect(page).toHaveURL(/\/all\/entry\/601$/)

  // A long pull arms it; letting go opens the next story.
  await scrollReaderTo(page, "end")
  await touch("touchStart", 620)
  for (let y = 600; y >= 380; y -= 20) {
    await touch("touchMove", y)
  }
  await expect(next).toHaveAttribute("data-armed", "true")
  await touch("touchEnd", 380)
  await expect(page).toHaveURL(/\/all\/entry\/602$/)
  await expect(page.locator(".article-title")).toContainText("A fern survey")
  expect(errors).toEqual([])
})
