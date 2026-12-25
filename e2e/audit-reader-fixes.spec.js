import { expect, test } from "./support/fixtures.js"

/*
 * AUDIT-READER — reader defects found by design audits, asserted on rendered output:
 *  1. The portaled bottom action bar and the sheets take the reader theme, not the app theme.
 *  2. A wrapped meta line never starts or ends a line with the "·" separator (a line-opening
 *     separator sits in the meta line's clipped zone, so only visible characters count).
 *  3. Image captions follow the title alignment setting and sit close under their image.
 *  4. The Article width setting (default 69) means about 65-75 characters per line.
 *  5. Bundled fonts have a real bold face: headlines resolve to it instead of regular.
 *  6. At a 475px reader pane (the iPhone Duo open in landscape) the meta line wraps instead of
 *     clipping: every item stays fully visible and no separator is orphaned at a line edge.
 *  7. An item wider than the whole meta line (a 120-character author) breaks inside itself at
 *     narrow widths: every character stays inside the meta box and nothing is ellipsized.
 *  8. The source link's :focus-visible ring is drawn inset inside the meta line's clip box, so
 *     it is fully visible in LTR and in RTL.
 */

const PHONE = { width: 390, height: 844 }
const DUO_OPEN = { width: 951, height: 669 }
const DUO_PANE = { width: 475, height: 669 }
const ENTRY = "/all/entry/3"
const LONG_AUTHOR =
  "Alexandria Montgomery-Featherstonehaugh and Bartholomew Wolfeschlegelstein-Hausen"
// A 120-character author whose first 100 characters are one unbroken run: wider than any phone
// line, so the item has to break inside itself.
const UNBROKEN_AUTHOR_RUN = "BartholomewWolfeschlegelsteinhausenMontgomeryFeatherstonehaugh".padEnd(
  100,
  "x",
)
const LONG_AUTHOR_120 = `${UNBROKEN_AUTHOR_RUN} von und zu Hohenlohe`.slice(0, 120)
const LONG_SOURCE =
  "International Consortium for Very Long Newsletter Names and Extended Source Titles Bureau"

const channels = (colour) => colour.match(/[\d.]+/g).map(Number)

const luminance = ([r, g, b]) => {
  const [lr, lg, lb] = [r, g, b].map((channel) => {
    const value = channel / 255
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * lr + 0.7152 * lg + 0.0722 * lb
}

const contrast = (first, second) => {
  const [lighter, darker] = [luminance(first), luminance(second)].toSorted((a, b) => b - a)
  return (lighter + 0.05) / (darker + 0.05)
}

// Flattens an rgba() colour onto an opaque backdrop.
const over = (colour, backdrop) => {
  const [r, g, b, a = 1] = channels(colour)
  return [r, g, b].map((channel, index) => channel * a + backdrop[index] * (1 - a))
}

// What a token resolves to inside the reader surface, read through a probe element.
const readerToken = (page, property, token) =>
  page.evaluate(
    ({ property: cssProperty, token: cssToken }) => {
      const probe = document.createElement("div")
      probe.style[cssProperty] = `var(${cssToken})`
      document.querySelector(".article-container").append(probe)
      const value = getComputedStyle(probe)[cssProperty]
      probe.remove()
      return value
    },
    { property, token },
  )

const openReader = (openApp, { width, height, settings, path = ENTRY }) =>
  openApp({
    path,
    width,
    height,
    touch: true,
    settings: { markReadBy: "manually", ...settings },
  })

// The meta line's rendered geometry. Only characters inside the meta line's own box are visible:
// the row hangs one separator width into the clipped zone, so the leading separator of a
// line-opening item is there by design and must not count as a visible line edge.
const renameFeedTitle = (feed) => {
  if (feed && typeof feed === "object" && "title" in feed) {
    feed.title = LONG_SOURCE
  }
}

// Rewrites every feed title in a feeds/entries response so the reader shows LONG_SOURCE.
const renameFeedTitles = (body) => {
  const rename = renameFeedTitle
  if (Array.isArray(body)) {
    for (const item of body) {
      rename(item)
      rename(item?.feed)
    }
  } else {
    rename(body)
    rename(body?.feed)
    for (const entry of body?.entries ?? []) {
      rename(entry?.feed)
    }
    for (const feed of body?.feeds ?? []) {
      rename(feed)
    }
  }
}

// The iPhone Duo open in landscape leaves the reader pane about 475px wide. A source name longer
// than the whole line must break, never ellipsize (owner rule for feed and source names).
const renameSources = async (page) => {
  await page.route(/\/v1\/(feeds|entries)/u, async (route) => {
    const response = await route.fetch()
    const body = await response.json()
    renameFeedTitles(body)
    await route.fulfill({ response, json: body })
  })
}

const metaLineReport = (metaLine) =>
  metaLine.evaluate((root) => {
    const box = root.getBoundingClientRect()
    const within = (rect, tolerance = 0.5) =>
      rect.left >= box.left - tolerance &&
      rect.right <= box.right + tolerance &&
      rect.top >= box.top - tolerance &&
      rect.bottom <= box.bottom + tolerance

    // eslint-disable-next-line unicorn/consistent-function-scoping -- runs inside page.evaluate
    const charRects = (element, skipSeparators) => {
      const rects = []
      const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT)
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        if (skipSeparators && node.parentElement?.closest(".article-meta-separator")) {
          continue
        }
        for (let index = 0; index < node.length; index += 1) {
          if (!node.data[index].trim()) {
            continue
          }
          const range = document.createRange()
          range.setStart(node, index)
          range.setEnd(node, index + 1)
          const [rect] = range.getClientRects()
          if (rect) {
            rects.push({ left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom })
          }
        }
      }
      return rects
    }

    const row = root.querySelector(".article-meta-row")
    const items = [...(row?.children ?? [])].map((item) => {
      const chars = charRects(item, true)
      const text = item.querySelector(".article-meta-text")
      const textStyle = getComputedStyle(text ?? item)
      const rect = item.getBoundingClientRect()
      return {
        kind: "meta",
        text: item.textContent.replaceAll("·", "").trim(),
        top: rect.top,
        textTop: chars.length > 0 ? Math.min(...chars.map((char) => char.top)) : null,
        charCount: chars.length,
        clippedChars: chars.filter((char) => !within(char)).length,
        textStyle: {
          textOverflow: textStyle.textOverflow,
          overflowWrap: textStyle.overflowWrap,
          whiteSpace: textStyle.whiteSpace,
        },
      }
    })

    const textChars = charRects(root, true).filter((char) => within(char))
    // Character tops vary by about a pixel inside one visual line (the source link is taller than
    // the date items), so lines are grouped with a tolerance, not by exact rounded tops.
    const lineTops = []
    for (const char of textChars) {
      if (!lineTops.some((top) => Math.abs(top - char.top) < 6)) {
        lineTops.push(char.top)
      }
    }
    const lines = lineTops.toSorted((a, b) => a - b).map((top) => Math.round(top))

    const separators = [...root.querySelectorAll(".article-meta-separator")].map((separator) => {
      const rect = separator.getBoundingClientRect()
      const onLine = (char) => Math.abs(char.top - rect.top) <= 2
      return {
        inside: within(rect),
        preceding: textChars.some((char) => onLine(char) && char.right <= rect.left + 0.5),
        following: textChars.some((char) => onLine(char) && char.left >= rect.right - 0.5),
      }
    })

    return { items, lines, separators }
  })

for (const [appTheme, readerTheme] of [
  ["light", "dark"],
  ["dark", "light"],
]) {
  test(`AUDIT-READER-1-${appTheme}-app-${readerTheme}-reader: the bottom bar and the More sheet follow the reader theme`, async ({
    openApp,
  }) => {
    const { page, errors } = await openReader(openApp, {
      ...PHONE,
      settings: { themeMode: appTheme, readerTheme, immersiveReader: false },
    })
    const bar = page.getByTestId("reader-action-bar")
    await expect(bar).toBeVisible()
    await expect(page.locator(".article-container")).toHaveAttribute(
      "data-reader-theme",
      readerTheme,
    )

    const surface = channels(await readerToken(page, "backgroundColor", "--nf-surface-content"))
    const expectedFill = await readerToken(page, "backgroundColor", "--nf-glass-fill")
    const expectedText = await readerToken(page, "color", "--nf-text-primary")

    const pill = bar.locator(".reader-action-bar__items")
    const pillFill = await pill.evaluate((element) => getComputedStyle(element).backgroundColor)
    expect(pillFill).toBe(expectedFill)

    const effectiveBar = over(pillFill, surface)
    const buttons = bar.locator(".reader-action-bar__item")
    expect(await buttons.count()).toBeGreaterThanOrEqual(4)
    for (let index = 0; index < (await buttons.count()); index += 1) {
      const button = buttons.nth(index)
      const colours = await button.evaluate((element) => ({
        text: getComputedStyle(element.querySelector(".reader-action-bar__label")).color,
        icon: getComputedStyle(
          element.querySelector(element.dataset.action === "text" ? "span[aria-hidden]" : "svg"),
        ).color,
      }))
      expect(colours.icon).toBe(expectedText)
      expect(contrast(channels(colours.icon).slice(0, 3), effectiveBar)).toBeGreaterThanOrEqual(3)
      expect(contrast(channels(colours.text).slice(0, 3), effectiveBar)).toBeGreaterThanOrEqual(4.5)
    }

    // The category chip is reader content: its colours come from the reader theme as well.
    const folder = page.getByTestId("reader-folder-chip")
    await expect(folder).toBeVisible()
    const chip = await folder.evaluate((element) => {
      const style = getComputedStyle(element)
      return { background: style.backgroundColor, border: style.borderTopColor, text: style.color }
    })
    expect(chip.text).toBe(await readerToken(page, "color", "--nf-text-secondary"))
    expect(chip.background).toBe(await readerToken(page, "backgroundColor", "--nf-surface-raised"))
    expect(chip.border).toBe(await readerToken(page, "backgroundColor", "--nf-separator-strong"))
    expect(
      contrast(channels(chip.text).slice(0, 3), channels(chip.background).slice(0, 3)),
    ).toBeGreaterThanOrEqual(4.5)
    expect(contrast(channels(chip.border).slice(0, 3), surface)).toBeGreaterThanOrEqual(3)

    await page.getByRole("button", { name: "More actions", exact: true }).click()
    const sheet = page.getByRole("dialog", { name: "More", exact: true })
    await expect(sheet).toBeVisible()
    const sheetColours = await sheet.evaluate((element) => ({
      background: getComputedStyle(element).backgroundColor,
      text: getComputedStyle(element.querySelector(".reader-action-sheet__item")).color,
    }))
    const sheetBackground = await readerToken(page, "backgroundColor", "--nf-surface-elevated")
    expect(sheetColours.background).toBe(sheetBackground)
    expect(sheetColours.text).toBe(expectedText)
    expect(
      contrast(channels(sheetColours.text).slice(0, 3), channels(sheetColours.background)),
    ).toBeGreaterThanOrEqual(4.5)
    expect(errors).toEqual([])
  })
}

test("AUDIT-READER-1-speech-player: the Listen mini player follows the reader theme (dark app, light reader)", async ({
  openApp,
}) => {
  const { page, errors } = await openReader(openApp, {
    ...PHONE,
    path: null,
    settings: { themeMode: "dark", readerTheme: "light", immersiveReader: false },
  })
  await page.addInitScript(() => {
    class FakeUtterance extends EventTarget {}
    const synth = {
      cancel() {},
      getVoices: () => [{ default: true, lang: "en-US", localService: true, name: "Stub" }],
      speak() {},
    }
    Object.defineProperty(globalThis, "speechSynthesis", { configurable: true, value: synth })
    globalThis.SpeechSynthesisUtterance = FakeUtterance
  })
  await page.goto(ENTRY)
  await page.getByRole("button", { name: "More actions", exact: true }).click()
  await page
    .getByRole("dialog", { name: "More", exact: true })
    .getByRole("button", { name: "Listen" })
    .click()
  const player = page.getByTestId("reader-speech-player")
  await expect(player).toBeVisible()
  const colours = await player.evaluate((element) => ({
    background: getComputedStyle(element).backgroundColor,
    text: getComputedStyle(element).color,
  }))
  expect(colours.background).toBe(
    await readerToken(page, "backgroundColor", "--nf-surface-elevated"),
  )
  expect(colours.text).toBe(await readerToken(page, "color", "--nf-text-primary"))
  expect(
    contrast(channels(colours.text).slice(0, 3), channels(colours.background).slice(0, 3)),
  ).toBeGreaterThanOrEqual(4.5)
  expect(errors).toEqual([])
})

test("AUDIT-READER-2: a wrapped meta line never starts or ends a line with the separator", async ({
  openApp,
}) => {
  const { page, errors } = await openReader(openApp, {
    ...PHONE,
    path: null,
    settings: { immersiveReader: true },
  })
  // Give the article a long author so the meta line has to wrap on a phone.
  await page.route(/\/v1\/entries/u, async (route) => {
    const response = await route.fetch()
    const body = await response.json()
    for (const entry of [body, ...(body.entries ?? [])]) {
      if ("author" in entry) {
        entry.author = LONG_AUTHOR
      }
    }
    await route.fulfill({ response, json: body })
  })
  await page.goto(ENTRY)
  const metaLine = page.locator(".article-meta-line").first()
  await expect(metaLine).toContainText("Alexandria")

  const layout = await metaLine.evaluate((root) => {
    const box = root.getBoundingClientRect()
    const visible = []
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      for (let index = 0; index < node.length; index += 1) {
        const range = document.createRange()
        range.setStart(node, index)
        range.setEnd(node, index + 1)
        const [rect] = range.getClientRects()
        if (
          rect &&
          node.data[index].trim() &&
          rect.left >= box.left - 0.5 &&
          rect.right <= box.right + 0.5
        ) {
          visible.push({ char: node.data[index], left: rect.left, top: Math.round(rect.top) })
        }
      }
    }
    const rows = new Map()
    for (const item of visible) {
      const key = [...rows.keys()].find((top) => Math.abs(top - item.top) < 6) ?? item.top
      rows.set(key, [...(rows.get(key) ?? []), item])
    }
    return [...rows.entries()]
      .toSorted(([first], [second]) => first - second)
      .map(([, items]) => {
        const sorted = items.toSorted((a, b) => a.left - b.left)
        return { first: sorted[0].char, last: sorted.at(-1).char, top: sorted[0].top }
      })
  })
  expect(layout.length, "the meta line wrapped").toBeGreaterThanOrEqual(2)
  const steps = layout.slice(1).map((row, index) => row.top - layout[index].top)
  expect(Math.max(...steps) - Math.min(...steps), `row steps ${steps}`).toBeLessThanOrEqual(1)
  for (const row of layout) {
    expect(row.first, "a visible line never starts with the separator").not.toBe("·")
    expect(row.last, "a visible line never ends with the separator").not.toBe("·")
  }
  expect(errors).toEqual([])
})

test("AUDIT-READER-9: at a 475px reader pane the meta line wraps with every item visible and no orphan separator", async ({
  openApp,
}) => {
  const { page, errors } = await openReader(openApp, {
    ...DUO_PANE,
    path: null,
    settings: { themeMode: "dark", immersiveReader: false },
  })
  await renameSources(page)
  await page.goto(ENTRY)
  const metaLine = page.locator(".article-meta-line").first()
  await expect(metaLine).toContainText("minutes read")

  // The long source name is in its chip, above the meta line: it wraps there, whole.
  const source = page.getByTestId("reader-source-chip")
  await expect(source).toContainText(LONG_SOURCE)
  const name = await source.locator(".article-source-name").evaluate((node) => {
    const style = getComputedStyle(node)
    const box = node.getBoundingClientRect()
    return {
      textOverflow: style.textOverflow,
      overflowWrap: style.overflowWrap,
      cut: node.scrollWidth - node.clientWidth,
      height: box.height,
      right: box.right,
    }
  })
  expect(name.textOverflow, "a source name is never ellipsized").not.toBe("ellipsis")
  expect(name.overflowWrap).toBe("anywhere")
  expect(name.cut).toBeLessThanOrEqual(0)
  expect(name.height, "the name wrapped at 475px").toBeGreaterThan(30)
  expect(name.right).toBeLessThanOrEqual(DUO_PANE.width)

  const report = await metaLineReport(metaLine)
  expect(report.items.length, "author + date + read time").toBe(3)
  // (a) Every item is fully visible inside the meta box: no character of any item is clipped.
  for (const item of report.items) {
    expect(item.charCount, `${item.kind} item has characters`).toBeGreaterThan(0)
    expect(item.clippedChars, `${item.kind} item "${item.text}" is clipped`).toBe(0)
  }
  // Every item carries a leading separator, the first item included.
  expect(report.separators.length).toBe(report.items.length)
  // (b) Every separator inside the visible meta box has an item before AND after it on the same
  // line: no visual line starts or ends with a visible "·".
  const visibleSeparators = report.separators.filter((separator) => separator.inside)
  expect(visibleSeparators.length).toBeGreaterThanOrEqual(1)
  for (const separator of visibleSeparators) {
    expect(separator.preceding, "a visible separator has no preceding item on its line").toBe(true)
    expect(separator.following, "a visible separator has no following item on its line").toBe(true)
  }
  expect(errors).toEqual([])

  // (c) On a wide screen (951x669, the Duo open flat) the same meta line is a single line again.
  const wide = await openReader(openApp, {
    ...DUO_OPEN,
    settings: { themeMode: "dark", immersiveReader: false },
  })
  const wideReport = await metaLineReport(wide.page.locator(".article-meta-line").first())
  expect(wideReport.items.length, "author + date + read time").toBe(3)
  expect(wideReport.lines.length, "all items sit on one line at 951px").toBe(1)
  const tops = wideReport.items.map((item) => item.textTop)
  expect(Math.max(...tops) - Math.min(...tops), "one line, same text top").toBeLessThanOrEqual(2)
  expect(wide.errors).toEqual([])

  // (d) A 120-character author (a 100-character unbroken run at its start) at 320x568, 466x678
  // and 475x669: the author item is wider than the whole line, so it must break inside itself.
  // Every character of every item stays inside the meta box and no item is ellipsized.
  for (const { width, height } of [
    { width: 320, height: 568 },
    { width: 466, height: 678 },
    { width: 475, height: 669 },
  ]) {
    const { page, errors } = await openReader(openApp, {
      width,
      height,
      path: null,
      settings: { themeMode: "dark", immersiveReader: false },
    })
    await page.route(/\/v1\/entries/u, async (route) => {
      const response = await route.fetch()
      const body = await response.json()
      for (const entry of [body, ...(body.entries ?? [])]) {
        if ("author" in entry) {
          entry.author = LONG_AUTHOR_120
        }
      }
      await route.fulfill({ response, json: body })
    })
    await page.goto(ENTRY)
    const metaLine = page.locator(".article-meta-line").first()
    await expect(metaLine).toContainText(LONG_AUTHOR_120.slice(0, 30))
    const report = await metaLineReport(metaLine)
    expect(report.items.length, `author + date + read time at ${width}px`).toBe(3)
    expect(
      report.items.some((item) => item.text === LONG_AUTHOR_120),
      "the 120-character author is a meta item",
    ).toBe(true)
    expect(report.lines.length, `the meta line wrapped at ${width}px`).toBeGreaterThanOrEqual(2)
    for (const item of report.items) {
      expect(item.charCount, `${item.kind} item has characters at ${width}px`).toBeGreaterThan(0)
      expect(
        item.clippedChars,
        `${item.kind} item "${item.text.slice(0, 24)}..." is clipped at ${width}px`,
      ).toBe(0)
      expect(
        item.textStyle.textOverflow,
        `${item.kind} item "${item.text.slice(0, 24)}..." is ellipsized at ${width}px`,
      ).not.toBe("ellipsis")
    }
    // Wrapped as it is, no visual line starts or ends with a visible "·".
    expect(report.separators.length).toBe(report.items.length)
    const shown = report.separators.filter((separator) => separator.inside)
    expect(shown.length, `a separator is visible at ${width}px`).toBeGreaterThanOrEqual(1)
    for (const separator of shown) {
      expect(separator.preceding, `a "·" starts a line at ${width}px`).toBe(true)
      expect(separator.following, `a "·" ends a line at ${width}px`).toBe(true)
    }
    expect(errors).toEqual([])
  }
})

for (const direction of ["ltr", "rtl"]) {
  test(`AUDIT-READER-10-${direction}: the source chip's focus ring is drawn whole`, async ({
    openApp,
  }) => {
    const { page, errors } = await openReader(openApp, {
      ...PHONE,
      settings: { immersiveReader: true },
    })
    const link = page.locator(".imm-hero .article-source-link").first()
    await expect(link).toBeVisible()
    if (direction === "rtl") {
      // There is no RTL fixture: flip the article container itself.
      await page.evaluate(() => {
        document.querySelector(".article-container").setAttribute("dir", "rtl")
      })
    }
    // One Tab switches the page to keyboard modality, so the programmatic focus below matches
    // :focus-visible; no keyboard-navigation feature is involved.
    await page.keyboard.press("Tab")
    await link.evaluate((element) => element.focus())
    await expect(link).toBeFocused()

    const report = await link.evaluate((element) => {
      const style = getComputedStyle(element)
      const rect = element.getBoundingClientRect()
      // The painted ring is the link's rect inflated by the outline width and offset.
      const grow = Number.parseFloat(style.outlineWidth) + Number.parseFloat(style.outlineOffset)
      const outline = {
        left: rect.left - grow,
        right: rect.right + grow,
        top: rect.top - grow,
        bottom: rect.bottom + grow,
      }
      // Every clipping ancestor must contain the whole outline rect.
      const clips = []
      for (let node = element.parentElement; node; node = node.parentElement) {
        const { overflowX, overflowY } = getComputedStyle(node)
        if (overflowX !== "visible" || overflowY !== "visible") {
          const box = node.getBoundingClientRect()
          clips.push({
            overflowX,
            inside:
              outline.left >= box.left - 0.5 &&
              outline.right <= box.right + 0.5 &&
              outline.top >= box.top - 0.5 &&
              outline.bottom <= box.bottom + 0.5,
          })
        }
      }
      // The ring colour the chip's own rule draws: the focus-ring token.
      const probe = document.createElement("div")
      probe.style.outline = "2px solid var(--nf-focus-ring, rgb(var(--primary-6)))"
      document.querySelector(".article-container").append(probe)
      const ringColour = getComputedStyle(probe).outlineColor
      probe.remove()
      return {
        focusVisible: element.matches(":focus-visible"),
        outlineStyle: style.outlineStyle,
        outlineWidth: style.outlineWidth,
        outlineOffset: style.outlineOffset,
        outlineColor: style.outlineColor,
        ringColour,
        clips,
      }
    })
    expect(report.focusVisible, ":focus-visible matches after one Tab plus focus()").toBe(true)
    expect(report.outlineStyle).toBe("solid")
    expect(report.outlineWidth).toBe("2px")
    expect(report.outlineOffset).toBe("2px")
    expect(report.outlineColor).toBe(report.ringColour)
    expect(report.clips.length, "the hero clips around the chip").toBeGreaterThan(0)
    for (const clip of report.clips) {
      expect(
        clip.inside,
        `the focus ring is clipped by an overflow-${clip.overflowX} ancestor`,
      ).toBe(true)
    }
    expect(errors).toEqual([])
  })
}

for (const alignment of ["left", "center"]) {
  test(`AUDIT-READER-3-${alignment}: the image caption follows the ${alignment} title alignment and hugs its image`, async ({
    openApp,
  }) => {
    const { page, errors } = await openReader(openApp, {
      ...DUO_OPEN,
      settings: { titleAlignment: alignment, immersiveReader: false },
    })
    const caption = page.locator(".article-body figure figcaption").first()
    await expect(caption).toBeVisible()
    const geometry = await caption.evaluate((element) => {
      const figure = element.closest("figure")
      const image = figure.querySelector("img").getBoundingClientRect()
      const captionBox = element.getBoundingClientRect()
      const next = figure.nextElementSibling?.getBoundingClientRect()
      return {
        align: getComputedStyle(element).textAlign,
        above: captionBox.top - image.bottom,
        below: next ? next.top - captionBox.bottom : Number.POSITIVE_INFINITY,
      }
    })
    expect(geometry.align).toBe(alignment === "left" ? "start" : "center")
    expect(geometry.above).toBeLessThan(geometry.below)
    expect(geometry.above).toBeLessThanOrEqual(8)
    expect(errors).toEqual([])
  })
}

test("AUDIT-READER-4: the default Article width gives 65 to 75 characters per line in the wide immersive reader", async ({
  mock,
  openApp,
}) => {
  // English prose, not the lorem filler of the default account: the setting counts real text.
  await mock.dataset("immersive")
  const { page, errors } = await openReader(openApp, {
    ...DUO_OPEN,
    path: "/all/entry/601",
    settings: {},
  })
  await expect(page.locator(".article-content--immersive")).toBeVisible()
  const paragraph = page.locator(".article-body p").first()
  await expect(paragraph).toBeVisible()

  const average = await page.evaluate(() => {
    const longest = [...document.querySelectorAll(".article-body > p")].toSorted(
      (a, b) => b.textContent.length - a.textContent.length,
    )[0]
    const { firstChild: node } = longest
    const rows = new Map()
    for (let index = 0; index < node.length; index += 1) {
      const range = document.createRange()
      range.setStart(node, index)
      range.setEnd(node, index + 1)
      const [box] = range.getClientRects()
      if (box) {
        const key = Math.round(box.top / 4)
        rows.set(key, (rows.get(key) ?? 0) + 1)
      }
    }
    // The last line is a remainder, not a measure.
    const counts = [...rows.entries()].toSorted(([a], [b]) => a - b).map(([, count]) => count)
    const full = counts.slice(0, -1)
    return { lines: counts.length, mean: full.reduce((sum, count) => sum + count, 0) / full.length }
  })
  expect(average.lines).toBeGreaterThanOrEqual(4)
  expect(average.mean).toBeGreaterThanOrEqual(65)
  expect(average.mean).toBeLessThanOrEqual(75)
  expect(errors).toEqual([])
})

const FONT_SETTINGS = {
  "Fira Sans": "'Fira Sans', sans-serif",
  "Noto Serif": "'Noto Serif', 'Noto Serif SC', serif",
}

for (const [family, fontFamily] of Object.entries(FONT_SETTINGS)) {
  test(`AUDIT-READER-5-${family.replace(" ", "-")}: ${family} has a real bold face and the headline uses it`, async ({
    openApp,
  }) => {
    const { page, errors } = await openReader(openApp, {
      ...DUO_OPEN,
      settings: { fontFamily, immersiveReader: false },
    })
    const title = page.locator(".article-title").first()
    await expect(title).toBeVisible()

    const result = await page.evaluate(async (name) => {
      await document.fonts.load(`700 16px "${name}"`, "Aa")
      await document.fonts.load(`400 16px "${name}"`, "Aa")
      const faces = [...document.fonts].filter((face) => face.family.replaceAll('"', "") === name)
      const heading = document.querySelector(".article-title")
      // Ink (painted pixels) of the headline at a weight: some families (Fira Sans) keep the same
      // advance widths in bold, so width cannot tell the faces apart, ink can.
      const inkAt = (weight) => {
        const canvas = document.createElement("canvas")
        canvas.width = 1600
        canvas.height = 120
        const context = canvas.getContext("2d")
        context.font = `${weight} 40px "${name}"`
        context.fillText(heading.textContent.slice(0, 40), 4, 70)
        const { data } = context.getImageData(0, 0, canvas.width, canvas.height)
        let ink = 0
        for (let index = 3; index < data.length; index += 4) {
          ink += data[index]
        }
        return ink
      }
      return {
        bold: document.fonts.check(`700 16px "${name}"`),
        boldFaceLoaded: faces.some((face) => face.weight === "700" && face.status === "loaded"),
        headingWeight: Number(getComputedStyle(heading).fontWeight),
        headingFamily: getComputedStyle(heading).fontFamily,
        regular: inkAt(400),
        bolder: inkAt(Number(getComputedStyle(heading).fontWeight)),
      }
    }, family)

    expect(result.headingFamily).toContain(family)
    expect(result.bold).toBe(true)
    expect(result.boldFaceLoaded).toBe(true)
    expect(result.headingWeight).toBeGreaterThanOrEqual(600)
    // The headline's weight paints visibly more ink than regular: a real bold face is applied.
    expect(result.bolder / result.regular, JSON.stringify(result)).toBeGreaterThan(1.08)
    expect(errors).toEqual([])
  })
}

for (const immersiveReader of [false, true]) {
  test(`AUDIT-READER-6-${immersiveReader ? "immersive" : "classic"}: every separator has the same space on both sides`, async ({
    openApp,
  }) => {
    const { page, errors } = await openReader(openApp, {
      ...PHONE,
      settings: { themeMode: "dark", readerTheme: "light", immersiveReader },
    })
    const metaLine = page.locator(".article-meta-line").first()
    await expect(metaLine).toContainText("minutes read")
    const gaps = await metaLine.evaluate((root) => {
      const chars = []
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        for (let index = 0; index < node.length; index += 1) {
          const range = document.createRange()
          range.setStart(node, index)
          range.setEnd(node, index + 1)
          const [box] = range.getClientRects()
          if (box && node.data[index].trim()) {
            chars.push({ char: node.data[index], left: box.left, right: box.right, top: box.top })
          }
        }
      }
      const found = []
      for (const [index, item] of chars.entries()) {
        const previous = chars[index - 1]
        const next = chars[index + 1]
        if (
          item.char === "·" &&
          previous &&
          next &&
          Math.abs(previous.top - item.top) < 6 &&
          Math.abs(next.top - item.top) < 6
        ) {
          found.push({ before: item.left - previous.right, after: next.left - item.right })
        }
      }
      return found
    })
    // Author, date and reading time: both separators between them.
    expect(gaps.length).toBeGreaterThanOrEqual(2)
    for (const { after, before } of gaps) {
      expect(Math.abs(before - after), JSON.stringify(gaps)).toBeLessThanOrEqual(1)
    }
    expect(errors).toEqual([])
  })
}

test("AUDIT-READER-7: a caption never renders without its image (immersive hero)", async ({
  openApp,
}) => {
  const { page, errors } = await openReader(openApp, {
    ...PHONE,
    settings: { immersiveReader: true },
  })
  const caption = page.locator(".article-body figcaption").first()
  await expect(caption).toHaveText("Legenda 3")
  const state = await caption.evaluate((element) => {
    const figure = element.closest("figure")
    const image = figure.querySelector("img")
    return {
      credit: figure.classList.contains("article-hero-credit"),
      hasVisibleImage: Boolean(image && image.getBoundingClientRect().height > 0),
      size: Number.parseFloat(getComputedStyle(element).fontSize),
      body: Number.parseFloat(getComputedStyle(figure.parentElement).fontSize),
    }
  })
  // The lead image is the hero background, so its caption is the hero's credit line: marked as
  // such and smaller than the text, never a figure caption floating where the image used to be.
  expect(state.hasVisibleImage).toBe(false)
  expect(state.credit).toBe(true)
  expect(state.size).toBeLessThan(state.body)
  // The credit line is whole: inside every clipping ancestor and not painted over (the hero media
  // used to cover its top half when the title block was short).
  const visible = await caption.evaluate((element) => {
    const box = element.getBoundingClientRect()
    for (let node = element.parentElement; node; node = node.parentElement) {
      const style = getComputedStyle(node)
      if (style.overflowX !== "visible" || style.overflowY !== "visible") {
        const clip = node.getBoundingClientRect()
        if (box.top < clip.top - 0.5 || box.bottom > clip.bottom + 0.5) {
          return false
        }
      }
    }
    const hit = document.elementFromPoint(box.left + 4, box.top + 2)
    return hit === element || element.contains(hit)
  })
  expect(visible).toBe(true)
  expect(errors).toEqual([])
})

test("AUDIT-READER-8: the source link keeps a 44px hit area in the immersive hero without covering its neighbours", async ({
  openApp,
}) => {
  const { page, errors } = await openReader(openApp, {
    ...PHONE,
    settings: { immersiveReader: true },
  })
  // The phone, and the open iPhone Duo.
  for (const viewport of [null, { width: 951, height: 669 }]) {
    if (viewport) {
      await page.setViewportSize(viewport)
    }
    const link = page.locator(".imm-hero .article-source-link").first()
    await expect(link).toBeVisible()
    const probe = await page.evaluate(() => {
      const target = document.querySelector(".imm-hero .article-source-link")
      const box = target.getBoundingClientRect()
      const x = box.left + box.width / 2
      const y = box.top + box.height / 2
      const hit = (pointX, pointY) => {
        const element = document.elementFromPoint(pointX, pointY)
        return Boolean(element && target.contains(element))
      }
      const centreOf = (selector) => {
        const other = document.querySelector(selector).getBoundingClientRect()
        return [other.left + other.width / 2, other.top + other.height / 2]
      }
      const folder = centreOf('.imm-hero [data-testid="reader-folder-chip"]')
      const back = centreOf('button[aria-label="Back to list"]')
      return {
        above: hit(x, y - 20),
        below: hit(x, y + 20),
        farAbove: hit(x, y - 30),
        farBelow: hit(x, y + 30),
        folderIsLink: hit(...folder),
        metaIsLink: hit(...centreOf(".imm-hero .article-meta-line")),
        titleIsLink: hit(...centreOf(".imm-hero .article-title")),
        backIsLink: hit(...back),
        height: box.height,
      }
    })
    // 20px either side of the text centre is inside the 44px target; 30px is outside it.
    expect(probe.above).toBe(true)
    expect(probe.below).toBe(true)
    expect(probe.farAbove).toBe(false)
    expect(probe.farBelow).toBe(false)
    expect(probe.folderIsLink).toBe(false)
    expect(probe.metaIsLink).toBe(false)
    expect(probe.titleIsLink).toBe(false)
    expect(probe.backIsLink).toBe(false)
  }
  expect(errors).toEqual([])
})
