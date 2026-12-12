import { expect, test } from "./support/fixtures.js"

/*
 * AUDIT-READER — reader defects found by design audits, asserted on rendered output:
 *  1. The portaled bottom action bar and the sheets take the reader theme, not the app theme.
 *  2. A wrapped meta line never starts a line with the "·" separator.
 *  3. Image captions follow the title alignment setting and sit close under their image.
 *  4. The Article width setting (default 69) means about 65-75 characters per line.
 *  5. Bundled fonts have a real bold face: headlines resolve to it instead of regular.
 */

const PHONE = { width: 390, height: 844 }
const DUO_OPEN = { width: 951, height: 669 }
const ENTRY = "/all/entry/3"
const LONG_AUTHOR =
  "Alexandria Montgomery-Featherstonehaugh and Bartholomew Wolfeschlegelstein-Hausen"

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
        icon: getComputedStyle(element.querySelector("svg")).color,
      }))
      expect(colours.icon).toBe(expectedText)
      expect(contrast(channels(colours.icon).slice(0, 3), effectiveBar)).toBeGreaterThanOrEqual(3)
      expect(contrast(channels(colours.text).slice(0, 3), effectiveBar)).toBeGreaterThanOrEqual(4.5)
    }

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

test("AUDIT-READER-2: a wrapped meta line never starts a line with the separator", async ({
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

  const lines = await metaLine.evaluate((root) => {
    const found = []
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      for (let index = 0; index < node.length; index += 1) {
        const range = document.createRange()
        range.setStart(node, index)
        range.setEnd(node, index + 1)
        const [box] = range.getClientRects()
        if (box && node.data[index].trim()) {
          found.push({ char: node.data[index], left: box.left, top: Math.round(box.top) })
        }
      }
    }
    const rows = new Map()
    for (const item of found) {
      const key = [...rows.keys()].find((top) => Math.abs(top - item.top) < 6) ?? item.top
      rows.set(key, [...(rows.get(key) ?? []), item])
    }
    return [...rows.entries()]
      .toSorted(([first], [second]) => first - second)
      .map(([, items]) => items.toSorted((a, b) => a.left - b.left)[0].char)
  })
  expect(lines.length, "the meta line wrapped").toBeGreaterThanOrEqual(2)
  for (const first of lines) {
    expect(first).not.toBe("·")
  }
  expect(errors).toEqual([])
})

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
