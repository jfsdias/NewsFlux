import { customizeText } from "./support/app.js"
import { expect, test } from "./support/fixtures.js"

// The classic reader (Settings › Appearance › Immersive reader off): this spec covers its bars;
// the immersive rail is covered by e2e/immersive-reader.spec.js.

/**
 * Reader themes: a colour scheme for the reading surface that is independent of the app's light/dark
 * mode (Aa sheet). Auto follows the app theme untouched; the others repaint only the reader.
 */
const channels = (colour) => colour.match(/\d+/g).slice(0, 3).map(Number)

const luminance = (colour) => {
  const [r, g, b] = channels(colour).map((channel) => {
    const value = channel / 255
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

const contrast = (first, second) => {
  const [lighter, darker] = [luminance(first), luminance(second)].toSorted((a, b) => b - a)
  return (lighter + 0.05) / (darker + 0.05)
}

const openTextSheet = async (page) => {
  await page.getByRole("button", { name: "Text", exact: true }).click()
  await customizeText(page.getByRole("dialog", { name: "Text" }))
}

const readerColours = (page) =>
  page.evaluate(() => ({
    background: getComputedStyle(document.querySelector(".article-container")).backgroundColor,
    text: getComputedStyle(document.querySelector(".article-body")).color,
  }))

test("NF-RTHEME-1: Black in the Aa sheet gives a true black reader with readable off-white text (Duo closed)", async ({
  openApp,
}) => {
  const { page, errors } = await openApp({
    path: "/all/entry/3",
    width: 466,
    height: 678,
    touch: true,
    settings: { markReadBy: "manually", themeMode: "light", immersiveReader: false },
  })
  const container = page.locator(".article-container")
  await expect(container).toBeVisible()
  await expect(page.locator(".article-body")).toBeVisible()
  await expect(container).not.toHaveAttribute("data-reader-theme", /.+/)

  await openTextSheet(page)
  const sheet = page.getByRole("dialog", { name: "Text" })
  await expect(sheet).toBeVisible()
  for (const name of ["Auto", "Light", "Sepia", "Dark", "Black", "Warm night"]) {
    const swatch = sheet.getByRole("button", { name, exact: true })
    await expect(swatch).toBeVisible()
    const box = await swatch.boundingBox()
    expect(box.height).toBeGreaterThanOrEqual(43.5)
    expect(box.width).toBeGreaterThanOrEqual(43.5)
  }
  await expect(sheet.getByRole("button", { name: "Auto", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  )

  await sheet.getByRole("button", { name: "Black", exact: true }).click()
  await expect(sheet.getByRole("button", { name: "Black", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  )
  await expect(container).toHaveAttribute("data-reader-theme", "black")
  const { background, text } = await readerColours(page)
  expect(background).toBe("rgb(0, 0, 0)")
  expect(text).not.toBe("rgb(255, 255, 255)")
  expect(contrast(text, background)).toBeGreaterThanOrEqual(7)
  // The status bar follows the reader surface, so there is no seam above a black article.
  await expect
    .poll(() =>
      page.evaluate(() =>
        document.querySelector('meta[name="theme-color"]').getAttribute("content"),
      ),
    )
    .toBe("#000000")

  await sheet.getByRole("button", { name: "Auto", exact: true }).click()
  await expect(container).not.toHaveAttribute("data-reader-theme", /.+/)
  expect(errors).toEqual([])
})

test("NF-RTHEME-2: Auto matches the app theme, Light and Sepia repaint the reader, line height follows the choice (Duo open)", async ({
  openApp,
}) => {
  const { page, errors } = await openApp({
    path: "/all/entry/3",
    width: 951,
    height: 669,
    touch: true,
    settings: { markReadBy: "manually", themeMode: "dark", immersiveReader: false },
  })
  const container = page.locator(".article-container")
  await expect(container).toBeVisible()
  await expect(page.locator(".article-body")).toBeVisible()

  const appContent = await page.evaluate(() => {
    const probe = document.createElement("div")
    probe.style.backgroundColor = "var(--nf-surface-content)"
    document.body.append(probe)
    const colour = getComputedStyle(probe).backgroundColor
    probe.remove()
    return colour
  })
  const auto = await readerColours(page)
  expect(auto.background).toBe(appContent)
  expect(contrast(auto.text, auto.background)).toBeGreaterThanOrEqual(7)

  await page.getByRole("button", { name: "Text and reading options" }).click()
  const sheet = page.getByRole("dialog", { name: "Text" })
  await expect(sheet).toBeVisible()
  await customizeText(sheet)

  await sheet.getByRole("button", { name: "Light", exact: true }).click()
  const light = await readerColours(page)
  expect(light.background).toBe("rgb(255, 255, 255)")
  expect(contrast(light.text, light.background)).toBeGreaterThanOrEqual(7)

  await sheet.getByRole("button", { name: "Sepia", exact: true }).click()
  const sepia = await readerColours(page)
  expect(sepia.background).toBe("rgb(244, 236, 216)")
  expect(contrast(sepia.text, sepia.background)).toBeGreaterThanOrEqual(7)

  const leading = () =>
    page.locator(".article-body").evaluate((element) => {
      const style = getComputedStyle(element)
      return Number.parseFloat(style.lineHeight) / Number.parseFloat(style.fontSize)
    })
  const lineHeight = sheet.getByRole("group", { name: "Line height" })
  await lineHeight.getByRole("button", { name: "Relaxed", exact: true }).click()
  await expect.poll(leading).toBeCloseTo(1.8, 1)
  await lineHeight.getByRole("button", { name: "Compact", exact: true }).click()
  await expect.poll(leading).toBeCloseTo(1.5, 1)
  expect(errors).toEqual([])
})

test("NF-RTHEME-3: the saved star is the same gold as in the lists and focus follows the accent, in every reader theme", async ({
  openApp,
}) => {
  const { page } = await openApp({
    path: "/all/entry/3",
    width: 420,
    height: 912,
    touch: true,
    settings: { markReadBy: "manually", themeMode: "dark", themeColor: "Green" },
  })
  const star = page.locator('.reader-rail__button[data-tone="later"]')
  await expect(star).toBeVisible()

  // The colours as painted: the icon, and its circle over the bar.
  const painted = () =>
    star.evaluate((button) => {
      const canvas = document.createElement("canvas")
      const context = canvas.getContext("2d")
      const paint = (...layers) => {
        for (const layer of layers) {
          context.fillStyle = layer
          context.fillRect(0, 0, 1, 1)
        }
        return `rgb(${[...context.getImageData(0, 0, 1, 1).data].slice(0, 3).join(", ")})`
      }
      const style = getComputedStyle(button)
      const icon = getComputedStyle(button.querySelector(".reader-rail__icon"))
      return {
        circle: paint(style.getPropertyValue("--imm-bar-solid"), icon.backgroundColor),
        favorite: paint(style.getPropertyValue("--nf-favorite")),
        focus: style.getPropertyValue("--nf-accent-focus").toLowerCase(),
        icon: paint(icon.color),
      }
    })

  // Auto, then the themes that repaint the reader. Sepia and Warm night bring their own accent.
  const focusByTheme = {
    auto: "#7de5a7",
    dark: "#7de5a7",
    black: "#7de5a7",
    "warm-night": "#e0a35f",
    light: "#2b8a3e",
    sepia: "#9a4a14",
  }
  for (const pressed of ["false", "true"]) {
    await expect(star).toHaveAttribute("aria-pressed", pressed)
    for (const [theme, focus] of Object.entries(focusByTheme)) {
      await page.locator(".article-container").evaluate((container, name) => {
        if (name === "auto") {
          delete container.dataset.readerTheme
        } else {
          container.dataset.readerTheme = name
        }
      }, theme)
      const colours = await painted()
      expect(colours.icon, `${theme}: icon`).toBe(colours.favorite)
      expect(contrast(colours.icon, colours.circle), `${theme}: contrast`).toBeGreaterThanOrEqual(3)
      expect(colours.focus, `${theme}: focus`).toBe(focus)
    }
    await star.tap()
  }
})
